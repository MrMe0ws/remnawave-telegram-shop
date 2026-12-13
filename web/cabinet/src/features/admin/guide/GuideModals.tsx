import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, CheckCircle2, Code2, FileJson, Share2, Upload, XCircle } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { PlatformIcon } from '@/features/connections/guide/glyphs'
import type { AppConfig } from '@/features/connections/guide/types'

import { AdminModal } from '../components/AdminModal'
import { AdminModalSaveFooter } from '../components/AdminModalSaveFooter'
import { AdminCheckboxField } from '../components/AdminCheckbox'
import { checkImport, platformTitle, type ImportCheck } from './guideModel'

/* ── Загрузка файла ─────────────────────────────────────── */

export function GuideImportModal({ open, onClose, onApply }: { open: boolean; onClose: () => void; onApply: (cfg: AppConfig) => void }) {
  const { t } = useTranslation()
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [file, setFile] = useState<{ name: string; size: number } | null>(null)
  const [parsed, setParsed] = useState<{ cfg: AppConfig; check: ImportCheck } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) {
      setFile(null)
      setParsed(null)
      setError(null)
      setOver(false)
    }
  }, [open])

  const read = (f: File) => {
    setFile({ name: f.name, size: f.size })
    setParsed(null)
    setError(null)
    if (f.size > 1 << 20) {
      setError(t('admin.guide.importTooBig'))
      return
    }
    const r = new FileReader()
    r.onload = () => {
      try {
        const raw = JSON.parse(String(r.result)) as unknown
        const check = checkImport(raw)
        if (!check) {
          setError(t('admin.guide.importNotConfig'))
          return
        }
        setParsed({ cfg: raw as AppConfig, check })
      } catch (e) {
        setError(t('admin.guide.importNotJson', { msg: e instanceof Error ? e.message : '' }))
      }
    }
    r.readAsText(f)
  }

  const c = parsed?.check
  return (
    <AdminModal
      open={open}
      onClose={onClose}
      title={t('admin.guide.importTitle')}
      icon={Upload}
      iconAccent="cyan"
      footer={
        <AdminModalSaveFooter
          onCancel={onClose}
          onSave={() => parsed && onApply(parsed.cfg)}
          saveDisabled={!parsed?.check.ok}
        />
      }
    >
      <p className="text-sm leading-relaxed text-muted-foreground">{t('admin.guide.importText')}</p>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          const f = e.dataTransfer.files[0]
          if (f) read(f)
        }}
        className={cn(
          'mt-3 flex w-full flex-col items-center rounded-2xl border-[1.5px] border-dashed px-4 py-6 text-center transition-colors',
          over ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/60 hover:bg-primary/5',
        )}
      >
        <FileJson className="mb-2 size-7 text-primary" />
        <span className="text-sm font-semibold">{t('admin.guide.importDrop')}</span>
        <span className="text-[12.5px] text-muted-foreground">{t('admin.guide.importPick')}</span>
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) read(f)
          e.target.value = ''
        }}
      />
      {file ? (
        <div className="admin-fade mt-3 space-y-2">
          <div className="text-xs text-muted-foreground">
            {file.name} · {Math.max(1, Math.round(file.size / 1024))} {t('admin.guide.kb')}
          </div>
          {error ? <CheckRow tone="bad" title={error} /> : null}
          {c ? (
            <>
              <CheckRow tone="ok" title={t('admin.guide.importFormat')} sub={t('admin.guide.importCounts', { os: c.platforms, apps: c.apps })} />
              {c.broken.length ? (
                <CheckRow tone="bad" title={t('admin.guide.importBroken', { count: c.broken.length })} sub={c.broken.slice(0, 4).join(', ')} />
              ) : null}
              {c.unknown.length ? <CheckRow tone="warn" title={t('admin.guide.importUnknown')} sub={c.unknown.join(', ')} /> : null}
              {c.noEn ? <CheckRow tone="warn" title={t('admin.guide.importNoEn', { count: c.noEn })} sub={t('admin.guide.importNoEnSub')} /> : null}
            </>
          ) : null}
        </div>
      ) : null}
    </AdminModal>
  )
}

