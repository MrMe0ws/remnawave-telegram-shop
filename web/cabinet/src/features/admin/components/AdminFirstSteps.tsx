import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'
import { ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, Loader2, Minus } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { AdminOnboardingAction, AdminOnboardingNextId, AdminOnboardingNextItem } from '@/lib/types/admin'
import {
  useAdminOnboardingAction,
  type OnboardingStep,
  type OnboardingView,
} from '../hooks/useAdminOnboarding'
import { useAdminToast } from '../hooks/useAdminToast'

/** Гайд «Запуск магазина» — полный путь от домена до первой оплаты. */
const GUIDE_URL =
  'https://github.com/MrMe0ws/remnawave-telegram-shop/blob/main/documentation/cabinet/SETUP-GUIDE-RU.md'

/** Инструкция по бэкапам: свой механизм у бота не делается, советуем внешний скрипт. */
const BACKUP_URL = 'https://github.com/MrMe0ws/remnawave-telegram-shop/blob/main/documentation/backup.md'

/** Свёрнутость карточки — вид, а не решение: живёт в браузере. Скрытие — на сервере. */
const COLLAPSED_KEY = 'admin_first_steps_collapsed'
const NEXT_COLLAPSED_KEY = 'admin_next_steps_collapsed'

/** Куда ведёт «Настроить» у пунктов «Дальше стоит настроить». У бэкапов — внешняя инструкция. */
const NEXT_LINKS: Record<Exclude<AdminOnboardingNextId, 'backup'>, string> = {
  status: '/admin/status',
  alerts: '/admin/settings?open=admin_alerts',
  moynalog: '/admin/settings?open=moynalog',
  links: '/admin/settings?open=links',
}

/** Якорь карточки: на него ведёт пункт «Первые шаги» в меню. */
export const FIRST_STEPS_ANCHOR = 'first-steps'

const btnPrimary =
  'inline-flex h-9 shrink-0 items-center whitespace-nowrap justify-center gap-1.5 rounded-lg bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60'
const btnSecondary =
  'inline-flex h-9 shrink-0 items-center whitespace-nowrap justify-center gap-1.5 rounded-lg border border-border/70 bg-secondary/60 px-3.5 text-[13px] font-semibold text-foreground transition-colors hover:bg-accent disabled:opacity-60'

function readCollapsed(key = COLLAPSED_KEY): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeCollapsed(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0')
  } catch {
    /* приватный режим — просто не запомним */
  }
}

/** Кольцо прогресса «2/5». */
function ProgressRing({ done, total, size = 44 }: { done: number; total: number; size?: number }) {
  const stroke = 4
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-border" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - done / total)}
          className="stroke-primary transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[12px] font-bold tabular-nums">
        {done}/{total}
      </span>
    </div>
  )
}

/**
 * «Первые шаги» на «Обзоре» у нового админа: пять шагов до первой оплаты.
 * Галочки ставит сервер по реальному состоянию магазина; текущий шаг
 * подсвечен и несёт главную кнопку, у остальных кнопки второстепенные.
 */
