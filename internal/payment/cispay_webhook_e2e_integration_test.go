//go:build integration

package payment

// Сквозной тест cisPay: создание счёта (POST /payments) → вебхук с подписью →
// перезапрос статуса → продление в панели → запись в БД. cisPay, панель и Bot
// API подменены httptest-серверами, база — настоящая. Запуск как у ЮKassa:
//
//	CABINET_INTEGRATION_PG=postgres://user:pass@localhost:5432/db?sslmode=disable \
//	  go test ./internal/payment/ -tags=integration -run CispayE2E -count=1

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/go-telegram/bot"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"remnawave-tg-shop-bot/internal/adminalert"
	"remnawave-tg-shop-bot/internal/cache"
	"remnawave-tg-shop-bot/internal/cispay"
	"remnawave-tg-shop-bot/internal/config"
	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/promo"
	"remnawave-tg-shop-bot/internal/remnawave"
	"remnawave-tg-shop-bot/internal/translation"
)

const (
	e2eCispayShop   = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
	e2eCispayKey    = "cis_sec_e2e_test_key"
	e2eCispayPrefix = "e2e"
)

// fakeCispay — поддельный API cisPay: принимает POST /payments и отдаёт
// GET /payments/status?id= по заранее выставленному состоянию платежа.
type fakeCispay struct {
	mu        sync.Mutex
	created   []map[string]any
	payments  map[string]map[string]any
	createErr int // если не 0 — POST /payments отвечает этим кодом
	badAuth   int
}

func (f *fakeCispay) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Header.Get("X-Shop-ID") != e2eCispayShop || r.Header.Get("X-Api-Key") != e2eCispayKey {
		f.badAuth++
		http.Error(w, `{"detail":"unauthorized"}`, http.StatusUnauthorized)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	switch {
	case r.Method == http.MethodPost && r.URL.Path == "/payments":
		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, `{"detail":"bad json"}`, http.StatusBadRequest)
			return
		}
		f.created = append(f.created, req)
		if f.createErr != 0 {
			w.WriteHeader(f.createErr)
			_, _ = w.Write([]byte(`{"detail":[{"loc":["body","amount"],"msg":"amount below minimum","type":"value_error"}]}`))
			return
		}
		id := uuid.NewString()
		f.payments[id] = map[string]any{
			"id": id, "order_id": req["order_id"], "status": "PENDING",
			"amount": req["amount"], "charged_amount": req["amount"], "currency": "RUB",
			"payment_method": req["payment_method"], "is_sandbox": false,
			"payload": req["payload"], "created_at": time.Now().UTC().Format(time.RFC3339),
		}
		w.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": id, "order_id": req["order_id"], "status": "PENDING",
			"amount": req["amount"], "charged_amount": req["amount"],
			"payment_url": "https://pay.cispay.test/" + id, "payload": req["payload"],
			"created_at": time.Now().UTC().Format(time.RFC3339),
		})
	case r.Method == http.MethodGet && r.URL.Path == "/payments/status":
		p, ok := f.payments[r.URL.Query().Get("id")]
		if !ok {
			http.Error(w, `{"detail":"not found"}`, http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(p)
	default:
		http.Error(w, `{"detail":"unexpected"}`, http.StatusNotImplemented)
	}
}

// update меняет поля платежа (статус, суммы, песочницу) так, как их отдаст cisPay.
func (f *fakeCispay) update(id string, fields map[string]any) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for k, v := range fields {
		f.payments[id][k] = v
	}
}

func (f *fakeCispay) lastCreated() map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.created) == 0 {
		return nil
	}
	return f.created[len(f.created)-1]
}

type cispayE2E struct {
	pool    *pgxpool.Pool
	panel   *fakePanel
	kassa   *fakeCispay
	svc     *PaymentService
	webhook http.Handler
}