function CheckRow({ tone, title, sub }: { tone: 'ok' | 'warn' | 'bad'; title: string; sub?: string }) {
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'warn' ? AlertTriangle : XCircle
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-border bg-background/50 px-3 py-2.5">
      <Icon
        className={cn(
          'mt-0.5 size-4 shrink-0',
          tone === 'ok' ? 'text-emerald-500' : tone === 'warn' ? 'text-amber-500' : 'text-destructive',
        )}
      />
      <div className="min-w-0 text-[13px]">
        <div>{title}</div>
        {sub ? <div className="break-words text-xs text-muted-foreground">{sub}</div> : null}
      </div>
    </div>
  )
}

/* ── На другие ОС ───────────────────────────────────────── */

export function GuideCopyModal({
  open,
  onClose,
  appName,
  platforms,
  hasOn,
  onApply,
}: {
  open: boolean
  onClose: () => void
  appName: string
  platforms: string[]
  /** На какой ОС приложение с тем же id уже есть — оно заменится. */
  hasOn: (os: string) => boolean
  onApply: (targets: string[]) => void
}) {
  const { t } = useTranslation()
  const [picked, setPicked] = useState<string[]>([])
  useEffect(() => {
    if (open) setPicked([])
  }, [open])

  return (
    <AdminModal
      open={open}
      onClose={onClose}
      title={t('admin.guide.copyTitle', { name: appName })}
      icon={Share2}
      iconAccent="cyan"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button disabled={!picked.length} onClick={() => onApply(picked)}>
            {picked.length ? t('admin.guide.copyGo', { count: picked.length }) : t('admin.guide.copyGoEmpty')}
          </Button>
        </div>
      }
    >
      <p className="text-sm text-muted-foreground">{t('admin.guide.copyText')}</p>
      <div className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {platforms.map((os) => {
          const on = picked.includes(os)
          return (
            <AdminCheckboxField
              key={os}
              checked={on}
              onChange={(v) => setPicked((p) => (v ? [...p, os] : p.filter((x) => x !== os)))}
              className={cn('items-center rounded-xl border px-3 py-2.5', on ? 'border-primary/50 bg-primary/5' : 'border-border')}
              label={
                <span className="flex items-center gap-2">
                  <PlatformIcon platform={os} size={14} />
                  {platformTitle(os)}
                  {hasOn(os) ? <span className="ms-auto text-[11px] text-muted-foreground">{t('admin.guide.copyReplace')}</span> : null}
                </span>
              }
            />
          )
        })}
      </div>
    </AdminModal>
  )
}

/* ── Весь файл как JSON ─────────────────────────────────── */

export function GuideJsonModal({
  open,
  onClose,
  value,
  onApply,
}: {
  open: boolean
  onClose: () => void
  value: AppConfig
  onApply: (cfg: AppConfig) => void
}) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (open) {
      setText(JSON.stringify(value, null, 2))
      setError(null)
    }
    // value берём только при открытии: пока окно открыто, черновик не меняется
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const apply = () => {
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (e) {
      setError(t('admin.guide.importNotJson', { msg: e instanceof Error ? e.message : '' }))
      return
    }
    const check = checkImport(raw)
    if (!check) {
      setError(t('admin.guide.importNotConfig'))
      return
    }
    if (!check.ok) {
      setError(`${t('admin.guide.importBroken', { count: check.broken.length })}: ${check.broken.slice(0, 4).join(', ')}`)
      return
    }
    onApply(raw as AppConfig)
  }

  return (
    <AdminModal
      open={open}
      onClose={onClose}
      title={t('admin.guide.jsonTitle')}
      icon={Code2}
      iconAccent="cyan"
      size="lg"
      dismissGuarded
      footer={<AdminModalSaveFooter onCancel={onClose} onSave={apply} leading={<span className="text-xs text-muted-foreground">{t('admin.guide.jsonHint')}</span>} />}
    >
      <textarea
        value={text}
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value)
          setError(null)
        }}
        className="h-[52vh] w-full resize-none rounded-xl border border-input bg-background p-3 font-mono text-xs leading-relaxed text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-input"
      />
      {error ? <div className="admin-fade mt-2 text-[12.5px] text-destructive">{error}</div> : null}
    </AdminModal>
  )
}
