import type { AppConfig, AppGuide, GuideStep, LText } from '@/features/connections/guide/types'
import { isOff } from '@/features/connections/guide/visibility'

/**
 * Черновик гайда подключения (app-config) для редактора в админке.
 *
 * У каждого приложения свой `key`: id приложения может повторяться на разных ОС
 * и меняться прямо в редакторе, а списку для перетаскивания нужен постоянный ключ.
 * В файл ключ не попадает — `fromDraft` собирает тот же формат subscription-page.
 */
export type DraftApp = { key: string; app: AppGuide }
export type GuideDraft = {
  /** Всё, кроме platforms (config.branding, additionalLocales и т.п.) — как пришло. */
  rest: Record<string, unknown>
  /** Порядок ОС как в файле: кабинет показывает их в том же порядке. */
  order: string[]
  platforms: Record<string, DraftApp[]>
}

export type StepKey = 'installationStep' | 'addSubscriptionStep' | 'additionalAfterAddSubscriptionStep' | 'connectAndUseStep'
export const STEP_KEYS: StepKey[] = ['installationStep', 'addSubscriptionStep', 'additionalAfterAddSubscriptionStep', 'connectAndUseStep']
/** Шаги, которых может не быть: «если не добавилась» и «включение». */
export const OPTIONAL_STEPS: StepKey[] = ['additionalAfterAddSubscriptionStep', 'connectAndUseStep']

/** ОС, которые понимает кабинет, в привычном порядке. */
export const KNOWN_PLATFORMS = ['ios', 'android', 'macos', 'windows', 'linux', 'androidTV', 'appleTV'] as const
export const PLATFORM_TITLE: Record<string, string> = {
  ios: 'iOS',
  android: 'Android',
  macos: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
  androidTV: 'Android TV',
  appleTV: 'Apple TV',
}
export const platformTitle = (os: string) => PLATFORM_TITLE[os] || os
export const isKnownPlatform = (os: string) => (KNOWN_PLATFORMS as readonly string[]).includes(os)

export const LANGS = ['ru', 'en'] as const
export type EditLang = (typeof LANGS)[number]

let seq = 0
export const newKey = () => `a${++seq}`

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

export function toDraft(cfg: AppConfig): GuideDraft {
  const { platforms, ...rest } = clone(cfg) as AppConfig & Record<string, unknown>
  const src = (platforms || {}) as Record<string, AppGuide[]>
  const order = Object.keys(src)
  for (const os of KNOWN_PLATFORMS) if (!order.includes(os)) order.push(os)
  const out: Record<string, DraftApp[]> = {}
  for (const os of order) out[os] = (Array.isArray(src[os]) ? src[os] : []).map((app) => ({ key: newKey(), app }))
  return { rest, order, platforms: out }
}

/** Пустые ОС в файл не пишем: кабинет их всё равно не показывает. */
export function fromDraft(d: GuideDraft): AppConfig {
  const platforms: Record<string, AppGuide[]> = {}
  for (const os of d.order) {
    const apps = d.platforms[os] || []
    if (apps.length) platforms[os] = apps.map((x) => cleanApp(x.app))
  }
  return { ...(d.rest as Omit<AppConfig, 'platforms'>), platforms } as AppConfig
}

/** Убираем пустые языки и пустые title/description, чтобы файл не обрастал мусором. */
function cleanApp(app: AppGuide): AppGuide {
  const out = clone(app) as AppGuide & Record<string, unknown>
  out.name = out.name.trim()
  out.id = out.id.trim()
  if (typeof out.urlScheme === 'string') {
    out.urlScheme = out.urlScheme.trim()
    if (!out.urlScheme) delete out.urlScheme
  }
  for (const k of STEP_KEYS) {
    const st = out[k] as GuideStep | undefined
    if (!st) continue
    cleanText(st, 'title')
    cleanText(st, 'description')
    if (st.buttons) {
      st.buttons = st.buttons.map((b) => ({ ...b, buttonLink: b.buttonLink.trim() }))
      if (!st.buttons.length) delete st.buttons
    }
    // Выключенный пустой шаг хранить незачем: включат — появится такой же пустой.
    if (OPTIONAL_STEPS.includes(k) && isOff(st) && Object.keys(st).length === 1) delete out[k]
  }
  return out
}

function cleanText(st: GuideStep, field: 'title' | 'description') {
  const t = st[field]
  if (!t) return
  for (const l of Object.keys(t)) if (!t[l]?.trim()) delete t[l]
  if (!Object.keys(t).length) delete st[field]
}

export const draftSignature = (d: GuideDraft) => JSON.stringify(fromDraft(d))

/* ── Включено / выключено ───────────────────────────────── */

/** Включённое — без поля в файле, чтобы он не отличался от обычного шаблона. */
export function withOff<T extends { disabled?: boolean }>(x: T, off: boolean): T {
  const next = { ...x }
  if (off) next.disabled = true
  else delete next.disabled
  return next
}

export const visibleCount = (apps: DraftApp[] | undefined) => (apps || []).filter((a) => !isOff(a.app)).length

/** Приложения есть, но выключены все на всех ОС: клиент увидел бы ошибку вместо гайда. */
export function allOff(d: GuideDraft): boolean {
  const lists = Object.values(d.platforms)
  return lists.some((l) => l.length) && !lists.some((l) => visibleCount(l))
}

