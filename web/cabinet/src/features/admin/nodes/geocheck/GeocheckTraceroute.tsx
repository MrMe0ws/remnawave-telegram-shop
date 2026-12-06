import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Route } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { GeocheckConnectivity, GeocheckHop, GeocheckTarget, GeocheckVerdict } from '@/lib/types/admin'
import { GC_INSET } from './geocheckUi'

/**
 * Вкладка «Traceroute»: сводка связности, список целей слева, маршрут выбранной цели справа.
 * Данные — connectivity из сырого отчёта geocheck. Цвета вердиктов смысловые (зелёный — напрямую,
 * жёлтый — через транзит, оранжевый — в обход, красный — перехват/ошибка), не от темы.
 */

const VERDICT_ORDER = ['direct', 'peered', 'transit', 'detour', 'intercepted', 'failed'] as const

const VERDICT_STYLE: Record<string, { dot: string; chip: string; text: string }> = {
  direct: {
    dot: 'bg-emerald-500',
    chip: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    text: 'text-emerald-600 dark:text-emerald-400',
  },
  peered: {
    dot: 'bg-green-500',
    chip: 'border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-300',
    text: 'text-green-600 dark:text-green-400',
  },
  transit: {
    dot: 'bg-yellow-500',
    chip: 'border-yellow-500/45 bg-yellow-500/10 text-yellow-700 dark:text-yellow-300',
    text: 'text-yellow-600 dark:text-yellow-400',
  },
  detour: {
    dot: 'bg-orange-500',
    chip: 'border-orange-500/45 bg-orange-500/10 text-orange-700 dark:text-orange-300',
    text: 'text-orange-600 dark:text-orange-400',
  },
  intercepted: {
    dot: 'bg-red-500',
    chip: 'border-red-500/45 bg-red-500/10 text-red-700 dark:text-red-300',
    text: 'text-red-600 dark:text-red-400',
  },
  failed: {
    dot: 'bg-red-500',
    chip: 'border-red-500/45 bg-red-500/10 text-red-700 dark:text-red-300',
    text: 'text-red-600 dark:text-red-400',
  },
}
const NEUTRAL_STYLE = { dot: 'bg-muted-foreground', chip: 'border-border bg-muted/50 text-muted-foreground', text: 'text-muted-foreground' }
const verdictStyle = (v: GeocheckVerdict) => VERDICT_STYLE[v] ?? NEUTRAL_STYLE

/** Цвет полосы автономной системы слева от группы хопов: стабилен для одного ASN. */
const AS_BAR = ['bg-violet-500', 'bg-pink-500', 'bg-sky-500', 'bg-teal-500', 'bg-amber-500', 'bg-indigo-500', 'bg-lime-500', 'bg-fuchsia-500']
const asBar = (asn: number) => AS_BAR[Math.abs(asn) % AS_BAR.length]

const CAP = 'text-[10px] font-bold uppercase tracking-[0.1em] text-muted-foreground'

export function fmtMs(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms)) return '—'
  if (ms >= 100) return `${Math.round(ms)} ms`
  return `${ms.toFixed(2)} ms`
}

const fmtLoss = (l: number | undefined) => `${Math.round((l ?? 0) * 100)}%`

function VerdictLabel({ verdict }: { verdict: GeocheckVerdict }) {
  const { t } = useTranslation()
  return <>{t(`admin.nodes.geocheck.verdict.${verdict}`, { defaultValue: verdict })}</>
}

