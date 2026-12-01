import { useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Check, Pencil, X } from 'lucide-react'

import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { checkoutMethodMeta } from '@/features/checkout/paymentMethods'
import type { AdminBotSettingsDTO } from '@/lib/types/admin'
import { cn } from '@/lib/utils'
import { useAdminBotSettings, useAdminBotSettingsPatch } from '../hooks/useAdminBotSettings'
import { useAdminToast } from '../hooks/useAdminToast'

/** Настройка со своими названиями кнопок оплаты в кабинете: JSON {id кнопки: название}. */
export const PAYMENT_METHOD_LABELS_KEY = 'CABINET_PAYMENT_METHOD_LABELS'

/** Совпадает с config.PaymentMethodLabelMaxRunes на бэкенде. */
const LABEL_MAX_LEN = 40

const QUERY_KEY = ['admin-bot-settings']

const iconButton =
  'inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors disabled:pointer-events-none disabled:opacity-50'

function parseLabels(value: string | undefined): Record<string, string> {
  if (!value?.trim()) return {}
  try {
    const raw = JSON.parse(value) as unknown
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'string' && v.trim()) out[k] = v.trim()
    }
    return out
  } catch {
    return {}
  }
}

function labelsFrom(data: AdminBotSettingsDTO | undefined): Record<string, string> {
  for (const g of data?.groups ?? []) {
    const f = g.fields.find((x) => x.key === PAYMENT_METHOD_LABELS_KEY)
    if (f) return parseLabels(f.value)
  }
  return {}
}

/** Названия кнопок оплаты, сохранённые на сервере. */
export function useAdminPaymentMethodLabels(): Record<string, string> {
  const { data } = useAdminBotSettings()
  return labelsFrom(data)
}

/**
 * Название кнопки способа оплаты с карандашом — как переименование устройства в
 * «Мои устройства»: карандаш превращает название в поле ввода, галочка
 * сохраняет, крестик отменяет (Enter и Esc — то же самое). Сохраняется сразу,
 * отдельным PATCH одной настройки CABINET_PAYMENT_METHOD_LABELS.
 *
 * Возвращает два соседних блока для flex-строки: текст (растягивается) и
 * кнопки; переключатель строка рисует сама, он идёт следом.
 *
 * `label` — название в админке, которое показывается, пока своего нет; в поле
 * при правке подставляется то, что покупатель видит по умолчанию.
 */
export function AdminMethodNameEditor({
  id,
  label,
  hint,
  badge,
  disabled,
  labelClassName,
}: {
  /** Id кнопки кабинета: «yookassa:sbp», «platega_sbp», «telegram»… */
  id: string
  label: string
  hint?: ReactNode
  badge?: ReactNode
  disabled?: boolean
  labelClassName?: string
}) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const { showSuccess, showError } = useAdminToast()
  const patch = useAdminBotSettingsPatch()
  const saved = useAdminPaymentMethodLabels()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  const custom = saved[id] ?? ''
  // Название по умолчанию — русское: свои названия кабинет показывает только в русском интерфейсе.
  const tRu = i18n.getFixedT('ru')
  const defaultName = checkoutMethodMeta(id, (k) => tRu(k)).label
  const busy = patch.isPending

  async function persist(next: string) {
    // Берём свежий список из кэша: соседняя строка могла сохраниться только что.
    const current = labelsFrom(queryClient.getQueryData<AdminBotSettingsDTO>(QUERY_KEY))
    const map = { ...current }
    if (next) map[id] = next
    else delete map[id]
    const sorted = Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    const value = Object.keys(sorted).length > 0 ? JSON.stringify(sorted) : ''
    try {
      await patch.mutateAsync({ [PAYMENT_METHOD_LABELS_KEY]: value })
      // Кэш обновляем сразу, не дожидаясь перечитывания: следующая правка начнётся с него.
      queryClient.setQueryData<AdminBotSettingsDTO>(QUERY_KEY, (old) =>
        old
          ? {
              ...old,
              groups: old.groups.map((g) => ({
                ...g,
                fields: g.fields.map((f) => (f.key === PAYMENT_METHOD_LABELS_KEY ? { ...f, value } : f)),
              })),
            }
          : old,
      )
      showSuccess(t(next ? 'admin.settings.methodLabels.saved' : 'admin.settings.methodLabels.reset'))
      setEditing(false)
    } catch (err) {
      showError(err)
    }
  }

  function startEdit() {
    setDraft(custom || defaultName)
    setEditing(true)
  }

  function cancelEdit() {
    if (busy) return
    setEditing(false)
  }

  function save() {
    const name = draft.trim()
    // Ввели название по умолчанию или стёрли поле — своё больше не нужно.
    const next = name === defaultName ? '' : name
    if (next === custom) {
      setEditing(false)
      return
    }
    void persist(next)
  }

  const showDefaultNote = editing || custom !== ''

  return (
    <>
      <div className="min-w-0 flex-1">
        {editing ? (
          <Input
            autoFocus
            value={draft}
            maxLength={LABEL_MAX_LEN}
            disabled={busy}
            placeholder={defaultName}
            aria-label={t('admin.settings.methodLabels.inputLabel')}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                save()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                cancelEdit()
              }
            }}
            className="h-9"
          />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn('min-w-0 break-words text-sm font-medium leading-snug', labelClassName)}>
              {custom || label}
            </span>
            {badge}
            {/* Телефон: карандаш рядом с названием, иначе колонке текста не хватает ширины. */}
            <button
              type="button"
              disabled={disabled || busy}
              onClick={startEdit}
              aria-label={t('admin.settings.methodLabels.edit')}
              title={t('admin.settings.methodLabels.edit')}
              className={cn(iconButton, 'size-7 -my-1 hover:bg-primary/10 hover:text-primary sm:hidden')}
            >
              <Pencil className="size-3.5" />
            </button>
          </div>
        )}
        {hint != null && !editing && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
        {showDefaultNote && (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            <span>{t('admin.settings.methodLabels.default', { name: defaultName })}</span>
            {custom !== '' && (
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => void persist('')}
                className="inline-flex items-center gap-1 rounded text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                {busy && !editing && <Spinner className="size-3 border-[1.5px]" />}
                {t('admin.settings.methodLabels.resetButton')}
              </button>
            )}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center">
        {editing ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={save}
              aria-label={t('admin.settings.methodLabels.save')}
              title={t('admin.settings.methodLabels.save')}
              aria-busy={busy || undefined}
              className={cn(iconButton, 'hover:bg-emerald-500/10 hover:text-emerald-500', busy && '!opacity-100')}
            >
              {busy ? <Spinner /> : <Check className="size-4" />}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={cancelEdit}
              aria-label={t('admin.settings.methodLabels.cancel')}
              title={t('admin.settings.methodLabels.cancel')}
              className={cn(iconButton, 'hover:bg-muted hover:text-foreground')}
            >
              <X className="size-4" />
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={disabled || busy}
            onClick={startEdit}
            aria-label={t('admin.settings.methodLabels.edit')}
            title={t('admin.settings.methodLabels.edit')}
            className={cn(iconButton, 'hover:bg-primary/10 hover:text-primary max-sm:hidden')}
          >
            <Pencil className="size-4" />
          </button>
        )}
      </div>
    </>
  )
}
