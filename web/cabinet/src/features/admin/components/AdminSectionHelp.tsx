import { useCallback, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { BookOpen, CircleHelp } from 'lucide-react'

import { cn } from '@/lib/utils'
import { PromoPopover } from '../promos/PromoBits'

const DOCS = 'https://github.com/MrMe0ws/remnawave-telegram-shop/blob/main/documentation/'

/**
 * Разделы с подсказкой «?». `need` — без раздела бот не начнёт продавать,
 * остальные на старте можно не трогать. `doc` — страница в documentation/.
 */
const SECTIONS: Record<string, { need?: boolean; doc?: string }> = {
  monitoring: {},
  stats: {},
  nodes: {},
  users: {},
  payments: { doc: 'payments.md' },
  reviews: {},
  promos: {},
  broadcast: {},
  loyalty: {},
  partners: { doc: 'partner-program.md' },
  tariffs: { need: true, doc: 'sales-modes.md' },
  settings: { need: true, doc: 'payments.md' },
  guide: {},
  status: { doc: 'cabinet/server-status.md' },
  infra: {},
  sync: {},
}

/** Раздел по адресу: /admin/tariffs, /admin/users/42 → users. «Обзор» без подсказки. */
export function sectionHelpId(pathname: string): string | null {
  const m = /^\/admin\/([a-z]+)/.exec(pathname)
  return m && m[1] in SECTIONS ? m[1] : null
}

/**
 * Кнопка «?» в шапке раздела. Пока её не нажали, места не занимает и ничего не
 * показывает; по нажатию — 2–3 фразы о разделе поверх страницы. Закрывается
 * кликом мимо или Esc. Хранить ничего не нужно: сама она не открывается.
 */
export function AdminSectionHelp({ className }: { className?: string }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  const id = sectionHelpId(pathname)
  if (!id) return null
  const meta = SECTIONS[id]
  const k = `admin.help.sections.${id}`
  const points = t(`${k}.points`, { returnObjects: true }) as unknown
  const list = Array.isArray(points) ? (points as string[]) : []

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label={t('admin.help.button')}
        aria-expanded={open}
        title={t('admin.help.button')}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
          open && 'border-primary/50 text-primary',
          className,
        )}
      >
        <CircleHelp className="size-[18px]" />
      </button>
      <PromoPopover anchorRef={anchor} open={open} onClose={close} align="right" width={340} label={t('admin.help.title')}>
        <div className="space-y-2.5 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] font-semibold">{t('admin.help.title')}</span>
            <span
              className={cn(
                'rounded-md px-1.5 py-0.5 text-[11px] font-medium',
                meta.need
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-muted text-muted-foreground',
              )}
            >
              {t(meta.need ? 'admin.help.need' : 'admin.help.later')}
            </span>
          </div>
          <p className="text-[13px] leading-snug text-foreground/90">{t(`${k}.text`)}</p>
          {list.length > 0 && (
            <ul className="space-y-1.5">
              {list.map((p) => (
                <li key={p} className="flex gap-2 text-[13px] leading-snug text-muted-foreground">
                  <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary" aria-hidden />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          )}
          {meta.doc && (
            <a
              href={DOCS + meta.doc}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 border-t border-border/60 pt-2.5 text-[13px] font-medium text-primary hover:underline"
            >
              <BookOpen className="size-3.5" />
              {t('admin.help.docs')}
            </a>
          )}
        </div>
      </PromoPopover>
    </>
  )
}
