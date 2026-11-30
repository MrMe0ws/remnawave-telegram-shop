-- Инфраструктура в админке: оценка и заметка провайдера (панель Remnawave их не хранит).
-- rating: 1 — плохой, 2 — нормальный, 3 — хороший, NULL — не ставили.
-- Ключ — UUID провайдера из панели, внешнего ключа нет: провайдер живёт в панели.

BEGIN;

CREATE TABLE admin_infra_provider_meta (
    provider_uuid UUID        PRIMARY KEY,
    rating        SMALLINT    CHECK (rating IS NULL OR rating BETWEEN 1 AND 3),
    note          TEXT        NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
