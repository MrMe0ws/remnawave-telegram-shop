/**
 * DTO для admin API (`/cabinet/api/admin/*`).
 * Синхронизированы с Go handlers в internal/cabinet/http/handlers/admin_*.go
 */

export interface AdminBootstrapDTO {
  sales_mode: string
  loyalty_enabled: boolean
  /** false при PARTNER_PROGRAM_ENABLED=false — раздел «Партнёры» скрыт. */
  partner_enabled?: boolean
  fortune_enabled: boolean
  /** Версия сборки: «5.3.0» для релиза, «dev-2fdc211» для main. */
  version?: string
  commit?: string
}

export interface AdminStatsDTO {
  captured_at: string
  total_customers: number
  active_subscriptions: number
  new_today: number
  new_week: number
  new_month: number
  new_prev_month: number
  new_half_year: number
  new_year: number
  trial_active: number
  paid_active: number
  inactive: number
  inactive_paid: number
  inactive_unpaid: number
  sales_sub_today: number
  sales_sub_week: number
  sales_sub_month: number
  sales_sub_prev_month: number
  sales_sub_half_year: number
  sales_sub_year: number
  revenue_month_rub: number
  revenue_today_rub: number
  revenue_week_rub: number
  revenue_half_year_rub: number
  revenue_year_rub: number
  revenue_all_time_rub: number
  revenue_subs_month_rub: number
  transactions_today: number
  transactions_week: number
  transactions_month: number
  transactions_half_year: number
  transactions_year: number
  unique_payers_day: number
  unique_payers_week: number
  unique_payers_month: number
  unique_payers_half_year: number
  unique_payers_year: number
  payment_rub_by_invoice: Record<string, number>
  distinct_referrers: number
  active_referrers: number
  ref_bonus_days_all: number
  ref_bonus_days_today: number
  ref_bonus_days_week: number
  ref_bonus_days_month: number
  ref_bonus_days_half_year: number
  ref_bonus_days_year: number
  top_referrers: {
    referrer_id: number
    customer_id: number
    telegram_username?: string | null
    nickname?: string | null
    referees: number
    paid_referees: number
    revenue_rub: number
    bonus_days: number
  }[]
  tariff_breakdown: {
    tariff_id: number
    display_name: string
    sales_today: number
    sales_week: number
    sales_month: number
    sales_half_year: number
    sales_year: number
    subs_revenue_month: number
    revenue_today: number
    revenue_week: number
    revenue_half_year: number
    revenue_year: number
    revenue_all: number
    active_paid_users: number
  }[]
}

export interface AdminBandwidthDTO {
  /** Панель отдаёт уже отформатированные строки: «287.01 GiB», «-162.73 GiB». */
  current: string
  previous: string
  difference: string
}

/** Пункт «Требует внимания» из «Мониторинга»: горит сейчас (incident) или дело на дни (task). */
export interface AdminAttentionItemDTO {
  /** node_down | panel_down | support_waiting | support_undelivered */
  key: string
  kind: 'incident' | 'task'
  severity: 'crit' | 'warn'
  count: number
  since?: string
  params?: Record<string, string | number>
}

/** Что админ уже прочитал и скрыл в «Требует внимания»: хранится на сервере по аккаунту. */
/** «Первые шаги» нового админа (GET /admin/onboarding). */
export interface AdminOnboardingDTO {
  /** Показывать онбординг: нет оплат от клиентов и его не скрыли. */
  active: boolean
  hidden: boolean
  client_paid: boolean
  panel: boolean
  tariff: {
    /** none — тарифов нет; auto — только авто-«Стандарт», его не правили; ok — готово. */
    state: 'none' | 'auto' | 'ok'
    id?: number
    /** Цены авто-«Стандарта» в ₽ за 1/3/6/12 мес. */
    prices?: number[]
  }
  payment: boolean
  trial: { decided: boolean; enabled: boolean; days: number; traffic_gb: number }
  test_purchase: boolean
  /** steps — пять шагов до первой оплаты; next — пройдены, идёт «Дальше стоит настроить». */
  phase?: 'steps' | 'next'
  next?: AdminOnboardingNextItem[]
}

export type AdminOnboardingNextId = 'status' | 'alerts' | 'moynalog' | 'links' | 'backup'

export interface AdminOnboardingNextItem {
  id: AdminOnboardingNextId
  done: boolean
  /** Админ нажал «Не нужно». */
  skipped: boolean
}

export type AdminOnboardingAction =
  | 'hide'
  | 'keep_trial'
  | 'create_tariff'
  | 'backup_done'
  | `skip:${AdminOnboardingNextId}`
  | `unskip:${AdminOnboardingNextId}`

export interface AdminAttentionDismissedDTO {
  key: string
  /** Сколько было, когда скрыли: выросло — пункт возвращается. */
  count: number
  severity: 'crit' | 'warn'
  /** С какого момента горело: новее — событие случилось заново. */
  since?: string
}

/** Строка ленты «Мониторинга» и истории клиента. */
export interface AdminEventDTO {
  id: number
  at: string
  type: string
  /** 1 — важное, 2 — нажатие в боте и прочие мелочи. */
  level: number
  /** money | users | subs | promo | support | nodes | admin | bot */
  category: string
  /** bot | cabinet | panel | system */
  source: string
  payload: Record<string, unknown>
  customer_id?: number
  customer?: string
  actor_tg_id?: number
  actor?: string
}

export interface AdminEventsDTO {
  items: AdminEventDTO[]
  bot_actions_enabled: boolean
  /** Всего событий клиента — только в первой странице его истории. */
  total?: number
}

