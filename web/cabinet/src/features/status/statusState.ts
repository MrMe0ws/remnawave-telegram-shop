import type { TFunction } from 'i18next'

import type { StatusMapNode } from '@/features/landing/components/StatusMap'

export type RowState = 'up' | 'partial' | 'down'

/**
 * Что писать в колонке «Из мира». Состояние считает сервер (панель + зонды + выход каскада),
 * здесь оно только показывается. Пока замера нет и строку меряют внешние зонды — null («Ещё считаем»).
 */
export function displayState(node: Pick<StatusMapNode, 'state' | 'probe' | 'no_probe'>): RowState | null {
  // Замера ещё нет, но панель уже сказала «не работает» — это известно и без зондов.
  if (!node.probe && !node.no_probe) return node.state === 'down' ? 'down' : null
  return node.state === 'up' || node.state === 'partial' || node.state === 'down' ? node.state : null
}

/** Итог по всем серверам: ключ заголовка (allUp, somePartial…) одинаковый у /status, кабинета и поддержки. */
export type StatusLevel = 'allUp' | 'somePartial' | 'someDown' | 'allDown'

export interface StatusSummary {
  level: StatusLevel
  tone: RowState
}

/**
 * Плашка берёт худшее из строк: хоть один «Недоступен» — красная, хоть один «Частично» — оранжевая.
 * Строки, по которым ещё считаем, не учитываются.
 */
export function summarizeStatus(nodes: Pick<StatusMapNode, 'state' | 'probe' | 'no_probe'>[]): StatusSummary {
  const known = nodes.map(displayState).filter((state): state is RowState => state !== null)
  const down = known.filter((state) => state === 'down').length
  const partial = known.filter((state) => state === 'partial').length
  if (down > 0 && down === known.length) return { level: 'allDown', tone: 'down' }
  if (down > 0) return { level: 'someDown', tone: 'down' }
  if (partial > 0) return { level: 'somePartial', tone: 'partial' }
  return { level: 'allUp', tone: 'up' }
}

/**
 * Цвет колонки «Из России» по последнему замеру.
 * Обычный сервер: цвет решает бэкенд (russia_state): порог знает он.
 * Операторы белых списков: все — зелёный, никто — красный, часть — оранжевый.
 */
export function russiaTone(ok: number, total: number, whitelist: boolean, russiaState?: RowState): RowState {
  if (whitelist) {
    if (ok >= total) return 'up'
    return ok === 0 ? 'down' : 'partial'
  }
  return russiaState ?? (ok === 0 ? 'down' : 'up')
}

/** Подпись к цвету колонки «Из России» / «Белые списки». */
export function russiaLabel(t: TFunction, tone: RowState, whitelist: boolean): string {
  if (tone === 'partial') return t('landing.status.russiaPartial')
  if (tone === 'down') return whitelist ? t('landing.status.hitDown') : t('landing.status.russiaDown')
  return whitelist ? t('landing.status.whitelistUp') : t('landing.status.russiaUp')
}
