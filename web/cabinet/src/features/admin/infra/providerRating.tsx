import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown, ArrowDownUp, ArrowUp, CaseSensitive, Check, ChevronDown, Clock, LayoutList, Minus, X } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { AdminInfraProviderMetaDTO } from '@/lib/types/admin'
import { PromoPopover, PromoPopoverItem } from '../promos/PromoBits'
import { formatMoney, type InfraNode } from './infraModel'
import { DueBadge, NodeFlag } from './infraBits'

/**
 * Оценка провайдера (плохой / нормальный / хороший, можно не ставить), сортировка
 * и фильтр списка провайдеров, подсказка по флагу ноды.
 */

export type ProviderRating = AdminInfraProviderMetaDTO['rating']
export type ProviderMeta = AdminInfraProviderMetaDTO

export type ProviderSort = 'due' | 'goodFirst' | 'badFirst' | 'name' | 'panel'
export type ProviderFilter = 'all' | 'good' | 'normal' | 'bad' | 'none'

const SORTS: ProviderSort[] = ['due', 'goodFirst', 'badFirst', 'name', 'panel']
const FILTERS: ProviderFilter[] = ['all', 'good', 'normal', 'bad', 'none']
const STORE_KEY = 'admin.infra.providerSort'

/** Вес для сортировки: хороший > нормальный > без оценки > плохой. */
export function ratingWeight(r: ProviderRating | undefined): number {
  if (r === 3) return 3
  if (r === 2) return 2
  if (r === 1) return 0
  return 1
}

export function matchesFilter(r: ProviderRating | undefined, f: ProviderFilter): boolean {
  switch (f) {
    case 'good':
      return r === 3
    case 'normal':
      return r === 2
    case 'bad':
      return r === 1
    case 'none':
      return r == null
    default:
      return true
  }
}

/** Рамка и подсветка карточки: только у хорошего и плохого, остальные — как были. */
export function ratingCardClass(r: ProviderRating | undefined): string {
  if (r === 3) return 'border-emerald-500/55 bg-[radial-gradient(260px_100px_at_0_0,rgb(16_185_129/0.10),transparent_70%)] hover:border-emerald-500/80'
  if (r === 1) return 'border-red-500/55 bg-[radial-gradient(260px_100px_at_0_0,rgb(239_68_68/0.10),transparent_70%)] hover:border-red-500/80'
  return ''
}

/** Полоска слева у строки провайдера на телефоне. */
export function ratingStripeClass(r: ProviderRating | undefined): string {
  if (r === 3) return 'border-emerald-500/50 before:bg-emerald-500'
  if (r === 1) return 'border-red-500/50 before:bg-red-500'
  return 'before:bg-transparent'
}

const ICONS = { 3: Check, 2: Minus, 1: X } as const
const TONE = {
  3: 'bg-emerald-500/15 text-emerald-600 ring-emerald-500/35 dark:text-emerald-400',
  2: 'bg-secondary text-muted-foreground ring-border',
  1: 'bg-red-500/15 text-red-600 ring-red-500/35 dark:text-red-400',
} as const

/** Кружок с галочкой / минусом / крестиком. */
export function RatingIcon({ rating, size = 'sm', className }: { rating: 1 | 2 | 3; size?: 'sm' | 'md'; className?: string }) {
  const Icon = ICONS[rating]
  return (
    <span className={cn('inline-flex shrink-0 items-center justify-center rounded-full ring-1 ring-inset', size === 'sm' ? 'size-[18px]' : 'size-5', TONE[rating], className)}>
      <Icon className={size === 'sm' ? 'size-[11px]' : 'size-3'} strokeWidth={3.2} aria-hidden />
    </span>
  )
}

