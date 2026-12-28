import type { TFunction } from 'i18next'

const INVOICE_TYPE_KEYS: Record<string, string> = {
  crypto: 'admin.users.invoiceTypes.crypto',
  yookasa: 'admin.users.invoiceTypes.yookasa',
  telegram: 'admin.users.invoiceTypes.telegram',
  tribute: 'admin.users.invoiceTypes.tribute',
  plt_sbp: 'admin.users.invoiceTypes.pltSbp',
  plt_cards: 'admin.users.invoiceTypes.pltCards',
  plt_acq: 'admin.users.invoiceTypes.pltAcq',
  plt_ww: 'admin.users.invoiceTypes.pltWw',
  plt_crypto: 'admin.users.invoiceTypes.pltCrypto',
  cispay: 'admin.users.invoiceTypes.cispay',
  csp_sbp: 'admin.users.invoiceTypes.cspSbp',
  csp_card: 'admin.users.invoiceTypes.cspCard',
  csp_crypto: 'admin.users.invoiceTypes.cspCrypto',
  anore: 'admin.users.invoiceTypes.anore',
  anr_sbp: 'admin.users.invoiceTypes.anrSbp',
  anr_card: 'admin.users.invoiceTypes.anrCard',
  anr_crypto: 'admin.users.invoiceTypes.anrCrypto',
  heleket: 'admin.users.invoiceTypes.heleket',
}

export function formatInvoiceType(type: string, t: TFunction): string {
  const key = INVOICE_TYPE_KEYS[type]
  return key ? t(key) : type
}