export type AdminMonitoringPeriod = 'hour' | 'day' | 'week' | 'month'

export interface AdminMonitoringSummaryDTO {
  period: AdminMonitoringPeriod
  payments: number
  revenue: Record<string, number>
  failed: number
  failed_provider?: string
  registrations_bot: number
  registrations_cabinet: number
  node_downs: number
  nodes_online: number
  nodes_total: number
  nodes_known: boolean
}

export interface AdminOverviewDTO {
  captured_at: string
  /** Инциденты «Мониторинга»: показываются в той же полосе «Требует внимания». */
  incidents?: AdminAttentionItemDTO[]
  shop: {
    total_customers: number
    active_subscriptions: number
    revenue_today_rub: number
    revenue_month_rub: number
    sales_today: number
    payers_today: number
  }
  attention: {
    partner_applications: number
    partner_payouts: number
    open_invoices: number
    billing_overdue: number
    billing_due_urgent: number
    billing_due_soon: number
    /** Дни, роздан­ные колесом сверх собранных за месяц. 0 — выключено или в плюсе. */
    fortune_net_loss_days: number
  }
  panel: {
    available: boolean
    /** not_configured | unreachable */
    reason?: string
    traffic: {
      today: AdminBandwidthDTO
      last_seven_days: AdminBandwidthDTO
      last_thirty_days: AdminBandwidthDTO
      calendar_month: AdminBandwidthDTO
      current_year: AdminBandwidthDTO
    }
    online: {
      now: number
      today: number
      week: number
      never_online: number
    }
    system: {
      nodes_online: number
      total_bytes_lifetime: string
      memory_used: number
      memory_total: number
      cpu_cores: number
      uptime_seconds: number
    }
    panel_users: {
      total: number
      status_counts: Record<string, number>
    }
  }
}

export interface AdminStatsFunnelDTO {
  registered: number
  invoiced: number
  paid: number
  invoices_created: number
  invoices_paid: number
}

export interface AdminStatsHeatCellDTO {
  /** 1 — понедельник, 7 — воскресенье */
  weekday: number
  hour: number
  revenue_rub: number
  sales: number
}

export interface AdminStatsLifetimeDTO {
  paying_customers: number
  avg_lifetime_days: number
  avg_paid_months: number
  avg_purchases: number
}

export interface AdminStatsRenewalsDTO {
  first_count: number
  first_revenue: number
  renewal_count: number
  renewal_revenue: number
}

export interface AdminStatsGatewayDTO {
  invoice_type: string
  revenue_rub: number
  payments: number
}

export interface AdminStatsWindowDTO {
  revenue_rub: number
  sales: number
  new_users: number
  transactions: number
  unique_payers: number
}

export interface AdminPartnerTopDTO {
  partner_id: number
  customer_id: number
  telegram_id: number
  telegram_username?: string | null
  nickname?: string | null
  customers: number
  paying_customers: number
  earned: number
}

export interface AdminPartnerProgramDTO {
  partners_total: number
  partners_active: number
  partners_pending: number
  partners_suspended: number
  customers: number
  paying_customers: number
  active_customers: number
  earned_total: number
  earned_period: number
  earned_first: number
  earned_renewal: number
  hold_balance: number
  available_balance: number
  reserved_balance: number
  paid_total: number
  open_payouts: number
  open_payouts_amount: number
  top: AdminPartnerTopDTO[]
}

export interface AdminStatsInsightsDTO {
  captured_at: string
  period: string
  from: string
  to: string
  tz_offset_minutes: number
  funnel: AdminStatsFunnelDTO
  heatmap: AdminStatsHeatCellDTO[]
  lifetime: AdminStatsLifetimeDTO
  renewals: AdminStatsRenewalsDTO
  gateways: AdminStatsGatewayDTO[]
  current: AdminStatsWindowDTO
  previous: AdminStatsWindowDTO
  partners?: AdminPartnerProgramDTO | null
  channel_gate?: AdminChannelGateDTO | null
}

/** Блок «Подписка на канал»: новые клиенты, увидевшие экран подписки, и старые, не подписавшиеся. */
export interface AdminChannelGateDTO {
  enabled: boolean
  channel?: string
  shown: number
  passed: number
  not_passed: number
  in_progress: number
  tried_failed: number
  old_not_passed: number
}

export interface AdminStatsTimeSeriesPointDTO {
  date: string
  revenue_rub: number
  sales: number
  new_users: number
  transactions: number
}

export interface AdminTariffTimeSeriesPointDTO {
  date: string
  sales: number
  revenue_rub: number
}

export interface AdminTariffTimeSeriesDTO {
  tariff_id: number
  display_name: string
  points: AdminTariffTimeSeriesPointDTO[]
}

export interface AdminStatsTimeSeriesDTO {
  captured_at: string
  period: string
  granularity: 'day' | 'week' | 'month'
  from: string
  to: string
  points: AdminStatsTimeSeriesPointDTO[]
  tariff_series: AdminTariffTimeSeriesDTO[]
}

export interface AdminFortunePeriodDTO {
  distinct_users: number
  total_spins: number
  free_spins: number
  paid_spins: number
  paid_cost_days_sum: number
  won_subs_days_sum: number
  won_loyalty_xp_sum: number
  won_discount_pct_sum: number
  by_reward: Record<string, number>
}

export interface AdminFortuneStatsDTO {
  captured_at: string
  month: AdminFortunePeriodDTO
  today: AdminFortunePeriodDTO
  all_time: AdminFortunePeriodDTO
}

export interface AdminLoyaltyTierStatDTO {
  sort_order: number
  xp_min: number
  discount_percent: number
  display_name?: string | null
  user_count: number
}

