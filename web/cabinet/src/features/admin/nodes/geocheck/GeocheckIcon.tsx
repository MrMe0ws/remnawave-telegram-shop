import { forwardRef } from 'react'
import type { LucideProps } from 'lucide-react'

/**
 * Значок GeoCheck: сложенная карта с лупой. В lucide 0.475 такого нет, рисуем в его стиле
 * (сетка 24, обводка currentColor), чтобы стоять в ряду с соседними значками окна ноды.
 */
export const GeocheckIcon = forwardRef<SVGSVGElement, LucideProps>(function GeocheckIcon(
  { size = 24, strokeWidth = 2, className, ...rest },
  ref,
) {
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...rest}
    >
      <path d="M11 18 9 17l-6 3V7l6-3 6 3 6-3v7.5" />
      <path d="M9 4v13" />
      <path d="M15 7v5" />
      <circle cx="16.5" cy="17.5" r="2.5" />
      <path d="m18.5 19.5 2.5 2.5" />
    </svg>
  )
})
