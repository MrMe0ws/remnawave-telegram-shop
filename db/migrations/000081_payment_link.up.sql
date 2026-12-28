-- Ссылка на оплату подписки клиента другим человеком: админ задаёт тариф и срок,
-- плательщик открывает /cabinet/pay/<token> без входа.
CREATE TABLE IF NOT EXISTS payment_link (
    id                    BIGSERIAL   PRIMARY KEY,
    token                 VARCHAR(64) NOT NULL UNIQUE,
    customer_id           BIGINT      NOT NULL REFERENCES customer (id) ON DELETE CASCADE,
    -- NULL — режим продаж classic (без тарифов).
    tariff_id             BIGINT      REFERENCES tariff (id) ON DELETE CASCADE,
    months                INT         NOT NULL CHECK (months > 0),
    created_by_account_id BIGINT      REFERENCES cabinet_account (id) ON DELETE SET NULL,
    expires_at            TIMESTAMPTZ NOT NULL,
    revoked_at            TIMESTAMPTZ,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_link_customer ON payment_link (customer_id, created_at DESC);

-- Счета, выставленные по ссылке. Плательщик может сменить способ, поэтому счетов
-- бывает несколько; ссылка считается использованной, как только оплачен любой.
CREATE TABLE IF NOT EXISTS payment_link_purchase (
    purchase_id BIGINT      PRIMARY KEY REFERENCES purchase (id) ON DELETE CASCADE,
    link_id     BIGINT      NOT NULL REFERENCES payment_link (id) ON DELETE CASCADE,
    -- Кнопка оплаты: «platega_sbp», «yookassa:sbp»…
    method      VARCHAR(64) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_link_purchase_link ON payment_link_purchase (link_id);