export function GeocheckTraceroute({ connectivity }: { connectivity: GeocheckConnectivity | undefined }) {
  const { t } = useTranslation()
  const targets = useMemo(() => connectivity?.targets ?? [], [connectivity])
  const [sel, setSel] = useState(0)
  const target = targets[Math.min(sel, targets.length - 1)]

  if (!connectivity || targets.length === 0) {
    return (
      <div className="flex min-h-40 items-center justify-center rounded-xl border border-dashed border-border/70 p-6 text-center text-sm text-muted-foreground">
        {t('admin.nodes.geocheck.trace.empty')}
      </div>
    )
  }

  const breakdown = connectivity.breakdown ?? {}
  return (
    <div className="flex min-h-0 flex-col gap-3 lg:h-full">
      {/* Сводка */}
      <div className={cn('flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl px-4 py-3', GC_INSET)}>
        <Route className="size-5 text-primary" aria-hidden />
        <div>
          <div className={CAP}>{t('admin.nodes.geocheck.trace.score')}</div>
          <div className="font-mono text-base font-bold leading-tight">{connectivity.score ?? '—'}</div>
        </div>
        <div>
          <div className={CAP}>{t('admin.nodes.geocheck.trace.floor')}</div>
          <div className="font-mono text-base font-bold leading-tight">{fmtMs(connectivity.latency_floor_ms)}</div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {VERDICT_ORDER.filter((v) => (breakdown[v] ?? 0) > 0).map((v) => (
            <span key={v} className={cn('rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide', verdictStyle(v).chip)}>
              <VerdictLabel verdict={v} /> {breakdown[v]}
            </span>
          ))}
        </div>
      </div>

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(240px,300px)_1fr]">
        {/* Цели */}
        <ul
          role="listbox"
          aria-label={t('admin.nodes.geocheck.trace.targets')}
          className={cn('flex max-h-64 min-h-0 flex-col gap-1 overflow-y-auto rounded-xl p-1.5 lg:max-h-none', GC_INSET)}
        >
          {targets.map((tg, i) => {
            const st = verdictStyle(tg.verdict)
            const active = tg === target
            const transit = tg.verdict === 'transit' && tg.transits?.length ? ` · ${tg.transits.map((x) => x.name).join(', ')}` : ''
            return (
              <li key={tg.id || i}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => setSel(i)}
                  className={cn(
                    'flex w-full items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                    active ? 'border-primary/50 bg-primary/10' : 'border-transparent hover:bg-muted/60',
                  )}
                >
                  <span className={cn('mt-[7px] size-1.5 shrink-0 rounded-full', st.dot)} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-semibold">{tg.name}</span>
                      <span className={cn('shrink-0 font-mono text-[11px]', tg.verdict === 'detour' ? st.text : 'text-muted-foreground')}>
                        {fmtMs(tg.rtt_ms)}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      <VerdictLabel verdict={tg.verdict} />
                      {transit}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>

        {target && <TargetDetail key={target.id} target={target} />}
      </div>
    </div>
  )
}

function TargetDetail({ target }: { target: GeocheckTarget }) {
  const { t } = useTranslation()
  const st = verdictStyle(target.verdict)
  const hops = target.hops ?? []
  const maxAvg = Math.max(1, ...hops.map((h) => h.avg_ms ?? 0))
  const lastTtl = hops.length ? hops[hops.length - 1].ttl : -1
  const excess = target.excess_ms ?? 0

  // Подряд идущие хопы одной автономной системы — одна группа с подписью AS.
  // Хопы без AS (молчащие «* * *», точки обмена, серые адреса) — группа «—»; молчащие отдельно от отвечающих.
  const groupKey = (h: GeocheckHop) => (h.asn !== undefined ? `as${h.asn}` : h.addr ? 'noas' : 'silent')
  const groups: { key: string; asn?: number; asName?: string; hops: GeocheckHop[] }[] = []
  for (const h of hops) {
    const key = groupKey(h)
    const prev = groups[groups.length - 1]
    if (prev && prev.key === key) prev.hops.push(h)
    else groups.push({ key, asn: h.asn, asName: h.as_name, hops: [h] })
  }

  const stats: { label: string; value: string; tone?: string }[] = [
    { label: t('admin.nodes.geocheck.trace.rtt'), value: fmtMs(target.rtt_ms) },
    {
      label: t('admin.nodes.geocheck.trace.excess'),
      value: `+${fmtMs(excess)}`,
      tone: excess >= 50 ? 'text-red-500' : excess >= 5 ? 'text-orange-500' : undefined,
    },
    { label: t('admin.nodes.geocheck.trace.jitter'), value: fmtMs(target.jitter_ms) },
    { label: t('admin.nodes.geocheck.trace.loss'), value: fmtLoss(target.loss), tone: (target.loss ?? 0) > 0 ? 'text-orange-500' : undefined },
    { label: t('admin.nodes.geocheck.trace.score'), value: String(target.score ?? '—') },
    { label: t('admin.nodes.geocheck.trace.hops'), value: String(hops.length) },
  ]

  return (
    <div className={cn('admin-fade min-h-0 overflow-y-auto rounded-xl p-4', GC_INSET)}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-base font-bold">{target.name}</h4>
        <span className={cn('rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide', st.chip)}>
          <VerdictLabel verdict={target.verdict} />
        </span>
        {target.method && (
          <span className="rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
            {target.method}
          </span>
        )}
        {target.anycast && (
          <span className="rounded-md border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">
            anycast
          </span>
        )}
      </div>
      <div className="mt-1 break-words font-mono text-xs text-muted-foreground">
        {target.resolved ?? target.host}
        {target.dest_asn !== undefined && (
          <>
            {' · '}
            <AsLink asn={target.dest_asn} label={`AS${target.dest_asn} ${target.dest_as_name ?? ''}`.trim()} />
          </>
        )}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-x-4 gap-y-2 sm:grid-cols-6">
        {stats.map((s) => (
          <div key={s.label} className="min-w-0">
            <div className={CAP}>{s.label}</div>
            <div className={cn('truncate font-mono text-sm font-bold', s.tone)}>{s.value}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 flex flex-col gap-2">
        {groups.map((g, gi) => (
          <div key={gi} className="flex gap-2.5">
            <span className={cn('w-[3px] shrink-0 rounded-full', g.asn !== undefined ? asBar(g.asn) : 'bg-border')} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="mb-0.5 truncate text-[11px] text-muted-foreground">
                {g.asn !== undefined ? <AsLink asn={g.asn} label={`AS${g.asn} · ${g.asName ?? ''}`} /> : '—'}
              </div>
              {g.hops.map((h) => (
                <HopRow key={h.ttl} hop={h} maxAvg={maxAvg} last={h.ttl === lastTtl} excess={excess} />
              ))}
            </div>
          </div>
        ))}
      </div>

      {target.notes && target.notes.length > 0 && (
        <ul className="mt-4 flex flex-col gap-1 text-xs text-muted-foreground">
          {target.notes.map((n, i) => (
            <li key={i} className="flex gap-1.5">
              <span aria-hidden>—</span>
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function HopRow({ hop, maxAvg, last, excess }: { hop: GeocheckHop; maxAvg: number; last: boolean; excess: number }) {
  const silent = !hop.addr
  const avg = hop.avg_ms ?? 0
  const slow = last && excess >= 5
  return (
    <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto_3rem] items-center gap-x-2 py-1 sm:grid-cols-[1.5rem_minmax(0,1fr)_minmax(80px,180px)_5rem_3rem]">
      <span className="text-right font-mono text-xs text-muted-foreground">{hop.ttl}</span>
      <div className="min-w-0">
        <div className={cn('truncate font-mono text-[13px]', silent ? 'text-muted-foreground' : 'font-semibold')}>{silent ? '* * *' : hop.addr}</div>
        {hop.host && <div className="truncate font-mono text-[11px] text-muted-foreground">{hop.host}</div>}
      </div>
      <div className="hidden h-1.5 overflow-hidden rounded-full bg-border/70 sm:block">
        {!silent && (
          <div
            className={cn('h-full rounded-full', slow ? 'bg-orange-500' : 'bg-primary')}
            style={{ width: `${Math.max(2, Math.min(100, (avg / maxAvg) * 100))}%` }}
          />
        )}
      </div>
      <div className="text-right font-mono text-xs">
        {silent ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          <>
            <div className={cn(slow && 'text-orange-500')}>{fmtMs(avg)}</div>
            {last && excess >= 1 && <div className="text-[10px] text-orange-500">+{excess.toFixed(2)}</div>}
          </>
        )}
      </div>
      <span className={cn('text-right font-mono text-xs', (hop.loss ?? 0) > 0 ? 'text-orange-500' : 'text-muted-foreground')}>{fmtLoss(hop.loss)}</span>
    </div>
  )
}

function AsLink({ asn, label }: { asn: number; label: string }) {
  return (
    <a
      href={`https://ipinfo.io/AS${asn}`}
      target="_blank"
      rel="noopener noreferrer"
      className="underline-offset-2 transition-colors hover:text-foreground hover:underline"
    >
      {label}
    </a>
  )
}
