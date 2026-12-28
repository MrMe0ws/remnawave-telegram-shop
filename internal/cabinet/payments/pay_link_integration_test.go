//go:build integration

package payments

// Сквозной тест ссылки на оплату: выпуск → счёт → оплата → ссылка закрыта.
// Касса — httptest-сервер, база — настоящая:
//
//	CABINET_INTEGRATION_PG=postgres://user:pass@localhost:5432/db?sslmode=disable \
//	  go test ./internal/cabinet/payments/ -tags=integration -count=1

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"remnawave-tg-shop-bot/internal/cabinet/repository"
	"remnawave-tg-shop-bot/internal/cispay"
	"remnawave-tg-shop-bot/internal/config"
	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/payment"
)

type payLinkEnv struct {
	pool     *pgxpool.Pool
	svc      *PayLinkService
	created  int
	customer int64
	tariff   int64
}

func newPayLinkEnv(t *testing.T) *payLinkEnv {
	t.Helper()
	dsn := os.Getenv("CABINET_INTEGRATION_PG")
	if dsn == "" {
		t.Skip("set CABINET_INTEGRATION_PG to run integration tests")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	_, f, _, _ := runtime.Caller(0)
	dir := filepath.Join(filepath.Dir(f), "..", "..", "..", "db", "migrations")
	if err := database.RunMigrations(ctx, &database.MigrationConfig{Direction: "up", MigrationsPath: dir}, pool); err != nil {
		t.Fatalf("migrations: %v", err)
	}

	e := &payLinkEnv{pool: pool}
	kassa := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req map[string]any
		_ = json.NewDecoder(r.Body).Decode(&req)
		e.created++
		id := uuid.NewString()
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": id, "order_id": req["order_id"], "status": "PENDING", "amount": req["amount"],
			"charged_amount": req["amount"], "payment_url": "https://pay.test/" + id, "payload": req["payload"],
		})
	}))
	t.Cleanup(kassa.Close)

	for k, v := range map[string]string{
		"DISABLE_ENV_FILE": "true", "ADMIN_TELEGRAM_ID": "1", "TELEGRAM_TOKEN": "1:test",
		"REMNAWAVE_URL": "http://unused", "REMNAWAVE_TOKEN": "test", "DATABASE_URL": "postgres://unused",
		"TRIAL_TRAFFIC_LIMIT": "10", "TRIAL_DAYS": "3", "REFERRAL_DAYS": "0", "HWID_ADD_PRICE": "50", "DAYS_IN_MONTH": "30", "REFERRAL_MODE": "default",
		"CISPAY_ENABLED": "true", "CISPAY_SHOP_ID": "shop", "CISPAY_API_KEY": "key",
		"CISPAY_ORDER_PREFIX": "t", "CISPAY_PAYMENT_METHODS": "all,sbp",
	} {
		t.Setenv(k, v)
	}
	config.InitConfig()

	suffix := time.Now().UnixNano() % 1_000_000_000_000
	if err := pool.QueryRow(ctx, `INSERT INTO customer (telegram_id, language, telegram_username) VALUES ($1, 'ru', 'ivanov') RETURNING id`, suffix).Scan(&e.customer); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO tariff (slug, name) VALUES ($1, 'Базовый') RETURNING id`, fmt.Sprintf("t%d", suffix)).Scan(&e.tariff); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO tariff_price (tariff_id, months, amount_rub) VALUES ($1, 3, 500)`, e.tariff); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(ctx, `DELETE FROM purchase WHERE customer_id = $1`, e.customer)
		_, _ = pool.Exec(ctx, `DELETE FROM customer WHERE id = $1`, e.customer)
		_, _ = pool.Exec(ctx, `DELETE FROM tariff_price WHERE tariff_id = $1`, e.tariff)
		_, _ = pool.Exec(ctx, `DELETE FROM tariff WHERE id = $1`, e.tariff)
	})

	customers, purchases, tariffs := database.NewCustomerRepository(pool), database.NewPurchaseRepository(pool), database.NewTariffRepository(pool)
	pay := payment.NewPaymentService(nil, purchases, tariffs, nil, customers, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil, nil)
	pay.SetCispayClient(cispay.NewClientWithBaseURL(kassa.URL, "shop", "key"))
	cfg := DefaultConfig()
	cfg.PublicURL = "https://cab.test"
	checkout := NewCheckoutService(cfg, repository.NewCheckoutRepo(pool), repository.NewAccountCustomerLinkRepo(pool),
		customers, purchases, tariffs, repository.NewAccountRepo(pool), nil, pay, nil, nil, nil)
	e.svc = NewPayLinkService(checkout, repository.NewPaymentLinkRepo(pool))
	return e
}

func (e *payLinkEnv) link(t *testing.T) (token string, id int64) {
	t.Helper()
	item, err := e.svc.CreateLink(context.Background(), e.customer, &e.tariff, 3, 0)
	if err != nil {
		t.Fatalf("CreateLink: %v", err)
	}
	const prefix = "https://cab.test/cabinet/pay/"
	if item.State != PayLinkActive || len(item.URL) <= len(prefix) || item.URL[:len(prefix)] != prefix {
		t.Fatalf("unexpected link: %+v", item)
	}
	return item.URL[len(prefix):], item.ID
}

