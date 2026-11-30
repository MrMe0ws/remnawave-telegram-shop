import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Lock, LockOpen, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react'

import { api } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { AdminNodeCertDTO, AdminNodeCertSummaryDTO, AdminNodeCertsDTO } from '@/lib/types/admin'
import { AdminSectionCard } from '../components/AdminSectionCard'
import { AdminToggleSwitch } from '../components/AdminToggleSwitch'
import { useAdminToast } from '../hooks/useAdminToast'
import { useMinBusy } from '../hooks/useMinBusy'
import { useHoverTip } from './HoverTip'

type Tone = 'ok' | 'warn' | 'bad' | 'none'

const TONE: Record<Tone, string> = {
  ok: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  warn: 'border-amber-500/45 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  bad: 'border-red-500/45 bg-red-500/10 text-red-600 dark:text-red-400',
  none: 'border-border bg-muted/40 text-muted-foreground',
}

/** Цвет по остатку: больше 30 дней — зелёный, 8–30 — жёлтый, 7 и меньше или истёк — красный. */
function toneOfDays(days: number | null | undefined): Tone {
  if (days == null) return 'none'
  if (days <= 7) return 'bad'
  if (days <= 30) return 'warn'
  return 'ok'
}

export const NODES_CERTS_KEY = ['admin-nodes-certs'] as const

/** Отслеживаемые домены всех нод — для замка в списке. Запрос один на страницу. */
export function useNodesCerts() {
  const q = useQuery({
    queryKey: NODES_CERTS_KEY,
    queryFn: () => api.adminNodesCerts(),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    retry: 0,
  })
  return q.data?.nodes ?? {}
}

/**
 * Замок у ноды в списке: показывает сертификат, который истекает раньше всех, —
 * длина плашки от числа доменов не зависит. Все домены — в подсказке.
 * Нет отслеживаемых доменов — замка нет.
 */
export function NodeCertChip({ certs }: { certs?: AdminNodeCertSummaryDTO[] }) {
  const { t } = useTranslation()
  const list = certs ?? []
  const worst = list
    .filter((c) => c.days_left != null)
    .sort((a, b) => (a.days_left ?? 0) - (b.days_left ?? 0))[0]
  const failed = list.some((c) => c.error && c.error !== 'mismatch')
  const label = list
    .map((c) => {
      const v =
        c.days_left == null
          ? c.error
            ? t('admin.nodes.certs.chipFailed')
            : t('admin.nodes.certs.notChecked')
          : c.days_left < 0
            ? t('admin.nodes.certs.expired')
            : t('admin.nodes.certs.days', { count: c.days_left })
      return `${c.domain} — ${v}`
    })
    .join('   ·   ')
  const { handlers, tip } = useHoverTip(label)
  if (list.length === 0) return null
  const tone: Tone = worst ? toneOfDays(worst.days_left) : 'none'
  const expired = worst != null && (worst.days_left ?? 0) < 0
  const Icon = expired ? LockOpen : Lock
  const text = worst
    ? expired
      ? t('admin.nodes.certs.expired')
      : t('admin.nodes.certs.days', { count: worst.days_left ?? 0 })
    : failed
      ? '?'
      : t('admin.nodes.certs.notChecked')
  return (
    <span
      {...handlers}
      aria-label={label}
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-[7px] border px-1.5 font-mono text-[11px] font-extrabold',
        TONE[tone],
      )}
    >
      <Icon className="size-3" aria-hidden />
      {text}
      {tip}
    </span>
  )
}

function formatDate(iso: string, lang: string) {
  return new Date(iso).toLocaleDateString(lang === 'en' ? 'en-GB' : 'ru-RU')
}