/* ── Тексты ─────────────────────────────────────────────── */

export function textIn(t: LText | undefined, lang: string): string {
  return (t && t[lang]) || ''
}
/** Что увидит клиент: свой язык, иначе русский, иначе любой. */
export function textAny(t: LText | undefined, lang: string): string {
  if (!t) return ''
  return t[lang] || t.ru || t.en || Object.values(t).find(Boolean) || ''
}
export function withText(t: LText | undefined, lang: string, value: string): LText {
  const next = { ...(t || {}) } as LText
  if (value) next[lang] = value
  else delete next[lang]
  return next
}

/** Есть ли у приложения тексты, где на этом языке пусто, а на другом заполнено. */
export function missingLang(app: AppGuide, lang: string): boolean {
  for (const k of STEP_KEYS) {
    const st = app[k]
    if (!st) continue
    const texts: (LText | undefined)[] = [st.title, st.description, ...(st.buttons || []).map((b) => b.buttonText)]
    if (texts.some((t) => t && Object.values(t).some(Boolean) && !t[lang])) return true
  }
  return false
}

/* ── Ссылки и проверки ───────────────────────────────────── */

/** Как на сервере: http(s), tg и схемы приложений; javascript:/data: — нет. */
export function linkOk(link: string): boolean {
  const s = link.trim()
  if (!s || s.length > 2048) return false
  const m = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(s)
  if (!m) return false
  return !['javascript', 'data', 'vbscript', 'file'].includes(m[1].toLowerCase())
}

export function slugify(name: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya',
  }
  const s = [...name.toLowerCase()].map((c) => map[c] ?? c).join('')
  return s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'app'
}

export function uniqueId(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base
  for (let i = 2; ; i++) if (!taken.includes(`${base}-${i}`)) return `${base}-${i}`
}

export type GuideIssue = { os: string; key: string; field: string; code: IssueCode }
export type IssueCode = 'name' | 'id' | 'idDup' | 'scheme' | 'link'

/** Ошибки, с которыми сервер гайд не сохранит. field — путь поля для подсветки. */
export function draftIssues(d: GuideDraft): GuideIssue[] {
  const out: GuideIssue[] = []
  for (const os of d.order) {
    const seen = new Map<string, number>()
    for (const { app } of d.platforms[os] || []) {
      const id = app.id.trim()
      if (id) seen.set(id, (seen.get(id) || 0) + 1)
    }
    for (const { key, app } of d.platforms[os] || []) {
      const push = (field: string, code: IssueCode) => out.push({ os, key, field, code })
      if (!app.name.trim()) push('name', 'name')
      if (!app.id.trim()) push('id', 'id')
      else if ((seen.get(app.id.trim()) || 0) > 1) push('id', 'idDup')
      if (app.urlScheme?.trim() && !linkOk(app.urlScheme)) push('urlScheme', 'scheme')
      for (const k of STEP_KEYS) {
        ;(app[k]?.buttons || []).forEach((b, i) => {
          if (!linkOk(b.buttonLink)) push(`${k}.buttons.${i}`, 'link')
        })
      }
    }
  }
  return out
}

/* ── Загрузка файла ─────────────────────────────────────── */

export type ImportCheck = {
  ok: boolean
  platforms: number
  apps: number
  broken: string[]
  unknown: string[]
  noEn: number
}

/** Проверка загружаемого файла: формат subscription-page и обязательные поля. */
export function checkImport(raw: unknown): ImportCheck | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const p = (raw as { platforms?: unknown }).platforms
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null
  const res: ImportCheck = { ok: true, platforms: 0, apps: 0, broken: [], unknown: [], noEn: 0 }
  for (const [os, list] of Object.entries(p as Record<string, unknown>)) {
    if (!Array.isArray(list)) {
      res.broken.push(platformTitle(os))
      continue
    }
    res.platforms++
    if (!isKnownPlatform(os)) res.unknown.push(os)
    for (const a of list as Partial<AppGuide>[]) {
      res.apps++
      const name = typeof a?.name === 'string' && a.name.trim() ? a.name : '—'
      const badButtons = STEP_KEYS.some((k) => (a?.[k]?.buttons || []).some((b) => !b || typeof b.buttonLink !== 'string' || !linkOk(b.buttonLink)))
      if (
        typeof a?.id !== 'string' || !a.id.trim() ||
        typeof a?.name !== 'string' || !a.name.trim() ||
        !a.installationStep || !a.addSubscriptionStep || badButtons ||
        (a.urlScheme && !linkOk(a.urlScheme))
      ) {
        res.broken.push(`${platformTitle(os)} › ${name}`)
        continue
      }
      const d = a.installationStep?.description
      if (d && Object.values(d).some(Boolean) && !d.en) res.noEn++
    }
  }
  res.ok = res.broken.length === 0
  return res
}

/* ── Новые приложения ───────────────────────────────────── */

export function emptyApp(name: string, id: string): AppGuide {
  return { id, name, installationStep: {}, addSubscriptionStep: {} }
}

export function copyApp(app: AppGuide): AppGuide {
  return clone(app)
}
