// Package nodecert — срок TLS-сертификатов доменов нод: какие домены у ноды есть,
// за какими из них следить, сколько дней осталось и когда написать админу.
package nodecert

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Откуда взялся домен.
const (
	SourceProfile = "profile" // TLS-инбаунд профиля ядра ноды
	SourceHost    = "host"    // хост панели на TLS-инбаунде ноды
	SourceAddress = "address" // адрес ноды — домен, а не IP
	SourceManual  = "manual"  // админ добавил сам
)

// Domain — строка таблицы admin_node_cert_domains.
type Domain struct {
	NodeUUID   uuid.UUID
	Domain     string
	Port       int
	Source     string
	SourceName string
	Watch      bool
	Hidden     bool
	Issuer     string
	NotAfter   *time.Time
	LastError  string
	// Via — как достучались: "node" (IP ноды с SNI домена) или "dns" (по самому домену).
	Via               string
	CheckedAt         *time.Time
	NotifiedThreshold *int
}

// Candidate — домен, найденный в настройках панели.
type Candidate struct {
	Domain     string
	Port       int
	Source     string
	SourceName string
}

// Result — итог одной проверки.
type Result struct {
	Issuer   string
	NotAfter *time.Time
	Err      string
	Via      string
}

var ErrNotFound = errors.New("nodecert: domain not found")

type Store struct {
	pool *pgxpool.Pool
}

func NewStore(pool *pgxpool.Pool) *Store { return &Store{pool: pool} }

const cols = `node_uuid, domain, port, source, source_name, watch, hidden, issuer, not_after, last_error, via, checked_at, notified_threshold`

func scan(rows pgx.Rows) ([]Domain, error) {
	defer rows.Close()
	var out []Domain
	for rows.Next() {
		var d Domain
		if err := rows.Scan(&d.NodeUUID, &d.Domain, &d.Port, &d.Source, &d.SourceName, &d.Watch, &d.Hidden,
			&d.Issuer, &d.NotAfter, &d.LastError, &d.Via, &d.CheckedAt, &d.NotifiedThreshold); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}

// ListNode — все домены ноды, включая скрытые (их отсеивает вызывающий).
func (s *Store) ListNode(ctx context.Context, node uuid.UUID) ([]Domain, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+cols+` FROM admin_node_cert_domains WHERE node_uuid = $1 ORDER BY created_at, domain, port`, node)
	if err != nil {
		return nil, err
	}
	return scan(rows)
}

// ListWatched — домены всех нод, за которыми следим.
func (s *Store) ListWatched(ctx context.Context) ([]Domain, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+cols+` FROM admin_node_cert_domains WHERE watch AND NOT hidden ORDER BY node_uuid, domain, port`)
	if err != nil {
		return nil, err
	}
	return scan(rows)
}

// Get — один домен ноды.
func (s *Store) Get(ctx context.Context, node uuid.UUID, domain string, port int) (*Domain, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+cols+` FROM admin_node_cert_domains WHERE node_uuid = $1 AND domain = $2 AND port = $3`, node, domain, port)
	if err != nil {
		return nil, err
	}
	list, err := scan(rows)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, ErrNotFound
	}
	return &list[0], nil
}

// SyncDiscovered сверяет найденные домены с таблицей: новые добавляет выключенными,
// у известных обновляет подпись источника. Найденные раньше, но пропавшие из панели
// удаляются, если за ними не следят и их не прятали: иначе список копил бы мусор
// после каждой правки хостов. Ручные домены не трогаются.
func (s *Store) SyncDiscovered(ctx context.Context, node uuid.UUID, found []Candidate) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	domains := make([]string, 0, len(found))
	ports := make([]int32, 0, len(found))
	for _, c := range found {
		if _, err := tx.Exec(ctx, `
INSERT INTO admin_node_cert_domains (node_uuid, domain, port, source, source_name)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (node_uuid, domain, port) DO UPDATE
SET source_name = EXCLUDED.source_name
WHERE admin_node_cert_domains.source <> 'manual'`,
			node, c.Domain, c.Port, c.Source, c.SourceName); err != nil {
			return err
		}
		domains = append(domains, c.Domain)
		ports = append(ports, int32(c.Port))
	}
	if _, err := tx.Exec(ctx, `
DELETE FROM admin_node_cert_domains d
WHERE d.node_uuid = $1 AND d.source <> 'manual' AND NOT d.watch AND NOT d.hidden
  AND NOT EXISTS (SELECT 1 FROM unnest($2::text[], $3::int[]) AS f(domain, port) WHERE f.domain = d.domain AND f.port = d.port)`,
		node, domains, ports); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// AddManual — домен, добавленный админом. Сразу под наблюдением. Если такой домен уже
