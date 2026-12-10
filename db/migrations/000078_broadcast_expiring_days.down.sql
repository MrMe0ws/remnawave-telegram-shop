-- Колонка нужна только для подписи в истории: откат её убирает, сами рассылки остаются.
ALTER TABLE broadcast DROP COLUMN IF EXISTS expiring_days;
