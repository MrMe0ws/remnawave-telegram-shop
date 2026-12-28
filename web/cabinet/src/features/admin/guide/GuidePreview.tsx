import { ChevronDown, CircleHelp, Copy, ExternalLink, EyeOff, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'
import { GuideMarkdown, GuideStepLine } from '@/features/connections/guide/GuideParts'
import { AppTile, PlatformIcon, platformLabel } from '@/features/connections/guide/glyphs'
import { guideText } from '@/features/connections/guide/guideText'
import type { AppGuide, GuideStep } from '@/features/connections/guide/types'
import { isOff } from '@/features/connections/guide/visibility'

import { textAny, type EditLang } from './guideModel'

/** Шаг превью: 0 — установка, 1 — подписка (+ «не получилось?»), 2 — включение. */
export type PreviewStep = 0 | 1 | 2

/**
 * Телефон «как увидит клиент». Собран из тех же деталей, что и страница
 * подключения (шаг-линия, markdown, плитки приложений), но без её логики:
 * ссылок подписки и прогресса тут нет, кнопки никуда не ведут.
 */
export function GuidePreview({
  os,
  apps,
  app,
  lang,
  step,
  helpOpen,
  onStep,
  className,
  bare,
}: {
  os: string
  apps: AppGuide[]
  app: AppGuide | undefined
  lang: EditLang
  step: PreviewStep
  helpOpen: boolean
  onStep: (s: PreviewStep) => void
  className?: string
  /** В окне заголовок уже есть — свою строку не рисуем. */
  bare?: boolean
}) {
  const { t } = useTranslation()
  const text = guideText[lang]
  return (
    <div className={cn('flex flex-col', className)}>
      <div className={cn('mb-2.5 flex items-center gap-2 px-1', bare && 'hidden')}>
        <span className="text-[13px] font-semibold text-muted-foreground">{t('admin.guide.previewTitle')}</span>
        <span className="flex-1" />
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-600 dark:text-emerald-400">
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex size-1.5 rounded-full bg-emerald-500" />
          </span>
          {t('admin.guide.previewLive')} · {lang.toUpperCase()}
        </span>
      </div>
      <div className="mx-auto w-full max-w-[344px] overflow-hidden rounded-[38px] border-[8px] border-[#05080f] bg-background shadow-[0_0_0_1px_hsl(var(--border)),0_24px_60px_rgba(0,0,0,.35)]">
        <div className="flex h-[30px] items-center justify-between px-5 text-[11.5px] font-semibold text-foreground/80">
          <span>9:41</span>
          <i className="mt-1 block h-[22px] w-[84px] rounded-xl bg-[#05080f]" />
          <span>5G</span>
        </div>
        <div className="h-[600px] overflow-y-auto px-3.5 pb-5 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {app ? (
            <PhoneBody os={os} apps={apps} app={app} lang={lang} step={step} helpOpen={helpOpen} onStep={onStep} />
          ) : (
            <>
              <div className="mb-3 mt-1 text-[19px] font-bold">{text.pageTitle}</div>
              <p className="text-sm italic text-muted-foreground">{t('admin.guide.previewNoApps')}</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

function PhoneBody({
  os,
  apps,
  app,
  lang,
  step,
  helpOpen,
  onStep,
}: {
  os: string
  apps: AppGuide[]
  app: AppGuide
  lang: EditLang
  step: PreviewStep
  helpOpen: boolean
  onStep: (s: PreviewStep) => void
}) {
  const { t } = useTranslation()
  const text = guideText[lang]
  const total = app.connectAndUseStep ? 3 : 2
  const cur = (Math.min(step, total - 1) as PreviewStep)
  const key = (['installationStep', 'addSubscriptionStep', 'connectAndUseStep'] as const)[cur]
  const st: GuideStep = app[key] || {}
  const defTitle = cur === 0 ? text.installTitle(app.name || '…') : cur === 1 ? text.addTitle : text.usageTitle
  const desc = textAny(st.description, lang)
  const help = app.additionalAfterAddSubscriptionStep

  return (
    <>
      <div className="mb-3 mt-1 text-[19px] font-bold">{text.pageTitle}</div>
      {isOff(app) ? (
        <div className="admin-fade mb-3 flex items-start gap-2 rounded-xl bg-secondary px-3 py-2 text-xs leading-snug text-muted-foreground">
          <EyeOff className="mt-px size-3.5 shrink-0" />
          {t('admin.guide.previewOff')}
        </div>
      ) : null}
      <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2.5 text-[13px]">
        <span className="grid size-[26px] place-items-center rounded-full bg-primary/15 text-primary">
          <PlatformIcon platform={os} size={14} />
        </span>
        <span className="truncate">{platformLabel[os] || os}</span>
        <span className="flex-1" />
        <span className="text-xs font-semibold text-primary">{text.change}</span>
      </div>

      <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{text.pickerApp}</div>
      <div className="-mx-0.5 mb-3.5 flex gap-1.5 overflow-x-auto px-0.5 pb-0.5 [scrollbar-width:none]">
        {apps.map((a, i) => (
          <span
            key={`${a.id}-${i}`}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border py-1 pl-1 pr-2.5 text-[12.5px] font-semibold transition-colors duration-300',
              a === app ? 'border-primary/60 bg-primary/10' : 'border-border bg-card',
              isOff(a) && 'border-dashed opacity-60',
            )}
          >
            <AppTile app={a} className="size-6 text-[9px]" />
            {a.name || '…'}
            {a.isFeatured ? <span className="text-[10px] text-amber-500">★</span> : null}
          </span>
        ))}
      </div>

      <div className="mb-3.5">
        <GuideStepLine
          text={text}
          current={cur}
          total={total}
          done={[false, false, false]}
          finished={false}
          onPick={(i) => onStep(i as PreviewStep)}
          withCounter={false}
        />
      </div>

      <div key={`${cur}-${app.id}`} className="admin-fade rounded-2xl border border-border bg-card p-3.5">
        <h4 className="mb-1.5 text-[15.5px] font-bold leading-snug">{textAny(st.title, lang) || defTitle}</h4>
        {desc ? (
          <GuideMarkdown text={desc} labels={text} className="mb-3 [&_*]:text-[12.8px] [&_*]:leading-relaxed" />
        ) : (
          <p className="mb-3 text-[12.8px] italic text-muted-foreground/70">{lang === 'en' ? 'No text yet' : 'Текста пока нет'}</p>
        )}
        <div className="flex flex-col gap-2">
          {cur === 1 ? (
            app.urlScheme?.trim() ? (
              <PhoneButton primary icon={<Plus className="size-3.5" />}>{text.addSubscription}</PhoneButton>
            ) : (
              <PhoneButton icon={<Copy className="size-3.5" />}>{text.copyLink}</PhoneButton>
            )
          ) : null}
          {(st.buttons || []).map((b, i) => (
            <PhoneButton key={i} trailing={<ExternalLink className="size-3.5" />}>
              {textAny(b.buttonText, lang) || (lang === 'en' ? 'Button' : 'Кнопка')}
            </PhoneButton>
          ))}
          {cur === 0 ? <PhoneButton primary>{text.installedNext}</PhoneButton> : null}
        </div>
      </div>

      {cur === 1 ? (
        <div className="mt-3 rounded-2xl border border-border px-3.5 py-3 text-[12.5px]">
          <div className="flex items-center gap-2 font-semibold text-muted-foreground">
            <CircleHelp className="size-4" />
            {text.helpTitle}
            <span className="flex-1" />
            <ChevronDown className={cn('size-4 transition-transform duration-300', helpOpen && 'rotate-180')} />
          </div>
          {helpOpen && help ? (
            <div className="admin-expand mt-2.5">
              <div className="mb-1 text-[13px] font-semibold">{textAny(help.title, lang) || text.helpFallbackTitle}</div>
              <GuideMarkdown text={textAny(help.description, lang)} labels={text} className="mb-2 [&_*]:text-[12.5px]" />
              <div className="flex flex-col gap-2">
                {(help.buttons || []).map((b, i) => (
                  <PhoneButton key={i} trailing={<ExternalLink className="size-3.5" />}>
                    {textAny(b.buttonText, lang) || (lang === 'en' ? 'Button' : 'Кнопка')}
                  </PhoneButton>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

function PhoneButton({
  children,
  primary,
  icon,
  trailing,
}: {
  children: React.ReactNode
  primary?: boolean
  icon?: React.ReactNode
  trailing?: React.ReactNode
}) {
  return (
    <span
      className={cn(
        'flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3 text-[13px] font-semibold',
        primary ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-secondary/60',
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
      {trailing}
    </span>
  )
}
