import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, Copy, HandCoins, Loader2, X } from 'lucide-react'

import { api, type AdminPayLinkDTO } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { useErrorHaptic } from '@/lib/haptic'
import { cn } from '@/lib/utils'
import { AdminModal } from '../AdminModal'
import { AdminSelect } from '../AdminSelect'
import { surface } from '../Surface'
import { useAdminTariffList } from '../../hooks/useAdminTariffs'
import { copyToClipboard } from '../../utils/copyToClipboard'
import { formatAdminDateTime } from '../../utils/datetime'
import { formatAdminApiError } from '../../utils/formatAdminApiError'

interface Props {
  open: boolean
  onClose: () => void
  userId: number
  currentTariffId: number | null
  dateLocale: string
}

const STATE_CLASS: Record<AdminPayLinkDTO['state'], string> = {
  active: 'bg-primary/15 text-primary',
  paid: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  expired: 'bg-muted text-muted-foreground',
  revoked: 'bg-muted text-muted-foreground',
}

/**
 * «Ссылка на оплату»: админ задаёт тариф и срок, а оплачивает другой человек
 * без входа в кабинет. Подписка продлевается у этого клиента.
 */
export function AdminUserPayLinkModal({ open, onClose, userId, currentTariffId, dateLocale }: Props) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const { data: tariffs } = useAdminTariffList()

  // Снятый с продажи тариф продлить может только тот, кто уже на нём.
  const options = useMemo(
    () => (tariffs ?? []).filter((x) => (x.is_active || x.id === currentTariffId) && x.prices.some((p) => p.amount_rub > 0)),
    [tariffs, currentTariffId],
  )
  const [pickedTariff, setPickedTariff] = useState<number | null>(null)
  const [pickedMonths, setPickedMonths] = useState<number | null>(null)
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  useErrorHaptic(error)

  useEffect(() => {
    if (!open) return
    setPickedTariff(null)
    setPickedMonths(null)
    setCopiedId(null)
    setError(null)
  }, [open, userId])

  const tariff =
    options.find((x) => x.id === pickedTariff) ?? options.find((x) => x.id === currentTariffId) ?? options[0]
  const periods = (tariff?.prices ?? [])
    .filter((p) => p.amount_rub > 0)
    .map((p) => p.months)
    .sort((a, b) => a - b)
  const months = pickedMonths != null && periods.includes(pickedMonths) ? pickedMonths : periods[0]

  const linksKey = ['admin-user-pay-links', userId]
  const links = useQuery({
    queryKey: linksKey,
    queryFn: () => api.adminUserPayLinks(userId),
    enabled: open,
  })
  // Сумму считает сервер: в ней скидки клиента и доплата за доп. устройства.
  const quote = useQuery({
    queryKey: ['admin-user-pay-link-quote', userId, tariff?.id, months],
    queryFn: () => api.adminUserPayLinkQuote(userId, tariff!.id, months!),
    enabled: open && tariff != null && months != null,
    retry: false,
  })

  async function copy(link: AdminPayLinkDTO) {
    if (await copyToClipboard(link.url)) setCopiedId(link.id)
    else setError(t('admin.users.copyLinkError'))
  }

  const create = useMutation({
    mutationFn: () => api.adminUserPayLinkCreate(userId, tariff!.id, months!),
    onSuccess: async (link) => {
      setError(null)
      await qc.invalidateQueries({ queryKey: linksKey })
      // Буфер после запроса даёт не каждый браузер — кнопка копирования есть в списке.
      if (await copyToClipboard(link.url)) setCopiedId(link.id)
    },
    onError: (e) => setError(formatAdminApiError(e, t)),
  })
  const revoke = useMutation({
    mutationFn: (id: number) => api.adminUserPayLinkRevoke(userId, id),
    onSuccess: () => {
      setError(null)
      return qc.invalidateQueries({ queryKey: linksKey })
    },
    onError: (e) => setError(formatAdminApiError(e, t)),
  })

  const items = links.data?.items ?? []

  return (
    <AdminModal
      open={open}
      onClose={onClose}
      title={t('admin.users.payLink.title')}
      description={t('admin.users.payLink.subtitle')}
      icon={HandCoins}
      iconAccent="emerald"
      size="md"
      footer={
        <button
          type="button"
          onClick={() => create.mutate()}
          disabled={create.isPending || !quote.data}
          className={cn(
            'inline-flex w-full items-center justify-center gap-2 rounded-btn bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground disabled:opacity-50',
            create.isPending && '!opacity-100',
          )}
        >
          {create.isPending && <Loader2 className="size-4 animate-spin" />}
          {t('admin.users.payLink.create')}
        </button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">{t('admin.users.payLink.hint')}</p>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t('admin.users.payLink.tariff')}</p>
          <AdminSelect
            value={tariff?.id ?? null}
            options={options.map((x) => ({ value: x.id, label: x.name?.trim() || x.slug }))}
            onChange={setPickedTariff}
            placeholder={t('admin.users.payLink.tariff')}
            ariaLabel={t('admin.users.payLink.tariff')}
          />
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">{t('admin.users.payLink.period')}</p>
          <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label={t('admin.users.payLink.period')}>
            {periods.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={m === months}
                onClick={() => setPickedMonths(m)}
                className={cn(
                  'rounded-btn px-2 py-2 text-sm font-medium transition-colors',
                  m === months
                    ? 'border border-primary/50 bg-primary/10 text-primary'
                    : surface('raised', 'hover:bg-accent/50'),
                )}
              >
                {t('admin.users.monthsShort', { count: m })}
              </button>
            ))}
          </div>
        </div>

        <div className={cn('flex min-h-[3.25rem] items-center justify-between gap-3 rounded-xl px-3 py-2.5', surface('raised'))}>
          <div className="min-w-0 text-sm">
            <p>{t('admin.users.payLink.amount')}</p>
            {quote.data && quote.data.base_amount_rub > quote.data.amount_rub && (
              <p className="text-xs text-muted-foreground">
                {t('admin.users.payLink.withDiscount', { value: formatNumber(quote.data.base_amount_rub) })}
              </p>
            )}
            {quote.data?.extra_hwid ? (
              <p className="text-xs text-muted-foreground">
                {t('admin.users.payLink.withDevices', { count: quote.data.extra_hwid })}
              </p>
            ) : null}
          </div>
          {quote.data ? (
            <span className="shrink-0 text-lg font-semibold tabular-nums">{formatNumber(quote.data.amount_rub)} ₽</span>
          ) : quote.isError ? (
            <span className="text-right text-xs text-destructive">{formatAdminApiError(quote.error, t)}</span>
          ) : quote.isFetching ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          ) : null}
        </div>

        {error && (
          <p className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        {items.length > 0 && (
          <div className="space-y-2 border-t border-border/70 pt-4">
            <p className="text-xs font-medium text-muted-foreground">{t('admin.users.payLink.recent')}</p>
            {items.map((link) => (
              <div key={link.id} className={cn('rounded-xl p-3', surface('raised'))}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {[link.tariff_name, t('admin.users.monthsShort', { count: link.months })].filter(Boolean).join(' · ')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {link.state === 'paid' && link.payment_id
                        ? t('admin.users.payLink.payment', { id: link.payment_id })
                        : link.state === 'active'
                          ? t('admin.users.payLink.until', { date: formatAdminDateTime(link.expires_at, dateLocale) })
                          : t('admin.users.payLink.created', { date: formatAdminDateTime(link.created_at, dateLocale) })}
                    </p>
                  </div>
                  <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', STATE_CLASS[link.state])}>
                    {t(`admin.users.payLink.state.${link.state}`)}
                  </span>
                </div>
                {link.state === 'active' && (
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void copy(link)}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-btn border border-primary/40 bg-primary/10 px-3 py-2 text-sm font-medium text-primary hover:bg-primary/15"
                    >
                      {copiedId === link.id ? <Check className="size-4" /> : <Copy className="size-4" />}
                      {t(copiedId === link.id ? 'admin.users.copyLinkSuccess' : 'admin.users.payLink.copy')}
                    </button>
                    <button
                      type="button"
                      onClick={() => revoke.mutate(link.id)}
                      disabled={revoke.isPending}
                      className="inline-flex items-center justify-center gap-2 rounded-btn border border-border px-3 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50"
                    >
                      {revoke.isPending && revoke.variables === link.id ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <X className="size-4" />
                      )}
                      {t('admin.users.payLink.revoke')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminModal>
  )
}