func newCispayE2E(t *testing.T) *cispayE2E {
	t.Helper()
	pool := guardsTestPool(t)

	panel := newFakePanel()
	panelSrv := httptest.NewServer(panel)
	t.Cleanup(panelSrv.Close)
	kassa := &fakeCispay{payments: map[string]map[string]any{}}
	kassaSrv := httptest.NewServer(kassa)
	t.Cleanup(kassaSrv.Close)
	tg := &fakeTelegram{sent: map[string]int{}}
	tgSrv := httptest.NewServer(tg)
	t.Cleanup(tgSrv.Close)

	for k, v := range map[string]string{
		"DISABLE_ENV_FILE":       "true",
		"ADMIN_TELEGRAM_ID":      "1",
		"TELEGRAM_TOKEN":         "1:test",
		"REMNAWAVE_URL":          panelSrv.URL,
		"REMNAWAVE_TOKEN":        "test",
		"DATABASE_URL":           "postgres://unused",
		"TRIAL_TRAFFIC_LIMIT":    "10",
		"TRIAL_DAYS":             "3",
		"HWID_ADD_PRICE":         "50",
		"DAYS_IN_MONTH":          strconv.Itoa(e2eDaysInMonth),
		"REFERRAL_DAYS":          strconv.Itoa(e2eReferralDays),
		"REFERRAL_MODE":          "default",
		"CISPAY_ENABLED":         "true",
		"CISPAY_SHOP_ID":         e2eCispayShop,
		"CISPAY_API_KEY":         e2eCispayKey,
		"CISPAY_ORDER_PREFIX":    e2eCispayPrefix,
		"CISPAY_PAYMENT_METHODS": "all,sbp,card,crypto",
	} {
		t.Setenv(k, v)
	}
	config.InitConfig()

	_, f, _, _ := runtime.Caller(0)
	tr := translation.GetInstance()
	if err := tr.InitTranslations(filepath.Join(filepath.Dir(f), "..", "..", "translations"), "ru"); err != nil {
		t.Fatalf("translations: %v", err)
	}
	tgBot, err := bot.New("1:test", bot.WithServerURL(tgSrv.URL), bot.WithSkipGetMe())
	if err != nil {
		t.Fatalf("bot: %v", err)
	}
	adminalert.Init(tgBot)

	rw := remnawave.NewClient(panelSrv.URL, "test", "remote")
	customers := database.NewCustomerRepository(pool)
	purchases := database.NewPurchaseRepository(pool)
	promoSvc := promo.NewService(database.NewPromoRepository(pool), customers, purchases, rw)
	client := cispay.NewClientWithBaseURL(kassaSrv.URL, e2eCispayShop, e2eCispayKey)
	svc := NewPaymentService(tr, purchases, database.NewTariffRepository(pool), rw, customers, tgBot,
		nil, nil, nil, nil,
		database.NewReferralRepository(pool), database.NewReferralBonusLedgerRepository(pool),
		database.NewPartnerRepository(pool), cache.NewCache(time.Minute), nil, promoSvc,
		database.NewLoyaltyTierRepository(pool))
	svc.SetCispayClient(client)

	t.Cleanup(func() {
		if len(panel.unknown) > 0 {
			t.Errorf("unexpected panel requests: %v", panel.unknown)
		}
		if kassa.badAuth > 0 {
			t.Errorf("cispay got %d requests with wrong X-Shop-ID / X-Api-Key", kassa.badAuth)
		}
	})
	return &cispayE2E{pool: pool, panel: panel, kassa: kassa, svc: svc,
		webhook: cispay.NewWebhookHandler(purchases, svc, client, e2eCispayKey, e2eCispayPrefix, false)}
}

func (e *cispayE2E) customer(t *testing.T) (*database.Customer, int64) {
	t.Helper()
	ctx := context.Background()
	tgID := time.Now().UnixNano() % 1_000_000_000_000
	var id int64
	if err := e.pool.QueryRow(ctx, `INSERT INTO customer (telegram_id, language) VALUES ($1, 'ru') RETURNING id`, tgID).Scan(&id); err != nil {
		t.Fatalf("insert customer: %v", err)
	}
	t.Cleanup(func() {
		ctx := context.Background()
		_, _ = e.pool.Exec(ctx, `DELETE FROM purchase WHERE customer_id = $1`, id)
		_, _ = e.pool.Exec(ctx, `DELETE FROM customer WHERE id = $1`, id)
	})
	c, err := database.NewCustomerRepository(e.pool).FindById(ctx, id)
	if err != nil || c == nil {
		t.Fatalf("find customer: %v", err)
	}
	return c, tgID
}

// create создаёт счёт так же, как бот/кабинет, и возвращает id покупки и платежа cisPay.
func (e *cispayE2E) create(t *testing.T, c *database.Customer, amount float64, it database.InvoiceType) (int64, string) {
	t.Helper()
	url, purchaseID, err := e.svc.CreatePurchase(context.Background(), amount, 1, c, it, nil, nil, nil)
	if err != nil {
		t.Fatalf("CreatePurchase(%s): %v", it, err)
	}
	var cispayID string
	if err := e.pool.QueryRow(context.Background(), `SELECT cispay_id FROM purchase WHERE id = $1`, purchaseID).Scan(&cispayID); err != nil {
		t.Fatalf("cispay_id: %v", err)
	}
	if url != "https://pay.cispay.test/"+cispayID {
		t.Fatalf("payment url %q does not match cispay id %q", url, cispayID)
	}
	return purchaseID, cispayID
}

