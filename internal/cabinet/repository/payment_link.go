package repository

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// PaymentLink — строка payment_link: ссылка, по которой подписку клиента
// оплачивает другой человек без входа в кабинет.
type PaymentLink struct {
	ID         int64
	Token      string
	CustomerID int64
	TariffID   *int64
	Months     int
	ExpiresAt  time.Time
	RevokedAt  *time.Time
	CreatedAt  time.Time

	// Оплаченный счёт ссылки, если он есть.
	PaidPurchaseID *int64
	PaidAt         *time.Time
	PaidAmount     *float64
}

// PaymentLinkRepo — доступ к payment_link и payment_link_purchase.
type PaymentLinkRepo struct {
	pool *pgxpool.Pool
}

// NewPaymentLinkRepo — конструктор.
func NewPaymentLinkRepo(pool *pgxpool.Pool) *PaymentLinkRepo {
	return &PaymentLinkRepo{pool: pool}
}

const paymentLinkSelect = `
	SELECT l.id, l.token, l.customer_id, l.tariff_id, l.months, l.expires_at, l.revoked_at, l.created_at,
	       paid.id, COALESCE(paid.paid_at, paid.created_at), paid.amount::float8
	  FROM payment_link l
	  LEFT JOIN LATERAL (
	        SELECT p.id, p.paid_at, p.created_at, p.amount
	          FROM payment_link_purchase lp
	          JOIN purchase p ON p.id = lp.purchase_id
	         WHERE lp.link_id = l.id AND p.status = 'paid'
	         ORDER BY p.id
	         LIMIT 1
	       ) paid ON TRUE`

func scanPaymentLink(row pgx.Row) (*PaymentLink, error) {
	var l PaymentLink
	err := row.Scan(&l.ID, &l.Token, &l.CustomerID, &l.TariffID, &l.Months, &l.ExpiresAt, &l.RevokedAt, &l.CreatedAt,
		&l.PaidPurchaseID, &l.PaidAt, &l.PaidAmount)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("scan payment link: %w", err)
	}
	return &l, nil
}

// Create сохраняет новую ссылку. createdBy == 0 — автор неизвестен.
func (r *PaymentLinkRepo) Create(ctx context.Context, token string, customerID int64, tariffID *int64, months int, createdBy int64, expiresAt time.Time) (*PaymentLink, error) {
	const q = `
		INSERT INTO payment_link (token, customer_id, tariff_id, months, created_by_account_id, expires_at)
		VALUES ($1, $2, $3, $4, NULLIF($5::bigint, 0), $6)`
	if _, err := r.pool.Exec(ctx, q, token, customerID, tariffID, months, createdBy, expiresAt); err != nil {
		return nil, fmt.Errorf("create payment link: %w", err)
	}
	return r.FindByToken(ctx, token)
}

// FindByToken — ErrNotFound, если такой ссылки нет.
func (r *PaymentLinkRepo) FindByToken(ctx context.Context, token string) (*PaymentLink, error) {
	return scanPaymentLink(r.pool.QueryRow(ctx, paymentLinkSelect+` WHERE l.token = $1`, token))
}

// ListByCustomer — последние ссылки клиента, новые сверху.
func (r *PaymentLinkRepo) ListByCustomer(ctx context.Context, customerID int64, limit int) ([]PaymentLink, error) {
	rows, err := r.pool.Query(ctx, paymentLinkSelect+` WHERE l.customer_id = $1 ORDER BY l.id DESC LIMIT $2`, customerID, limit)
	if err != nil {
		return nil, fmt.Errorf("list payment links: %w", err)
	}
	defer rows.Close()
	var out []PaymentLink
	for rows.Next() {
		l, err := scanPaymentLink(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *l)
	}
	return out, rows.Err()
}

// Revoke отзывает ссылку клиента; ErrNotFound — такой ссылки у него нет.
// Повторный отзыв не меняет время первого.
func (r *PaymentLinkRepo) Revoke(ctx context.Context, customerID, linkID int64) error {
	const q = `UPDATE payment_link SET revoked_at = COALESCE(revoked_at, NOW()) WHERE id = $1 AND customer_id = $2`
	tag, err := r.pool.Exec(ctx, q, linkID, customerID)
	if err != nil {
		return fmt.Errorf("revoke payment link: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// AttachPurchase запоминает счёт, выставленный по ссылке.
func (r *PaymentLinkRepo) AttachPurchase(ctx context.Context, linkID, purchaseID int64, method string) error {
	const q = `INSERT INTO payment_link_purchase (purchase_id, link_id, method) VALUES ($1, $2, $3)`
	if _, err := r.pool.Exec(ctx, q, purchaseID, linkID, method); err != nil {
		return fmt.Errorf("attach payment link purchase: %w", err)
	}
	return nil
}

// FindOpenPurchaseID — неоплаченный счёт ссылки тем же способом, на ту же сумму
// и не старше since: повторное нажатие «Оплатить» вернёт его, а не создаст новый.
func (r *PaymentLinkRepo) FindOpenPurchaseID(ctx context.Context, linkID int64, method string, amount float64, since time.Time) (int64, error) {
	const q = `
		SELECT p.id
		  FROM payment_link_purchase lp
		  JOIN purchase p ON p.id = lp.purchase_id
		 WHERE lp.link_id = $1 AND lp.method = $2 AND lp.created_at >= $4
		   AND p.status = 'pending' AND p.amount = $3::float8
		 ORDER BY p.id DESC
		 LIMIT 1`
	var id int64
	err := r.pool.QueryRow(ctx, q, linkID, method, amount, since).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, ErrNotFound
	}
	if err != nil {
		return 0, fmt.Errorf("find open payment link purchase: %w", err)
	}
	return id, nil
}