export function AdminFirstSteps({ view }: { view: OnboardingView }) {
  const { t } = useTranslation()
  const action = useAdminOnboardingAction()
  const { showError } = useAdminToast()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [pending, setPending] = useState<AdminOnboardingAction | null>(null)
  // Вспышка рамки — один раз при входе на страницу. Класс снимаем после неё,
  // иначе сворачивание (это другой <section>) проигрывало бы её заново.
  const [flare, setFlare] = useState(true)
  useEffect(() => {
    const id = window.setTimeout(() => setFlare(false), 2500)
    return () => window.clearTimeout(id)
  }, [])

  const run = (a: AdminOnboardingAction) => {
    setPending(a)
    action.mutate(a, {
      onError: () => showError(t('admin.onboarding.error')),
      onSettled: () => setPending(null),
    })
  }

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev
      writeCollapsed(COLLAPSED_KEY, next)
      return next
    })
  }

  if (view.nextPhase && view.nextLeft > 0) {
    return <AdminNextSteps view={view} pending={pending} onAction={run} flare={flare} />
  }

  if (view.allDone) {
    return (
      <section
        id={FIRST_STEPS_ANCHOR}
        className="admin-fade flex scroll-mt-24 flex-wrap items-center gap-4 rounded-2xl border border-emerald-500/40 bg-emerald-500/[0.06] p-4 sm:p-5"
      >
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
          <Check className="size-5" strokeWidth={3} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">
            {t(view.nextPhase ? 'admin.onboarding.nextSteps.allDoneTitle' : 'admin.onboarding.allDoneTitle')}
          </h2>
          <p className="text-[13px] text-muted-foreground">
            {t(view.nextPhase ? 'admin.onboarding.nextSteps.allDoneText' : 'admin.onboarding.allDoneText')}
          </p>
        </div>
        <button type="button" className={btnSecondary} disabled={pending !== null} onClick={() => run('hide')}>
          {pending === 'hide' && <Loader2 className="size-3.5 animate-spin" />}
          {t('admin.onboarding.allDoneHide')}
        </button>
      </section>
    )
  }

  const left = view.total - view.doneCount
  const current = view.current

  if (collapsed) {
    return (
      <section
        id={FIRST_STEPS_ANCHOR}
        className={cn(
          flare && 'admin-flare',
          'flex scroll-mt-24 items-center gap-3 rounded-2xl border border-primary/30 bg-card/70 p-3 sm:gap-4 sm:p-4',
        )}
      >
        <ProgressRing done={view.doneCount} total={view.total} size={40} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold">{t('admin.onboarding.title')}</h2>
          {current && (
            <p className="truncate text-[13px] text-muted-foreground">
              {t('admin.onboarding.next', { step: stepShort(t, view, current) })}
            </p>
          )}
        </div>
        <button type="button" className={cn(btnPrimary, 'max-sm:hidden')} onClick={toggleCollapsed}>
          {t('admin.onboarding.continue')}
          <ArrowRight className="size-3.5" />
        </button>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={t('admin.onboarding.expand')}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ChevronDown className="size-4" />
        </button>
      </section>
    )
  }

  return (
    <section
      id={FIRST_STEPS_ANCHOR}
      aria-label={t('admin.onboarding.title')}
      className={cn(flare && 'admin-flare', 'scroll-mt-24 rounded-2xl border border-primary/30 bg-card/70 px-4 pb-3 pt-4 sm:px-5')}
    >
      <div className="flex items-start gap-3 pb-3 sm:items-center sm:gap-4">
        <ProgressRing done={view.doneCount} total={view.total} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-semibold">{t('admin.onboarding.title')}</h2>
          <p className="text-[13px] text-muted-foreground">{t('admin.onboarding.leftCount', { count: left })}</p>
        </div>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={t('admin.onboarding.collapse')}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ChevronDown className="size-4 rotate-180" />
        </button>
      </div>

      <ol className="divide-y divide-border/50 border-y border-border/50">
        {view.steps.map((step) => (
          <StepRow
            key={step.id}
            step={step}
            view={view}
            current={current?.id === step.id}
            pending={pending}
            onAction={run}
          />
        ))}
      </ol>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3 text-[13px]">
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <BookOpen className="size-3.5 shrink-0" />
          {t('admin.onboarding.guidePrefix')}{' '}
          <a href={GUIDE_URL} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">
            {t('admin.onboarding.guide')}
          </a>
        </span>
        <button
          type="button"
          disabled={pending !== null}
          onClick={() => run('hide')}
          className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-60"
        >
          {pending === 'hide' && <Loader2 className="size-3.5 animate-spin" />}
          {t('admin.onboarding.hide')}
        </button>
      </div>
    </section>
  )
}