// notify шлёт подписанный вебхук; тело — то, что прислал бы cisPay.
func (e *cispayE2E) notify(t *testing.T, purchaseID int64, cispayID, status string) int {
	t.Helper()
	body := fmt.Sprintf(`{"id":%q,"store_id":%q,"order_id":"%s-%d","payment_method":"SBP","status":%q,"amount":1,"currency":"RUB","is_sandbox":false,"payload":"%d"}`,
		cispayID, e2eCispayShop, e2eCispayPrefix, purchaseID, status, purchaseID)
	mac := hmac.New(sha256.New, []byte(e2eCispayKey))
	mac.Write([]byte(body))
	req := httptest.NewRequest(http.MethodPost, "/cispay-hook", strings.NewReader(body))
	req.Header.Set("X-Signature", hex.EncodeToString(mac.Sum(nil)))
	rec := httptest.NewRecorder()
	e.webhook.ServeHTTP(rec, req)
	return rec.Code
}

func (e *cispayE2E) status(t *testing.T, purchaseID int64) string {
	t.Helper()
	var s string
	if err := e.pool.QueryRow(context.Background(), `SELECT status FROM purchase WHERE id = $1`, purchaseID).Scan(&s); err != nil {
		t.Fatalf("purchase status: %v", err)
	}
	return s
}

// Счёт СБП: правильный запрос в cisPay, затем PAID по вебхуку продлевает
// подписку; повтор вебхука ничего не продлевает второй раз.
func TestCispayE2E_SBPPaidExtendsSubscription(t *testing.T) {
	e := newCispayE2E(t)
	c, tgID := e.customer(t)
	expire := time.Now().UTC().Add(5 * 24 * time.Hour).Truncate(time.Second)
	e.panel.addUser(tgID, expire)

	purchaseID, cispayID := e.create(t, c, 199, database.InvoiceTypeCispaySBP)
	req := e.kassa.lastCreated()
	if req["amount"] != float64(19900) || req["currency"] != "RUB" || req["payment_method"] != "SBP" ||
		req["order_id"] != fmt.Sprintf("%s-%d", e2eCispayPrefix, purchaseID) ||
		req["customer_id"] != strconv.FormatInt(c.ID, 10) || req["payload"] != strconv.FormatInt(purchaseID, 10) {
		t.Fatalf("unexpected create request: %v", req)
	}
	if s := e.status(t, purchaseID); s != string(database.PurchaseStatusPending) {
		t.Fatalf("status after create %q, want pending", s)
	}

	// Пока cisPay говорит PENDING, вебхук с телом PAID ничего не зачисляет:
	// решает статус из API, а не тело.
	if code := e.notify(t, purchaseID, cispayID, "PAID"); code != http.StatusOK {
		t.Fatalf("webhook: %d", code)
	}
	if s := e.status(t, purchaseID); s != string(database.PurchaseStatusPending) {
		t.Fatalf("credited by webhook body alone: status %q", s)
	}

	e.kassa.update(cispayID, map[string]any{"status": "PAID", "paid_at": time.Now().UTC().Format(time.RFC3339)})
	if code := e.notify(t, purchaseID, cispayID, "PAID"); code != http.StatusOK {
		t.Fatalf("webhook: %d", code)
	}
	if s := e.status(t, purchaseID); s != string(database.PurchaseStatusPaid) {
		t.Fatalf("status %q, want paid", s)
	}
	want := expire.AddDate(0, 0, e2eDaysInMonth)
	if got := e.panel.user(tgID).ExpireAt; !sameDay(got, want) {
		t.Fatalf("panel expire %v, want %v", got, want)
	}

	if code := e.notify(t, purchaseID, cispayID, "PAID"); code != http.StatusOK {
		t.Fatalf("repeated webhook: %d", code)
	}
	if n := e.panel.count(fmt.Sprintf("PATCH %d", tgID)); n != 1 {
		t.Fatalf("panel extended %d times, want 1", n)
	}
}