export interface AdminLoyaltyStatsDTO {
  captured_at: string
  enabled: boolean
  tiers: AdminLoyaltyTierStatDTO[]
}

export interface AdminPromoStatsTopDTO {
  id: number
  code: string
  active: boolean
  uses_count: number
  redemptions: number
  /** subscription_days | trial | extra_hwid | discount */
  type: string
  subscription_days?: number | null
  trial_days?: number | null
  extra_hwid_delta?: number | null
  discount_percent?: number | null
}

export interface AdminPromoStatsDTO {
  captured_at: string
  total: number
  active: number
  inactive: number
  total_redemptions: number
  redemptions_today: number
  top_by_redemptions: AdminPromoStatsTopDTO[]
}

export interface AdminCustomerDTO {
  id: number
  /** Строка, а не число: синтетические ID web-юзеров превышают Number.MAX_SAFE_INTEGER. */
  telegram_id: string
  telegram_username?: string | null
  language: string
  expire_at?: string | null
  created_at: string
  subscription_link?: string | null
  extra_hwid: number
  extra_hwid_expires_at?: string | null
  /** Закреплённый админом лимит устройств; null — считается как обычно. */
  hwid_limit_override?: number | null
  current_tariff_id?: number | null
  subscription_period_start?: string | null
  subscription_period_months?: number | null
  loyalty_xp: number
  loyalty_level?: number | null
  loyalty_discount_percent?: number | null
  is_web_only: boolean
  status: 'active' | 'expired' | 'trial' | 'disabled'
  rw_status?: string | null
  /** Логин web-клиента в панели ("<id>_<local-part email>"). У Telegram-клиентов отсутствует. */
  panel_login?: string | null
  /**
   * Подписанная ссылка на аватарку из Telegram. Приходит только в карточке
   * одного пользователя (GET /admin/users/{id}), в списке её нет. Картинки
   * может не быть — тогда сам запрос отвечает 404, и UI рисует инициалы.
   */
  avatar_url?: string | null
  /**
   * Веб-кабинет клиента — только в карточке одного пользователя.
   * Нет поля — клиент живёт только в боте.
   */
  cabinet?: AdminCustomerCabinetDTO | null
  /** Кто пригласил по реферальной ссылке — только в карточке одного пользователя. Нет поля — пришёл сам. */
  referred_by?: AdminCustomerReferrerDTO | null
}

export interface AdminCustomerReferrerDTO {
  /** Карточка пригласившего; null — его уже нет в базе. */
  customer_id: number | null
  telegram_username: string | null
  /** Пригласивший уже получил дни за этого клиента. */
  bonus_granted: boolean
  /** Сколько дней получил всего: в progressive режиме растёт с каждой оплатой. */
  bonus_days: number
}

export interface AdminCustomerCabinetDTO {
  email: string | null
  email_verified: boolean
  /** Способы входа: email (только при заданном пароле), telegram, google, yandex, vk. */
  providers: string[]
}

export interface AdminUsersListDTO {
  items: AdminCustomerDTO[]
  total: number
  page: number
  limit: number
}

export interface AdminPurchaseDTO {
  id: number
  amount: number
  currency: string
  paid_at?: string | null
  month: number
  invoice_type: string
  purchase_kind: string
  tariff_id?: number | null
  promo_code_id?: number | null
  discount_percent?: number | null
}

export interface AdminPaymentsDTO {
  items: AdminPurchaseDTO[]
  total: number
  rub_count: number
  rub_sum: number
  stars_count: number
  stars_sum: number
  rub_per_star: number
  stars_rub_equiv: number
}

/** Раздел «Платежи» в админке — все покупки (все статусы), см. GET /admin/payments. */
export interface AdminPaymentListItemDTO {
  id: number
  customer_id: number
  telegram_id: string
  telegram_username?: string | null
  panel_login?: string | null
  amount: number
  currency: string
  month: number
  extra_hwid: number
  invoice_type: string
  purchase_kind: string
  status: 'new' | 'pending' | 'paid' | 'cancel'
  created_at: string
  paid_at?: string | null
  tariff_id?: number | null
  tariff_name?: string | null
  promo_code_id?: number | null
  promo_code?: string | null
}

export interface AdminPaymentsListDTO {
  items: AdminPaymentListItemDTO[]
  total: number
  page: number
  limit: number
}

export interface AdminPaymentDetailDTO extends AdminPaymentListItemDTO {
  discount_percent?: number | null
  is_early_downgrade: boolean
  expire_at?: string | null
  crypto_invoice_id?: number | null
  crypto_invoice_url?: string | null
  yookasa_id?: string | null
  yookasa_url?: string | null
  platega_id?: string | null
  platega_url?: string | null
  heleket_id?: string | null
  heleket_url?: string | null
  cispay_id?: string | null
  cispay_url?: string | null
  anore_id?: string | null
  anore_url?: string | null
  provider_txn_id?: string | null
  idempotency_key?: string | null
  checkout_provider?: string | null
}

export interface AdminPromoCodeDTO {
  id: number
  code: string
  type: string
  subscription_days?: number | null
  trial_days?: number | null
  extra_hwid_delta?: number | null
  discount_percent?: number | null
  discount_ttl_hours?: number | null
  max_uses?: number | null
  uses_count: number
  valid_until?: string | null
  active: boolean
  first_purchase_only: boolean
  require_customer_in_db: boolean
  allow_trial_without_payment: boolean
  created_at: string
  discount_max_subscription_payments_per_customer: number
  tariff_id?: number | null
  /** Подпись админа «для кого и зачем», видна только в админке. */
  note?: string | null
}

