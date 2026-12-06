import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  Braces,
  Copy,
  Download,
  Eye,
  Github,
  Globe,
  Maximize2,
  Minimize2,
  Network,
  Play,
  RefreshCw,
  Route,
  TriangleAlert,
  Waypoints,
  X,
} from 'lucide-react'

import { Spinner } from '@/components/ui/spinner'
import { api, ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { AdminNodeGeocheckResultDTO, AdminNodeGeocheckStartBody } from '@/lib/types/admin'
import { AdminSelect } from '../../components/AdminSelect'
import { AdminTabIndicator } from '../../components/AdminTabIndicator'
import { useAdminToast } from '../../hooks/useAdminToast'
import { adminSectionIconAccentClassNames } from '../../utils/adminSectionIconAccents'
import { useTopLayerEscape } from '../NodeSidePanel'
import { PANEL_INPUT } from '../panelUi'
import { GeocheckGlobe } from './GeocheckGlobe'
import { GC_INSET } from './geocheckUi'
import { GeocheckIcon } from './GeocheckIcon'
import { decodeSvg, GeocheckReportImage, svgSize, svgToPng } from './GeocheckReportImage'
import { GeocheckTraceroute } from './GeocheckTraceroute'
import { JsonTree } from './JsonTree'

/**
 * Окно GeoCheck поверх окна ноды: выбор маршрута → «Выполняем GeoCheck» → отчёт (Отчёт / Traceroute / JSON).
 * На ПК — по центру, ширина по шагу (отчёт — сколько нужно картинке); на телефоне — на весь экран.
 * Проверку запускает панель, нода отвечает до минуты: кабинет опрашивает результат каждые 2 с.
 */

type Mode = 'default' | 'ip' | 'interface'
type ReportTab = 'report' | 'trace' | 'json'
type Stage =
  | { kind: 'form' }
  | { kind: 'running' }
  | { kind: 'error'; message: string }
  | { kind: 'report'; result: AdminNodeGeocheckResultDTO }

const POLL_MS = 2000
/** Нода отвечает «до минуты»; ждём с запасом на очередь панели. */
const POLL_TIMEOUT_MS = 150_000
const ANIM_MS = 220

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const IPV6 = /^[0-9a-f:]+(%\w+)?$/i
const validIp = (s: string) => IPV4.test(s) || (s.includes(':') && IPV6.test(s))

export function GeocheckModal({
  open,
  onClose,
  nodeUuid,
  nodeName,
  interfaces,
}: {
  open: boolean
  onClose: () => void
  nodeUuid: string
  nodeName: string
  /** Сетевые интерфейсы ноды из «О системе»; пусто — поле интерфейса вводится вручную. */
  interfaces: string[]
}) {
  const { t } = useTranslation()
  const { showError, showSuccess } = useAdminToast()

  const [mode, setMode] = useState<Mode>('default')
  const [ip, setIp] = useState('')
  const [iface, setIface] = useState('')
  const [stage, setStage] = useState<Stage>({ kind: 'form' })
  const [tab, setTab] = useState<ReportTab>('report')
  const [full, setFull] = useState(false)
  const [starting, setStarting] = useState(false)
  // Номер запуска: ответы старого опроса после закрытия или перезапуска отбрасываются.
  const runRef = useRef(0)
  const lastBody = useRef<AdminNodeGeocheckStartBody>({})

  // Каждое открытие — с чистого листа.
  useEffect(() => {
    if (!open) {
      runRef.current++
      return
    }
    setMode('default')
    setIp('')
    setIface(interfaces[0] ?? '')
    setStage({ kind: 'form' })
    setTab('report')
    setFull(false)
    setStarting(false)
    // interfaces не в зависимостях: список может обновиться вместе с нодой, но выбор при этом не сбрасываем.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, nodeUuid])

  const errorText = useCallback(
    (err: unknown) => {
      if (err instanceof ApiError) {
        if (err.status === 404) return t('admin.nodes.geocheck.errors.unavailable')
        if (err.status === 400) return t('admin.nodes.geocheck.errors.rejected')
      }
      return t('admin.nodes.geocheck.errors.generic')
    },
    [t],
  )

  const run = useCallback(
    async (body: AdminNodeGeocheckStartBody) => {
      const my = ++runRef.current
      lastBody.current = body
      setStarting(true)
      let jobId: string
      try {
        jobId = (await api.adminNodeGeocheckStart(nodeUuid, body)).job_id
      } catch (err) {
        if (my !== runRef.current) return
        setStarting(false)
        setStage({ kind: 'error', message: errorText(err) })
        return
      }
      if (my !== runRef.current) return
      setStarting(false)
      setStage({ kind: 'running' })
      const deadline = Date.now() + POLL_TIMEOUT_MS
      let netFails = 0
      while (my === runRef.current) {
        await new Promise((r) => window.setTimeout(r, POLL_MS))
        if (my !== runRef.current) return
        try {
          const res = await api.adminNodeGeocheckResult(nodeUuid, jobId)
          if (my !== runRef.current) return
          netFails = 0
          if (res.state === 'done') {
            setTab('report')
            setStage({ kind: 'report', result: res })
            return
          }
          if (res.state === 'failed') {
            setStage({ kind: 'error', message: res.message || t('admin.nodes.geocheck.errors.failed') })
            return
          }
        } catch (err) {
          if (my !== runRef.current) return
          // Один-два сбоя сети не повод бросать проверку: нода всё равно её доделает.
          if (++netFails >= 3 || (err instanceof ApiError && err.status === 404)) {
            setStage({ kind: 'error', message: errorText(err) })
            return
          }
        }
        if (Date.now() > deadline) {
          setStage({ kind: 'error', message: t('admin.nodes.geocheck.errors.timeout') })
          return
        }
      }
    },
    [nodeUuid, errorText, t],
  )

  const ipTrim = ip.trim()
  const ifaceTrim = iface.trim()
  const formInvalid = (mode === 'ip' && !validIp(ipTrim)) || (mode === 'interface' && !/^[A-Za-z0-9_.:@-]{1,32}$/.test(ifaceTrim))
  const start = () => {
    if (formInvalid || starting) return
    void run(mode === 'ip' ? { ip: ipTrim } : mode === 'interface' ? { interface: ifaceTrim } : {})
  }
  const rerun = () => void run(lastBody.current)

  // ---- Отчёт: картинка, копирование, скачивание ----
  const result = stage.kind === 'report' ? stage.result : null
  const image = useMemo(() => {
    if (!result?.image_svg) return null
    const text = decodeSvg(result.image_svg)
    const size = svgSize(text) ?? { w: 960, h: 1200 }
    return { dataUrl: `data:image/svg+xml;base64,${result.image_svg}`, size }
  }, [result])

  const fileBase = `geocheck-${nodeName.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) || 'node'}`
  const [copying, setCopying] = useState(false)
  const copyImage = async () => {
    if (!image || copying) return
    setCopying(true)
    try {
      // Safari требует отдать ClipboardItem сразу, с обещанием внутри, а не после await.
      const png = svgToPng(image.dataUrl, image.size)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      showSuccess(t('admin.nodes.geocheck.copied'))
    } catch {
      showError(t('admin.nodes.geocheck.copyFailed'))
    } finally {
      setCopying(false)
    }
  }
  const [saving, setSaving] = useState(false)
  const downloadImage = async () => {
    if (!image || saving) return
    setSaving(true)
    try {
      const png = await svgToPng(image.dataUrl, image.size)
      const url = URL.createObjectURL(png)
      const a = document.createElement('a')
      a.href = url
      a.download = `${fileBase}.png`
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch {
      showError(t('admin.nodes.geocheck.downloadFailed'))
    } finally {
      setSaving(false)
    }
  }

  // ---- Оболочка ----
  const [mounted, setMounted] = useState(open)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (open) {
      setMounted(true)
      let inner = 0
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setVisible(true))
      })
      return () => {
        cancelAnimationFrame(outer)
        cancelAnimationFrame(inner)
      }
    }
    setVisible(false)
    const id = window.setTimeout(() => setMounted(false), ANIM_MS + 30)
    return () => window.clearTimeout(id)
  }, [open])
  useTopLayerEscape(open, onClose)

  if (!mounted) return null

  const isReport = stage.kind === 'report'
  const width = full
    ? 'sm:max-w-none sm:h-full'
    : isReport
      ? 'sm:max-w-[1040px] sm:h-[min(880px,100%)]'
      : stage.kind === 'form'
        ? 'sm:max-w-[540px]'
        : 'sm:max-w-[580px]'
  const accent = adminSectionIconAccentClassNames('emerald')

  const reportTabs: { id: ReportTab; icon: typeof Eye; label: string }[] = [
    { id: 'report', icon: Eye, label: t('admin.nodes.geocheck.tabs.report') },
    { id: 'trace', icon: Waypoints, label: t('admin.nodes.geocheck.tabs.trace') },
    { id: 'json', icon: Braces, label: t('admin.nodes.geocheck.tabs.json') },
  ]

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-[220] flex items-stretch justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-4',
        'transition-opacity duration-[220ms] ease-out motion-reduce:transition-none',
        visible ? 'opacity-100' : 'opacity-0',
        !open && 'pointer-events-none',
      )}
      onClick={open ? onClose : undefined}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('admin.nodes.geocheck.title')}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'cabinet-elevated-card admin-modal-panel flex w-full flex-col overflow-hidden',
          // Телефон: на весь экран, под полосой Telegram в полноэкранном мини-аппе.
          'mt-[var(--cabinet-tg-safe-top)] rounded-none sm:mt-0 sm:max-h-full sm:rounded-xl',
          width,
          'transition-[opacity,transform,max-width] duration-[220ms] ease-out motion-reduce:transition-none',
          visible ? 'translate-y-0 opacity-100 sm:scale-100' : 'translate-y-4 opacity-0 sm:translate-y-0 sm:scale-[0.97]',
        )}
      >
        {/* Шапка */}
        <header className="flex shrink-0 items-center gap-3 border-b border-border/70 px-4 py-3 sm:px-5 sm:py-4">
          <div className={cn('flex size-9 shrink-0 items-center justify-center rounded-lg', accent.boxClassName)}>
            <GeocheckIcon className={cn('size-[18px]', accent.iconClassName)} aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-lg font-semibold leading-tight">{t('admin.nodes.geocheck.title')}</h3>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{nodeName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <X className="size-5" aria-hidden />
          </button>
        </header>

        {stage.kind === 'form' && (
          <FormStage
            mode={mode}
            setMode={setMode}
            ip={ip}
            setIp={setIp}
            iface={iface}
            setIface={setIface}
            interfaces={interfaces}
            invalid={formInvalid}
            starting={starting}
            onCancel={onClose}
            onStart={start}
          />
        )}

        {stage.kind === 'running' && (
          <div key="running" className="admin-fade flex flex-1 flex-col items-center justify-center px-6 pb-12 pt-10 text-center sm:pb-10">
            <GeocheckGlobe className="size-24" />
            <h4 className="mt-6 text-base font-bold">{t('admin.nodes.geocheck.running.title')}</h4>
            <p className="mt-3 max-w-sm text-sm text-muted-foreground">{t('admin.nodes.geocheck.running.text')}</p>
          </div>
        )}

        {stage.kind === 'error' && (
          <div key="error" className="admin-fade flex flex-1 flex-col">
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
              <div className="flex size-14 items-center justify-center rounded-2xl border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400">
                <TriangleAlert className="size-6" aria-hidden />
              </div>
              <h4 className="mt-5 text-base font-bold">{t('admin.nodes.geocheck.errors.title')}</h4>
              <p className="mt-2 max-w-sm whitespace-pre-line break-words text-sm text-muted-foreground">{stage.message}</p>
            </div>
            <StageFooter>
              <FooterButton variant="ghost" onClick={() => setStage({ kind: 'form' })}>
                <ArrowLeft className="size-4" aria-hidden />
                {t('admin.nodes.geocheck.back')}
              </FooterButton>
              <FooterButton variant="primary" onClick={rerun} busy={starting}>
                <RefreshCw className="size-4" aria-hidden />
                {t('admin.nodes.geocheck.retry')}
              </FooterButton>
            </StageFooter>
          </div>
        )}

        {stage.kind === 'report' && (
          <div key="report" className="admin-fade flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-2 px-3 pt-3 sm:px-5 sm:pt-4">
              <div role="tablist" className={cn('relative flex min-w-0 gap-0.5 rounded-[10px] p-1', GC_INSET)}>
                <AdminTabIndicator className="rounded-[7px] border border-primary/40 bg-primary/15" />
                {reportTabs.map((rt) => (
                  <button
                    key={rt.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === rt.id}
                    onClick={() => setTab(rt.id)}
                    className={cn(
                      'relative flex items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 py-1.5 text-sm font-medium transition-colors sm:px-3',
                      tab === rt.id ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <rt.icon className="size-4 max-sm:hidden" aria-hidden />
                    {rt.label}
                  </button>
                ))}
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
                <ToolButton
                  className="max-sm:hidden"
                  label={full ? t('admin.nodes.geocheck.exitFullscreen') : t('admin.nodes.geocheck.fullscreen')}
                  onClick={() => setFull((f) => !f)}
                >
                  {full ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
                </ToolButton>
                {tab === 'report' && image && (
                  <>
                    <ToolButton label={t('admin.nodes.geocheck.copy')} onClick={() => void copyImage()} busy={copying}>
                      <Copy className="size-4" aria-hidden />
                    </ToolButton>
                    <ToolButton label={t('admin.nodes.geocheck.download')} onClick={() => void downloadImage()} busy={saving}>
                      <Download className="size-4" aria-hidden />
                    </ToolButton>
                  </>
                )}
                <ToolButton label={t('admin.nodes.geocheck.rerun')} onClick={rerun} busy={starting} accent>
                  <RefreshCw className="size-4" aria-hidden />
                </ToolButton>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col px-3 pb-[max(0.75rem,var(--cabinet-sheet-safe-bottom))] pt-3 sm:px-5 sm:pb-4">
              {tab === 'report' &&
                (image ? (
                  <GeocheckReportImage dataUrl={image.dataUrl} size={image.size} className="min-h-[50vh] flex-1 sm:min-h-0" />
                ) : (
                  <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-border/70 p-6 text-sm text-muted-foreground">
                    {t('admin.nodes.geocheck.noImage')}
                  </div>
                ))}
              {tab === 'trace' && (
                <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">
                  <GeocheckTraceroute connectivity={result?.report?.connectivity} />
                </div>
              )}
              {tab === 'json' && (
                <div className={cn('min-h-0 flex-1 overflow-auto rounded-xl p-3', GC_INSET)}>
                  {result?.report ? <JsonTree value={result.report} /> : <span className="text-sm text-muted-foreground">—</span>}
                </div>
              )}
              {tab === 'report' && (
                <a
                  href="https://github.com/remnawave/geocheck"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 self-end text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Github className="size-3.5" aria-hidden />
                  {t('admin.nodes.geocheck.poweredBy')}
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

function FormStage({
  mode,
  setMode,
  ip,
  setIp,
  iface,
  setIface,
  interfaces,
  invalid,
  starting,
  onCancel,
  onStart,
}: {
  mode: Mode
  setMode: (m: Mode) => void
  ip: string
  setIp: (v: string) => void
  iface: string
  setIface: (v: string) => void
  interfaces: string[]
  invalid: boolean
  starting: boolean
  onCancel: () => void
  onStart: () => void
}) {
  const { t } = useTranslation()
  const modes: Mode[] = ['default', 'ip', 'interface']
  const ipBad = mode === 'ip' && ip.trim() !== '' && invalid

  return (
    <form
      key="form"
      className="admin-fade flex flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault()
        onStart()
      }}
    >
      <div className="flex-1 px-4 py-4 sm:px-5">
        <div role="tablist" className={cn('relative grid grid-cols-3 gap-1 rounded-[10px] p-1', GC_INSET)}>
          <AdminTabIndicator className="rounded-[7px] border border-primary/40 bg-primary/15" />
          {modes.map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                'relative truncate rounded-[7px] px-1 py-2 text-[13px] font-medium transition-colors sm:px-2 sm:text-sm',
                mode === m ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(`admin.nodes.geocheck.mode.${m}`)}
            </button>
          ))}
        </div>

        <div key={mode} className="admin-fade mt-4">
          <div className="text-sm font-semibold">{t(`admin.nodes.geocheck.mode.${mode}Title`)}</div>
          <p className="mt-1 text-xs text-muted-foreground">{t(`admin.nodes.geocheck.mode.${mode}Hint`)}</p>
          <div className="mt-3">
            {mode === 'default' && (
              <FieldWithIcon icon={<Route className="size-4" aria-hidden />}>
                <input readOnly tabIndex={-1} value={t('admin.nodes.geocheck.mode.auto')} className={cn(PANEL_INPUT, 'pl-9 text-muted-foreground')} />
              </FieldWithIcon>
            )}
            {mode === 'ip' && (
              <>
                <FieldWithIcon icon={<Globe className="size-4" aria-hidden />}>
                  <input
                    autoFocus
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    value={ip}
                    onChange={(e) => setIp(e.target.value)}
                    placeholder={t('admin.nodes.geocheck.mode.ipPlaceholder')}
                    aria-invalid={ipBad}
                    className={cn(PANEL_INPUT, 'pl-9 font-mono', ipBad && 'border-red-500/70 focus:border-red-500 focus:ring-red-500/20')}
                  />
                </FieldWithIcon>
                {ipBad && <p className="mt-1.5 text-xs text-red-600 dark:text-red-400">{t('admin.nodes.geocheck.mode.ipInvalid')}</p>}
              </>
            )}
            {mode === 'interface' &&
              (interfaces.length > 0 ? (
                <AdminSelect
                  value={iface || null}
                  options={interfaces.map((n) => ({ value: n, label: n, icon: <Network className="size-4 text-muted-foreground" aria-hidden /> }))}
                  onChange={(v) => setIface(v ?? '')}
                  placeholder={t('admin.nodes.geocheck.mode.interfacePlaceholder')}
                  ariaLabel={t('admin.nodes.geocheck.mode.interface')}
                />
              ) : (
                <FieldWithIcon icon={<Network className="size-4" aria-hidden />}>
                  <input
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    value={iface}
                    onChange={(e) => setIface(e.target.value)}
                    placeholder="eth0"
                    className={cn(PANEL_INPUT, 'pl-9 font-mono')}
                  />
                </FieldWithIcon>
              ))}
          </div>
        </div>
      </div>
      <StageFooter>
        <FooterButton variant="ghost" onClick={onCancel}>
          {t('admin.cancel')}
        </FooterButton>
        <FooterButton variant="primary" type="submit" disabled={invalid} busy={starting}>
          <Play className="size-4" aria-hidden />
          {t('admin.nodes.geocheck.start')}
        </FooterButton>
      </StageFooter>
    </form>
  )
}

function FieldWithIcon({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">{icon}</span>
      {children}
    </div>
  )
}

function StageFooter({ children }: { children: ReactNode }) {
  return (
    <div className="flex shrink-0 items-center justify-end gap-2 px-4 pb-[max(1rem,var(--cabinet-sheet-safe-bottom))] pt-2 max-sm:border-t max-sm:border-border/70 max-sm:pt-3 sm:px-5 sm:pb-5">
      {children}
    </div>
  )
}

function FooterButton({
  variant,
  children,
  onClick,
  type = 'button',
  disabled,
  busy,
}: {
  variant: 'ghost' | 'primary'
  children: ReactNode
  onClick?: () => void
  type?: 'button' | 'submit'
  disabled?: boolean
  busy?: boolean
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || busy}
      className={cn(
        'relative inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[11px] px-5 text-sm font-bold transition-colors disabled:cursor-not-allowed',
        variant === 'primary' && 'max-sm:flex-1',
        variant === 'primary'
          ? 'border border-primary/45 bg-primary/15 text-primary hover:bg-primary/25 disabled:opacity-50'
          : 'text-primary hover:bg-primary/10 disabled:opacity-50',
        busy && '!opacity-100',
      )}
    >
      <span className={cn('inline-flex items-center gap-2', busy && 'invisible')}>{children}</span>
      {busy && <Spinner className="absolute size-4" />}
    </button>
  )
}

function ToolButton({
  label,
  onClick,
  children,
  busy,
  accent,
  className,
}: {
  label: string
  onClick: () => void
  children: ReactNode
  busy?: boolean
  accent?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={busy}
      className={cn(
        'flex size-9 items-center justify-center rounded-[9px] border transition-colors disabled:opacity-60',
        accent
          ? 'border-primary/45 bg-primary/15 text-primary hover:bg-primary/25'
          : 'border-border text-foreground/80 hover:bg-secondary hover:text-foreground',
        className,
      )}
    >
      {busy ? <Spinner className="size-4" /> : children}
    </button>
  )
}
