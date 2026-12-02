import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Layers, Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { AdminStatsTimeSeriesDTO } from '@/lib/types/admin'
import type { AdminStatsResponse } from '../../hooks/useAdminStats'
import { useAdminTariffList } from '../../hooks/useAdminTariffs'
import { useAdminUserTariffCounts } from '../../hooks/useAdminUsers'
import { buildTariffBuckets, TARIFF_BUCKET_NONE } from '../../utils/tariffBuckets'

import { statsNumberLocale } from '../utils/statsFormat'
import { accentTint, STATS_ACCENT } from '../utils/statsPalette'
import { tariffPeriodSales, type StatsPeriod } from '../utils/statsPeriod'
import { StatsDot, StatsPanel, StatsPanelHead } from './StatsPanel'

type Mode = 'active' | 'all'

interface StatsTariffUsersProps {
  data: AdminStatsResponse
  timeseries?: AdminStatsTimeSeriesDTO | null
  period: StatsPeriod
  className?: string
}

/**
 * Кто на каком тарифе сейчас. Графы те же, что в столбце «Тариф» у «Пользователей»
 * (триал, тарифы, без тарифа), и клик по строке открывает список с этим фильтром.
 *
 * Внутри полоски три доли: действующие, те, у кого подписка истекает в ближайшие
 * 7 дней (как фильтр «Истекающие»), и — в режиме «Все» — у кого она уже кончилась.
 */
