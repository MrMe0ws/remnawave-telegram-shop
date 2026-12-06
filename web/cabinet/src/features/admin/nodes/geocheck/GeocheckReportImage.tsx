import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * Вкладка «Отчёт»: картинка, которую нарисовала сама нода (SVG). Цвета у неё свои — тёмные,
 * перекрасить под тему нельзя; вокруг — рамка и кнопки кабинета. Масштаб: кнопки справа внизу,
 * сброс возвращает «по ширине окна» (но не крупнее 1:1).
 */

const MIN_ZOOM = 0.25
const MAX_ZOOM = 3
const STEP = 0.25

/** Размер SVG из атрибутов width/height или viewBox; null — не разобрали. */
export function svgSize(svgText: string): { w: number; h: number } | null {
  const head = svgText.slice(0, 2000)
  const tag = head.match(/<svg\b[^>]*>/i)?.[0]
  if (!tag) return null
  const num = (name: string) => {
    const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, 'i'))
    return m ? parseFloat(m[1]) : NaN
  }
  let w = num('width')
  let h = num('height')
  if (!(w > 0 && h > 0)) {
    const vb = tag.match(/\bviewBox\s*=\s*["']([^"']+)["']/i)?.[1]?.trim().split(/[\s,]+/).map(Number)
    if (vb && vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      w = vb[2]
      h = vb[3]
    }
  }
  return w > 0 && h > 0 ? { w, h } : null
}

/** base64 → текст SVG (UTF-8). */
export function decodeSvg(b64: string): string {
  try {
    const bin = atob(b64)
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return ''
  }
}

/** PNG из SVG в двойном размере: для «копировать» и «скачать». */
export function svgToPng(dataUrl: string, size: { w: number; h: number }, scale = 2): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(size.w * scale)
      canvas.height = Math.round(size.h * scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('no canvas'))
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png')
    }
    img.onerror = () => reject(new Error('svg load failed'))
    img.src = dataUrl
  })
}

export function GeocheckReportImage({ dataUrl, size, className }: { dataUrl: string; size: { w: number; h: number }; className?: string }) {
  const { t } = useTranslation()
  const boxRef = useRef<HTMLDivElement>(null)
  const [boxW, setBoxW] = useState(0)
  const [zoom, setZoom] = useState<number | null>(null)

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth))
    ro.observe(el)
    setBoxW(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const fit = useMemo(() => (boxW > 0 ? Math.min(1, (boxW - 2) / size.w) : 1), [boxW, size.w])
  // Пока пользователь не трогал масштаб, картинка следует за шириной окна.
  const scale = zoom ?? fit
  useEffect(() => setZoom(null), [dataUrl])

  const set = (z: number) => setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100)))

  return (
    <div className={cn('relative min-h-0', className)}>
      <div ref={boxRef} className="h-full overflow-auto overscroll-contain rounded-xl">
        <img
          src={dataUrl}
          alt={t('admin.nodes.geocheck.tabs.report')}
          draggable={false}
          className="mx-auto block max-w-none select-none"
          style={{ width: size.w * scale, height: size.h * scale }}
        />
      </div>
      <div className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-xl border border-border bg-card/95 p-1 shadow-lg backdrop-blur">
        <ZoomButton label={t('admin.nodes.geocheck.zoomIn')} onClick={() => set(scale + STEP)} disabled={scale >= MAX_ZOOM}>
          <ZoomIn className="size-4" aria-hidden />
        </ZoomButton>
        <ZoomButton label={t('admin.nodes.geocheck.zoomOut')} onClick={() => set(scale - STEP)} disabled={scale <= MIN_ZOOM}>
          <ZoomOut className="size-4" aria-hidden />
        </ZoomButton>
        <span className="mx-1 h-5 w-px bg-border" aria-hidden />
        <ZoomButton label={t('admin.nodes.geocheck.zoomReset')} onClick={() => setZoom(null)} disabled={zoom === null}>
          <RotateCcw className="size-4" aria-hidden />
        </ZoomButton>
      </div>
    </div>
  )
}

function ZoomButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  )
}
