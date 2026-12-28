import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ArrowLeft, Check, Code2, Copy, Download, MoreHorizontal, RotateCcw, Smartphone, Upload } from 'lucide-react'

import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/components/ui/toast'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { PlatformIcon } from '@/features/connections/guide/glyphs'
import type { AdminGuideDTO } from '@/lib/types/admin'
import type { AppConfig, AppGuide } from '@/features/connections/guide/types'
import { isOff, visibleApp } from '@/features/connections/guide/visibility'

import { AdminLayout } from '../layout/AdminLayout'
import { AdminPageHeader } from '../components/AdminPageHeader'
import { AdminTabIndicator } from '../components/AdminTabIndicator'
import { AdminModal } from '../components/AdminModal'
import { AdminConfirmModal } from '../components/AdminConfirmModal'
import { AdminCheckboxField } from '../components/AdminCheckbox'
import { PromoPopover, PromoPopoverItem } from '../promos/PromoBits'
import { useAdminToast } from '../hooks/useAdminToast'
import { GuideAppList, type AddSource } from '../guide/GuideAppList'
import { GuideAppEditor } from '../guide/GuideAppEditor'
import { GuidePreview, type PreviewStep } from '../guide/GuidePreview'
import { GuideCopyModal, GuideImportModal, GuideJsonModal } from '../guide/GuideModals'
import {
  allOff,
  copyApp,
  draftIssues,
  draftSignature,
  emptyApp,
  fromDraft,
  newKey,
  OPTIONAL_STEPS,
  platformTitle,
  slugify,
  toDraft,
  uniqueId,
  visibleCount,
  withOff,
  type DraftApp,
  type EditLang,
  type GuideDraft,
  type StepKey,
} from '../guide/guideModel'

const guideKey = ['admin', 'guide'] as const