function formatDateTime(iso: string, lang: string) {
  return new Date(iso)
    .toLocaleString(lang === 'en' ? 'en-GB' : 'ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    .replace(',', '')
}

const ERRORS = ['timeout', 'refused', 'dns', 'tls', 'mismatch'] as const

/** Раздел «Сертификаты» в окне ноды. */
export function NodeCertsSection({ uuid, className }: { uuid: string; className?: string }) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const { showError, showSuccess } = useAdminToast()
  const key = ['admin-node-certs', uuid] as const
  const q = useQuery({ queryKey: key, queryFn: () => api.adminNodeCerts(uuid), retry: 0 })

  const [adding, setAdding] = useState(false)
  const [domain, setDomain] = useState('')
  const [port, setPort] = useState('443')
  const [domainError, setDomainError] = useState('')
  const [pendingKey, setPendingKey] = useState<string | null>(null)

  const apply = (data: AdminNodeCertsDTO) => {
    qc.setQueryData(key, data)
    void qc.invalidateQueries({ queryKey: NODES_CERTS_KEY })
  }
  const done = () => setPendingKey(null)

  const check = useMutation({ mutationFn: () => api.adminNodeCertsCheck(uuid), onSuccess: apply, onError: showError })
  const add = useMutation({
    mutationFn: (b: { domain: string; port: number }) => api.adminNodeCertAdd(uuid, b),
    onSuccess: (d) => {
      apply(d)
      setDomain('')
      setPort('443')
      setAdding(false)
      showSuccess(t('admin.nodes.certs.added'))
    },
    onError: (e) => {
      const status = (e as { status?: number })?.status
      if (status === 400) setDomainError(t('admin.nodes.certs.invalidDomain'))
      else showError(e)
    },
  })
  const watch = useMutation({
    mutationFn: (b: { domain: string; port: number; watch: boolean }) => api.adminNodeCertWatch(uuid, b),
    onSuccess: apply,
    onError: showError,
    onSettled: done,
  })
  const remove = useMutation({
    mutationFn: (c: AdminNodeCertDTO) => api.adminNodeCertRemove(uuid, c.domain, c.port),
    onSuccess: apply,
    onError: showError,
    onSettled: done,
  })
  const unhide = useMutation({ mutationFn: () => api.adminNodeCertsUnhide(uuid), onSuccess: apply, onError: showError })
  const checking = useMinBusy(check.isPending)

  const submit = () => {
    const d = domain.trim()
    if (!d || !d.includes('.')) {
      setDomainError(t('admin.nodes.certs.invalidDomain'))
      return
    }
    add.mutate({ domain: d, port: Number(port) || 443 })
  }

  const items = q.data?.items ?? []
  const lastChecked = items
    .map((c) => c.checked_at)
    .filter((v): v is string => !!v)
    .sort()
    .pop()
  const btn =
    'inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-semibold transition-colors hover:bg-muted/50 disabled:opacity-60'

  return (
    <AdminSectionCard
      className={className}
      level="raised"
      title={t('admin.nodes.certs.title')}
      icon={ShieldCheck}
      iconAccent="emerald"
      headerRightInline
      headerRight={
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => check.mutate()}
            disabled={checking || !items.some((c) => c.watch)}
            aria-label={t('admin.nodes.certs.check')}
            className={btn}
          >
            <RefreshCw className={cn('size-3.5', checking && 'animate-spin')} aria-hidden />
            <span className="max-sm:hidden">{t('admin.nodes.certs.check')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAdding((v) => !v)
              setDomainError('')
            }}
            className={btn}
          >
            <Plus className="size-3.5" aria-hidden />
            {t('admin.nodes.certs.add')}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        {adding && (
          <div className="flex flex-col gap-1 rounded-[10px] border border-primary/40 bg-primary/5 p-2.5">
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={domain}
                onChange={(e) => {
                  setDomain(e.target.value)
                  setDomainError('')
                }}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                placeholder={t('admin.nodes.certs.domainPlaceholder')}
                aria-invalid={!!domainError}
                className={cn(
                  'h-9 min-w-0 flex-1 rounded-lg border bg-background px-2.5 font-mono text-[13px] outline-none dark:bg-input',
                  domainError ? 'border-red-500/70' : 'border-border',
                )}
              />
              <input
                value={port}
                onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                inputMode="numeric"
                aria-label={t('admin.nodes.certs.portAria')}
                className="h-9 w-16 rounded-lg border border-border bg-background px-2 text-center font-mono text-[13px] outline-none dark:bg-input"
              />
              <button
                type="button"
                onClick={submit}
                disabled={add.isPending}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-bold text-primary-foreground disabled:opacity-70"
              >
                {add.isPending && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                {t('admin.nodes.certs.addSubmit')}
              </button>
            </div>
            {domainError && <p className="px-0.5 text-xs text-red-500">{domainError}</p>}
          </div>
        )}

        {q.isLoading && <div className="h-14 animate-pulse rounded-[10px] bg-muted/40" />}
        {q.isError && <p className="text-sm text-muted-foreground">{t('admin.nodes.certs.loadFailed')}</p>}
        {q.isSuccess && items.length === 0 && !adding && (
          <p className="text-sm text-muted-foreground">{t('admin.nodes.certs.empty')}</p>
        )}

        {items.map((c) => {
          const k = `${c.domain}:${c.port}`
          const busy = pendingKey === k
          const tone = c.error && c.days_left == null ? 'none' : toneOfDays(c.days_left)
          const errText = c.error
            ? (ERRORS as readonly string[]).includes(c.error)
              ? t(`admin.nodes.certs.error.${c.error}`)
              : t('admin.nodes.certs.error.other')
            : ''
          const meta = [
            t(`admin.nodes.certs.source.${c.source}`) + (c.source_name ? ` «${c.source_name}»` : ''),
            c.issuer,
            c.via === 'dns' ? t('admin.nodes.certs.viaDns') : '',
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <div
              key={k}
              className={cn(
                'flex items-center gap-3 rounded-[10px] border border-border/70 bg-background/70 p-2.5 dark:bg-muted/30',
                !c.watch && 'opacity-60',
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-[13px] font-bold" title={c.domain}>
                  {c.domain}
                  {c.port !== 443 && <span className="font-normal text-muted-foreground">:{c.port}</span>}
                </div>
                <div className="truncate text-[11px] text-muted-foreground" title={meta}>
                  {meta}
                </div>
              </div>
              {c.watch && (
                <span
                  className={cn(
                    'shrink-0 rounded-lg border px-2 py-1 text-right font-mono text-[11px] font-extrabold leading-tight',
                    TONE[tone],
                  )}
                >
                  {busy || (checking && c.days_left == null)
                    ? t('admin.nodes.certs.checking')
                    : c.days_left == null
                      ? errText || t('admin.nodes.certs.notChecked')
                      : c.days_left < 0
                        ? t('admin.nodes.certs.expired')
                        : t('admin.nodes.certs.days', { count: c.days_left })}
                  {c.expires_at && !busy && (
                    <span className="block text-[10px] font-medium opacity-80">
                      {c.error ? errText : t('admin.nodes.certs.until', { date: formatDate(c.expires_at, i18n.language) })}
                    </span>
                  )}
                </span>
              )}
              <AdminToggleSwitch
                checked={c.watch}
                busy={busy && watch.isPending}
                disabled={busy}
                onChange={(v) => {
                  setPendingKey(k)
                  watch.mutate({ domain: c.domain, port: c.port, watch: v })
                }}
                aria-label={t('admin.nodes.certs.watchAria', { domain: c.domain })}
              />
              <button
                type="button"
                aria-label={t('admin.nodes.certs.removeAria', { domain: c.domain })}
                title={c.source === 'manual' ? t('admin.nodes.certs.removeManual') : t('admin.nodes.certs.removeFound')}
                disabled={busy}
                onClick={() => {
                  setPendingKey(k)
                  remove.mutate(c)
                }}
                className="-ml-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-red-500/10 hover:text-red-500 disabled:opacity-60"
              >
                {busy && remove.isPending ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Trash2 className="size-4" aria-hidden />
                )}
              </button>
            </div>
          )
        })}

        {(q.data?.hidden ?? 0) > 0 && (
          <button
            type="button"
            onClick={() => unhide.mutate()}
            disabled={unhide.isPending}
            className="inline-flex items-center gap-1.5 self-start px-0.5 text-[11px] font-semibold text-primary hover:underline"
          >
            {unhide.isPending && <Loader2 className="size-3 animate-spin" aria-hidden />}
            {t('admin.nodes.certs.hidden', { count: q.data?.hidden ?? 0 })}
          </button>
        )}
        <p className="px-0.5 text-[11px] text-muted-foreground">
          {lastChecked && <>{t('admin.nodes.certs.checkedAt', { date: formatDateTime(lastChecked, i18n.language) })} · </>}
          {t('admin.nodes.certs.footer')}
        </p>
      </div>
    </AdminSectionCard>
  )
}
