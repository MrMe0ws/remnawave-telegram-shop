import type { AppConfig, AppGuide, GuideStep } from './types'

/** Выключено в админке: остаётся в гайде, но клиенту не показывается. */
export const isOff = (x: { disabled?: boolean } | undefined): boolean => x?.disabled === true

function visibleStep(st: GuideStep): GuideStep {
  return st.buttons?.some(isOff) ? { ...st, buttons: st.buttons.filter((b) => !isOff(b)) } : st
}

/**
 * Приложение без выключенных кнопок и необязательных шагов. Установку и
 * добавление подписки выключить нельзя: без них гида нет.
 */
export function visibleApp(app: AppGuide): AppGuide {
  const out: AppGuide = { ...app }
  if (out.installationStep) out.installationStep = visibleStep(out.installationStep)
  if (out.addSubscriptionStep) out.addSubscriptionStep = visibleStep(out.addSubscriptionStep)
  for (const k of ['additionalAfterAddSubscriptionStep', 'connectAndUseStep'] as const) {
    const st = out[k]
    if (!st) continue
    if (isOff(st)) delete out[k]
    else out[k] = visibleStep(st)
  }
  return out
}

/** Гайд, каким его видит клиент. */
export function visibleConfig(cfg: AppConfig): AppConfig {
  const platforms: AppConfig['platforms'] = {}
  for (const [os, apps] of Object.entries(cfg.platforms || {})) {
    if (Array.isArray(apps)) platforms[os] = apps.filter((a) => !isOff(a)).map(visibleApp)
  }
  return { ...cfg, platforms }
}