export type AdminPromoStatusFilter = 'all' | 'active' | 'ended' | 'off'
export type AdminPromoTypeFilter = 'subscription_days' | 'trial' | 'extra_hwid' | 'discount'
export type AdminPromoSort = 'new' | 'uses' | 'expiring' | 'code'

export interface AdminPromoListDTO {
  items: AdminPromoCodeDTO[]
  total: number
  page: number
  limit: number
  /** Счётчики вкладок и типов: status — без учёта status, type — без учёта type. */
  counts?: {
    status: Record<AdminPromoStatusFilter, number>
    type: { all: number } & Record<AdminPromoTypeFilter, number>
  }
  summary?: { redemptions_24h: number; redemptions_total: number }
}

/** Отдача кода: у скидки — оплаты с этим кодом, у остальных — оплаты после активации. */
export interface AdminPromoPaybackDTO {
  paid_customers: number
  payments: number
  revenue_rub: number
  revenue_stars: number
}

export interface AdminPromoGetDTO {
  promo: AdminPromoCodeDTO
  redemptions: number
  redemptions_today: number
  redemptions_24h?: number
  /** Сколько людей ввели скидку и ещё не оплатили — пропадут при удалении кода. */
  pending_discounts?: number
  payback?: AdminPromoPaybackDTO
}

export interface AdminPromoRedemptionDTO {
  used_at: string
  customer_id: number
  telegram_username?: string | null
  nickname?: string | null
  /** Подписанная ссылка на фото из Telegram; нет — инициалы. */
  avatar_url?: string | null
  paid_count?: number
  paid_rub?: number
  paid_stars?: number
}

export interface AdminPromoRedemptionsListDTO {
  items: AdminPromoRedemptionDTO[]
  total: number
  page: number
  limit: number
}

export interface AdminTariffPriceDTO {
  tariff_id: number
  months: number
  amount_rub: number
  amount_stars?: number | null
}

export interface AdminTariffDTO {
  id: number
  slug: string
  name?: string | null
  sort_order: number
  is_active: boolean
  device_limit: number
  traffic_limit_bytes: number
  traffic_limit_reset_strategy: string
  active_internal_squad_uuids: string
  external_squad_uuid?: string | null
  remnawave_tag?: string | null
  tier_level?: number | null
  description?: string | null
  description_detail?: string | null
  is_popular?: boolean
  prices: AdminTariffPriceDTO[]
}

/** Ход применения состава сквадов тарифа к действующим подписчикам. */
export interface AdminTariffSquadsRunDTO {
  tariff_id: number
  add: string[]
  remove: string[]
  status: 'running' | 'done' | 'failed'
  total: number
  processed: number
  changed: number
  already_ok: number
  not_found: number
  failed: number
  error?: string
  failures?: string[]
  started_at: string
  finished_at?: string
}

export interface AdminTariffSquadsPreviewDTO {
  /** Фактический состав тарифа: пустой список в БД разворачивается во все сквады панели. */
  tariff_squads: string[]
  /** Сколько клиентов с активной подпиской сейчас на этом тарифе. */
  active_count: number
  run: AdminTariffSquadsRunDTO | null
}

export interface AdminBroadcastPreviewDTO {
  recipient_count: number
  /** Сколько получат уведомление в кабинете — включая тех, кто без Telegram. */
  cabinet_count?: number
  status?: string
}

/** Канал рассылки. */
export type AdminBroadcastChannel = 'telegram' | 'cabinet'

/** Чем вложение уйдёт в Telegram. Решает сервер по тому, во что его превратил Bot API. */
export type AdminBroadcastMediaKind = 'photo' | 'video' | 'document'

export interface AdminBroadcastMediaDTO {
  file_id: string
  kind: AdminBroadcastMediaKind
}

export interface AdminBroadcastSendDTO {
  status: string
  recipient_count: number
  cabinet_count?: number
  /** Запись в истории; 0 — не записалась, и ход отправки не показать. */
  broadcast_id?: number
}

/**
 * running — идёт; done — разослана; aborted — Telegram не разобрал разметку
 * и отправка остановлена; failed — до отправки не дошло; interrupted — бот
 * перезапустился посреди отправки.
 */
export type AdminBroadcastStatus = 'running' | 'done' | 'aborted' | 'failed' | 'interrupted'

export interface AdminBroadcastHistoryItemDTO {
  id: number
  /** cabinet | telegram — откуда запущена. */
  source: string
  audiences: string[]
  tariff_id: number | null
  /** Окно «Истекающих» в днях; null — такого сегмента в рассылке не было. */
  expiring_days: number | null
  text: string
  /** HTML — разметка редактора кабинета; пусто — простой текст из Telegram-админки. */
  parse_mode: string
  /** Пусто — без вложения. */
  media_kind: '' | AdminBroadcastMediaKind
  media_file_id: string
  media_name: string
  buttons: {
    buy?: boolean
    connect?: boolean
    promo?: boolean
    main_menu?: boolean
    share_referral?: boolean
    links?: string[] | null
  }
  status: AdminBroadcastStatus
  total: number
  sent: number
  /** Закрыли бота или удалили аккаунт. */
  blocked: number
  /** Прочие отказы Telegram. */
  failed: number
  error: string
  started_at: string
  finished_at: string | null
  /** Каналы: у рассылок до уведомлений в кабинете — только telegram. */
  channels?: AdminBroadcastChannel[]
  /** Уведомление в кабинете; null — туда рассылка не уходила. */
  cabinet?: {
    important: boolean
    /** Админ убрал уведомление у всех. */
    deleted: boolean
    recipients: number
    read: number
  } | null
}

