import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChevronRight, GripVertical, Plus } from 'lucide-react'

import { cn } from '@/lib/utils'
import { AppTile } from '@/features/connections/guide/glyphs'
import type { AppGuide } from '@/features/connections/guide/types'
import { isOff } from '@/features/connections/guide/visibility'

import { PromoPopover, PromoPopoverItem } from '../promos/PromoBits'
import { useSortableList } from '../hooks/useSortableList'
import { visibleCount, type DraftApp } from './guideModel'

export type AddSource = { os: string; osTitle: string; app: AppGuide }

export function GuideAppList({
  osTitle,
  apps,
  selected,
  errorKeys,
  onSelect,
  onReorder,
  onAddEmpty,
  onAddFrom,
  fromOther,
  mobile,
}: {
  osTitle: string
  apps: DraftApp[]
  selected: string | null
  errorKeys: Set<string>
  onSelect: (key: string) => void
  onReorder: (keys: string[]) => void
  onAddEmpty: () => void
  onAddFrom: (src: AddSource) => void
  /** Приложения с других ОС, которых здесь ещё нет. */
  fromOther: AddSource[]
  mobile: boolean
}) {
  const { t } = useTranslation()
  const ids = apps.map((a) => a.key)
  const sortable = useSortableList(ids, onReorder)
  const addRef = useRef<HTMLButtonElement>(null)
  const [addOpen, setAddOpen] = useState(false)

  return (
    <div className="rounded-2xl border border-border bg-card">
      <div className="px-4 pb-2 pt-3.5">
        <h3 className="text-sm font-semibold">{t('admin.guide.listTitle', { os: osTitle })}</h3>
        <p className="mt-0.5 text-xs leading-snug text-muted-foreground/80">{t('admin.guide.listHint')}</p>
      </div>
      {apps.length ? (
        <ul {...sortable.listProps} className={cn('relative flex flex-col gap-1 px-2 pb-1', sortable.dragId && 'select-none')}>
          {apps.map(({ key, app }, i) => {
            const on = key === selected && !mobile
            const off = isOff(app)
            const dragging = sortable.dragId === key
            return (
              <li
                key={key}
                ref={sortable.itemRef(key)}
                className={cn(
                  'relative flex items-center gap-2.5 rounded-xl border py-2 pl-1 pr-2.5 transition-[background-color,border-color,box-shadow]',
                  on ? 'border-primary/40 bg-primary/10' : 'border-transparent hover:bg-secondary/50',
                  dragging && 'z-10 border-primary/50 bg-card shadow-xl',
                )}
              >
                <button
                  type="button"
                  {...sortable.handleProps(key)}
                  aria-label={t('admin.guide.dragHandle')}
                  className="grid h-8 w-6 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground/60 transition-colors hover:bg-secondary hover:text-muted-foreground active:cursor-grabbing"
                >
                  <GripVertical className="size-4" />
                </button>
                <button type="button" onClick={() => onSelect(key)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                  <AppTile app={app} className={cn('size-[34px] text-[11px] transition-[opacity,filter] duration-200', off && 'opacity-50 grayscale')} />
                  <span className="min-w-0 flex-1">
                    <span className={cn('block truncate text-[13.5px] font-semibold leading-tight transition-colors', off && 'text-muted-foreground')}>{app.name || t('admin.guide.untitled')}</span>
                    <span className="mt-0.5 flex items-center gap-1.5 overflow-hidden whitespace-nowrap text-[11.5px] text-muted-foreground">
                      {off ? (
                        <span className="rounded bg-secondary px-1.5 py-px text-[11px] font-semibold">{t('admin.guide.off')}</span>
                      ) : (
                        <>
                          {app.isFeatured ? <span className="truncate font-semibold text-amber-500">★ {t('admin.guide.featuredShort')}</span> : null}
                          {app.isFeatured ? '·' : null}
                          {t('admin.guide.stepsCount', { count: app.connectAndUseStep && !isOff(app.connectAndUseStep) ? 3 : 2 })}
                        </>
                      )}
                      {errorKeys.has(key) ? <span className="size-1.5 rounded-full bg-destructive" title={t('admin.guide.hasErrors')} /> : null}
                    </span>
                  </span>
                  {mobile ? (
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  ) : (
                    <span className="w-4 text-right text-[11px] font-semibold tabular-nums text-muted-foreground/60">{i + 1}</span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">{t('admin.guide.listEmpty', { os: osTitle })}</p>
      )}
      {apps.length && !visibleCount(apps) ? (
        <div className="admin-fade mx-2 my-1 flex items-start gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs leading-snug text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          {t('admin.guide.osOff', { os: osTitle })}
        </div>
      ) : null}
      <div className="px-2 pb-2.5 pt-1">
        <button
          ref={addRef}
          type="button"
          onClick={() => setAddOpen((v) => !v)}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border text-[13px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary"
        >
          <Plus className="size-4" />
          {t('admin.guide.add')}
        </button>
      </div>
      <PromoPopover anchorRef={addRef} open={addOpen} onClose={() => setAddOpen(false)} width={280} label={t('admin.guide.add')}>
        <PromoPopoverItem
          icon={<Plus className="size-4" />}
          onClick={() => {
            setAddOpen(false)
            onAddEmpty()
          }}
        >
          <span className="block">{t('admin.guide.addEmpty')}</span>
          <span className="block text-[11.5px] text-muted-foreground">{t('admin.guide.addEmptyHint')}</span>
        </PromoPopoverItem>
        {fromOther.length ? (
          <div className="px-2.5 pb-1 pt-2 text-[10.5px] font-bold uppercase tracking-[0.08em] text-muted-foreground/70">{t('admin.guide.addFrom')}</div>
        ) : null}
        {fromOther.map((src) => (
          <PromoPopoverItem
            key={`${src.os}:${src.app.id}`}
            icon={<AppTile app={src.app} className="size-4 text-[7px]" />}
            onClick={() => {
              setAddOpen(false)
              onAddFrom(src)
            }}
          >
            <span className="block">{src.app.name}</span>
            <span className="block text-[11.5px] text-muted-foreground">{t('admin.guide.addFromHint', { os: src.osTitle })}</span>
          </PromoPopoverItem>
        ))}
      </PromoPopover>
    </div>
  )
}