// FAILED не отменяет покупку: покупатель повторяет оплату того же счёта, и
// следующий PAID зачисляется. EXPIRED отменяет.
func TestCispayE2E_FailedThenRetryPaid(t *testing.T) {
	e := newCispayE2E(t)
	c, tgID := e.customer(t)
	e.panel.addUser(tgID, time.Now().Add(24*time.Hour))

	purchaseID, cispayID := e.create(t, c, 299, database.InvoiceTypeCispay)
	if req := e.kassa.lastCreated(); req["payment_method"] != nil {
		t.Fatalf("general form must send payment_method null, got %v", req["payment_method"])
	}
	e.kassa.update(cispayID, map[string]any{"status": "FAILED", "payment_method": "CARD"})
	if code := e.notify(t, purchaseID, cispayID, "FAILED"); code != http.StatusOK {
		t.Fatalf("webhook: %d", code)
	}
	if s := e.status(t, purchaseID); s != string(database.PurchaseStatusPending) {
		t.Fatalf("status after FAILED %q, want pending", s)
	}
	e.kassa.update(cispayID, map[string]any{"status": "PAID"})
	if code := e.notify(t, purchaseID, cispayID, "PAID"); code != http.StatusOK {
		t.Fatalf("webhook: %d", code)
	}
	if s := e.status(t, purchaseID); s != string(database.PurchaseStatusPaid) {
		t.Fatalf("status after retry %q, want paid", s)
	}

	purchase2, cispay2 := e.create(t, c, 299, database.InvoiceTypeCispay)
	e.kassa.update(cispay2, map[string]any{"status": "EXPIRED"})
	if code := e.notify(t, purchase2, cispay2, "EXPIRED"); code != http.StatusOK {
		t.Fatalf("webhook: %d", code)
	}
	if s := e.status(t, purchase2); s != string(database.PurchaseStatusCancel) {
		t.Fatalf("status after EXPIRED %q, want cancel", s)
	}
}

// Крипта: amount в ответе уже в центах USD, сверяется source_amount в копейках.
func TestCispayE2E_CryptoUsesSourceAmount(t *testing.T) {
	e := newCispayE2E(t)
	c, tgID := e.customer(t)
	e.panel.addUser(tgID, time.Now().Add(24*time.Hour))

	purchaseID, cispayID := e.create(t, c, 990, database.InvoiceTypeCispayCrypto)
	e.kassa.update(cispayID, map[string]any{
		"status": "PAID", "payment_method": "CRYPTO", "currency": "USD", "amount": 1031,
		"source_currency": "RUB", "source_amount": 99000, "fx_rate": 96.0,
	})
	if code := e.notify(t, purchaseID, cispayID, "PAID"); code != http.StatusOK {
		t.Fatalf("webhook: %d", code)
	}
	if s := e.status(t, purchaseID); s != string(database.PurchaseStatusPaid) {
		t.Fatalf("crypto status %q, want paid", s)
	}
}

// Не зачисляются: оплата меньшей суммы и тестовый платёж из Песочницы.
func TestCispayE2E_MismatchAndSandboxNotCredited(t *testing.T) {
	e := newCispayE2E(t)
	c, tgID := e.customer(t)
	e.panel.addUser(tgID, time.Now().Add(24*time.Hour))

	p1, id1 := e.create(t, c, 199, database.InvoiceTypeCispaySBP)
	e.kassa.update(id1, map[string]any{"status": "PAID", "amount": 9900})
	if code := e.notify(t, p1, id1, "PAID"); code != http.StatusOK {
		t.Fatalf("webhook: %d", code)
	}
	if s := e.status(t, p1); s != string(database.PurchaseStatusPending) {
		t.Fatalf("underpaid status %q, want pending", s)
	}

	p2, id2 := e.create(t, c, 199, database.InvoiceTypeCispaySBP)
	e.kassa.update(id2, map[string]any{"status": "PAID", "is_sandbox": true})
	if code := e.notify(t, p2, id2, "PAID"); code != http.StatusOK {
		t.Fatalf("webhook: %d", code)
	}
	if s := e.status(t, p2); s != string(database.PurchaseStatusPending) {
		t.Fatalf("sandbox status %q, want pending", s)
	}
	if n := e.panel.count(fmt.Sprintf("PATCH %d", tgID)); n != 0 {
		t.Fatalf("panel extended %d times, want 0", n)
	}
}

// Карта меньше 50 ₽ — отказ без запроса в cisPay; отказ cisPay 422 — та же
// понятная ошибка, а не «касса недоступна».
func TestCispayE2E_AmountRejections(t *testing.T) {
	e := newCispayE2E(t)
	c, _ := e.customer(t)

	_, _, err := e.svc.CreatePurchase(context.Background(), 49, 1, c, database.InvoiceTypeCispayCard, nil, nil, nil)
	if !errors.Is(err, ErrMethodNotAvailableForAmount) {
		t.Fatalf("card 49 RUB: err %v, want ErrMethodNotAvailableForAmount", err)
	}
	if req := e.kassa.lastCreated(); req != nil {
		t.Fatalf("cispay was called for card below minimum: %v", req)
	}

	e.kassa.mu.Lock()
	e.kassa.createErr = http.StatusUnprocessableEntity
	e.kassa.mu.Unlock()
	_, _, err = e.svc.CreatePurchase(context.Background(), 100, 1, c, database.InvoiceTypeCispayCrypto, nil, nil, nil)
	if !errors.Is(err, ErrMethodNotAvailableForAmount) {
		t.Fatalf("crypto 422: err %v, want ErrMethodNotAvailableForAmount", err)
	}
}
