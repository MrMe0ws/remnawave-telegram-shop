package database

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// CabinetAppConfigRepository — гайд подключения (app-config), сохранённый из админки.
// Таблица держит не больше одной строки; её отсутствие значит «стандартный гайд».
type CabinetAppConfigRepository struct {
	pool *pgxpool.Pool
}

func NewCabinetAppConfigRepository(pool *pgxpool.Pool) *CabinetAppConfigRepository {
	return &CabinetAppConfigRepository{pool: pool}
}

// CabinetAppConfig — сохранённый гайд как есть, байт в байт.
type CabinetAppConfig struct {
	Body      []byte
	UpdatedAt time.Time
}

// Get возвращает свой гайд или nil, если в админке его не сохраняли.
func (r *CabinetAppConfigRepository) Get(ctx context.Context) (*CabinetAppConfig, error) {
	var out CabinetAppConfig
	var body string
	err := r.pool.QueryRow(ctx, `SELECT body, updated_at FROM cabinet_app_config WHERE id = 1`).Scan(&body, &out.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	out.Body = []byte(body)
	return &out, nil
}

// Save записывает гайд целиком и возвращает время сохранения.
func (r *CabinetAppConfigRepository) Save(ctx context.Context, body []byte, updatedBy *int64) (time.Time, error) {
	var at time.Time
	err := r.pool.QueryRow(ctx, `
INSERT INTO cabinet_app_config (id, body, updated_at, updated_by)
VALUES (1, $1, now(), $2)
ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by
RETURNING updated_at`, string(body), updatedBy).Scan(&at)
	return at, err
}

// Delete убирает свой гайд: кабинет вернётся к стандартному.
func (r *CabinetAppConfigRepository) Delete(ctx context.Context) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM cabinet_app_config WHERE id = 1`)
	return err
}