// был найден ботом (в том числе спрятан), он просто включается и показывается.
func (s *Store) AddManual(ctx context.Context, node uuid.UUID, domain string, port int) error {
	_, err := s.pool.Exec(ctx, `
INSERT INTO admin_node_cert_domains (node_uuid, domain, port, source, watch)
VALUES ($1, $2, $3, 'manual', TRUE)
ON CONFLICT (node_uuid, domain, port) DO UPDATE SET watch = TRUE, hidden = FALSE`,
		node, domain, port)
	return err
}

// SetWatch включает или выключает наблюдение.
func (s *Store) SetWatch(ctx context.Context, node uuid.UUID, domain string, port int, watch bool) error {
	tag, err := s.pool.Exec(ctx, `
UPDATE admin_node_cert_domains SET watch = $4 WHERE node_uuid = $1 AND domain = $2 AND port = $3 AND NOT hidden`,
		node, domain, port, watch)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// Remove — ручной домен удаляется, найденный ботом прячется (и перестаёт проверяться),
// чтобы следующий поиск не вернул его в список.
func (s *Store) Remove(ctx context.Context, node uuid.UUID, domain string, port int) error {
	tag, err := s.pool.Exec(ctx, `
DELETE FROM admin_node_cert_domains WHERE node_uuid = $1 AND domain = $2 AND port = $3 AND source = 'manual'`,
		node, domain, port)
	if err != nil {
		return err
	}
	if tag.RowsAffected() > 0 {
		return nil
	}
	tag, err = s.pool.Exec(ctx, `
UPDATE admin_node_cert_domains SET hidden = TRUE, watch = FALSE WHERE node_uuid = $1 AND domain = $2 AND port = $3`,
		node, domain, port)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// Unhide возвращает в список все спрятанные домены ноды (выключенными).
func (s *Store) Unhide(ctx context.Context, node uuid.UUID) error {
	_, err := s.pool.Exec(ctx, `UPDATE admin_node_cert_domains SET hidden = FALSE WHERE node_uuid = $1 AND hidden`, node)
	return err
}

// SaveResult пишет итог проверки. Если дата окончания изменилась (сертификат продлили),
// отметка об отправленных оповещениях сбрасывается.
func (s *Store) SaveResult(ctx context.Context, node uuid.UUID, domain string, port int, r Result, at time.Time) error {
	_, err := s.pool.Exec(ctx, `
UPDATE admin_node_cert_domains SET
    issuer = CASE WHEN $4 = '' THEN issuer ELSE $4 END,
    not_after = COALESCE($5, not_after),
    notified_threshold = CASE WHEN $5::timestamptz IS NOT NULL AND not_after IS DISTINCT FROM $5 THEN NULL ELSE notified_threshold END,
    last_error = $6,
    via = $7,
    checked_at = $8
WHERE node_uuid = $1 AND domain = $2 AND port = $3`,
		node, domain, port, r.Issuer, r.NotAfter, r.Err, r.Via, at)
	return err
}

// MarkNotified запоминает, о каком пороге уже написали.
func (s *Store) MarkNotified(ctx context.Context, node uuid.UUID, domain string, port int, threshold int) error {
	_, err := s.pool.Exec(ctx, `
UPDATE admin_node_cert_domains SET notified_threshold = $4 WHERE node_uuid = $1 AND domain = $2 AND port = $3`,
		node, domain, port, threshold)
	return err
}
