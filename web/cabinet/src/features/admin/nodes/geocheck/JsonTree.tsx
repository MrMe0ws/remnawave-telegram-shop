import { memo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * Сворачиваемое дерево JSON (вкладка «JSON» отчёта GeoCheck). Корень и его прямые дети раскрыты,
 * глубже — свёрнуто: в отчёте сотни хопов, и разворачивать их все сразу незачем.
 * Свёрнутые узлы детей не рендерят — большой отчёт не тормозит.
 */
export function JsonTree({ value, className }: { value: unknown; className?: string }) {
  return (
    <div className={cn('font-mono text-[12.5px] leading-[1.7] sm:text-[13px]', className)}>
      <JsonNode name={null} value={value} depth={0} last />
    </div>
  )
}

const JsonNode = memo(function JsonNode({ name, value, depth, last }: { name: string | null; value: unknown; depth: number; last: boolean }) {
  const { t } = useTranslation()
  const isArr = Array.isArray(value)
  const isObj = value !== null && typeof value === 'object'
  const [open, setOpen] = useState(depth < 2)
  const comma = last ? '' : ','

  const label =
    name !== null ? (
      <>
        <span className="text-foreground/90">{name}</span>
        <span className="text-muted-foreground">: </span>
      </>
    ) : null

  if (!isObj) {
    return (
      <div className="whitespace-pre-wrap break-all" style={{ paddingLeft: depth === 0 ? 0 : 22 }}>
        {label}
        <Scalar value={value} />
        <span className="text-muted-foreground">{comma}</span>
      </div>
    )
  }

  const entries: [string, unknown][] = isArr ? (value as unknown[]).map((v, i) => [String(i), v]) : Object.entries(value as Record<string, unknown>)
  const [openBr, closeBr] = isArr ? ['[', ']'] : ['{', '}']
  const count = t('admin.nodes.geocheck.json.items', { count: entries.length })

  return (
    <div style={{ paddingLeft: depth === 0 ? 0 : 4 }}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="group flex max-w-full items-center gap-0.5 rounded text-left hover:bg-muted/60"
      >
        <ChevronDown
          className={cn('size-3.5 shrink-0 text-violet-500 transition-transform dark:text-violet-400', !open && '-rotate-90')}
          aria-hidden
        />
        <span className="min-w-0 truncate">
          {label}
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">{openBr}</span>
          {open ? (
            <span className="ml-1.5 text-[11.5px] italic text-muted-foreground">{count}</span>
          ) : (
            <>
              <span className="mx-1 text-muted-foreground">…</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">{closeBr}</span>
              <span className="ml-1.5 text-[11.5px] italic text-muted-foreground">{count}</span>
              <span className="text-muted-foreground">{comma}</span>
            </>
          )}
        </span>
      </button>
      {open && (
        <>
          <div className="ml-[7px] border-l border-border/60 pl-[11px]">
            {entries.map(([k, v], i) => (
              <JsonNode key={k} name={isArr ? null : k} value={v} depth={depth + 1} last={i === entries.length - 1} />
            ))}
          </div>
          <div className="pl-[18px]">
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">{closeBr}</span>
            <span className="text-muted-foreground">{comma}</span>
          </div>
        </>
      )}
    </div>
  )
})

function Scalar({ value }: { value: unknown }) {
  if (value === null) return <span className="text-muted-foreground">null</span>
  switch (typeof value) {
    case 'string':
      return <span className="text-sky-600 dark:text-sky-300">"{value}"</span>
    case 'number':
      return <span className="text-violet-600 dark:text-violet-300">{value}</span>
    case 'boolean':
      return <span className={value ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{String(value)}</span>
    default:
      return <span className="text-muted-foreground">{String(value)}</span>
  }
}
