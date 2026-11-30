-- Окно ноды → «Сертификаты»: домены, у которых бот следит за сроком TLS-сертификата.
-- Домены находятся сами (TLS-инбаунды профиля ноды, хосты, адрес ноды) или добавляются вручную.
-- watch по умолчанию выключен: функция дополнительная, админ включает её у нужных доменов сам.
-- hidden — найденный ботом домен убран из списка: при следующем поиске он не вернётся.
-- notified_threshold — порог (14/7/3/1/0 дней), о котором уже написали для текущего not_after;
-- обнуляется, когда сертификат продлили.
-- Ключ — UUID ноды из панели, внешнего ключа нет: нода живёт в панели.

BEGIN;

CREATE TABLE admin_node_cert_domains (
    node_uuid          UUID        NOT NULL,
    domain             TEXT        NOT NULL CHECK (char_length(domain) BETWEEN 1 AND 253),
    port               INTEGER     NOT NULL CHECK (port BETWEEN 1 AND 65535),
    source             TEXT        NOT NULL CHECK (source IN ('profile', 'host', 'address', 'manual')),
    source_name        TEXT        NOT NULL DEFAULT '',
    watch              BOOLEAN     NOT NULL DEFAULT FALSE,
    hidden             BOOLEAN     NOT NULL DEFAULT FALSE,
    issuer             TEXT        NOT NULL DEFAULT '',
    not_after          TIMESTAMPTZ,
    last_error         TEXT        NOT NULL DEFAULT '',
    via                TEXT        NOT NULL DEFAULT '',
    checked_at         TIMESTAMPTZ,
    notified_threshold INTEGER,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (node_uuid, domain, port)
);

COMMIT;
