import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Clock, LinkIcon, Loader2, type LucideIcon } from 'lucide-react'

import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { PayButtonInline } from '@/features/checkout/checkoutShared'
import { PaymentMethodPicker } from '@/features/checkout/PaymentMethodPicker'
import { useCheckoutMethod } from '@/features/checkout/paymentMethods'
import { api, ApiError, isMethodNotAvailableForAmount, type PayLinkView } from '@/lib/api'
import { formatNumber } from '@/lib/format'
import { useErrorHaptic } from '@/lib/haptic'
import { reservePaymentWindow } from '@/lib/payment-window'

/** Отметка «ушёл в кассу»: переживает возврат в эту же вкладку по return_url. */
const waitingKey = (token: string) => `cabinet_pay_link_waiting:${token}`

function readWaiting(token: string): boolean {
  try {
    return sessionStorage.getItem(waitingKey(token)) === '1'
  } catch {
    return false
  }
}

function saveWaiting(token: string) {
  try {
    sessionStorage.setItem(waitingKey(token), '1')
  } catch {
    /* хранилище закрыто — подсказки после возврата не будет, оплате это не мешает */
  }
}

/**
 * Оплата чужой подписки по ссылке от поддержки: /pay/:token.
 *
 * Без входа и без меню кабинета: у плательщика может не быть аккаунта, а если
 * есть — платит он всё равно не за себя.
 */
export default function PayLinkPage() {
  const { token = '' } = useParams<{ token: string }>()
  const { t } = useTranslation()

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['pay-link', token],
    queryFn: () => api.payLink(token),
    // Пока ссылка открыта, ждём оплату: вернуться могли и в эту вкладку, и в другую.
    refetchInterval: (q) => (q.state.data?.state === 'active' ? 5000 : false),
    retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 2,
  })

  let body
  if (isLoading) {
    body = (
      <div className="space-y-4" aria-hidden>
        <Skeleton className="h-44 w-full rounded-[20px]" />
        <Skeleton className="h-40 w-full rounded-[20px]" />
      </div>
    )
  } else if (!data) {
    const missing = error instanceof ApiError && error.status === 404
    body = (
      <Notice
        icon={LinkIcon}
        title={t(missing ? 'payLink.notFound' : 'payLink.loadError')}
        text={t(missing ? 'payLink.askNew' : 'payLink.loadErrorHint')}
      >
        {!missing && (
          <Button className="w-full" loading={isFetching} onClick={() => void refetch()}>
            {t('payLink.retry')}
          </Button>
        )}
      </Notice>
    )
  } else if (data.state === 'paid') {
    body = <Paid data={data} />
  } else if (data.state === 'active' && data.quote) {
    body = <PayForm token={token} data={data} />
  } else {
    const title =
      data.state === 'expired' ? 'payLink.expired' : data.state === 'revoked' ? 'payLink.revoked' : 'payLink.unavailable'
    body = <Notice icon={Clock} title={t(title)} text={t('payLink.askNew')} />
  }

  return (
    <div className="min-h-screen bg-background px-3 py-6 sm:px-4 sm:py-10">
      <div className="mx-auto mb-5 flex w-full max-w-lg justify-center">
        <Logo size="sm" />
      </div>
      <main className="mx-auto w-full max-w-lg">{body}</main>
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="m-0 min-w-0 text-right font-medium [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

function OrderRows({ data }: { data: PayLinkView }) {
  const { t } = useTranslation()
  const q = data.quote
  return (
    <>
      {data.recipient && <Row label={t('payLink.recipient')}>{data.recipient}</Row>}
      {q?.tariff_name && <Row label={t('payLink.tariff')}>{q.tariff_name}</Row>}
      {q && <Row label={t('payLink.period')}>{t('payLink.months', { count: q.months })}</Row>}
      {q?.extra_hwid ? <Row label={t('payLink.extraDevices')}>+{q.extra_hwid}</Row> : null}
    </>
  )
}

function PayForm({ token, data }: { token: string; data: PayLinkView }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const quote = data.quote!
  const picker = useCheckoutMethod({ guest: true, amountRub: quote.amount_rub })
  const [loading, setLoading] = useState(false)
  const [waiting, setWaiting] = useState(() => readWaiting(token))
  const [error, setError] = useState<string | null>(null)
  useErrorHaptic(error)

  const amount = `${formatNumber(quote.amount_rub)} ₽`
  const discount = quote.base_amount_rub - quote.amount_rub

  async function handlePay() {
    if (!picker.provider) return
    setError(null)
    setLoading(true)
    // До первого await: иначе Safari заблокирует вкладку оплаты.
    const payWindow = reservePaymentWindow()
    try {
      const res = await api.payLinkCheckout(token, picker.provider, picker.yookassaMethod)
      saveWaiting(token)
      setWaiting(true)
      payWindow.go(res.payment_url)
    } catch (err) {
      payWindow.cancel()
      const status = err instanceof ApiError ? err.status : 0
      if (status === 409) {
        // Пока выбирали способ, ссылку оплатили или закрыли — покажем, что с ней стало.
        void qc.invalidateQueries({ queryKey: ['pay-link', token] })
      }
      setError(
        status === 429
          ? t('errors.tooManyRequests')
          : status === 409
            ? t('payLink.closed')
            : isMethodNotAvailableForAmount(err)
              ? t('checkout.methodNotAvailableForAmount')
              : status === 400
                ? t('checkout.notAvailable')
                : t('errors.unknown'),
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-5">
          <h1 className="text-xl font-semibold">{t('payLink.title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('payLink.subtitle')}</p>
          <dl className="mt-4 border-t border-border pt-3">
            <OrderRows data={data} />
            {discount > 0 && <Row label={t('payLink.discount')}>−{formatNumber(discount)} ₽</Row>}
          </dl>
          <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-border pt-3">
            <span className="text-sm font-medium">{t('payLink.total')}</span>
            <span className="font-heading text-2xl font-extrabold tabular-nums">{amount}</span>
          </div>
        </CardContent>
      </Card>

      <PaymentMethodPicker
        methods={picker.methods}
        method={picker.method}
        initialId={picker.initial.id}
        initialSource={picker.initial.source}
        loading={picker.loading}
        onSelect={picker.setMethod}
      />

      {waiting && (
        <p role="status" className="flex items-start gap-2.5 rounded-[16px] border border-primary/30 bg-primary/[0.07] px-4 py-3 text-sm">
          <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" aria-hidden />
          {t('payLink.waiting')}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <PayButtonInline
        label={`${t('checkout.pay')} ${amount}`}
        disabled={!picker.method || loading}
        loading={loading}
        onPay={() => void handlePay()}
      />
    </div>
  )
}

function Paid({ data }: { data: PayLinkView }) {
  const { t } = useTranslation()
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 px-5 py-8 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15">
          <CheckCircle2 size={36} className="text-emerald-500" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="text-lg font-semibold">{t('payLink.paid')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('payLink.paidHint')}</p>
        </div>
        <dl className="w-full border-t border-border pt-3">
          <OrderRows data={data} />
          {data.paid_amount != null && (
            <Row label={t('payLink.paidAmount')}>{formatNumber(data.paid_amount)} ₽</Row>
          )}
        </dl>
      </CardContent>
    </Card>
  )
}

function Notice({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon: LucideIcon
  title: string
  text: string
  children?: React.ReactNode
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 px-5 py-8 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-muted">
          <Icon size={30} className="text-muted-foreground" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="text-lg font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{text}</p>
        </div>
        {children}
      </CardContent>
    </Card>
  )
}
