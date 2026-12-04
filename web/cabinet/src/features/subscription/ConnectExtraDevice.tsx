import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import {
  Camera,
  Check,
  ChevronRight,
  Copy,
  MonitorSmartphone,
  Plus,
  QrCode as QrIcon,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react'

import { CabinetBackButton } from '@/components/CabinetBackButton'
import { QrCode } from '@/components/QrCode'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCopyToClipboard } from '@/hooks/useCopyToClipboard'
import { useSheetDragDismiss } from '@/hooks/useSheetDragDismiss'
import { useTranslationWithLang } from '@/hooks/useTranslationWithLang'
import { api, ApiError } from '@/lib/api'
import { cn, formatDate } from '@/lib/utils'
import { shareLink } from '@/lib/share'
import { SubscriptionLinkResetLink } from '@/features/subscription/SubscriptionLinkReset'

/**
 * Перенос подписки на устройство, с которого в кабинет не зайти.
 *
 * Карточка заменила прежнюю «Ссылка подписки». Та показывала сырой URL и
 * молчала о том, зачем он: пользователи видели ссылку, не понимали, что ею
 * подключается второй телефон или компьютер, и шли в поддержку. Здесь на
 * первом плане задача («подключить ещё устройство»), а транспорт — QR и
 * пересылка приглашения — спрятан внутрь.
 *
 * Сырая ссылка никуда не делась: она на втором экране модалки («У меня уже есть
 * VPN-приложение»), для случая, когда подписку вставляют в приложение руками.
 * Там же QR самой подписки: те, кто знает про сканер в VPN-приложении, наводили
 * его на QR приглашения и получали ошибку — QR приглашения ведёт на страницу с
 * инструкцией, а не на подписку.
 *
 * Экраны взаимоисключающие: два QR на одном экране сбивали камеру телефона.
 */
export function ConnectExtraDeviceCard({
  onOpen,
  inactive,
}: {
  onOpen: () => void
  inactive?: boolean
}) {
  const { t } = useTranslation()

  return (
    <Card className="subscription-feature-card">
      {/* Отступ на кнопке, а не на CardContent: суммарно те же 1rem, но
          подсветка при наведении заливает карточку целиком, а не прямоугольник
          внутри неё. */}
      <CardContent className="p-0">
        <button
          type="button"
          disabled={inactive}
          onClick={onOpen}
          className="cabinet-row flex w-full items-center gap-3 rounded-2xl p-4 text-left transition-colors disabled:pointer-events-none disabled:opacity-60"
        >
          <span className="cabinet-icon-box inline-flex size-9 shrink-0 items-center justify-center rounded-lg">
            <MonitorSmartphone size={16} className="text-primary" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t('connectInvite.cardTitle')}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {t('connectInvite.cardSubtitle')}
            </span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-muted-foreground" />
        </button>
      </CardContent>
    </Card>
  )
}

/**
 * Пустой слот в списке устройств: «+ Добавить устройство».
 *
 * Именно на счётчик «1 / 2» смотрит человек, задавшийся вопросом, как занять
 * второй слот, — поэтому ответ стоит прямо там. Вес намеренно слабый,
 * пунктирная строка читается продолжением списка, а не третьим призывом к
 * действию рядом с двумя имеющимися.
 */
export function AddDeviceSlot({ onOpen }: { onOpen: () => void }) {
  const { t } = useTranslation()

  return (
    <button
      type="button"
      onClick={onOpen}
      className="mt-1 flex w-full items-center gap-3 rounded-xl border border-dashed border-border px-3 py-2.5 text-left text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
    >
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-dashed border-border">
        <Plus size={15} />
      </span>
      <span className="min-w-0 flex-1 text-sm font-medium">{t('connectInvite.addDeviceSlot')}</span>
    </button>
  )
}

/** Длительность появления и ухода модалки; из неё же считается задержка размонтирования. */
const MODAL_ANIM_MS = 250

