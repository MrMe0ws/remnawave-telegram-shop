//go:build integration

package payment

// Сквозной тест Anore: создание счёта (POST /payments) → вебхук с подписью или
// поллинг → перезапрос статуса → продление в панели → запись в БД. Anore, панель
// и Bot API подменены httptest-серверами, база — настоящая. Запуск как у ЮKassa:
//
//	CABINET_INTEGRATION_PG=postgres://user:pass@localhost:5432/db?sslmode=disable \
//	  go test ./internal/payment/ -tags=integration -run AnoreE2E -count=1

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
	"remnawave-tg-shop-bot/internal/anore"
	"remnawave-tg-shop-bot/internal/cache"
	"remnawave-tg-shop-bot/internal/config"
	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/promo"
	"remnawave-tg-shop-bot/internal/remnawave"
	"remnawave-tg-shop-bot/internal/translation"
)

const (
	e2eAnoreKey    = "an_live_e2e_key"
	e2eAnoreSecret = "e2e_webhook_secret"
	e2eAnorePrefix = "e2e"
)

// fakeAnore — поддельный API Anore: POST /payments и GET /payments/{id}.
type fakeAnore struct {
	mu        sync.Mutex
	created   []map[string]any
	payments  map[string]map[string]any
	createErr int  // если не 0 — POST /payments отвечает этим кодом
	noURL     bool // счёт заведён, ссылки нет (H2H СБП)
	badAuth   int
}

func (f *fakeAnore) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Header.Get("Authorization") != "Bearer "+e2eAnoreKey {
		f.badAuth++
		http.Error(w, `{"message":"unauthorized"}`, http.StatusUnauthorized)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	id, isGet := strings.CutPrefix(r.URL.Path, "/payments/")
	switch {
	case r.Method == http.MethodPost && r.URL.Path == "/payments":
		var req map[string]any
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, `{"message":"bad json"}`, http.StatusBadRequest)
			return
		}
		f.created = append(f.created, req)
		if f.createErr != 0 {
			http.Error(w, `{"message":"amount limit"}`, f.createErr)
			return
		}
		id := uuid.NewString()
		// Как в документации: в GET нет ни orderId, ни test.
		f.payments[id] = map[string]any{"success": true, "id": id, "amount": req["amount"],
			"rubAmount": req["amount"], "currency": "rub", "status": "new", "paid": false}
		resp := map[string]any{"success": !f.noURL, "id": id, "orderId": req["orderId"],
			"amount": req["amount"], "currency": "rub", "status": "new"}
		if !f.noURL {
			resp["paymentUrl"] = "https://pay.anore.test/" + id
		}
		_ = json.NewEncoder(w).Encode(resp)
	case r.Method == http.MethodGet && isGet:
		p, ok := f.payments[id]
		if !ok {
			http.Error(w, `{"message":"not found"}`, http.StatusNotFound)
			return
		}
		_ = json.NewEncoder(w).Encode(p)
	default:
		http.Error(w, `{"message":"unexpected"}`, http.StatusNotImplemented)
	}
}

func (f *fakeAnore) update(id string, fields map[string]any) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for k, v := range fields {
		f.payments[id][k] = v
	}
}

func (f *fakeAnore) lastCreated() map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.created) == 0 {
		return nil
	}
	return f.created[len(f.created)-1]
}

type anoreE2E struct {
	pool    *pgxpool.Pool
	panel   *fakePanel
	kassa   *fakeAnore
	svc     *PaymentService
	rec     *anore.Reconciler
	webhook http.Handler
}