export interface AdminBroadcastHistoryDTO {
  items: AdminBroadcastHistoryItemDTO[]
  total: number
}

export interface AdminBroadcastAudienceDTO {
  audience: string
  label: string
  count: number
}

/** Итог синхронизации с панелью, запущенной из кабинета. */
/** GET/PUT/DELETE /admin/guide — гайд подключения устройств. */
export interface AdminGuideDTO {
  /** custom — сохранён в админке; standard — файл app-config.json из релиза. */
  source: 'custom' | 'standard'
  updated_at?: string
  /** Формат subscription-page Remnawave (features/connections/guide/types.ts). */
  config: Record<string, unknown>
}

export interface AdminSyncStatusDTO {
  state: 'idle' | 'running' | 'ok' | 'delete_blocked' | 'busy' | 'failed'
  created: number
  updated: number
  deleted: number
  kept: number
  started_at?: string
  finished_at?: string
}

export interface AdminOkDTO {
  ok?: boolean
  status?: string
}

export interface AdminSquadDTO {
  uuid: string
  name: string
}

export interface AdminRWPanelDTO {
  /** Числовой id профиля в панели Remnawave. До 3.0.0 здесь был `uuid: string`. */
  id: number
  username: string
  status: string
  subscription_url: string
  expire_at?: string | null
  traffic_used_bytes: number
  traffic_limit_bytes: number
  traffic_limit_strategy: string
  hwid_device_limit?: number | null
  description?: string | null
  tag?: string | null
  last_traffic_reset_at?: string | null
  online_at?: string | null
  active_squads?: AdminSquadDTO[] | null
}

export interface AdminTariffBriefDTO {
  id: number
  slug: string
  name: string
}

export interface AdminUserPanelDTO {
  customer: AdminCustomerDTO
  has_rw_user: boolean
  rw?: AdminRWPanelDTO | null
  available_squads: AdminSquadDTO[]
  traffic_presets_gb: number[]
  strategies: string[]
  tariffs?: AdminTariffBriefDTO[]
  /** Лимит без закрепления: тариф + действующие докупленные слоты. */
  hwid_unpinned_limit?: number
}

export interface AdminDeviceDTO {
  hwid: string
  platform?: string | null
  os_version?: string | null
  device_model?: string | null
  created_at: string
}

export interface AdminReferralStatsDTO {
  total: number
  paid: number
  active: number
  conversion: number
  earned_total: number
  earned_last_month: number
}

export interface AdminRefereeDTO {
  /** Строка, а не число: синтетические ID web-юзеров превышают Number.MAX_SAFE_INTEGER. */
  telegram_id: string
  telegram_username?: string | null
  active: boolean
  email?: string | null
}

export interface AdminReferralsDTO {
  stats: AdminReferralStatsDTO
  referees: AdminRefereeDTO[]
}

export interface AdminLoyaltyTierDTO {
  id: number
  sort_order: number
  xp_min: number
  discount_percent: number
  display_name?: string | null
}

/** Remnawave infra-billing API (camelCase JSON). */
export interface AdminInfraProviderShortDTO {
  uuid: string
  name: string
  faviconLink: string
  loginUrl: string
}

export interface AdminInfraNodeShortDTO {
  uuid: string
  name: string
  countryCode: string
}

export interface AdminInfraBillingNodeDTO {
  uuid: string
  nodeUuid: string
  providerUuid: string
  nextBillingAt: string
  createdAt: string
  updatedAt: string
  provider: AdminInfraProviderShortDTO
  node: AdminInfraNodeShortDTO
}

export interface AdminInfraNodesStatsDTO {
  upcomingNodesCount: number
  currentMonthPayments: number
  totalSpent: number
}

export interface AdminInfraAvailableNodeDTO {
  uuid: string
  name: string
  countryCode: string
}

export interface AdminInfraNodesDTO {
  totalBillingNodes: number
  totalAvailableBillingNodes: number
  billingNodes: AdminInfraBillingNodeDTO[]
  availableBillingNodes: AdminInfraAvailableNodeDTO[]
  stats: AdminInfraNodesStatsDTO
}

export interface AdminInfraProviderHistoryAggDTO {
  totalAmount: number
  totalBills: number
}

export interface AdminInfraProviderNodeDTO {
  nodeUuid: string
  name: string
  countryCode: string
}

export interface AdminInfraProviderDTO {
  uuid: string
  name: string
  faviconLink: string
  loginUrl: string
  createdAt: string
  updatedAt: string
  billingHistory: AdminInfraProviderHistoryAggDTO
  billingNodes: AdminInfraProviderNodeDTO[]
}

/** Оценка и заметка провайдера — хранятся у нас, панель их не знает. */
export interface AdminInfraProviderMetaDTO {
  /** 1 — плохой, 2 — нормальный, 3 — хороший; null — не ставили. */
  rating: 1 | 2 | 3 | null
  note: string
}

export interface AdminInfraProvidersDTO {
  total: number
  providers: AdminInfraProviderDTO[]
  /** По UUID провайдера; только у тех, кому что-то поставили. */
  meta?: Record<string, AdminInfraProviderMetaDTO>
}

export interface AdminInfraPaymentNodeDTO {
  nodeUuid: string
  name: string
  countryCode: string
  /** Доля ноды в общем счёте; null — не знаем. */
  amount: number | null
}

export interface AdminInfraHistoryRecordDTO {
  uuid: string
  providerUuid: string
  amount: number
  billedAt: string
  provider: AdminInfraProviderShortDTO
  /** Какие ноды покрыла оплата (только для записанных из кабинета). */
  nodes?: AdminInfraPaymentNodeDTO[]
}