export function ConnectInviteModal({
  open,
  subscriptionLink,
  onClose,
  onResetLink,
}: {
  open: boolean
  subscriptionLink: string
  onClose: () => void
  /** Сброс ссылки: тихая строка под сырой ссылкой, там, откуда её и брали. */
  onResetLink?: () => void
}) {
  const { t } = useTranslation()
  const { lang } = useTranslationWithLang()
  const [manualOpen, setManualOpen] = useState(false)
  // Два состояния вместо одного: mounted держит разметку в DOM, пока идёт уход,
  // visible переключает классы перехода. Без первого закрытие было бы мгновенным
  // (родитель просто снимает модалку), без второго браузер схлопнул бы начальное
  // и конечное состояние в один кадр и анимации не случилось бы вовсе.
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  const { sheetRef, handlers: dragHandlers } = useSheetDragDismiss({ open, onDismiss: onClose })

  useEffect(() => {
    if (open) {
      setMounted(true)
      const id = requestAnimationFrame(() => setVisible(true))
      return () => cancelAnimationFrame(id)
    }
    setVisible(false)
    // Снимаем по таймеру, а не по transitionend: событие не приходит, когда
    // переходы отключены системной настройкой «уменьшить движение», и модалка
    // осталась бы в DOM навсегда.
    const id = window.setTimeout(() => setMounted(false), MODAL_ANIM_MS + 30)
    return () => window.clearTimeout(id)
  }, [open])

  // К следующему открытию модалка возвращается на простой экран: иначе она
  // открывалась бы сразу с ручной настройкой.
  useEffect(() => {
    if (!open) setManualOpen(false)
  }, [open])

  /** Переключение экранов; лист при этом прокручивается к началу, чтобы не оставить человека посреди чужого экрана. */
  function openManual(next: boolean) {
    setManualOpen(next)
    sheetRef.current?.scrollTo({ top: 0 })
  }

  const { state: inviteCopyState, copy: copyInvite } = useCopyToClipboard()
  const { state: linkCopyState, copy: copyLink } = useCopyToClipboard()

  // Приглашение запрашиваем только при открытии модалки: выпуск токена — не
  // то, что стоит делать на каждый показ страницы подписки.
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['connect-invite'],
    queryFn: () => api.connectInvite(),
    staleTime: 5 * 60_000,
    retry: 1,
  })

  const inviteUrl = data?.url || ''
  // Ссылка хранится отдельно от текста: «Поделиться» отдаёт её Telegram
  // отдельным параметром, а в буфер приглашение уходит одним куском.
  const inviteMessage = t('connectInvite.shareText')
  const inviteClipboardText = `${inviteMessage}\n${inviteUrl}`

  /** Не вышло поделиться (отмена, блокировка вкладки) — кладём в буфер. */
  async function shareInvite() {
    const ok = await shareLink({ text: inviteMessage, url: inviteUrl })
    if (!ok) await copyInvite(inviteClipboardText)
  }

  const noSubscription = error instanceof ApiError && error.status === 409

  if (typeof document === 'undefined' || !mounted) return null

  return createPortal(
    // На узком экране — лист снизу: до верхнего края окна большим пальцем не
    // дотянуться, а модалка по центру там ещё и обрезается клавиатурой. На
    // sm+ остаётся обычный центрированный диалог.
    <div
      className={cn(
        'fixed inset-0 z-[2000] flex items-end justify-center bg-black/60 backdrop-blur-sm transition-opacity duration-[250ms] ease-out sm:items-center sm:p-4',
        visible ? 'opacity-100' : 'opacity-0',
      )}
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('connectInvite.cardTitle')}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-card p-4 pb-[max(1rem,calc(0.75rem+var(--cabinet-sheet-safe-bottom)))] shadow-[0_4px_6px_-1px_rgb(0_0_0_/_0.1),0_2px_4px_-2px_rgb(0_0_0_/_0.1)] backdrop-blur-sm transition-[opacity,transform] duration-[250ms] ease-out sm:max-h-[90vh] sm:rounded-2xl sm:p-5 sm:pb-5',
          // На мобиле лист выезжает снизу, на десктопе диалог подрастает из
          // центра — движение совпадает с тем, откуда элемент появляется.
          visible
            ? 'translate-y-0 opacity-100 sm:scale-100'
            : 'translate-y-full opacity-0 sm:translate-y-0 sm:scale-[0.97]',
        )}
      >
        {/* Полоска-ручка: на мобиле она объясняет, что это лист, а не экран.
            За неё и за заголовок лист тянут вниз, чтобы закрыть. */}
        <div
          className="-mx-4 -mt-4 mb-1 flex cursor-grab touch-none justify-center pb-2 pt-4 sm:hidden"
          {...dragHandlers}
        >
          <span className="h-1 w-10 rounded-full bg-muted-foreground/30" aria-hidden />
        </div>

        <div className="mb-3 flex touch-none items-start justify-between gap-3 sm:touch-auto" {...dragHandlers}>
          <div className="flex min-w-0 flex-1 items-center">
            {/* «Назад» из ручного экрана — тем же квадратом, что на страницах
                (PageTitleWithBack). Выезжает слева от заголовка, а на простом
                экране схлопнут: там возвращаться некуда. */}
            {subscriptionLink && (
              <span
                aria-hidden={!manualOpen}
                className={cn(
                  'shrink-0 overflow-hidden transition-[width,margin,opacity,visibility] duration-300 ease-out',
                  manualOpen ? 'mr-3 w-9 opacity-100' : 'invisible mr-0 w-0 opacity-0',
                )}
              >
                <CabinetBackButton onClick={() => openManual(false)} />
              </span>
            )}
            <p className="min-w-0 font-heading text-lg font-semibold">
              {manualOpen ? t('connectInvite.manualTitle') : t('connectInvite.modalTitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>

        {/* Два экрана в одной модалке: простой (приглашение) и ручной (ссылка
            подписки). Они взаимоисключающие: раньше ручной блок раскрывался под
            приглашением, на экране оказывалось два QR, и камера телефона иногда
            считывала не тот. Теперь один из них схлопнут и невидим для камеры. */}
        <Collapse open={!manualOpen}>
          {isLoading ? (
            <InviteSkeleton />
          ) : error ? (
            <div className="rounded-xl border border-border bg-muted/30 px-3 py-4 text-center">
              <p className="text-sm text-muted-foreground">
                {noSubscription ? t('connectInvite.noSubscription') : t('errors.unknown')}
              </p>
              {!noSubscription && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  loading={isFetching}
                  onClick={() => void refetch()}
                >
                  {t('errors.retry')}
                </Button>
              )}
            </div>
          ) : (
            <>
              {/* Шаг 1 — устройство рядом: камера открывает страницу с инструкцией.
                  Плашка над кодом говорит, чем его сканировать: сканер VPN-приложения
                  ждёт подписку и на ссылку-приглашение отвечает ошибкой.
                  Своей рамки у картинки нет: спецификация QR требует светлого
                  поля в четыре модуля, и оно уже нарисовано внутри SVG. */}
              <div className="flex flex-col items-center rounded-xl bg-muted/30 px-3 py-4">
                <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
                  <Camera size={14} />
                  {t('connectInvite.qrBadge')}
                </span>
                <div className="overflow-hidden rounded-lg bg-white">
                  <QrCode value={inviteUrl} size={196} title={t('connectInvite.qrAlt')} />
                </div>
                {/* Два шага вместо одной подписи: человеку, не знающему, что такое
                    подписка, нужно сказать и «что делать», и «что будет дальше». */}
                <ol className="mt-3.5 w-full space-y-2 text-sm text-foreground/90">
                  {(['step1', 'step2'] as const).map((key, i) => (
                    <li key={key} className="flex items-start gap-2.5">
                      <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                        {i + 1}
                      </span>
                      <span>{t(`connectInvite.${key}`)}</span>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Шаг 2 — устройство не рядом: приглашение уезжает текстом.
                  Копирование остаётся главной кнопкой: оно работает одинаково
                  всюду и не зависит от того, куда пользователь захочет переслать.
                  «Поделиться» рядом — короткий путь для мессенджера; способ под
                  окружение выбирает `@/lib/share`. */}
              <div className="mt-3 space-y-2">
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    className="flex-1 gap-2"
                    onClick={() => void copyInvite(inviteClipboardText)}
                  >
                    {inviteCopyState === 'done' ? <Check size={15} className="text-primary" /> : <Copy size={15} />}
                    {inviteCopyState === 'done' ? t('connectInvite.inviteCopied') : t('connectInvite.copyInvite')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-10 shrink-0"
                    aria-label={t('connectInvite.share')}
                    title={t('connectInvite.share')}
                    onClick={() => void shareInvite()}
                  >
                    <Upload size={15} strokeWidth={1.5} />
                  </Button>
                </div>
                {inviteCopyState === 'failed' && (
                  <p className="text-center text-xs text-destructive">{t('common.copyFailed')}</p>
                )}
                <p className="text-center text-xs text-muted-foreground">{t('connectInvite.notNearby')}</p>
                {data?.expires_at && (
                  <p className="text-center text-[11px] text-muted-foreground">
                    {t('connectInvite.expiresAt', { date: formatDate(data.expires_at, lang) })}
                  </p>
                )}
              </div>
            </>
          )}

          {/* Вход в ручной режим назван по тому, кто его ищет: «у меня уже есть
              приложение». Новичок без приложения проходит мимо, а тот, кто знает,
              что такое подписка, узнаёт своё. Высота не меньше пальца (44px). */}
          {subscriptionLink && (
            <button
              type="button"
              onClick={() => openManual(true)}
              className="mt-4 flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-border bg-muted/30 px-3 text-left transition-colors hover:bg-muted/60"
            >
              <SlidersHorizontal size={16} className="shrink-0 text-primary" />
              <span className="min-w-0 flex-1 py-1.5">
                <span className="block text-sm font-medium text-foreground">{t('connectInvite.manualToggle')}</span>
                <span className="block text-[11.5px] leading-[15px] text-muted-foreground">
                  {t('connectInvite.manualToggleHint')}
                </span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-muted-foreground" />
            </button>
          )}
        </Collapse>

        {/* Ручной режим: QR и ссылка самой подписки — для вставки в VPN-приложение.
            QR здесь у янтарной рамки и с плашкой «только внутри приложения»: он не
            для камеры телефона, и отличаться от QR приглашения должен с первого
            взгляда. На узком экране ссылка стоит выше кода: свой экран телефоном
            не отсканировать, нужна именно ссылка. */}
        {subscriptionLink && (
          <Collapse open={manualOpen}>
            <div className="flex flex-col">
              <div className="flex flex-col items-center rounded-xl border border-amber-500/40 bg-amber-500/[0.07] px-3 py-4">
                <span className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                  <QrIcon size={14} />
                  {t('connectInvite.manualQrBadge')}
                </span>
                <div className="overflow-hidden rounded-[10px] border-[3px] border-amber-500 bg-white">
                  <QrCode value={subscriptionLink} size={176} title={t('connectInvite.manualQrAlt')} />
                </div>
                <p className="mt-2.5 max-w-xs text-center text-[12.5px] leading-[17px] text-foreground/85">
                  {t('connectInvite.manualQrHint')}
                </p>
              </div>
              <div className="order-first mb-3.5 sm:order-none sm:mb-0 sm:mt-3.5">
                <p className="mb-2 text-xs leading-4 text-muted-foreground">{t('connectInvite.manualCopyHint')}</p>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1 select-all truncate rounded-lg bg-muted/70 px-3 py-2 font-mono text-xs text-muted-foreground">
                    {subscriptionLink}
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0 gap-1.5"
                    onClick={() => void copyLink(subscriptionLink)}
                  >
                    {linkCopyState === 'done' ? (
                      <>
                        <Check size={14} className="text-primary" />
                        {t('subscriptionPage.copied')}
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        {t('subscriptionPage.copyLink')}
                      </>
                    )}
                  </Button>
                </div>
                {linkCopyState === 'failed' && (
                  <p className="mt-2 text-xs text-destructive">{t('common.copyFailed')}</p>
                )}
              </div>
            </div>
            {onResetLink && (
              <div className="mt-3 border-t border-border/60 pt-1.5">
                <SubscriptionLinkResetLink onClick={onResetLink} label={t('linkReset.inviteEntry')} />
              </div>
            )}
          </Collapse>
        )}
      </div>
    </div>,
    document.body,
  )
}

/**
 * Экран модалки, который сворачивается через grid-template-rows 0fr↔1fr — тот
 * же приём, что у подпанелей докупки устройств: высоту не приходится измерять.
 * Свёрнутый экран ещё и `invisible`: его кнопки не берут фокус, а QR не виден
 * камере (visibility переключается в конце перехода, на время анимации экран виден).
 */
function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!open}
      className={cn(
        'grid overflow-hidden transition-[grid-template-rows,opacity,visibility] duration-300 ease-out',
        open ? 'grid-rows-[1fr] opacity-100' : 'invisible grid-rows-[0fr] opacity-0',
      )}
    >
      <div className="min-h-0 min-w-0">{children}</div>
    </div>
  )
}

function InviteSkeleton() {
  return (
    <div aria-hidden>
      <div className="flex flex-col items-center rounded-xl border border-border bg-muted/30 px-3 py-4">
        <Skeleton className="size-[196px] rounded-xl" />
        <Skeleton className="mt-3 h-3 w-48" />
      </div>
      <Skeleton className="mt-3 h-10 w-full rounded-lg" />
    </div>
  )
}