function stepShort(t: ReturnType<typeof useTranslation>['t'], view: OnboardingView, step: OnboardingStep): string {
  if (step.id === 'tariff') {
    return t(view.data.tariff.state === 'auto' ? 'admin.onboarding.steps.tariff.autoShort' : 'admin.onboarding.steps.tariff.noneShort')
  }
  return t(`admin.onboarding.steps.${step.id}.short`)
}

function StepRow({
  step,
  view,
  current,
  pending,
  onAction,
}: {
  step: OnboardingStep
  view: OnboardingView
  current: boolean
  pending: AdminOnboardingAction | null
  onAction: (a: AdminOnboardingAction) => void
}) {
  const { t } = useTranslation()
  const [howOpen, setHowOpen] = useState(false)
  const k = `admin.onboarding.steps.${step.id}`
  // Главная кнопка — у текущего шага, у будущих — спокойная.
  const main = current ? btnPrimary : btnSecondary
  const busy = pending !== null

  if (step.done) {
    const title = t(`${k}.done`)
    return (
      <li className="flex items-center gap-3 py-3">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
        <span className="min-w-0 flex-1 text-[14px] font-medium text-muted-foreground">{title}</span>
        <span className="shrink-0 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
          {t('admin.onboarding.done')}
        </span>
      </li>
    )
  }

  let title: string
  let desc: ReactNode
  let actions: ReactNode = null
  let extra: ReactNode = null

  switch (step.id) {
    case 'panel':
      title = t(`${k}.todo`)
      desc = t(`${k}.desc`)
      break
    case 'tariff': {
      const tariff = view.data.tariff
      if (tariff.state === 'auto') {
        title = t(`${k}.autoTitle`)
        desc = t(`${k}.autoDesc`, { prices: (tariff.prices ?? []).join(' / ') })
        actions = (
          <Link to={`/admin/tariffs?edit=${tariff.id ?? ''}`} className={main}>
            {t(`${k}.autoBtn`)}
            <ArrowRight className="size-3.5" />
          </Link>
        )
      } else {
        title = t(`${k}.noneTitle`)
        desc = t(`${k}.noneDesc`)
        actions = (
          <button type="button" className={main} disabled={busy} onClick={() => onAction('create_tariff')}>
            {pending === 'create_tariff' && <Loader2 className="size-3.5 animate-spin" />}
            {t(`${k}.noneBtn`)}
          </button>
        )
      }
      break
    }
    case 'payment':
      title = t(`${k}.todo`)
      desc = t(`${k}.desc`)
      actions = (
        <Link to="/admin/settings?open=payments" className={main}>
          {t(`${k}.btn`)}
          <ArrowRight className="size-3.5" />
        </Link>
      )
      break
    case 'trial': {
      const trial = view.data.trial
      title = t(`${k}.todo`)
      if (trial.enabled) {
        const period =
          trial.traffic_gb > 0
            ? t(`${k}.periodGb`, { days: trial.days, gb: trial.traffic_gb })
            : t(`${k}.periodUnlimited`, { days: trial.days })
        desc = <Trans i18nKey={`${k}.on`} values={{ period }} components={{ b: <b className="font-semibold text-foreground" /> }} />
      } else {
        desc = t(`${k}.off`)
      }
      actions = (
        <>
          <button type="button" className={main} disabled={busy} onClick={() => onAction('keep_trial')}>
            {pending === 'keep_trial' && <Loader2 className="size-3.5 animate-spin" />}
            {t(`${k}.keep`)}
          </button>
          <Link to="/admin/tariffs?tab=conditions&open=trial" className={btnSecondary}>
            {t(`${k}.configure`)}
            <ArrowRight className="size-3.5" />
          </Link>
        </>
      )
      break
    }
    case 'test':
      title = t(`${k}.todo`)
      desc = t(`${k}.desc`)
      actions = (
        <button type="button" className={main} aria-expanded={howOpen} onClick={() => setHowOpen((v) => !v)}>
          {t(`${k}.btn`)}
          <ChevronDown className={cn('size-3.5 transition-transform', howOpen && 'rotate-180')} />
        </button>
      )
      if (howOpen) {
        extra = (
          <div className="admin-expand mt-2 rounded-xl border border-border/60 bg-background/40 p-3 text-[13px] text-muted-foreground">
            <p>{t(`${k}.how`)}</p>
            <Link to="/tariffs" className="mt-2 inline-flex items-center gap-1 font-medium text-primary hover:underline">
              {t(`${k}.openShop`)}
              <ArrowRight className="size-3.5" />
            </Link>
          </div>
        )
      }
      break
  }

  return (
    <li className={cn('flex gap-3 py-3', current && '-mx-2 rounded-xl px-2')}>
      <span
        className={cn(
          'mt-0.5 size-6 shrink-0 rounded-full border-2',
          current ? 'admin-step-live border-primary/25' : 'border-muted-foreground/40',
        )}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <div className="min-w-0 flex-1">
            <p className={cn('text-[14px] font-semibold', !current && 'text-foreground/85')}>{title}</p>
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{desc}</p>
          </div>
          {/* На ПК кнопки одной ширины: столбец действий ровный от шага к шагу. */}
          {actions && <div className="flex shrink-0 gap-2 max-sm:[&>*]:min-w-0 max-sm:[&>*]:flex-1 sm:flex-wrap sm:[&>*]:w-[200px]">{actions}</div>}
        </div>
        {extra}
      </div>
    </li>
  )
}

