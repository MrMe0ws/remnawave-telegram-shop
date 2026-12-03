import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api'
import type { AdminOnboardingAction, AdminOnboardingDTO, AdminOnboardingNextItem } from '@/lib/types/admin'

export type OnboardingStepId = 'panel' | 'tariff' | 'payment' | 'trial' | 'test'

export interface OnboardingStep {
  id: OnboardingStepId
  done: boolean
}

export interface OnboardingView {
  data: AdminOnboardingDTO
  steps: OnboardingStep[]
  doneCount: number
  total: number
  /** Первый несделанный шаг: у него главная кнопка. */
  current: OnboardingStep | null
  /** Пять шагов пройдены (в том числе сервер уже перевёл карточку во вторую фазу). */
  allDone: boolean
  /** Вторая фаза: «Дальше стоит настроить». */
  nextPhase: boolean
  next: AdminOnboardingNextItem[]
  /** Пункты второй фазы, которые не сделаны и не пропущены. */
  nextLeft: number
}

const QUERY_KEY = ['admin-onboarding'] as const

/** Порядок шагов — как в макете: панель → тариф → оплата → триал → своя покупка. */
export function onboardingView(data: AdminOnboardingDTO): OnboardingView {
  const nextPhase = data.phase === 'next'
  const next = data.next ?? []
  const nextLeft = next.filter((n) => !n.done && !n.skipped).length
  if (nextPhase) {
    const ids: OnboardingStepId[] = ['panel', 'tariff', 'payment', 'trial', 'test']
    return {
      data,
      steps: ids.map((id) => ({ id, done: true })),
      doneCount: ids.length,
      total: ids.length,
      current: null,
      allDone: true,
      nextPhase,
      next,
      nextLeft,
    }
  }
  const steps: OnboardingStep[] = [
    { id: 'panel', done: data.panel },
    { id: 'tariff', done: data.tariff.state === 'ok' },
    { id: 'payment', done: data.payment },
    { id: 'trial', done: data.trial.decided },
    { id: 'test', done: data.test_purchase },
  ]
  const doneCount = steps.filter((s) => s.done).length
  return {
    data,
    steps,
    doneCount,
    total: steps.length,
    current: steps.find((s) => !s.done) ?? null,
    allDone: doneCount === steps.length,
    nextPhase,
    next,
    nextLeft,
  }
}

/**
 * «Первые шаги» нового админа. Состояние считает сервер; null — онбординга нет
 * (уже есть оплаты клиентов или его скрыли), и админка выглядит как раньше.
 */
export function useAdminOnboarding() {
  const query = useQuery<AdminOnboardingDTO>({
    queryKey: QUERY_KEY,
    queryFn: () => api.adminOnboarding(),
    // Галочки ставятся по реальному состоянию: после правки в соседнем разделе
    // вернулись на «Обзор» — карточка должна это увидеть сразу. Каждая страница
    // монтирует свой layout, поэтому запрос и так идёт по одному на переход.
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: 1,
  })
  const view = query.data?.active ? onboardingView(query.data) : null
  return { ...query, view }
}

export function useAdminOnboardingAction() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (action: AdminOnboardingAction) => api.adminOnboardingAction(action),
    onSuccess: (data, action) => {
      queryClient.setQueryData(QUERY_KEY, data)
      if (action === 'create_tariff') void queryClient.invalidateQueries({ queryKey: ['admin-tariffs'] })
    },
  })
}
