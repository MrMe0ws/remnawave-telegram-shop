-- Гайд подключения устройств (app-config), отредактированный в админке.
-- Одна строка: пока её нет, кабинет отдаёт стандартный гайд — файл
-- translations/cabinet/app-config.json поверх вшитого в релиз.
-- body — TEXT, а не JSONB: JSONB переставляет ключи, а порядок ОС и полей
-- в выгруженном файле должен остаться таким, каким его сохранили.
BEGIN;

CREATE TABLE IF NOT EXISTS cabinet_app_config (
    id         SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    body       TEXT        NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by BIGINT
);

COMMIT;