func newAnoreE2E(t *testing.T) *anoreE2E {
	t.Helper()
	pool := guardsTestPool(t)

	panel := newFakePanel()
	panelSrv := httptest.NewServer(panel)
	t.Cleanup(panelSrv.Close)
	kassa := &fakeAnore{payments: map[string]map[string]any{}}
	kassaSrv := httptest.NewServer(kassa)
	t.Cleanup(kassaSrv.Close)
	tg := &fakeTelegram{sent: map[string]int{}}
	tgSrv := httptest.NewServer(tg)
	t.Cleanup(tgSrv.Close)

	for k, v := range map[string]string{
		"DISABLE_ENV_FILE":      "true",
		"ADMIN_TELEGRAM_ID":     "1",
		"TELEGRAM_TOKEN":        "1:test",
		"REMNAWAVE_URL":         panelSrv.URL,
		"REMNAWAVE_TOKEN":       "test",
		"DATABASE_URL":          "postgres://unused",
		"TRIAL_TRAFFIC_LIMIT":   "10",
		"TRIAL_DAYS":            "3",
		"HWID_ADD_PRICE":        "50",
		"DAYS_IN_MONTH":         strconv.Itoa(e2eDaysInMonth),
		"REFERRAL_DAYS":         strconv.Itoa(e2eReferralDays),
		"REFERRAL_MODE":         "default",
		"ANORE_ENABLED":         "true",
		"ANORE_WEBHOOK_SECRET":  e2eAnoreSecret,
		"ANORE_API_KEY":         e2eAnoreKey,
		"ANORE_ORDER_PREFIX":    e2eAnorePrefix,
		"ANORE_PAYMENT_METHODS": "all,sbp,card,crypto",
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
	client := anore.NewClientWithBaseURL(kassaSrv.URL, e2eAnoreKey, 0)
	svc := NewPaymentService(tr, purchases, database.NewTariffRepository(pool), rw, customers, tgBot,
		nil, nil, nil, nil,
		database.NewReferralRepository(pool), database.NewReferralBonusLedgerRepository(pool),
		database.NewPartnerRepository(pool), cache.NewCache(time.Minute), nil, promoSvc,
		database.NewLoyaltyTierRepository(pool))
	svc.SetAnoreClient(client)

	t.Cleanup(func() {
		if len(panel.unknown) > 0 {
			t.Errorf("unexpected panel requests: %v", panel.unknown)
		}
		if kassa.badAuth > 0 {
			t.Errorf("anore got %d requests with wrong Authorization", kassa.badAuth)
		}
	})
	rec := anore.NewReconciler(purchases, svc, client, e2eAnorePrefix, false)
	return &anoreE2E{pool: pool, panel: panel, kassa: kassa, svc: svc, rec: rec,
		webhook: anore.NewWebhookHandler(rec, e2eAnoreSecret)}
}

func (e *anoreE2E) customer(t *testing.T) (*database.Customer, int64) {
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

// create создаёт счёт так же, как бот/кабинет, и возвращает id покупки и платежа Anore.
func (e *anoreE2E) create(t *testing.T, c *database.Customer, amount float64, it database.InvoiceType) (int64, string) {
	t.Helper()
	url, purchaseID, err := e.svc.CreatePurchase(context.Background(), amount, 1, c, it, nil, nil, nil)
	if err != nil {
		t.Fatalf("CreatePurchase(%s): %v", it, err)
	}
	var anoreID string
	if err := e.pool.QueryRow(context.Background(), `SELECT anore_id FROM purchase WHERE id = $1`, purchaseID).Scan(&anoreID); err != nil {
		t.Fatalf("anore_id: %v", err)
	}
	if url != "https://pay.anore.test/"+anoreID {
		t.Fatalf("payment url %q does not match anore id %q", url, anoreID)
	}
	return purchaseID, anoreID
}

// notify шлёт подписанный вебхук; тело — то, что прислал бы Anore.
func (e *anoreE2E) notify(t *testing.T, purchaseID int64, anoreID, event string) int {
	t.Helper()
	body := fmt.Sprintf(`{"event":%q,"id":%q,"orderId":"%s-%d","amount":1,"currency":"rub","status":"paid"}`,
		event, anoreID, e2eAnorePrefix, purchaseID)
	mac := hmac.New(sha256.New, []byte(e2eAnoreSecret))
	mac.Write([]byte(body))
	req := httptest.NewRequest(http.MethodPost, "/anore-hook", strings.NewReader(body))
	req.Header.Set("Anore-Signature", hex.EncodeToString(mac.Sum(nil)))
	rec := httptest.NewRecorder()
	e.webhook.ServeHTTP(rec, req)
	return rec.Code
}

func (e *anoreE2E) status(t *testing.T, purchaseID int64) string {
	t.Helper()
	var s string
	if err := e.pool.QueryRow(context.Background(), `SELECT status FROM purchase WHERE id = $1`, purchaseID).Scan(&s); err != nil {
		t.Fatalf("purchase status: %v", err)
	}
	return s
}

func (e *anoreE2E) wantStatus(t *testing.T, purchaseID int64, want database.PurchaseStatus) {
	t.Helper()
	if s := e.status(t, purchaseID); s != string(want) {
		t.Fatalf("purchase status %q, want %q", s, want)
	}
}

func (e *anoreE2E) mustNotify(t *testing.T, purchaseID int64, anoreID, event string) {
	t.Helper()
	if code := e.notify(t, purchaseID, anoreID, event); code != http.StatusOK {
		t.Fatalf("webhook %s: %d", event, code)
	}
}

// Счёт СБП: рубли, а не копейки; зачисляет статус из API, а не тело вебхука;
// повторный вебхук и поллинг второй раз подписку не продлевают.
func TestAnoreE2E_SBPPaidExtendsOnce(t *testing.T) {
	e := newAnoreE2E(t)
	c, tgID := e.customer(t)
	expire := time.Now().UTC().Add(5 * 24 * time.Hour).Truncate(time.Second)
	e.panel.addUser(tgID, expire)

	purchaseID, anoreID := e.create(t, c, 199, database.InvoiceTypeAnoreSBP)
	req := e.kassa.lastCreated()
	identity, _ := req["user_identity"].(map[string]any)
	if req["amount"] != float64(199) || req["currency"] != "RUB" || fmt.Sprint(req["methods"]) != "[sbp]" ||
		req["orderId"] != fmt.Sprintf("%s-%d", e2eAnorePrefix, purchaseID) || req["shopId"] != nil ||
		identity["type"] != "external_id" || identity["value"] != fmt.Sprintf("%s-%d", e2eAnorePrefix, c.ID) {
		t.Fatalf("unexpected create request: %v", req)
	}
	e.wantStatus(t, purchaseID, database.PurchaseStatusPending)

	e.mustNotify(t, purchaseID, anoreID, "payment.succeeded")
	e.wantStatus(t, purchaseID, database.PurchaseStatusPending)

	e.kassa.update(anoreID, map[string]any{"status": "paid", "paid": true, "rubAmount": 210})
	e.mustNotify(t, purchaseID, anoreID, "payment.succeeded")
	e.wantStatus(t, purchaseID, database.PurchaseStatusPaid)
	if got, want := e.panel.user(tgID).ExpireAt, expire.AddDate(0, 0, e2eDaysInMonth); !sameDay(got, want) {
		t.Fatalf("panel expire %v, want %v", got, want)
	}

	e.mustNotify(t, purchaseID, anoreID, "payment.succeeded")
	e.rec.PollPending(context.Background())
	if n := e.panel.count(fmt.Sprintf("PATCH %d", tgID)); n != 1 {
		t.Fatalf("panel extended %d times, want 1", n)
	}
}

// Вебхук не дошёл: оплату находит поллинг. Одновременные вебхуки и поллинг
// продлевают подписку один раз.
func TestAnoreE2E_PollAndConcurrentWebhooks(t *testing.T) {
	e := newAnoreE2E(t)
	c, tgID := e.customer(t)
	e.panel.addUser(tgID, time.Now().Add(24*time.Hour))

	p1, id1 := e.create(t, c, 299, database.InvoiceTypeAnore)
	if _, ok := e.kassa.lastCreated()["methods"]; ok {
		t.Fatal("general form must not send methods")
	}
	e.kassa.update(id1, map[string]any{"status": "paid"})
	e.rec.PollPending(context.Background())
	e.wantStatus(t, p1, database.PurchaseStatusPaid)

	p2, id2 := e.create(t, c, 299, database.InvoiceTypeAnoreCard)
	e.kassa.update(id2, map[string]any{"status": "paid"})
	var wg sync.WaitGroup
	for range 6 {
		wg.Go(func() { e.notify(t, p2, id2, "payment.succeeded") })
	}
	wg.Go(func() { e.rec.PollPending(context.Background()) })
	wg.Wait()
	e.wantStatus(t, p2, database.PurchaseStatusPaid)
	if n := e.panel.count(fmt.Sprintf("PATCH %d", tgID)); n != 2 {
		t.Fatalf("panel extended %d times, want 2 (one per purchase)", n)
	}
}

// expired отменяет, недоплата не зачисляется.
func TestAnoreE2E_ExpiredAndUnderpaid(t *testing.T) {
	e := newAnoreE2E(t)
	c, tgID := e.customer(t)
	e.panel.addUser(tgID, time.Now().Add(24*time.Hour))

	p1, id1 := e.create(t, c, 199, database.InvoiceTypeAnoreCrypto)
	e.kassa.update(id1, map[string]any{"status": "expired"})
	e.mustNotify(t, p1, id1, "payment.expired")
	e.wantStatus(t, p1, database.PurchaseStatusCancel)

	// Поздняя оплата отменённой покупки: редкий проход её видит, но не зачисляет.
	e.kassa.update(id1, map[string]any{"status": "paid"})
	e.rec.PollStale(context.Background())
	e.wantStatus(t, p1, database.PurchaseStatusCancel)

	p2, id2 := e.create(t, c, 199, database.InvoiceTypeAnoreSBP)
	e.kassa.update(id2, map[string]any{"status": "paid", "amount": 198.99})
	e.mustNotify(t, p2, id2, "payment.succeeded")
	e.wantStatus(t, p2, database.PurchaseStatusPending)
	if n := e.panel.count(fmt.Sprintf("PATCH %d", tgID)); n != 0 {
		t.Fatalf("panel extended %d times, want 0", n)
	}
}

// 400 — понятная ошибка; счёт без ссылки остаётся под присмотром поллера.
func TestAnoreE2E_CreateFailures(t *testing.T) {
	e := newAnoreE2E(t)
	c, tgID := e.customer(t)
	e.panel.addUser(tgID, time.Now().Add(24*time.Hour))
	ctx := context.Background()

	e.kassa.createErr = http.StatusBadRequest
	_, _, err := e.svc.CreatePurchase(ctx, 5, 1, c, database.InvoiceTypeAnoreCard, nil, nil, nil)
	if !errors.Is(err, ErrMethodNotAvailableForAmount) {
		t.Fatalf("400: err %v, want ErrMethodNotAvailableForAmount", err)
	}

	e.kassa.createErr, e.kassa.noURL = 0, true
	if _, _, err := e.svc.CreatePurchase(ctx, 199, 1, c, database.InvoiceTypeAnoreSBP, nil, nil, nil); err == nil {
		t.Fatal("invoice without url must be an error for the customer")
	}
	var purchaseID int64
	var anoreID string
	if err := e.pool.QueryRow(ctx, `SELECT id, anore_id FROM purchase WHERE customer_id = $1 AND status = 'pending'`, c.ID).Scan(&purchaseID, &anoreID); err != nil {
		t.Fatalf("invoice without url is lost: %v", err)
	}
	e.kassa.update(anoreID, map[string]any{"status": "paid"})
	e.rec.PollPending(ctx)
	e.wantStatus(t, purchaseID, database.PurchaseStatusPaid)
}