/**
 * Вторая фаза: пять шагов пройдены, бот принимает оплату. Здесь — важное, но
 * необязательное: у каждого пункта «Не нужно». Галочки, как и в первой фазе,
 * ставит сервер по настройкам; только бэкапы админ отмечает сам.
 */
function AdminNextSteps({
  view,
  pending,
  onAction,
  flare,
}: {
  view: OnboardingView
  pending: AdminOnboardingAction | null
  onAction: (a: AdminOnboardingAction) => void
  flare: boolean
}) {
  const { t } = useTranslation()
  const [collapsed, setCollapsed] = useState(() => readCollapsed(NEXT_COLLAPSED_KEY))
  const total = view.next.length
  const settled = total - view.nextLeft
  const first = view.next.find((n) => !n.done && !n.skipped) ?? null

  const toggle = () => {
    setCollapsed((prev) => {
      writeCollapsed(NEXT_COLLAPSED_KEY, !prev)
      return !prev
    })
  }

  return (
    <section
      id={FIRST_STEPS_ANCHOR}
      aria-label={t('admin.onboarding.nextSteps.title')}
      className={cn(
        flare && 'admin-flare',
        'scroll-mt-24 rounded-2xl border border-primary/30 bg-card/70',
        collapsed ? 'p-3 sm:p-4' : 'px-4 pb-3 pt-4 sm:px-5',
      )}
    >
      <div className={cn('flex items-start gap-3 sm:items-center sm:gap-4', !collapsed && 'pb-3')}>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white sm:size-11">
          <Check className="size-5" strokeWidth={3} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[16px] font-semibold">{t('admin.onboarding.nextSteps.title')}</h2>
          <p className={cn('text-[13px] text-muted-foreground', collapsed && 'truncate')}>
            {collapsed && first
              ? t('admin.onboarding.next', { step: t(`admin.onboarding.nextSteps.items.${first.id}.title`) })
              : t('admin.onboarding.nextSteps.subtitle', { done: settled, total })}
          </p>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-label={t(collapsed ? 'admin.onboarding.nextSteps.expand' : 'admin.onboarding.nextSteps.collapse')}
          className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ChevronDown className={cn('size-4', !collapsed && 'rotate-180')} />
        </button>
      </div>

      {!collapsed && (
        <>
          <ol className="divide-y divide-border/50 border-y border-border/50">
            {view.next.map((item) => (
              <NextRow
                key={item.id}
                item={item}
                current={first?.id === item.id}
                pending={pending}
                onAction={onAction}
              />
            ))}
          </ol>
          <div className="flex justify-end pt-3 text-[13px]">
            <button
              type="button"
              disabled={pending !== null}
              onClick={() => onAction('hide')}
              className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground disabled:opacity-60"
            >
              {pending === 'hide' && <Loader2 className="size-3.5 animate-spin" />}
              {t('admin.onboarding.nextSteps.hide')}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

function NextRow({
  item,
  current,
  pending,
  onAction,
}: {
  item: AdminOnboardingNextItem
  current: boolean
  pending: AdminOnboardingAction | null
  onAction: (a: AdminOnboardingAction) => void
}) {
  const { t } = useTranslation()
  const k = `admin.onboarding.nextSteps.items.${item.id}`
  const busy = pending !== null

  if (item.done || item.skipped) {
    const unskip = `unskip:${item.id}` as const
    return (
      <li className="flex items-center gap-3 py-3">
        {item.done ? (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
            <Check className="size-3.5" strokeWidth={3} />
          </span>
        ) : (
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <Minus className="size-3.5" strokeWidth={3} />
          </span>
        )}
        <span className="min-w-0 flex-1 text-[14px] font-medium text-muted-foreground">
          {t(item.done ? `${k}.done` : `${k}.title`)}
        </span>
        {item.done ? (
          <span className="shrink-0 text-[12px] font-medium text-emerald-600 dark:text-emerald-400">
            {t('admin.onboarding.done')}
          </span>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => onAction(unskip)}
            className="inline-flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-60"
          >
            {pending === unskip && <Loader2 className="size-3 animate-spin" />}
            {t('admin.onboarding.nextSteps.unskip')}
          </button>
        )}
      </li>
    )
  }

  const main = current ? btnPrimary : btnSecondary
  const skip = `skip:${item.id}` as const
  const primary =
    item.id === 'backup' ? (
      <a href={BACKUP_URL} target="_blank" rel="noreferrer" className={main}>
        {t(`${k}.btn`)}
        <ArrowUpRight className="size-3.5" />
      </a>
    ) : (
      <Link to={NEXT_LINKS[item.id]} className={main}>
        {t('admin.onboarding.nextSteps.setup')}
        <ArrowRight className="size-3.5" />
      </Link>
    )
  const secondary =
    item.id === 'backup' ? (
      <button type="button" className={btnSecondary} disabled={busy} onClick={() => onAction('backup_done')}>
        {pending === 'backup_done' && <Loader2 className="size-3.5 animate-spin" />}
        {t(`${k}.mark`)}
      </button>
    ) : (
      <button type="button" className={btnSecondary} disabled={busy} onClick={() => onAction(skip)}>
        {pending === skip && <Loader2 className="size-3.5 animate-spin" />}
        {t('admin.onboarding.nextSteps.skip')}
      </button>
    )

  return (
    <li className={cn('flex gap-3 py-3', current && '-mx-2 rounded-xl px-2')}>
      <span
        className={cn(
          'mt-0.5 size-6 shrink-0 rounded-full border-2',
          current ? 'admin-step-live border-primary/25' : 'border-muted-foreground/40',
        )}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <div className="min-w-0 flex-1">
            <p className={cn('text-[14px] font-semibold', !current && 'text-foreground/85')}>{t(`${k}.title`)}</p>
            <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">{t(`${k}.desc`)}</p>
          </div>
          <div className="flex shrink-0 gap-2 max-sm:[&>*]:min-w-0 max-sm:[&>*]:flex-1 sm:flex-wrap sm:[&>*]:w-[200px]">
            {primary}
            {secondary}
          </div>
        </div>
      </div>
    </li>
  )
}
