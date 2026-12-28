import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * Сворачиваемый блок внутри секции настроек (кнопки одной платёжной системы).
 * По шапке видно главное, не раскрывая: включена ли касса и сколько кнопок показано.
 */
export function SettingsCollapsibleBlock({
  icon: Icon,
  title,
  enabled,
  count,
  dirty,
  open,
  onToggle,
  children,
}: {
  icon: LucideIcon
  title: string
  /** undefined — переключателя кассы в настройках нет, статус не показываем. */
  enabled?: boolean
  count: number
  /** Внутри есть несохранённая правка: в свёрнутом виде её иначе не заметить. */
  dirty: boolean
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const bodyId = useId()

  return (
    <div className="mb-2.5 rounded-lg border border-border/60 bg-card/80 shadow-sm last:mb-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={bodyId}
        className="flex min-h-12 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground dark:bg-muted/80">
          <Icon className="size-3.5" aria-hidden />
        </span>
        <span className={cn('min-w-0 flex-1 text-sm font-medium', enabled === false && 'text-muted-foreground')}>
          {title}
        </span>
        {dirty && (
          <span
            role="img"
            aria-label={t('admin.settings.methodsBlock.unsaved')}
            title={t('admin.settings.methodsBlock.unsaved')}
            className="size-1.5 shrink-0 rounded-full bg-amber-500"
          />
        )}
        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
          {t('admin.settings.methodsBlock.buttons', { count })}
        </span>
        {enabled !== undefined && (
          <span
            className={cn(
              'shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-medium',
              enabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                : 'border-border bg-background/60 text-muted-foreground',
            )}
          >
            {t(enabled ? 'admin.settings.methodsBlock.on' : 'admin.settings.methodsBlock.off')}
          </span>
        )}
        <ChevronDown
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-200', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      <div id={bodyId} hidden={!open} className="admin-reveal border-t border-border/60 px-3">
        {open && children}
      </div>
    </div>
  )
}
