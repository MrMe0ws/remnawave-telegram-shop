import type { AdminTariff } from '../hooks/useAdminTariffs'
import { STATS_ACCENT } from '../stats/utils/statsPalette'

/**
 * Графы столбца «Тариф» в «Пользователях»: «Триал», каждый тариф, «Без тарифа».
 * Ключ совпадает с фильтром `?tariff=` на сервере и с ключами счётчиков.
 */
export const TARIFF_BUCKET_TRIAL = 'trial'
export const TARIFF_BUCKET_NONE = 'none'

export const TARIFF_TRIAL_COLOR = STATS_ACCENT.amber
export const TARIFF_NONE_COLOR = '#6B7280'

// Янтарный занят триалом — тарифам его не даём, чтобы не путать.
const TARIFF_COLORS = [
  STATS_ACCENT.cyan,
  STATS_ACCENT.blue,
  STATS_ACCENT.green,
  STATS_ACCENT.violet,
  STATS_ACCENT.orange,
  STATS_ACCENT.red,
]

export interface TariffBucket {
  key: string
  /** id тарифа; у «Триала» и «Без тарифа» нет. */
  tariffId?: number
  label: string
  color: string
}

export function tariffDisplayName(tariff: AdminTariff): string {
  return tariff.name?.trim() || tariff.slug
}

/** Порядок как в настройках тарифов; цвет тарифа держится за его место в этом порядке. */
export function buildTariffBuckets(
  tariffs: AdminTariff[] | undefined,
  labels: { trial: string; none: string },
): TariffBucket[] {
  const sorted = [...(tariffs ?? [])].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
  return [
    { key: TARIFF_BUCKET_TRIAL, label: labels.trial, color: TARIFF_TRIAL_COLOR },
    ...sorted.map((tr, i) => ({
      key: String(tr.id),
      tariffId: tr.id,
      label: tariffDisplayName(tr),
      color: TARIFF_COLORS[i % TARIFF_COLORS.length],
    })),
    { key: TARIFF_BUCKET_NONE, label: labels.none, color: TARIFF_NONE_COLOR },
  ]
}

export function isTariffBucketKey(key: string | null | undefined): key is string {
  if (!key) return false
  return key === TARIFF_BUCKET_TRIAL || key === TARIFF_BUCKET_NONE || /^[1-9]\d*$/.test(key)
}