export function StatsTariffUsers({ data, timeseries, period, className }: StatsTariffUsersProps) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const numberLocale = statsNumberLocale(i18n.language)
  const [mode, setMode] = useState<Mode>('active')

  const { data: tariffs } = useAdminTariffList()
  const hasTariffs = (tariffs?.length ?? 0) > 0
  const all = useAdminUserTariffCounts('all', hasTariffs)
  const active = useAdminUserTariffCounts('active', hasTariffs)
  const expiring = useAdminUserTariffCounts('expiring', hasTariffs)

  const buckets = useMemo(
    () =>
      buildTariffBuckets(tariffs, {
        trial: t('admin.users.statusTrial'),
        none: t('admin.users.tariffNone'),
      }),
    [tariffs, t],
  )

  // Покупки тарифа за выбранный период; свой диапазон считается по ряду по дням.
  const salesById = useMemo(() => {
    const out = new Map<number, number>()
    if (period === 'custom') {
      for (const ts of timeseries?.tariff_series ?? []) {
        out.set(ts.tariff_id, ts.points.reduce((sum, p) => sum + p.sales, 0))
      }
    } else {
      for (const row of data.tariff_breakdown ?? []) out.set(row.tariff_id, tariffPeriodSales(row, period))
    }
    return out
  }, [data.tariff_breakdown, period, timeseries])

  if (!hasTariffs) return null

  const loading = all.isLoading || active.isLoading || expiring.isLoading
  const counts = (mode === 'active' ? active.data?.counts : all.data?.counts) ?? {}
  const total = (mode === 'active' ? active.data?.total : all.data?.total) ?? 0

  const rows = buckets
    .map((b) => {
      const people = counts[b.key] ?? 0
      const act = active.data?.counts[b.key] ?? 0
      const exp = Math.min(expiring.data?.counts[b.key] ?? 0, act)
      return { ...b, people, fresh: act - exp, expiring: exp, ended: Math.max(people - act, 0) }
    })
    // Пустые «Триал» и «Без тарифа» только шумят; пустой тариф — тоже ответ, его оставляем.
    .filter((r) => r.people > 0 || r.tariffId != null)

  const max = Math.max(...rows.map((r) => r.people), 1)
  const pct = (v: number, of: number) => `${(v * 100) / Math.max(of, 1)}%`

  const openUsers = (key: string) => {
    const q = new URLSearchParams({ tariff: key })
    if (mode === 'active') q.set('scope', 'active')
    navigate(`/admin/users?${q.toString()}`)
  }

  return (
    <StatsPanel className={className}>
      <StatsPanelHead
        icon={Layers}
        color={STATS_ACCENT.cyan}
        title={t('admin.stats.tariffUsers.title')}
        subtitle={t(mode === 'active' ? 'admin.stats.tariffUsers.subtitleActive' : 'admin.stats.tariffUsers.subtitleAll', {
          value: total.toLocaleString(numberLocale),
        })}
        actions={
          <div
            role="radiogroup"
            aria-label={t('admin.stats.tariffUsers.title')}
            className="inline-flex gap-0.5 rounded-lg border border-border/70 bg-muted/40 p-0.5"
          >
            {(['active', 'all'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-xs font-medium transition-colors',
                  mode === m
                    ? 'bg-card text-foreground shadow-sm ring-1 ring-primary/30'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(m === 'active' ? 'admin.stats.tariffUsers.modeActive' : 'admin.stats.tariffUsers.modeAll')}
              </button>
            ))}
          </div>
        }
      />

      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {/* Доли одной полосой — как у «Состава базы» */}
          <div className="mb-4 flex h-3 gap-0.5 overflow-hidden rounded-md bg-muted/40">
            {rows
              .filter((r) => r.people > 0)
              .map((r) => (
                <div
                  key={r.key}
                  title={`${r.label}: ${r.people.toLocaleString(numberLocale)}`}
                  style={{ width: pct(r.people, total), backgroundColor: r.color }}
                />
              ))}
          </div>

          <div className="hidden grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)_4.5rem_3rem_6.5rem_1rem] items-center gap-x-4 px-2 pb-1.5 text-xs text-muted-foreground sm:grid">
            <span>{t('admin.stats.tariffUsers.colTariff')}</span>
            <span />
            <span className="text-right">{t('admin.stats.tariffUsers.colPeople')}</span>
            <span className="text-right">{t('admin.stats.tariffUsers.colShare')}</span>
            <span className="text-right" title={t('admin.stats.tariffUsers.boughtHint')}>
              {t('admin.stats.tariffUsers.colBought')}
            </span>
            <span />
          </div>

          <div className="flex flex-col gap-0.5">
            {rows.map((r) => {
              const sales = r.tariffId != null ? (salesById.get(r.tariffId) ?? 0) : null
              const special = r.key === TARIFF_BUCKET_NONE
              return (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => openUsers(r.key)}
                  className="group grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-x-3 gap-y-1.5 rounded-lg px-2 py-2 text-left text-[13px] transition-colors hover:bg-accent/40 sm:grid-cols-[minmax(8rem,12rem)_minmax(0,1fr)_4.5rem_3rem_6.5rem_1rem] sm:gap-x-4"
                >
                  <span className={cn('flex min-w-0 items-center gap-2.5 font-medium', special && 'text-muted-foreground')}>
                    <StatsDot color={r.color} />
                    <span className="truncate">{r.label}</span>
                  </span>

                  {/* На телефоне полоска уходит второй строкой во всю ширину */}
                  <span className="order-last col-span-4 flex h-2 overflow-hidden rounded-full bg-muted/50 sm:order-none sm:col-span-1">
                    <span className="flex h-full" style={{ width: pct(r.people, max) }}>
                      <span style={{ width: pct(r.fresh, r.people), backgroundColor: r.color }} />
                      <span style={{ width: pct(r.expiring, r.people), backgroundColor: accentTint(r.color, 0.5) }} />
                      <span style={{ width: pct(r.ended, r.people), backgroundColor: accentTint(r.color, 0.2) }} />
                    </span>
                  </span>

                  <span className="text-right font-semibold tabular-nums">{r.people.toLocaleString(numberLocale)}</span>
                  <span className="w-10 text-right tabular-nums text-muted-foreground sm:w-auto">
                    {total > 0 ? Math.round((r.people * 100) / total) : 0}%
                  </span>
                  <span
                    className={cn(
                      'w-12 text-right text-xs font-medium tabular-nums sm:w-auto',
                      sales ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground',
                    )}
                    title={sales != null ? t('admin.stats.tariffUsers.boughtHint') : undefined}
                  >
                    {sales == null ? '' : sales > 0 ? `+${sales.toLocaleString(numberLocale)}` : '0'}
                  </span>
                  <ChevronRight
                    className="hidden size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 sm:block"
                    aria-hidden
                  />
                </button>
              )
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border/60 px-2 pt-3 text-xs text-muted-foreground">
            <LegendSwatch color={STATS_ACCENT.cyan} label={t('admin.stats.tariffUsers.legendActive')} />
            <LegendSwatch color={accentTint(STATS_ACCENT.cyan, 0.5)} label={t('admin.stats.tariffUsers.legendExpiring')} />
            {mode === 'all' && (
              <LegendSwatch color={accentTint(STATS_ACCENT.cyan, 0.2)} label={t('admin.stats.tariffUsers.legendEnded')} />
            )}
            <span className="sm:ml-auto">{t('admin.stats.tariffUsers.openHint')}</span>
          </div>
        </>
      )}
    </StatsPanel>
  )
}

function LegendSwatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="size-2.5 rounded-sm" style={{ backgroundColor: color }} aria-hidden />
      {label}
    </span>
  )
}