/** Цена и период ноды — хранятся у нас, панель их не знает. */
export interface AdminInfraNodeMetaDTO {
  price: number | null
  periodMonths: number
  /** set — задана; guess — по последней оплате; none — неизвестна. */
  priceSource: 'set' | 'guess' | 'none'
  lastPaidAt: string | null
  lastPaidAmount: number | null
}

export interface AdminInfraMonthDTO {
  /** 2026-11 */
  month: string
  total: number
  count: number
}

/** Сводка вкладки «Ноды»: тело панели + цены нод, расходы по месяцам и последние оплаты. */
export interface AdminInfraOverviewDTO extends AdminInfraNodesDTO {
  /** По nodeUuid. */
  meta: Record<string, AdminInfraNodeMetaDTO>
  months: AdminInfraMonthDTO[]
  recent: AdminInfraHistoryRecordDTO[]
  historyTotal: number
}

export interface AdminInfraPayResultDTO {
  /** null — панель не вернула созданную запись, отменить её из кабинета нельзя. */
  historyUuid: string | null
  nodes: { billingUuid: string; nodeUuid: string; prevNextBillingAt: string; nextBillingAt: string }[]
}

export interface AdminInfraHistoryDTO {
  records: AdminInfraHistoryRecordDTO[]
  total: number
}

export interface AdminInfraSettingsDTO {
  notify_before_1: boolean
  notify_before_3: boolean
  notify_before_7: boolean
  notify_before_14: boolean
}

export type AdminSettingFieldType =
  | 'bool'
  | 'int'
  | 'float'
  | 'text'
  | 'url'
  | 'enum'
  | 'csv_int'
  | 'csv'

export interface AdminSettingFieldDTO {
  key: string
  type: AdminSettingFieldType
  value: string
  source: 'db' | 'env' | 'default'
  instant: boolean
  enum_values?: string[]
  min_int?: number
  max_int?: number
}

export interface AdminSettingGroupDTO {
  id: string
  fields: AdminSettingFieldDTO[]
}

export interface AdminBotSettingsDTO {
  groups: AdminSettingGroupDTO[]
}

export interface AdminBotSettingsPatchDTO {
  ok: boolean
  changed: string[]
}

/* --- Партнёрская программа -------------------------------------------------
 *
 * Партнёр — это клиент со статусом и денежным контуром: балансом, холдом и
 * заявками на вывод. Заявки на партнёрство отдельной сущностью не хранятся,
 * это тот же партнёр в статусе pending.
 */

export type AdminPartnerStatus = 'pending' | 'active' | 'suspended' | 'rejected'

export interface AdminPartnerDTO {
  id: number
  status: AdminPartnerStatus
  /** Маскированная подпись клиента: @username, e***l@mail.ru либо часть id. */
  label: string

  /** null — действуют глобальные проценты из настроек бота. */
  first_percent?: number | null
  renewal_percent?: number | null
  effective_first_percent: number
  effective_renewal_percent: number
  links_limit?: number | null
  /** Действующий лимит потоков: индивидуальный либо подставленный глобальный. */
  effective_links_limit: number

  balance: number
  hold_balance: number
  reserved_balance: number
  total_earned: number
  total_paid: number

  customers: number
  paying_customers: number
  open_payouts: number

  /** Он же как клиент магазина — по этим числам видно, живой ли аккаунт. */
  customer_since: string
  customer_paid_count: number
  customer_paid_sum: number

  app_about?: string
  app_channels?: string
  app_expected?: string
  app_submitted_at?: string
  admin_note?: string

  payout_method?: string
  payout_details?: string
  created_at: string
  approved_at?: string
}

export interface AdminPartnerOperationDTO {
  at: string
  /** earning — начисление либо ручная правка; payout — выплата. */
  kind: 'earning' | 'payout'
  detail?: string
  amount: number
  status: string
  ref?: string
  note?: string
}

export interface AdminPartnerLinkDTO {
  id: number
  code: string
  name: string
  is_default: boolean
  archived: boolean
  bot_link?: string
  customers: number
  paying: number
  earned: number
}

export interface AdminPartnerCustomerDTO {
  label: string
  active: boolean
  has_paid: boolean
  earned: number
  link_name?: string
  attached_at: string
}

/**
 * Карточка партнёра.
 *
 * Журналы (клиенты, операции, выплаты) сюда не приходят: у активного партнёра
 * там сотни строк. Вкладки грузят их постранично, а `counts` нужен только для
 * счётчиков на самих вкладках.
 */
export interface AdminPartnerDetailDTO {
  partner: AdminPartnerDTO
  links: AdminPartnerLinkDTO[]
  counts: {
    customers: number
    operations: number
    payouts: number
  }
}

export interface AdminPage<T> {
  items: T[]
  total: number
}

export interface AdminPartnerPayoutDTO {
  id: number
  partner_id: number
  partner_label: string
  amount: number
  status: 'pending' | 'approved' | 'paid' | 'rejected'
  method?: string
  /** Реквизиты на момент подачи — их и копирует админ для перевода. */
  details_snapshot?: string
  admin_comment?: string
  external_ref?: string
  requested_at: string
  processed_at?: string
  partner_total_earned: number
  partner_total_paid: number
  /** Какая это по счёту заявка партнёра. */
  payout_index: number
}

export interface AdminPartnerPendingDTO {
  applications: number
  payouts: number
  total: number
  /** Начисления, пропущенные из-за незаданного RUB_PER_STAR. */
  skipped_stars_earnings: number
}