/** Значок у названия провайдера: только галочка у хорошего и крестик у плохого. */
export function RatingBadge({ rating }: { rating: ProviderRating | undefined }) {
  const { t } = useTranslation()
  if (rating !== 3 && rating !== 1) return null
  const label = t(rating === 3 ? 'admin.infra.providerMeta.ratedGood' : 'admin.infra.providerMeta.ratedBad')
  return (
    <span title={label} aria-label={label} role="img" className="inline-flex">
      <RatingIcon rating={rating} />
    </span>
  )
}

/** Сортировка и фильтр, запомненные в браузере. */
export function useProviderSort() {
  const [state, setState] = useState<{ sort: ProviderSort; filter: ProviderFilter }>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as { sort?: string; filter?: string }
      return {
        sort: SORTS.includes(raw.sort as ProviderSort) ? (raw.sort as ProviderSort) : 'due',
        filter: FILTERS.includes(raw.filter as ProviderFilter) ? (raw.filter as ProviderFilter) : 'all',
      }
    } catch {
      return { sort: 'due', filter: 'all' }
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state))
    } catch {
      /* приватный режим — просто не запоминаем */
    }
  }, [state])
  const setSort = useCallback((sort: ProviderSort) => setState((s) => ({ ...s, sort })), [])
  const setFilter = useCallback((filter: ProviderFilter) => setState((s) => ({ ...s, filter })), [])
  return { ...state, setSort, setFilter }
}

const SORT_ICON: Record<ProviderSort, ReactNode> = {
  due: <Clock className="size-4" />,
  goodFirst: <ArrowDown className="size-4" />,
  badFirst: <ArrowUp className="size-4" />,
  name: <CaseSensitive className="size-4" />,
  panel: <LayoutList className="size-4" />,
}

/** Кнопка «Сортировка: …» справа от вкладок (на телефоне — своей строкой). */
export function ProviderSortMenu({
  sort,
  filter,
  onSort,
  onFilter,
  mobile,
}: {
  sort: ProviderSort
  filter: ProviderFilter
  onSort: (s: ProviderSort) => void
  onFilter: (f: ProviderFilter) => void
  mobile: boolean
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const filtered = filter !== 'all'
  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          'inline-flex h-10 items-center gap-2 rounded-xl border border-border/60 bg-card/60 px-3 text-[13px] transition-colors hover:bg-secondary/60',
          mobile && 'w-full',
          open && 'border-primary/50',
        )}
      >
        <ArrowDownUp className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="text-muted-foreground">{t('admin.infra.providerSort.label')}:</span>
        <b className="truncate font-semibold">{t(`admin.infra.providerSort.${sort}`)}</b>
        {filtered && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary">
            {filter !== 'none' && <RatingIcon rating={filter === 'good' ? 3 : filter === 'bad' ? 1 : 2} className="size-3.5 [&_svg]:size-2.5" />}
            {t(`admin.infra.providerSort.${filter}`)}
          </span>
        )}
        <ChevronDown className={cn('ml-auto size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      <PromoPopover anchorRef={ref} open={open} onClose={() => setOpen(false)} align="right" width={mobile ? Math.min(340, window.innerWidth - 16) : 268} label={t('admin.infra.providerSort.label')}>
        <div className="px-2.5 pb-1 pt-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{t('admin.infra.providerSort.order')}</div>
        {SORTS.map((s) => (
          <PromoPopoverItem
            key={s}
            icon={SORT_ICON[s]}
            selected={s === sort}
            trailing={s === sort ? <Check className="size-4 text-primary" /> : undefined}
            onClick={() => (onSort(s), setOpen(false))}
          >
            <span className={cn(s === sort && 'font-semibold text-primary')}>{t(`admin.infra.providerSort.${s}`)}</span>
          </PromoPopoverItem>
        ))}
        <div className="my-1.5 border-t border-border/60" />
        <div className="px-2.5 pb-1.5 pt-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{t('admin.infra.providerSort.show')}</div>
        <div className="flex flex-wrap gap-1.5 px-1.5 pb-1.5">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onFilter(f)}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-[9px] border px-2.5 text-[12.5px] transition-colors',
                f === filter ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-border/70 text-muted-foreground hover:text-foreground',
              )}
            >
              {(f === 'good' || f === 'normal' || f === 'bad') && <RatingIcon rating={f === 'good' ? 3 : f === 'bad' ? 1 : 2} />}
              {t(`admin.infra.providerSort.${f}`)}
            </button>
          ))}
        </div>
      </PromoPopover>
    </>
  )
}

