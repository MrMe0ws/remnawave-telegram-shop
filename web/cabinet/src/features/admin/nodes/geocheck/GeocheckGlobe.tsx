import { useId } from 'react'

import { cn } from '@/lib/utils'

/**
 * Крутящийся глобус на время проверки. Цвет — акцент темы (currentColor от text-primary).
 * Вращение изображают меридианы: у каждого rx меняется по |cos| угла поворота (SMIL), три меридиана
 * сдвинуты на треть оборота. Сам шар слегка покачивается (geocheck-globe-float в index.css).
 */
export function GeocheckGlobe({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '')
  const shade = `gc-shade-${id}`
  const clip = `gc-clip-${id}`
  return (
    <div className={cn('geocheck-globe-float text-primary', className)} aria-hidden>
      <svg viewBox="0 0 100 100" className="size-full drop-shadow-[0_10px_24px_hsl(var(--primary)/0.35)]">
        <defs>
          <radialGradient id={shade} cx="35%" cy="30%" r="75%">
            <stop offset="0%" stopColor="white" stopOpacity="0.45" />
            <stop offset="55%" stopColor="white" stopOpacity="0.05" />
            <stop offset="100%" stopColor="black" stopOpacity="0.25" />
          </radialGradient>
          <clipPath id={clip}>
            <circle cx="50" cy="50" r="44" />
          </clipPath>
        </defs>
        <circle cx="50" cy="50" r="44" fill="currentColor" />
        <g clipPath={`url(#${clip})`} fill="none" stroke="white" strokeOpacity="0.92" strokeWidth="3.2" strokeLinecap="round">
          {/* Параллели: выгнуты к полюсам, как сетка на шаре */}
          <path d="M6 50h88" />
          <path d="M11.5 31c25-9 52-9 77 0" />
          <path d="M11.5 69c25 9 52 9 77 0" />
          {/* Меридианы: rx идёт по |cos| угла поворота, толщина линии при этом не меняется */}
          {[0, 1, 2].map((i) => (
            <ellipse key={i} cx="50" cy="50" rx="44" ry="44">
              <animate attributeName="rx" dur="3s" begin={`${-i}s`} repeatCount="indefinite" values="44.00;42.50;38.11;31.11;22.00;11.39;0.00;11.39;22.00;31.11;38.11;42.50;44.00" />
            </ellipse>
          ))}
        </g>
        <circle cx="50" cy="50" r="44" fill={`url(#${shade})`} />
        <circle cx="50" cy="50" r="44" fill="none" stroke="white" strokeOpacity="0.9" strokeWidth="3.2" />
      </svg>
    </div>
  )
}