function downloadJson(cfg: AppConfig) {
  const blob = new Blob([JSON.stringify(cfg, null, 2) + '\n'], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'app-config.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const previewStepOf = (k: StepKey): PreviewStep => (k === 'installationStep' ? 0 : k === 'connectAndUseStep' ? 2 : 1)

export default function AdminGuidePage() {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const toast = useToast()
  const { showError, showSuccess } = useAdminToast()
  // Три колонки (список, поля, телефон) — только на широком экране; ниже телефон открывается окном.
  const wide = useMediaQuery('(min-width: 1440px)')
  const mobile = !useMediaQuery('(min-width: 1024px)')

  const query = useQuery({ queryKey: guideKey, queryFn: () => api.adminGuide() })

  const [draft, setDraft] = useState<GuideDraft | null>(null)
  const [savedSig, setSavedSig] = useState('')
  const [os, setOs] = useState('ios')
  const [sel, setSel] = useState<string | null>(null)
  const [mobileView, setMobileView] = useState<'list' | 'edit'>('list')
  const [lang, setLang] = useState<EditLang>(i18n.language?.startsWith('en') ? 'en' : 'ru')
  const [openStep, setOpenStep] = useState<StepKey | null>('installationStep')
  const [pvStep, setPvStep] = useState<PreviewStep>(0)
  const [pvHelp, setPvHelp] = useState(false)
  // Новым приложениям id подставляется из названия, пока его не тронули руками.
  const [autoId, setAutoId] = useState<Set<string>>(new Set())
  const [showErrors, setShowErrors] = useState(false)

  const [modal, setModal] = useState<null | 'import' | 'copy' | 'json' | 'reset' | 'preview'>(null)
  const [resetBackup, setResetBackup] = useState(true)
  const moreRef = useRef<HTMLButtonElement>(null)
  const [moreOpen, setMoreOpen] = useState(false)

  const load = useCallback((dto: AdminGuideDTO, keepPlace = false) => {
    const d = toDraft(dto.config as unknown as AppConfig)
    setDraft(d)
    setSavedSig(draftSignature(d))
    setAutoId(new Set())
    setShowErrors(false)
    if (!keepPlace) {
      const firstOs = d.order.find((k) => d.platforms[k]?.length) || d.order[0] || 'ios'
      setOs(firstOs)
      setSel(d.platforms[firstOs]?.[0]?.key ?? null)
    }
  }, [])

  // Первая загрузка: дальше черновик живёт сам и с сервера не перезаписывается.
  const loaded = useRef(false)
  useEffect(() => {
    if (query.data && !loaded.current) {
      loaded.current = true
      load(query.data)
    }
  }, [query.data, load])

  const dirty = draft ? draftSignature(draft) !== savedSig : false
  const issues = useMemo(() => (draft ? draftIssues(draft) : []), [draft])

  // Не дать закрыть вкладку с несохранённым гайдом.
  useEffect(() => {
    if (!dirty) return
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [dirty])

  const apps: DraftApp[] = draft?.platforms[os] || []
  const cur = apps.find((a) => a.key === sel) || apps[0]
  const curIdx = cur ? apps.indexOf(cur) : -1

  const errorsFor = useMemo(() => {
    const m = new Map<string, string>()
    if (!cur) return m
    for (const is of issues) {
      if (is.key !== cur.key) continue
      // Пустые поля подсвечиваем после попытки сохранить, неправильные — сразу.
      if (!showErrors && (is.code === 'name' || is.code === 'id')) continue
      m.set(is.field, t(`admin.guide.err.${is.code}`))
    }
    return m
  }, [issues, cur, showErrors, t])
  const errorKeys = useMemo(() => new Set(issues.filter((i) => i.os === os).map((i) => i.key)), [issues, os])

  const update = (fn: (d: GuideDraft) => GuideDraft) => setDraft((d) => (d ? fn(d) : d))
  const setApps = (target: string, next: DraftApp[]) =>
    update((d) => ({ ...d, platforms: { ...d.platforms, [target]: next } }))
  const setApp = (key: string, app: AppGuide) => setApps(os, apps.map((a) => (a.key === key ? { ...a, app } : a)))

  const selectApp = (key: string) => {
    setSel(key)
    setOpenStep('installationStep')
    setPvStep(0)
    setPvHelp(false)
    if (mobile) {
      setMobileView('edit')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }
  const pickOs = (k: string) => {
    if (k === os) return
    setOs(k)
    setSel(draft?.platforms[k]?.[0]?.key ?? null)
    setOpenStep('installationStep')
    setPvStep(0)
    setPvHelp(false)
    setMobileView('list')
  }

  const addApp = (app: AppGuide, auto: boolean) => {
    const key = newKey()
    app.id = uniqueId(app.id, apps.map((a) => a.app.id))
    setApps(os, [...apps, { key, app }])
    if (auto) setAutoId((s) => new Set(s).add(key))
    selectApp(key)
  }
  const fromOther: AddSource[] = useMemo(() => {
    if (!draft) return []
    const here = new Set(apps.map((a) => a.app.id))
    const seen = new Set<string>()
    const out: AddSource[] = []
    for (const k of draft.order) {
      if (k === os) continue
      for (const { app } of draft.platforms[k] || []) {
        if (here.has(app.id) || seen.has(app.id)) continue
        seen.add(app.id)
        out.push({ os: k, osTitle: platformTitle(k), app })
      }
    }
    return out
  }, [draft, apps, os])

  const removeApp = () => {
    if (!cur) return
    const removed = cur
    const at = curIdx
    const target = os
    const next = apps.filter((a) => a.key !== removed.key)
    setApps(target, next)
    setSel(next[Math.min(at, next.length - 1)]?.key ?? null)
    if (mobile) setMobileView('list')
    toast.success(t('admin.guide.removed', { name: removed.app.name || t('admin.guide.untitled'), os: platformTitle(target) }), {
      action: {
        label: t('admin.guide.undo'),
        onClick: () => {
          update((d) => {
            const list = [...(d.platforms[target] || [])]
            list.splice(at, 0, removed)
            return { ...d, platforms: { ...d.platforms, [target]: list } }
          })
          setOs(target)
          setSel(removed.key)
        },
      },
    })
  }

  const duplicateApp = () => {
    if (!cur) return
    const copy = copyApp(cur.app)
    copy.name = `${copy.name} (${t('admin.guide.copySuffix')})`.slice(0, 64)
    copy.id = uniqueId(`${cur.app.id}-copy`, apps.map((a) => a.app.id))
    const key = newKey()
    const list = [...apps]
    list.splice(curIdx + 1, 0, { key, app: copy })
    setApps(os, list)
    setSel(key)
    showSuccess(t('admin.guide.duplicated', { name: cur.app.name }))
  }

  const toggleStep = (k: StepKey) => {
    if (!cur || !OPTIONAL_STEPS.includes(k)) return
    const st = cur.app[k]
    const turnOff = Boolean(st) && !isOff(st)
    if (!turnOff) focusStep(k)
    else if (openStep === k) setOpenStep(null)
    setApp(cur.key, { ...cur.app, [k]: withOff(st || {}, turnOff) })
  }
  const focusStep = (k: StepKey | null) => {
    setOpenStep(k)
    if (!k) return
    setPvStep(previewStepOf(k))
    setPvHelp(k === 'additionalAfterAddSubscriptionStep')
  }

  const save = useMutation({
    meta: { haptics: true },
    mutationFn: () => api.adminGuideSave(fromDraft(draft as GuideDraft)),
    onSuccess: (dto) => {
      qc.setQueryData(guideKey, dto)
      qc.invalidateQueries({ queryKey: ['app-config'] })
      setSavedSig(draftSignature(draft as GuideDraft))
      setAutoId(new Set())
      setShowErrors(false)
      showSuccess(t('admin.guide.saved'))
    },
    onError: showError,
  })
  const reset = useMutation({
    meta: { haptics: true },
    mutationFn: () => api.adminGuideReset(),
    onSuccess: (dto) => {
      qc.setQueryData(guideKey, dto)
      qc.invalidateQueries({ queryKey: ['app-config'] })
      load(dto)
      setModal(null)
      showSuccess(t('admin.guide.resetDone'))
    },
    onError: showError,
  })

  const trySave = () => {
    if (issues.length) {
      setShowErrors(true)
      const first = issues[0]
      setOs(first.os)
      setSel(first.key)
      if (mobile) setMobileView('edit')
      showError(t('admin.guide.fixErrors', { count: issues.length }))
      return
    }
    if (draft && allOff(draft)) {
      showError(t('admin.guide.allOff'))
      return
    }
    save.mutate()
  }
  const discard = () => {
    if (!query.data) return
    const prevOs = os
    load(query.data, true)
    // Место в списке сохраняем, если такая ОС и приложение по-прежнему есть.
    setOs(prevOs)
    setSel(null)
    toast.info(t('admin.guide.discarded'))
  }

  const applyConfig = (cfg: AppConfig, message: string) => {
    const d = toDraft(cfg)
    setDraft(d)
    setAutoId(new Set())
    const firstOs = d.platforms[os]?.length ? os : d.order.find((k) => d.platforms[k]?.length) || 'ios'
    setOs(firstOs)
    setSel(d.platforms[firstOs]?.[0]?.key ?? null)
    setModal(null)
    setMobileView('list')
    toast.info(message)
  }

  const header = (
    <AdminPageHeader
      icon={Smartphone}
      title={t('admin.guide.title')}
      subtitle={t('admin.guide.subtitle')}
      accent="cyan"
      actions={
        <>
          {query.data ? (
            <span
              className="inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-full border border-border bg-card px-3 text-xs text-muted-foreground"
              title={query.data.source === 'custom' ? t('admin.guide.sourceCustomHint') : t('admin.guide.sourceStdHint')}
            >
              <span
                className={cn(
                  'size-[7px] rounded-full',
                  query.data.source === 'custom' ? 'bg-emerald-500 shadow-[0_0_0_3px_rgb(16_185_129_/_0.18)]' : 'bg-muted-foreground/60',
                )}
              />
              <b className="font-semibold text-foreground">
                {query.data.source === 'custom' ? t('admin.guide.sourceCustom') : t('admin.guide.sourceStd')}
              </b>
              {query.data.source === 'custom' && query.data.updated_at ? (
                <span className="hidden sm:inline">
                  · {new Date(query.data.updated_at).toLocaleString(i18n.language, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                </span>
              ) : null}
            </span>
          ) : null}
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setModal('import')} disabled={!draft}>
            <Upload />
            <span className="max-sm:sr-only">{t('admin.guide.import')}</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={!draft}
            onClick={() => {
              if (!draft) return
              downloadJson(fromDraft(draft))
              showSuccess(t('admin.guide.exported'))
            }}
          >
            <Download />
            <span className="max-sm:sr-only">{t('admin.guide.export')}</span>
          </Button>
          <Button ref={moreRef} variant="outline" size="sm" className="w-8 px-0" aria-label={t('admin.guide.more')} onClick={() => setMoreOpen((v) => !v)} disabled={!draft}>
            <MoreHorizontal />
          </Button>
          <PromoPopover anchorRef={moreRef} open={moreOpen} onClose={() => setMoreOpen(false)} align="right" width={260} label={t('admin.guide.more')}>
            <PromoPopoverItem
              icon={<Code2 className="size-4" />}
              onClick={() => {
                setMoreOpen(false)
                setModal('json')
              }}
            >
              {t('admin.guide.asJson')}
            </PromoPopoverItem>
            <PromoPopoverItem
              icon={<Copy className="size-4" />}
              onClick={() => {
                setMoreOpen(false)
                if (!draft) return
                void navigator.clipboard?.writeText(JSON.stringify(fromDraft(draft), null, 2)).then(
                  () => showSuccess(t('admin.guide.copied')),
                  () => showError(t('admin.guide.copyFailed')),
                )
              }}
            >
              {t('admin.guide.copyJson')}
            </PromoPopoverItem>
            <div className="mx-1 my-1 border-t border-border" />
            <PromoPopoverItem
              danger
              icon={<RotateCcw className="size-4" />}
              onClick={() => {
                setMoreOpen(false)
                setResetBackup(true)
                setModal('reset')
              }}
            >
              {t('admin.guide.reset')}
            </PromoPopoverItem>
          </PromoPopover>
        </>
      }
    />
  )

  if (query.isLoading || !draft) {
    return (
      <AdminLayout>
        <div className="space-y-5">
          {header}
          {query.isError ? (
            <p className="text-sm text-destructive">{t('admin.guide.loadError')}</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
              <Skeleton className="h-72 rounded-2xl" />
              <Skeleton className="h-[520px] rounded-2xl" />
            </div>
          )}
        </div>
      </AdminLayout>
    )
  }

  const editor = cur ? (
    <GuideAppEditor
      app={cur.app}
      position={curIdx + 1}
      osTitle={platformTitle(os)}
      lang={lang}
      onLang={setLang}
      openStep={openStep}
      onOpenStep={focusStep}
      errors={errorsFor}
      idAuto={autoId.has(cur.key)}
      onIdTouched={() =>
        setAutoId((s) => {
          if (!s.has(cur.key)) return s
          const n = new Set(s)
          n.delete(cur.key)
          return n
        })
      }
      onChange={(app) => setApp(cur.key, app)}
      onToggleStep={toggleStep}
      onDuplicate={duplicateApp}
      onCopyToOs={() => setModal('copy')}
      onDelete={removeApp}
      onPreview={wide ? undefined : () => setModal('preview')}
      back={
        mobile ? (
          <button
            type="button"
            onClick={() => setMobileView('list')}
            className="flex w-full items-center gap-1.5 border-b border-border px-4 py-2.5 text-[13px] font-semibold text-primary"
          >
            <ArrowLeft className="size-4" />
            {t('admin.guide.backToList', { os: platformTitle(os) })}
          </button>
        ) : undefined
      }
    />
  ) : (
    <div className="grid min-h-[320px] place-items-center rounded-2xl border border-dashed border-border px-6 text-center text-sm text-muted-foreground">
      {apps.length ? t('admin.guide.pickApp') : t('admin.guide.emptyOs', { os: platformTitle(os) })}
    </div>
  )

  // Превью — глазами клиента; открытое приложение показываем, даже если оно выключено.
  const pvApps = apps.filter((a) => a === cur || !isOff(a.app)).map((a) => ({ key: a.key, app: visibleApp(a.app) }))
  const preview = (bare?: boolean) => (
    <GuidePreview
      bare={bare}
      os={os}
      apps={pvApps.map((a) => a.app)}
      app={pvApps.find((a) => a.key === cur?.key)?.app}
      lang={lang}
      step={pvStep}
      helpOpen={pvHelp}
      onStep={(s) => {
        setPvStep(s)
        setPvHelp(false)
        const k: StepKey = s === 0 ? 'installationStep' : s === 1 ? 'addSubscriptionStep' : 'connectAndUseStep'
        setOpenStep(k)
      }}
    />
  )

  return (
    <AdminLayout>
      <div className="space-y-4 pb-24">
        {header}

        {/* Вкладки ОС: на телефоне прокручиваются вбок */}
        <div className="-mx-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div role="tablist" className="relative inline-flex gap-1 rounded-xl border border-border bg-card p-1">
            <AdminTabIndicator className="rounded-[9px] border border-primary/35 bg-primary/15" />
            {draft.order.map((k) => {
              const n = draft.platforms[k]?.length || 0
              const shown = visibleCount(draft.platforms[k])
              const on = k === os
              return (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => pickOs(k)}
                  className={cn(
                    'relative flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-[9px] px-3 text-[13.5px] font-medium transition-colors',
                    on ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <PlatformIcon platform={k} size={15} />
                  {platformTitle(k)}
                  <span
                    className={cn(
                      'grid h-[18px] min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold transition-colors',
                      on ? 'bg-primary/20 text-primary' : 'bg-secondary text-muted-foreground',
                      errorKeysCount(issues, k) && 'bg-destructive/15 text-destructive',
                    )}
                  >
                    {shown === n ? n : `${shown}/${n}`}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div
          className={cn(
            'grid grid-cols-[minmax(0,1fr)] items-start gap-4',
            'lg:grid-cols-[260px_minmax(0,1fr)]',
            wide && 'lg:grid-cols-[272px_minmax(0,1fr)_344px]',
          )}
        >
          <div className={cn('lg:sticky lg:top-4', mobile && mobileView === 'edit' && 'hidden')}>
            <GuideAppList
              osTitle={platformTitle(os)}
              apps={apps}
              selected={cur?.key ?? null}
              errorKeys={errorKeys}
              onSelect={selectApp}
              onReorder={(keys) => setApps(os, keys.map((k) => apps.find((a) => a.key === k) as DraftApp))}
              onAddEmpty={() => addApp(emptyApp(t('admin.guide.newApp'), slugify(t('admin.guide.newApp'))), true)}
              onAddFrom={(src) => addApp(withOff(copyApp(src.app), false), false)}
              fromOther={fromOther}
              mobile={mobile}
            />
          </div>
          <div key={mobile ? `${mobileView}-${cur?.key}` : undefined} className={cn('min-w-0', mobile && 'admin-fade', mobile && mobileView === 'list' && 'hidden')}>
            {editor}
          </div>
          {wide ? <div className="sticky top-4">{preview()}</div> : null}
        </div>

        {/* Панель «Есть несохранённые изменения» выезжает снизу */}
        <div
          className={cn(
            'pointer-events-none sticky bottom-3 z-30 flex justify-center pb-[env(safe-area-inset-bottom)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            dirty ? 'translate-y-0 opacity-100' : 'translate-y-[140%] opacity-0',
          )}
          aria-hidden={!dirty}
        >
          <div className="pointer-events-auto flex w-full max-w-[640px] items-center gap-3 rounded-2xl border border-border bg-card/95 px-4 py-2.5 shadow-[0_18px_50px_rgba(0,0,0,.35)] backdrop-blur">
            <AlertTriangle className={cn('size-[18px] shrink-0', issues.length ? 'text-destructive' : 'text-amber-500')} />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-semibold">
                <span className="whitespace-nowrap sm:hidden">{t('admin.guide.unsavedShort')}</span>
                <span className="max-sm:hidden">{t('admin.guide.unsaved')}</span>
              </div>
              <div className={cn('text-xs text-muted-foreground', !issues.length && 'max-sm:hidden')}>
                {issues.length ? t('admin.guide.unsavedErrors', { count: issues.length }) : t('admin.guide.unsavedHint')}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={discard} disabled={save.isPending} tabIndex={dirty ? 0 : -1}>
                {t('admin.guide.discard')}
              </Button>
              <Button size="sm" className="gap-1.5" onClick={trySave} loading={save.isPending} tabIndex={dirty ? 0 : -1}>
                <Check />
                {t('admin.guide.save')}
              </Button>
            </div>
          </div>
        </div>
      </div>

      <GuideImportModal open={modal === 'import'} onClose={() => setModal(null)} onApply={(cfg) => applyConfig(cfg, t('admin.guide.imported'))} />
      <GuideJsonModal open={modal === 'json'} onClose={() => setModal(null)} value={fromDraft(draft)} onApply={(cfg) => applyConfig(cfg, t('admin.guide.jsonApplied'))} />
      {cur ? (
        <GuideCopyModal
          open={modal === 'copy'}
          onClose={() => setModal(null)}
          appName={cur.app.name}
          platforms={draft.order.filter((k) => k !== os)}
          hasOn={(k) => (draft.platforms[k] || []).some((a) => a.app.id === cur.app.id)}
          onApply={(targets) => {
            update((d) => {
              const platforms = { ...d.platforms }
              for (const k of targets) {
                const list = [...(platforms[k] || [])]
                const i = list.findIndex((a) => a.app.id === cur.app.id)
                // При замене остаётся состояние той ОС: копия не должна тихо включить или выключить приложение.
                const item = { key: i >= 0 ? list[i].key : newKey(), app: withOff(copyApp(cur.app), isOff(i >= 0 ? list[i].app : cur.app)) }
                if (i >= 0) list[i] = item
                else list.push(item)
                platforms[k] = list
              }
              return { ...d, platforms }
            })
            setModal(null)
            showSuccess(t('admin.guide.copiedTo', { list: targets.map(platformTitle).join(', ') }))
          }}
        />
      ) : null}
      <AdminConfirmModal
        open={modal === 'reset'}
        onClose={() => setModal(null)}
        onConfirm={() => {
          if (resetBackup) downloadJson(fromDraft(draft))
          reset.mutate()
        }}
        loading={reset.isPending}
        variant="destructive"
        icon={RotateCcw}
        iconAccent="rose"
        title={t('admin.guide.resetTitle')}
        confirmLabel={t('admin.guide.resetConfirm')}
        message={
          <div className="space-y-3">
            <p>{query.data?.source === 'custom' ? t('admin.guide.resetText') : t('admin.guide.resetTextStd')}</p>
            <AdminCheckboxField checked={resetBackup} onChange={setResetBackup} label={t('admin.guide.resetBackup')} className="px-1 py-1" />
          </div>
        }
      />
      <AdminModal open={modal === 'preview'} onClose={() => setModal(null)} title={t('admin.guide.previewTitle')} icon={Smartphone} iconAccent="cyan">
        {preview(true)}
      </AdminModal>
    </AdminLayout>
  )
}

function errorKeysCount(issues: { os: string }[], os: string): boolean {
  return issues.some((i) => i.os === os)
}