function countryName(code: string, lang: string): string | null {
  if (!code) return null
  try {
    return new Intl.DisplayNames([lang], { type: 'region' }).of(code.toUpperCase()) ?? null
  } catch {
    return null
  }
}

/**
 * Флаг ноды в карточке провайдера: на ПК подсказка по наведению, на телефоне — по нажатию.
 * Нажатие на ПК «закрепляет» подсказку, чтобы дотянуться до кнопки оплаты.
 */
export function NodeFlagTip({ node, providerName, onPay }: { node: InfraNode; providerName: string; onPay: (n: InfraNode) => void }) {
  const { t, i18n } = useTranslation()
  const ref = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const pinned = useRef(false)
  const closeTimer = useRef<number | undefined>(undefined)
  const hover = typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches

  const cancelClose = () => window.clearTimeout(closeTimer.current)
  const scheduleClose = () => {
    if (pinned.current) return
    cancelClose()
    closeTimer.current = window.setTimeout(() => setOpen(false), 140)
  }
  const close = useCallback(() => {
    pinned.current = false
    setOpen(false)
  }, [])
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  const country = countryName(node.countryCode, i18n.language)
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={node.name}
        aria-expanded={open}
        data-node-flag
        onMouseEnter={hover ? () => (cancelClose(), setOpen(true)) : undefined}
        onMouseLeave={hover ? scheduleClose : undefined}
        onClick={() => {
          if (hover) {
            pinned.current = true
            setOpen(true)
          } else setOpen((v) => !v)
        }}
        className={cn('rounded-[4px] outline outline-2 outline-offset-1 outline-transparent transition-[outline-color,transform] hover:-translate-y-px hover:outline-primary/70', open && 'outline-primary/80')}
      >
        <NodeFlag code={node.countryCode} className="h-[14px] w-[21px]" />
      </button>
      <PromoPopover anchorRef={ref} open={open} onClose={close} width={244} label={node.name}>
        <div onMouseEnter={hover ? cancelClose : undefined} onMouseLeave={hover ? scheduleClose : undefined} className="px-1.5 pb-0.5 pt-1">
          <div className="flex min-w-0 items-center gap-2">
            <NodeFlag code={node.countryCode} className="h-[14px] w-[21px]" />
            <b className="truncate text-[13.5px]">{node.name}</b>
          </div>
          <div className="mb-2 ml-[29px] truncate text-[11.5px] text-muted-foreground">
            {country ?? t('admin.infra.flagTip.noCountry')} · {providerName}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border/60 py-1.5 text-[12.5px]">
            <span className="text-muted-foreground">{t('admin.infra.flagTip.price')}</span>
            <b className="tabular-nums">
              {node.price == null ? t('admin.infra.flagTip.noPrice') : `${formatMoney(node.price)} / ${t('admin.infra.periodShort', { count: node.periodMonths })}`}
            </b>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border/60 py-1.5 text-[12.5px]">
            <span className="text-muted-foreground">{t('admin.infra.flagTip.due')}</span>
            <DueBadge date={node.nextBillingAt} />
          </div>
          <button
            type="button"
            onClick={() => (close(), onPay(node))}
            className="mt-1 h-8 w-full rounded-[9px] bg-secondary text-[12.5px] font-semibold transition-colors hover:bg-secondary/70"
          >
            {t('admin.infra.flagTip.pay')}
          </button>
        </div>
      </PromoPopover>
    </>
  )
}