/** null в проценте означает «вернуть к глобальному значению». */
export interface AdminPartnerTermsInput {
  first_percent?: number | null
  renewal_percent?: number | null
  links_limit?: number | null
  comment?: string
}

export type AdminNodeState = 'online' | 'offline' | 'connecting' | 'disabled'

/** Код ошибки проверки сертификата (переводит кабинет). */
export type AdminNodeCertError = 'timeout' | 'refused' | 'dns' | 'tls' | 'mismatch'

/** Домен ноды, у которого бот может следить за сроком TLS-сертификата. */
export interface AdminNodeCertDTO {
  domain: string
  port: number
  /** profile — TLS-инбаунд профиля, host — хост панели, address — адрес ноды, manual — добавлен вручную. */
  source: 'profile' | 'host' | 'address' | 'manual'
  source_name?: string
  watch: boolean
  issuer?: string
  /** RFC3339; null — ещё не проверяли. */
  expires_at: string | null
  /** Целых дней до окончания, -1 — истёк, null — ещё не проверяли. */
  days_left: number | null
  error?: AdminNodeCertError | string
  /** node — через IP ноды с SNI домена, dns — по самому домену. */
  via?: 'node' | 'dns' | string
  checked_at: string | null
}

export interface AdminNodeCertsDTO {
  items: AdminNodeCertDTO[]
  /** Сколько найденных доменов убрано из списка. */
  hidden: number
}

/** Отслеживаемые домены ноды для замка в списке. */
export interface AdminNodeCertSummaryDTO {
  domain: string
  port: number
  days_left: number | null
  error?: string
}

export interface AdminNodesCertsDTO {
  nodes: Record<string, AdminNodeCertSummaryDTO[]>
}

export interface AdminNodeDTO {
  uuid: string
  name: string
  country_code: string
  address: string
  state: AdminNodeState
  /** Место в списке панели Remnawave, с 1. */
  view_position: number
  users_online: number
  provider?: { name: string; favicon_link?: string }
  /** Есть только у нод с назначенным плагином. */
  plugin_name?: string
  /** null — панель не прислала метрики (нода не в сети). */
  memory_used_pct: number | null
  load_avg: number[] | null
  /** Число ядер ноды; 0 — неизвестно. Load average сравнивается с ним. */
  cpus: number
  rx_bytes_per_sec: number | null
  tx_bytes_per_sec: number | null
  traffic_used_bytes: number
  /** 0 — без лимита. */
  traffic_limit_bytes: number
  /** 0 — у ноды не включено отслеживание трафика. */
  traffic_reset_day: number
  xray_uptime_sec: number
  xray_version?: string
  node_version?: string
}

export interface AdminNodeDetailDTO {
  uuid: string
  name: string
  country_code: string
  address: string
  port: number
  state: AdminNodeState
  proxy_url: string
  /** Последняя ошибка статуса (у ноды не в сети или в подключении). */
  last_status_message?: string
  last_status_change?: string
  traffic_tracking: boolean
  traffic_limit_bytes: number
  traffic_used_bytes: number
  traffic_reset_day: number
  notify_percent: number
  consumption_multiplier: number
  node_consumption_multiplier: number
  tags: string[]
  note: string
  provider_uuid?: string
  provider?: { name: string; favicon_link?: string }
  plugin_uuid?: string
  config_profile_uuid?: string
  config_profile_name?: string
  inbounds: { uuid: string; tag: string; type: string; port: number }[]
  ips: { ip: string; status: string }[]
  users_online: number
  xray_uptime_sec: number
  xray_version?: string
  node_version?: string
  system: {
    arch: string
    platform: string
    cpu_model: string
    cpus: number
    kernel: string
    hostname: string
    memory_total_bytes: number
    memory_used_bytes: number
    uptime_sec: number
    interface: string
    rx_bytes_per_sec: number
    tx_bytes_per_sec: number
    rx_total_bytes: number
    tx_total_bytes: number
    /** Сетевые интерфейсы ноды (панель 3.3+): выбор интерфейса для GeoCheck. */
    network_interfaces?: string[]
  } | null
}

export type AdminNodeAction = 'enable' | 'disable' | 'restart' | 'reset-traffic'

// ---- Окно ноды: правка и панели (контракт — .cursor/work-in-progress/nodes/API-CONTRACT.md) ----

export interface AdminNodePatchBody {
  name?: string
  country_code?: string
  address?: string
  port?: number
  /** Пустая строка — сбросить. */
  proxy_url?: string
  consumption_multiplier?: number
  node_consumption_multiplier?: number
  traffic_tracking?: boolean
  traffic_limit_bytes?: number
  traffic_reset_day?: number
  notify_percent?: number
  /** Пустая строка — снять провайдера / плагин. */
  provider_uuid?: string
  plugin_uuid?: string
  tags?: string[]
  note?: string
  config_profile?: { uuid: string; inbound_uuids: string[] }
}

export interface AdminNodeOptionsDTO {
  plugins: { uuid: string; name: string }[]
  providers: { uuid: string; name: string; favicon_link?: string }[]
  tags: string[]
}

export interface AdminConfigProfileDTO {
  uuid: string
  name: string
  /** На скольких нодах профиль выбран. */
  node_count: number
  inbounds: { uuid: string; tag: string; type: string; port: number; /** Полный конфиг инбаунда (только чтение). */ raw: unknown }[]
}

export type AdminHostFeature =
  | 'xray_template'
  | 'mux'
  | 'sockopt'
  | 'final_mask'
  | 'xhttp_extra'
  | 'shuffle_host'
  | 'mihomo_x25519'
  | 'override_sni'
  | 'keep_sni_blank'
  | 'vless_route'
  | 'pinned_cert'
  | 'verify_cert_name'

