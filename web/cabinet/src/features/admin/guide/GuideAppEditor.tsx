import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Bold, ChevronDown, Copy, Eye, EyeOff, Link2, List, Plus, Share2, Trash2, X } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { AppTile } from '@/features/connections/guide/glyphs'
import { guideText } from '@/features/connections/guide/guideText'
import type { AppGuide, GuideStep } from '@/features/connections/guide/types'
import { isOff } from '@/features/connections/guide/visibility'

import { AdminToggleSwitch } from '../components/AdminToggleSwitch'
import { AdminTabIndicator } from '../components/AdminTabIndicator'
import { LANGS, linkOk, missingLang, slugify, textAny, textIn, withOff, withText, type EditLang, type StepKey } from './guideModel'

type StepMeta = { key: StepKey; num: string; optional?: boolean; auto?: boolean }
const STEPS: StepMeta[] = [
  { key: 'installationStep', num: '1' },
  { key: 'addSubscriptionStep', num: '2', auto: true },
  { key: 'additionalAfterAddSubscriptionStep', num: '?', optional: true },
  { key: 'connectAndUseStep', num: '3', optional: true },
]

export function GuideAppEditor({
  app,
  position,
  osTitle,
  lang,
  onLang,
  openStep,
  onOpenStep,
  errors,
  idAuto,
  onIdTouched,
  onChange,
  onToggleStep,
  onDuplicate,
  onCopyToOs,
  onDelete,
  onPreview,
  back,
}: {
  app: AppGuide
  position: number
  osTitle: string
  lang: EditLang
  onLang: (l: EditLang) => void
  openStep: StepKey | null
  onOpenStep: (k: StepKey | null) => void
  /** Поля с ошибкой: name, id, urlScheme, <step>.buttons.<i>. */
  errors: Map<string, string>
  idAuto: boolean
  onIdTouched: () => void
  onChange: (next: AppGuide) => void
  onToggleStep: (k: StepKey) => void
  onDuplicate: () => void
  onCopyToOs: () => void
  onDelete: () => void
  /** Есть только там, где телефона-превью рядом нет. */
  onPreview?: () => void
  /** Мобилка: «← Приложения». */
  back?: ReactNode
}) {
  const { t } = useTranslation()
  const set = (patch: Partial<AppGuide>) => onChange({ ...app, ...patch })
  const setStep = (k: StepKey, st: GuideStep) => onChange({ ...app, [k]: st })

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      {back}
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3.5 sm:px-5">
        <AppTile app={app} className="size-11 text-sm" />
        {/* min-w: иначе на узком экране кнопки влезают в строку и сжимают название в «|» — пусть лучше переносятся. */}
        <div className="min-w-[9rem] flex-1">
          <h3 className="truncate text-[17px] font-semibold">{app.name || t('admin.guide.untitled')}</h3>
          <div className="truncate text-xs text-muted-foreground">
            {t('admin.guide.editorSub', { os: osTitle, n: position })}
            {app.isFeatured ? ` · ${t('admin.guide.featuredShort')}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="mr-1.5 flex" title={isOff(app) ? t('admin.guide.appEnable') : t('admin.guide.appDisable')}>
            <AdminToggleSwitch checked={!isOff(app)} onChange={(v) => onChange(withOff(app, !v))} size="sm" aria-label={t('admin.guide.appVisible')} />
          </span>
          {onPreview ? (
            <Button variant="outline" size="sm" onClick={onPreview} className="gap-1.5">
              <Eye />
              {t('admin.guide.preview')}
            </Button>
          ) : null}
          <Button variant="outline" size="sm" onClick={onDuplicate} title={t('admin.guide.duplicateHint')} aria-label={t('admin.guide.duplicate')} className="w-8 px-0">
            <Copy />
          </Button>
          <Button variant="outline" size="sm" onClick={onCopyToOs} className="gap-1.5">
            <Share2 />
            <span className="hidden sm:inline">{t('admin.guide.toOtherOs')}</span>
            <span className="sm:hidden">{t('admin.guide.toOtherOsShort')}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onDelete}
            aria-label={t('admin.guide.delete')}
            title={t('admin.guide.delete')}
            className="w-8 px-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 />
          </Button>
        </div>
      </div>

      {isOff(app) ? (
        <div className="admin-fade flex items-start gap-2 border-b border-border bg-secondary/50 px-4 py-2.5 text-xs leading-snug text-muted-foreground sm:px-5">
          <EyeOff className="mt-px size-3.5 shrink-0" />
          {t('admin.guide.appOff')}
        </div>
      ) : null}

      <div className="px-4 pb-5 pt-4 sm:px-5">
        <SectionTitle>{t('admin.guide.main')}</SectionTitle>
        <div className="grid gap-x-3 sm:grid-cols-2">
          <Field label={t('admin.guide.name')} error={errors.get('name')}>
            <Input
              value={app.name}
              error={errors.has('name')}
              maxLength={64}
              placeholder="Happ"
              onChange={(e) => {
                const name = e.target.value
                onChange({ ...app, name, ...(idAuto ? { id: slugify(name) } : {}) })
              }}
            />
          </Field>
          <Field label={t('admin.guide.id')} hint={t('admin.guide.idHint')} error={errors.get('id')}>
            <Input
              value={app.id}
              error={errors.has('id')}
              maxLength={64}
              placeholder="happ"
              className="font-mono text-[13px]"
              onChange={(e) => {
                onIdTouched()
                set({ id: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, '') })
              }}
            />
          </Field>
        </div>
        <Field
          label={t('admin.guide.scheme')}
          hint={t('admin.guide.schemeOpt')}
          error={errors.get('urlScheme')}
          note={
            <>
              {t('admin.guide.schemeNote1')} <code className="rounded bg-secondary px-1 font-mono text-[11px]">{app.urlScheme?.trim() || 'app://'}</code>{' '}
              {t('admin.guide.schemeNote2')}
            </>
          }
        >
          <Input
            value={app.urlScheme || ''}
            error={errors.has('urlScheme')}
            placeholder="happ://add/"
            className="font-mono text-[13px]"
            onChange={(e) => set({ urlScheme: e.target.value })}
          />
        </Field>

        <div className="-mx-2 mb-2 flex flex-col">
          <ToggleLine
            title={t('admin.guide.featured')}
            hint={t('admin.guide.featuredHint')}
            checked={Boolean(app.isFeatured)}
            onChange={(v) => {
              const next: AppGuide = { ...app, isFeatured: v }
              if (!v) delete next.isFeatured
              onChange(next)
            }}
          />
          <ToggleLine
            title={t('admin.guide.base64')}
            hint={t('admin.guide.base64Hint')}
            checked={Boolean(app.isNeedBase64Encoding)}
            onChange={(v) => {
              const next: AppGuide = { ...app, isNeedBase64Encoding: v }
              if (!v) delete next.isNeedBase64Encoding
              onChange(next)
            }}
          />
        </div>

        <SectionTitle
          className="mt-4"
          end={
            <div role="tablist" className="relative inline-flex rounded-lg border border-border bg-background/60 p-[3px]">
              <AdminTabIndicator className="rounded-md bg-secondary" />
              {LANGS.map((l) => (
                <button
                  key={l}
                  type="button"
                  role="tab"
                  aria-selected={l === lang}
                  onClick={() => onLang(l)}
                  className={cn(
                    'relative flex h-[26px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors',
                    l === lang ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {l.toUpperCase()}
                  {missingLang(app, l) ? <span className="size-1.5 rounded-full bg-amber-500" title={t('admin.guide.langMissing')} /> : null}
                </button>
              ))}
            </div>
          }
        >
          {t('admin.guide.steps')}
        </SectionTitle>

        <div className="space-y-2.5">
          {STEPS.map((m) => (
            <StepCard
              key={m.key}
              meta={m}
              app={app}
              lang={lang}
              open={openStep === m.key && Boolean(app[m.key])}
              onOpen={(o) => onOpenStep(o ? m.key : null)}
              onToggle={() => onToggleStep(m.key)}
              onChange={(st) => setStep(m.key, st)}
              errors={errors}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function SectionTitle({ children, end, className }: { children: ReactNode; end?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-2.5 flex items-center gap-3', className)}>
      <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground/80">{children}</span>
      <span className="flex-1" />
      {end}
    </div>
  )
}

function Field({
  label,
  hint,
  error,
  note,
  children,
}: {
  label: string
  hint?: string
  error?: string
  note?: ReactNode
  children: ReactNode
}) {
  return (
    <label className="mb-3 flex min-w-0 flex-col gap-1.5">
      <span className="text-[12.5px] font-medium text-muted-foreground">
        {label}
        {hint ? <span className="font-normal text-muted-foreground/70"> · {hint}</span> : null}
      </span>
      {children}
      {error ? <span className="admin-fade text-[11.5px] text-destructive">{error}</span> : note ? <span className="text-[11.5px] leading-snug text-muted-foreground/80">{note}</span> : null}
    </label>
  )
}

function ToggleLine({ title, hint, checked, onChange }: { title: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div
      role="presentation"
      onClick={() => onChange(!checked)}
      className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-secondary/50"
    >
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] font-medium">{title}</div>
        <div className="text-xs text-muted-foreground">{hint}</div>
      </div>
      <span onClick={(e) => e.stopPropagation()} role="presentation">
        <AdminToggleSwitch checked={checked} onChange={onChange} />
      </span>
    </div>
  )
}

function StepCard({
  meta,
  app,
  lang,
  open,
  onOpen,
  onToggle,
  onChange,
  errors,
}: {
  meta: StepMeta
  app: AppGuide
  lang: EditLang
  open: boolean
  onOpen: (o: boolean) => void
  onToggle: () => void
  onChange: (st: GuideStep) => void
  errors: Map<string, string>
}) {
  const { t } = useTranslation()
  const text = guideText[lang]
  const st = app[meta.key]
  const has = Boolean(st)
  const on = has && !isOff(st)
  const defTitle =
    meta.key === 'installationStep'
      ? text.installTitle(app.name || t('admin.guide.appWord'))
      : meta.key === 'addSubscriptionStep'
        ? text.addTitle
        : meta.key === 'connectAndUseStep'
          ? text.usageTitle
          : text.helpFallbackTitle
  const summary = on
    ? [textAny(st?.title, lang) || defTitle, textAny(st?.description, lang).replace(/\s+/g, ' ').slice(0, 70)].filter(Boolean).join(' — ')
    : t(has ? 'admin.guide.stepOffKept' : 'admin.guide.stepOff')
  const buttons = st?.buttons || []
  const hasError = buttons.some((_, i) => errors.has(`${meta.key}.buttons.${i}`))
  const fallbackLang = st && !textIn(st.description, lang) && textAny(st.description, lang)

  return (
    <div
      className={cn(
        'rounded-xl border transition-[border-color,box-shadow,background-color] duration-200',
        !on && 'border-dashed bg-transparent',
        on && 'bg-background/40',
        open ? 'border-primary/45 shadow-[0_0_0_3px_hsl(var(--primary)/0.08)]' : hasError ? 'border-destructive/50' : 'border-border',
      )}
    >
      <div
        role="button"
        tabIndex={has ? 0 : -1}
        aria-expanded={open}
        onClick={() => has && onOpen(!open)}
        onKeyDown={(e) => {
          if (has && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            onOpen(!open)
          }
        }}
        className={cn('flex items-center gap-3 px-3 py-2.5', has && 'cursor-pointer')}
      >
        <span
          className={cn(
            'grid size-[26px] shrink-0 place-items-center rounded-full text-xs font-bold transition-colors duration-200',
            open ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground',
          )}
        >
          {meta.num}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold">{t(`admin.guide.step.${meta.key}`)}</div>
          <div className="truncate text-xs text-muted-foreground">{summary}</div>
        </div>
        {meta.optional ? (
          <span onClick={(e) => e.stopPropagation()} role="presentation" title={on ? t('admin.guide.stepDisable') : t('admin.guide.stepEnable')}>
            <AdminToggleSwitch checked={on} onChange={onToggle} size="sm" aria-label={t(`admin.guide.step.${meta.key}`)} />
          </span>
        ) : null}
        {has ? <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-300', open && 'rotate-180')} /> : null}
      </div>

      <div className={cn('grid transition-[grid-template-rows] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
        <div className="overflow-hidden">
          {st ? (
            <div className="px-3 pb-3.5 pt-1 sm:pl-[49px] sm:pr-3.5">
              {meta.auto ? (
                <div className="mb-3 flex items-start gap-2 rounded-lg bg-secondary/70 px-2.5 py-2 text-xs text-muted-foreground">
                  <Link2 className="mt-px size-3.5 shrink-0 text-primary" />
                  {t('admin.guide.autoButton')}
                </div>
              ) : null}
              <Field label={t('admin.guide.stepTitle')} hint={t('admin.guide.stepTitleEmpty', { title: defTitle })}>
                <Input
                  value={textIn(st.title, lang)}
                  placeholder={defTitle}
                  onChange={(e) => onChange({ ...st, title: withText(st.title, lang, e.target.value) })}
                />
              </Field>
              <div className="mb-3 flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-muted-foreground">{t('admin.guide.stepText')}</span>
                <MarkdownArea
                  value={textIn(st.description, lang)}
                  placeholder={t(`admin.guide.stepPlaceholder.${meta.key}`)}
                  onChange={(v) => onChange({ ...st, description: withText(st.description, lang, v) })}
                />
                {fallbackLang ? <span className="text-[11.5px] text-amber-600 dark:text-amber-400">{t('admin.guide.langFallback', { lang: lang.toUpperCase() })}</span> : null}
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-[12.5px] font-medium text-muted-foreground">
                  {t('admin.guide.buttons')}
                  <span className="font-normal text-muted-foreground/70"> · {buttons.length || t('admin.guide.buttonsNone')}</span>
                </span>
                {buttons.map((b, i) => {
                  const off = isOff(b)
                  const err = errors.get(`${meta.key}.buttons.${i}`)
                  return (
                    <div key={i} className="admin-expand">
                      <div className="grid grid-cols-[minmax(0,1fr)_36px_36px] items-center gap-1.5 sm:grid-cols-[150px_minmax(0,1fr)_36px_36px]">
                        <Input
                          value={textIn(b.buttonText, lang)}
                          placeholder={t('admin.guide.buttonText')}
                          className={cn('h-9 transition-opacity', off && 'opacity-50')}
                          onChange={(e) => {
                            const next = [...buttons]
                            next[i] = { ...b, buttonText: withText(b.buttonText, lang, e.target.value) }
                            onChange({ ...st, buttons: next })
                          }}
                        />
                        <Input
                          value={b.buttonLink}
                          placeholder="https://"
                          error={Boolean(err) || (b.buttonLink !== '' && !linkOk(b.buttonLink))}
                          className={cn('order-3 col-span-3 h-9 font-mono text-[12.5px] transition-opacity sm:order-none sm:col-span-1', off && 'opacity-50')}
                          onChange={(e) => {
                            const next = [...buttons]
                            next[i] = { ...b, buttonLink: e.target.value }
                            onChange({ ...st, buttons: next })
                          }}
                        />
                        <span className="flex" title={off ? t('admin.guide.buttonEnable') : t('admin.guide.buttonDisable')}>
                          <AdminToggleSwitch
                            checked={!off}
                            size="sm"
                            aria-label={t('admin.guide.buttonVisible')}
                            onChange={(v) => {
                              const next = [...buttons]
                              next[i] = withOff(b, !v)
                              onChange({ ...st, buttons: next })
                            }}
                          />
                        </span>
                        <button
                          type="button"
                          aria-label={t('admin.guide.buttonRemove')}
                          onClick={() => {
                            const next = buttons.filter((_, j) => j !== i)
                            const copy: GuideStep = { ...st, buttons: next }
                            if (!next.length) delete copy.buttons
                            onChange(copy)
                          }}
                          className="grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                      {err ? <div className="admin-fade mt-1 text-[11.5px] text-destructive">{err}</div> : null}
                    </div>
                  )
                })}
                <button
                  type="button"
                  onClick={() => onChange({ ...st, buttons: [...buttons, { buttonLink: '', buttonText: {} }] })}
                  className="-ml-1.5 inline-flex h-8 w-fit items-center gap-1.5 rounded-lg px-1.5 text-[12.5px] font-semibold text-primary transition-colors hover:bg-primary/10"
                >
                  <Plus className="size-3.5" />
                  {t('admin.guide.buttonAdd')}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** Текст шага с мини-панелью markdown (жирный, ссылка, список); растёт по содержимому. */
function MarkdownArea({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  const ref = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [value])

  const wrap = (kind: 'b' | 'a' | 'l') => {
    const el = ref.current
    if (!el) return
    const [x, y] = [el.selectionStart, el.selectionEnd]
    const part = value.slice(x, y)
    const ins =
      kind === 'b'
        ? `**${part || t('admin.guide.mdBold')}**`
        : kind === 'a'
          ? `[${part || t('admin.guide.mdLink')}](https://)`
          : `${x > 0 && value[x - 1] !== '\n' ? '\n' : ''}- ${part || t('admin.guide.mdItem')}`
    onChange(value.slice(0, x) + ins + value.slice(y))
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(x + ins.length, x + ins.length)
    })
  }

  const tool = 'grid h-6 min-w-[26px] place-items-center rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-background hover:text-foreground'
  return (
    <div className="rounded-lg border border-input transition-[border-color,box-shadow] focus-within:border-[hsl(var(--cabinet-accent)/0.5)] focus-within:ring-2 focus-within:ring-ring">
      <div className="flex items-center gap-0.5 rounded-t-lg border-b border-input bg-secondary/60 p-1">
        <button type="button" className={tool} onClick={() => wrap('b')} aria-label={t('admin.guide.mdBold')}>
          <Bold className="size-3.5" />
        </button>
        <button type="button" className={tool} onClick={() => wrap('a')} aria-label={t('admin.guide.mdLink')}>
          <Link2 className="size-3.5" />
        </button>
        <button type="button" className={tool} onClick={() => wrap('l')} aria-label={t('admin.guide.mdList')}>
          <List className="size-3.5" />
        </button>
        <span className="flex-1" />
        <span className="pr-1.5 text-[11px] text-muted-foreground/70">Markdown</span>
      </div>
      <textarea
        ref={ref}
        value={value}
        rows={3}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="block min-h-[84px] w-full resize-none overflow-hidden rounded-b-lg bg-background px-3 py-2 text-sm leading-relaxed outline-none placeholder:text-muted-foreground dark:bg-input"
      />
    </div>
  )
}
