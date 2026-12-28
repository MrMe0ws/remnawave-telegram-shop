-- Строки cabinet_checkout с провайдером Anore иначе не пройдут прежний CHECK.
DELETE FROM cabinet_checkout WHERE provider IN ('anore', 'anore_sbp', 'anore_card', 'anore_crypto');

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
            'cispay_crypto'
        ));

ALTER TABLE purchase DROP COLUMN IF EXISTS anore_url;
ALTER TABLE purchase DROP COLUMN IF EXISTS anore_id;