export interface AdminHostDTO {
  uuid: string
  remark: string
  address: string
  port: number
  is_hidden: boolean
  is_disabled: boolean
  tags: string[]
  inbound: { config_profile_uuid: string; inbound_uuid: string; profile_name?: string; inbound_tag?: string }
  node_uuids: string[]
  security_layer: 'DEFAULT' | 'TLS' | 'NONE'
  sni: string | null
  host: string | null
  path: string | null
  fingerprint: string | null
  alpn: string | null
  xray_json_template_uuid: string | null
  /** Произвольный JSON панели или null. */
  mux_params: unknown
  sockopt_params: unknown
  final_mask: unknown
  xhttp_extra_params: unknown
  override_sni_from_address: boolean
  keep_sni_blank: boolean
  shuffle_host: boolean
  mihomo_x25519: boolean
  mihomo_ip_version: string | null
  vless_route_id: number | null
  server_description: string | null
  pinned_peer_cert_sha256: string[]
  verify_peer_cert_by_name: string[]
  /** Типы подписок, из которых хост исключён: XRAY_JSON, XRAY_BASE64, MIHOMO, STASH, CLASH, SINGBOX. */
  exclude_from_subscription_types: string[]
  /** Произвольный JSON правил переписывания outbound по клиентам или null. */
  mapper: unknown
  /** Ограничение хоста внутренними сквадами: EXCLUDE — все кроме этих, ALLOW_ONLY — только эти. */
  internal_squads: { mode: 'EXCLUDE' | 'ALLOW_ONLY'; squads: string[] }
  features: AdminHostFeature[]
}

/** Частичная правка хоста: те же поля, без uuid и features. */
export type AdminHostPatchBody = Partial<
  Omit<AdminHostDTO, 'uuid' | 'features' | 'inbound'> & { inbound: { config_profile_uuid: string; inbound_uuid: string } }
>

export interface AdminNodeInboundTreeDTO {
  node: { uuid: string; name: string; country_code: string; address: string }
  profile: { uuid: string; name: string } | null
  inbounds: {
    uuid: string
    tag: string
    type: string
    port: number
    hosts: { uuid: string; remark: string; address: string; port: number; linked: boolean; is_disabled: boolean }[]
  }[]
}

export interface AdminNodeUsageDTO {
  total_bytes: number
  avg_per_day_bytes: number
  peak_bytes: number
  /** Байты по дням. */
  sparkline: number[]
  /** customer_id — клиент магазина, если имя из панели с ним совпало; иначе null (строка без ссылки). */
  top_users: { username: string; color: string; total_bytes: number; customer_id: number | null }[]
}

/**
 * user_id — номер профиля в панели (не id клиента магазина!).
 * customer_id — клиент магазина, если нашли; иначе null (строка без ссылки).
 * name — подпись как в списке пользователей (@username → telegram id → логин web-клиента);
 * у ненайденных — имя из панели; null — показать «Пользователь N».
 */
export interface AdminNodeSessionsDTO {
  users: {
    user_id: number
    customer_id: number | null
    name: string | null
    ips: { ip: string; last_seen: string }[]
  }[]
}

/** GeoCheck ноды: запуск. ip и interface взаимоисключают друг друга; без них — маршрут по умолчанию. */
export interface AdminNodeGeocheckStartBody {
  ip?: string
  interface?: string
}

/**
 * Состояние GeoCheck. pending — нода ещё проверяет; done — есть отчёт; failed — не удалось (message — почему).
 * image_svg — отчёт картинкой (SVG в base64, как его нарисовала нода); report — сырой отчёт ноды.
 */
export interface AdminNodeGeocheckResultDTO {
  state: 'pending' | 'done' | 'failed'
  message?: string
  image_svg?: string
  report?: GeocheckReport
}

/** Сырой отчёт geocheck (github.com/remnawave/geocheck, schema 1). Типизированы только поля, которые рисуем сами. */
export interface GeocheckReport {
  schema?: number
  tool?: string
  timestamp?: string
  duration_ms?: number
  identity?: { ipv4?: string; asn?: number; as_name?: string; org?: string; as_country?: string }
  connectivity?: GeocheckConnectivity
  [key: string]: unknown
}

export type GeocheckVerdict = 'direct' | 'peered' | 'transit' | 'detour' | 'intercepted' | 'failed' | string

export interface GeocheckConnectivity {
  icmp_available?: boolean
  score?: number
  latency_floor_ms?: number
  breakdown?: Partial<Record<'direct' | 'peered' | 'transit' | 'detour' | 'intercepted' | 'failed', number>>
  targets?: GeocheckTarget[]
}

export interface GeocheckTarget {
  id: string
  name: string
  host?: string
  resolved?: string
  method?: string
  anycast?: boolean
  dest_asn?: number
  dest_as_name?: string
  verdict: GeocheckVerdict
  score?: number
  rtt_ms?: number
  excess_ms?: number
  jitter_ms?: number
  /** Доля потерь 0..1. */
  loss?: number
  hops?: GeocheckHop[]
  transits?: { asn: number; name: string; ttl: number }[]
  notes?: string[]
}

export interface GeocheckHop {
  ttl: number
  addr?: string
  host?: string
  asn?: number
  as_name?: string
  sent?: number
  recv?: number
  /** Доля потерь 0..1. */
  loss?: number
  best_ms?: number
  avg_ms?: number
  worst_ms?: number
}

export interface AdminNodesDTO {
  nodes: AdminNodeDTO[]
}
