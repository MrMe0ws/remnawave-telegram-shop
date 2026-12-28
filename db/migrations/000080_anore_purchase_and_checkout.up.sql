-- Anore: идентификатор и ссылка на оплату в purchase, новые провайдеры в cabinet_checkout.
ALTER TABLE purchase ADD COLUMN IF NOT EXISTS anore_id TEXT;
ALTER TABLE purchase ADD COLUMN IF NOT EXISTS anore_url TEXT;

ALTER TABLE cabinet_checkout
    DROP CONSTRAINT IF EXISTS cabinet_checkout_provider_chk;

ALTER TABLE cabinet_checkout
    ADD CONSTRAINT cabinet_checkout_provider_chk
        CHECK (provider IN (
            'yookassa',
            'cryptopay',
            'telegram',
            'platega',
            'platega_sbp',
            'platega_cards',
            'platega_acquiring',
            'platega_worldwide',
            'platega_crypto',
            'heleket',
            'cispay',
            'cispay_sbp',
            'cispay_card',
            'cispay_crypto',
            'anore',
            'anore_sbp',
            'anore_card',
            'anore_crypto'
        ));