func (e *payLinkEnv) state(t *testing.T, token string) *PayLinkPublic {
	t.Helper()
	v, err := e.svc.PublicView(context.Background(), token)
	if err != nil {
		t.Fatalf("PublicView: %v", err)
	}
	return v
}

func TestPayLink_PayOnceClosesLink(t *testing.T) {
	e := newPayLinkEnv(t)
	ctx := context.Background()
	token, _ := e.link(t)

	v := e.state(t, token)
	if v.State != PayLinkActive || v.Recipient != "@iv***" || v.Quote == nil || v.Quote.AmountRub != 500 || v.Quote.TariffName != "Базовый" {
		t.Fatalf("unexpected view: %+v quote=%+v", v, v.Quote)
	}

	first, err := e.svc.Pay(ctx, token, "cispay_sbp", "")
	if err != nil {
		t.Fatalf("Pay: %v", err)
	}
	again, err := e.svc.Pay(ctx, token, "cispay_sbp", "")
	if err != nil || again.PaymentURL != first.PaymentURL || e.created != 1 {
		t.Fatalf("repeat must reuse invoice: %v, %+v, created=%d", err, again, e.created)
	}
	if other, err := e.svc.Pay(ctx, token, "cispay", ""); err != nil || other.PaymentURL == first.PaymentURL || e.created != 2 {
		t.Fatalf("other method must create new invoice: %v, created=%d", err, e.created)
	}

	// Покупка записана на владельца подписки, а не на плательщика.
	var n int
	if err := e.pool.QueryRow(ctx, `SELECT COUNT(*) FROM purchase WHERE customer_id = $1 AND tariff_id = $2 AND month = 3 AND amount = 500`, e.customer, e.tariff).Scan(&n); err != nil || n != 2 {
		t.Fatalf("purchases: %d, %v", n, err)
	}

	if _, err := e.pool.Exec(ctx, `UPDATE purchase SET status = 'paid', paid_at = NOW() WHERE cispay_url = $1`, first.PaymentURL); err != nil {
		t.Fatal(err)
	}
	if v := e.state(t, token); v.State != PayLinkPaid || v.PaidAmount == nil || *v.PaidAmount != 500 || v.PaidAt == nil {
		t.Fatalf("after payment: %+v", v)
	}
	if _, err := e.svc.Pay(ctx, token, "cispay_sbp", ""); !errors.Is(err, ErrPayLinkClosed) {
		t.Fatalf("paid link must be closed, got %v", err)
	}
}

func TestPayLink_RevokeExpireUnavailable(t *testing.T) {
	e := newPayLinkEnv(t)
	ctx := context.Background()

	token, id := e.link(t)
	if err := e.svc.RevokeLink(ctx, e.customer+1, id); !errors.Is(err, ErrPayLinkNotFound) {
		t.Fatalf("foreign customer revoked link: %v", err)
	}
	if err := e.svc.RevokeLink(ctx, e.customer, id); err != nil {
		t.Fatal(err)
	}
	if v := e.state(t, token); v.State != PayLinkRevoked || v.Recipient != "" || v.Quote != nil {
		t.Fatalf("revoked view leaks data: %+v", v)
	}
	if _, err := e.svc.Pay(ctx, token, "cispay_sbp", ""); !errors.Is(err, ErrPayLinkClosed) {
		t.Fatalf("revoked: %v", err)
	}

	token, id = e.link(t)
	if _, err := e.pool.Exec(ctx, `UPDATE payment_link SET expires_at = NOW() - interval '1 second' WHERE id = $1`, id); err != nil {
		t.Fatal(err)
	}
	if _, err := e.svc.Pay(ctx, token, "cispay_sbp", ""); !errors.Is(err, ErrPayLinkClosed) {
		t.Fatalf("expired: %v", err)
	}

	token, _ = e.link(t)
	if _, err := e.svc.Pay(ctx, token, "telegram", ""); !errors.Is(err, ErrProviderDisabled) {
		t.Fatalf("stars: %v", err)
	}
	if _, err := e.pool.Exec(ctx, `UPDATE tariff SET is_active = FALSE WHERE id = $1`, e.tariff); err != nil {
		t.Fatal(err)
	}
	if v := e.state(t, token); v.State != PayLinkUnavailable {
		t.Fatalf("inactive tariff: %+v", v)
	}
	if _, err := e.svc.CreateLink(ctx, e.customer, &e.tariff, 3, 0); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("link for inactive tariff: %v", err)
	}
	if _, err := e.svc.PublicView(ctx, "nope"); !errors.Is(err, ErrPayLinkNotFound) {
		t.Fatalf("unknown token: %v", err)
	}
	if e.created != 0 {
		t.Fatalf("closed links created %d invoices", e.created)
	}
}
