package anore

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"remnawave-tg-shop-bot/internal/database"
)

const (
	testSecret = "whsec"
	testID     = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"
)

// fakeShop — хранилище, обработчик покупок и API Anore в одном лице.
type fakeShop struct {
	purchases map[int64]*database.Purchase
	payments  map[string]*Payment
	getErr    map[string]error
	testKey   bool
	findErr   error
	procErr   error
	procCtx   error

	gets      []string
	processed []int64
	cancelled []int64
	alerts    []string
	alertCtx  error
}

func (f *fakeShop) FindById(_ context.Context, id int64) (*database.Purchase, error) {
	return f.purchases[id], f.findErr
}

func (f *fakeShop) FindByInvoiceTypeAndStatus(_ context.Context, it database.InvoiceType, st database.PurchaseStatus) (*[]database.Purchase, error) {
	var out []database.Purchase
	for id := int64(0); id < 100; id++ {
		if p := f.purchases[id]; p != nil && p.InvoiceType == it && p.Status == st {
			out = append(out, *p)
		}
	}
	return &out, nil
}

func (f *fakeShop) FindByInvoiceTypesCreatedSince(ctx context.Context, types []database.InvoiceType, st database.PurchaseStatus, since time.Time) ([]database.Purchase, error) {
	var out []database.Purchase
	for _, it := range types {
		found, _ := f.FindByInvoiceTypeAndStatus(ctx, it, st)
		for _, p := range *found {
			if !p.CreatedAt.Before(since) {
				out = append(out, p)
			}
		}
	}
	return out, nil
}

func (f *fakeShop) GetPayment(_ context.Context, id string) (*Payment, error) {
	f.gets = append(f.gets, id)
	if err := f.getErr[id]; err != nil {
		return nil, err
	}
	return f.payments[id], nil
}

func (f *fakeShop) IsTestKey() bool { return f.testKey }

func (f *fakeShop) ProcessPurchaseById(ctx context.Context, id int64) error {
	f.procCtx = ctx.Err()
	if f.procErr == nil {
		f.processed = append(f.processed, id)
	}
	return f.procErr
}

func (f *fakeShop) CancelAnorePayment(id int64) error {
	f.cancelled = append(f.cancelled, id)
	return nil
}

func (f *fakeShop) NotifyAnoreNeedsAttention(ctx context.Context, _ *database.Purchase, _, reason string) {
	f.alerts = append(f.alerts, reason)
	f.alertCtx = ctx.Err()
}

func newFakeShop() *fakeShop {
	id := testID
	return &fakeShop{
		purchases: map[int64]*database.Purchase{42: {
			ID: 42, InvoiceType: database.InvoiceTypeAnoreSBP, Status: database.PurchaseStatusPending,
			Amount: 199.9, AnoreID: &id, CreatedAt: time.Now(),
		}},
		payments: map[string]*Payment{testID: {ID: testID, Amount: 199.9, Currency: "rub", Status: StatusPaid}},
		getErr:   map[string]error{},
	}
}

func (f *fakeShop) reconciler(acceptTest bool) *Reconciler {
	return NewReconciler(f, f, f, "shop", acceptTest)
}

func TestReconcile(t *testing.T) {
	old := time.Now().Add(-25 * time.Hour)
	notFound := &APIError{StatusCode: 404}
	for name, tc := range map[string]struct {
		change     func(f *fakeShop, pu *database.Purchase, p *Payment)
		acceptTest bool
		processed  bool
		cancelled  bool
		alert      bool
		wantErr    bool
	}{
		"paid":                    {processed: true},
		"paid with fee on top":    {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Amount = 210 }, processed: true},
		"own order id":            {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.OrderID = "shop-42" }, processed: true},
		"id case differs":         {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.ID = strings.ToUpper(p.ID) }, processed: true},
		"kopeck short":            {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Amount = 199.89 }, alert: true},
		"wrong currency":          {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Currency = "usd" }, alert: true},
		"no currency":             {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Currency = "" }, alert: true},
		"foreign order id":        {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.OrderID = "shop-43" }, alert: true},
		"foreign payment id":      {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.ID = "other" }},
		"other provider purchase": {change: func(_ *fakeShop, pu *database.Purchase, _ *Payment) { pu.InvoiceType = database.InvoiceTypeCispay }},
		"test payment":            {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Test = true }},
		"test key":                {change: func(f *fakeShop, _ *database.Purchase, _ *Payment) { f.testKey = true }},
		"test key accepted":       {change: func(f *fakeShop, _ *database.Purchase, _ *Payment) { f.testKey = true }, acceptTest: true, processed: true},
		"new":                     {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Status = StatusNew }},
		"unknown status":          {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Status = "hold" }},
		"expired":                 {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Status = StatusExpired }, cancelled: true},
		"refunded":                {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Status = StatusRefunded }, alert: true},
		"written off":             {change: func(_ *fakeShop, _ *database.Purchase, p *Payment) { p.Status = StatusWrittenOff }, alert: true},
		"fresh 404":               {change: func(f *fakeShop, _ *database.Purchase, _ *Payment) { f.getErr[testID] = notFound }, wantErr: true},
		"stale 404":               {change: func(f *fakeShop, pu *database.Purchase, _ *Payment) { f.getErr[testID] = notFound; pu.CreatedAt = old }, cancelled: true},
		"stale 401": {change: func(f *fakeShop, pu *database.Purchase, _ *Payment) {
			f.getErr[testID] = &APIError{StatusCode: 401}
			pu.CreatedAt = old
		}, wantErr: true},
		"processing failed": {change: func(f *fakeShop, _ *database.Purchase, _ *Payment) { f.procErr = errors.New("panel down") }, wantErr: true},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFakeShop()
			pu := f.purchases[42]
			if tc.change != nil {
				tc.change(f, pu, f.payments[testID])
			}
			r := f.reconciler(tc.acceptTest)
			for range 2 { // админа зовём один раз, сколько бы проходов ни было
				if err := r.Reconcile(context.Background(), pu); (err != nil) != tc.wantErr {
					t.Fatalf("err = %v, wantErr %v", err, tc.wantErr)
				}
			}
			if (len(f.processed) > 0) != tc.processed || (len(f.cancelled) > 0) != tc.cancelled {
				t.Errorf("processed %v, cancelled %v", f.processed, f.cancelled)
			}
			if want := map[bool]int{true: 1}[tc.alert]; len(f.alerts) != want {
				t.Errorf("alerts %v, want %d", f.alerts, want)
			}
		})
	}
}

func TestReconcile_StuckPaidAlertsOnce(t *testing.T) {
	f := newFakeShop()
	pu := f.purchases[42]
	pu.CreatedAt = time.Now().Add(-time.Hour)
	r := f.reconciler(false)
	f.procErr = database.ErrPurchaseLocked
	_ = r.Reconcile(context.Background(), pu)
	if len(f.alerts) != 0 {
		t.Fatalf("lock is not a failure: %v", f.alerts)
	}
	f.procErr = errors.New("tariff not found")
	_ = r.Reconcile(context.Background(), pu)
	if len(f.alerts) != 0 {
		t.Fatalf("alert on the first failure of an old purchase: %v", f.alerts)
	}
	r.failedSince.Store(pu.ID, time.Now().Add(-stuckAge-time.Second))
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_ = r.Reconcile(ctx, pu)
	if len(f.alerts) != 1 || f.alertCtx != nil {
		t.Fatalf("alerts %v, alert context %v", f.alerts, f.alertCtx)
	}
	for range 3 {
		if err := r.Reconcile(context.Background(), pu); err == nil {
			t.Fatal("error lost, webhook would not be repeated")
		}
	}
	if len(f.alerts) != 1 {
		t.Fatalf("alerts %v, want 1", f.alerts)
	}
	f.procErr = nil
	_ = r.Reconcile(context.Background(), pu)
	if _, ok := r.failedSince.Load(pu.ID); ok {
		t.Fatal("failure time survived a successful crediting")
	}
}

// Обрыв вебхука не должен прерывать начатое зачисление.
func TestReconcile_CreditingSurvivesCancel(t *testing.T) {
	f := newFakeShop()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := f.reconciler(false).Reconcile(ctx, f.purchases[42]); err != nil || f.procCtx != nil {
		t.Fatalf("err %v, crediting context %v", err, f.procCtx)
	}
}

// Старые покупки проверяет только редкий проход; оплата отменённой покупки —
// оповещение без зачисления.
func TestPollStale(t *testing.T) {
	f := newFakeShop()
	f.purchases[42].CreatedAt = time.Now().Add(-30 * time.Hour)
	r := f.reconciler(false)
	r.PollPending(context.Background())
	if len(f.gets) != 0 {
		t.Fatalf("frequent poll touched a stale purchase: %v", f.gets)
	}
	r.PollStale(context.Background())
	if len(f.processed) != 1 {
		t.Fatalf("stale paid purchase is not credited: %v", f.processed)
	}

	f = newFakeShop()
	f.purchases[42].Status = database.PurchaseStatusCancel
	r = f.reconciler(false)
	r.PollPending(context.Background())
	for range 2 {
		r.PollStale(context.Background())
	}
	if len(f.processed) != 0 || len(f.alerts) != 1 {
		t.Fatalf("late payment: processed %v, alerts %v", f.processed, f.alerts)
	}
	f.payments[testID].Status = StatusExpired
	r = f.reconciler(false)
	r.PollStale(context.Background())
	if len(f.alerts) != 1 {
		t.Fatalf("alert for an unpaid cancelled purchase: %v", f.alerts)
	}
}

// После 429 проход обрывается, а следующий начинается с той же покупки.
func TestPollPending_RateLimitResumes(t *testing.T) {
	f := newFakeShop()
	f.purchases = map[int64]*database.Purchase{}
	for i := int64(1); i <= 3; i++ {
		id := fmt.Sprintf("pay-%d", i)
		f.purchases[i] = &database.Purchase{ID: i, InvoiceType: database.InvoiceTypeAnore, Status: database.PurchaseStatusPending, Amount: 10, AnoreID: &id, CreatedAt: time.Now()}
		f.payments[id] = &Payment{ID: id, Amount: 10, Currency: "rub", Status: StatusNew}
	}
	f.getErr["pay-2"] = &APIError{StatusCode: 429}
	r := f.reconciler(false)
	r.PollPending(context.Background())
	if got := strings.Join(f.gets, ","); got != "pay-1,pay-2" {
		t.Fatalf("first pass: %s", got)
	}
	delete(f.getErr, "pay-2")
	f.purchases[2].Status = database.PurchaseStatusPaid // покупку, на которой остановились, закрыл вебхук
	f.gets = nil
	r.PollPending(context.Background())
	if got := strings.Join(f.gets, ","); got != "pay-3,pay-1" {
		t.Fatalf("second pass: %s", got)
	}
	f.purchases = nil
	r.PollPending(context.Background()) // пустой список не должен ронять поллер
}

func sign(body, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(body))
	return hex.EncodeToString(mac.Sum(nil))
}

func TestWebhook(t *testing.T) {
	succeeded := `{"event":"payment.succeeded","id":"` + testID + `","orderId":"shop-42"}`
	for name, tc := range map[string]struct {
		body      string
		signature string // пусто — верная подпись
		change    func(f *fakeShop)
		code      int
		processed bool
		alerts    int
		noAPI     bool
	}{
		"paid":               {body: succeeded, code: 200, processed: true},
		"bad signature":      {body: succeeded, signature: sign(succeeded, "other"), code: 401, noAPI: true},
		"not hex signature":  {body: succeeded, signature: "zz", code: 401, noAPI: true},
		"bad json":           {body: "{", code: 400, noAPI: true},
		"payout event":       {body: `{"event":"payout.succeeded","id":"x","orderId":"shop-42"}`, code: 200, noAPI: true},
		"foreign prefix":     {body: strings.Replace(succeeded, "shop-42", "stand-42", 1), code: 200, noAPI: true},
		"unknown purchase":   {body: strings.Replace(succeeded, "shop-42", "shop-77", 1), code: 200, noAPI: true},
		"foreign payment id": {body: strings.Replace(succeeded, testID, "other", 1), code: 200, noAPI: true},
		"id not saved yet": {body: succeeded, code: 503, noAPI: true, change: func(f *fakeShop) {
			f.purchases[42].Status, f.purchases[42].AnoreID = database.PurchaseStatusNew, nil
		}},
		"already paid": {body: succeeded, code: 200, noAPI: true, change: func(f *fakeShop) {
			f.purchases[42].Status = database.PurchaseStatusPaid
		}},
		"paid after cancel": {body: succeeded, code: 200, noAPI: true, alerts: 1, change: func(f *fakeShop) {
			f.purchases[42].Status = database.PurchaseStatusCancel
		}},
		"db down":       {body: succeeded, code: 500, noAPI: true, change: func(f *fakeShop) { f.findErr = errors.New("db") }},
		"anore is down": {body: succeeded, code: 500, change: func(f *fakeShop) { f.getErr[testID] = errors.New("timeout") }},
		"purchase locked": {body: succeeded, code: 500, change: func(f *fakeShop) {
			f.procErr = database.ErrPurchaseLocked
		}},
	} {
		t.Run(name, func(t *testing.T) {
			f := newFakeShop()
			if tc.change != nil {
				tc.change(f)
			}
			sig := tc.signature
			if sig == "" {
				sig = sign(tc.body, testSecret)
			}
			req := httptest.NewRequest(http.MethodPost, "/anore-hook", strings.NewReader(tc.body))
			req.Header.Set("Anore-Signature", sig)
			rec := httptest.NewRecorder()
			NewWebhookHandler(f.reconciler(false), testSecret).ServeHTTP(rec, req)
			if rec.Code != tc.code || (len(f.processed) > 0) != tc.processed || len(f.alerts) != tc.alerts {
				t.Errorf("code %d (want %d), processed %v, alerts %v", rec.Code, tc.code, f.processed, f.alerts)
			}
			if tc.noAPI && len(f.gets) > 0 {
				t.Errorf("unexpected API calls: %v", f.gets)
			}
		})
	}
	if VerifySignature([]byte("x"), sign("x", ""), "") {
		t.Error("empty secret must reject everything")
	}
}

func TestProviderCreateInvoice(t *testing.T) {
	for name, tc := range map[string]struct {
		it         database.InvoiceType
		shopID     int64
		response   string
		acceptTest bool
		wantReq    string // ожидаемые поля запроса
		wantURL    string
		wantID     string
		wantErr    error
	}{
		"general form": {it: database.InvoiceTypeAnore, response: `{"id":"a","paymentUrl":"https://p/a"}`,
			wantReq: `{"amount":199.99,"currency":"RUB","description":"d","orderId":"shop-42","user_identity":{"type":"external_id","value":"shop-7"},"getbackurl":"https://r","successurl":"https://r","failurl":"https://r"}`,
			wantURL: "https://p/a", wantID: "a"},
		"card with shop": {it: database.InvoiceTypeAnoreCard, shopID: 5, response: `{"id":"a","paymentUrl":"https://p/a"}`,
			wantReq: `{"amount":199.99,"currency":"RUB","description":"d","orderId":"shop-42","shopId":5,"methods":["card"],"user_identity":{"type":"external_id","value":"shop-7"},"getbackurl":"https://r","successurl":"https://r","failurl":"https://r"}`,
			wantURL: "https://p/a", wantID: "a"},
		"sbp url only":     {it: database.InvoiceTypeAnoreSBP, response: `{"id":"a","sbpUrl":"https://q/a"}`, wantURL: "https://q/a", wantID: "a"},
		"no url":           {it: database.InvoiceTypeAnoreSBP, response: `{"success":false,"id":"a"}`, wantID: "a", wantErr: ErrNoPaymentURL},
		"test refused":     {it: database.InvoiceTypeAnore, response: `{"id":"a","paymentUrl":"https://p/a","test":true}`, wantErr: ErrTestPayment},
		"test is accepted": {it: database.InvoiceTypeAnore, acceptTest: true, response: `{"id":"a","paymentUrl":"https://p/a","test":true}`, wantURL: "https://p/a", wantID: "a"},
	} {
		t.Run(name, func(t *testing.T) {
			var got string
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Method != http.MethodPost || r.URL.Path != "/payments" || r.Header.Get("Authorization") != "Bearer an_live_k" {
					t.Errorf("unexpected request %s %s", r.Method, r.URL.Path)
				}
				b, _ := io.ReadAll(r.Body)
				got = string(b)
				_, _ = io.WriteString(w, tc.response)
			}))
			defer srv.Close()
			p, err := ProviderFor(NewClientWithBaseURL(srv.URL, "an_live_k", tc.shopID), tc.it, "shop", tc.acceptTest)
			if err != nil {
				t.Fatal(err)
			}
			url, id, err := p.CreateInvoice(context.Background(), 42, 7, 199.99000000000001, "d", "https://r")
			if !errors.Is(err, tc.wantErr) || url != tc.wantURL || id != tc.wantID {
				t.Errorf("got %q %q %v", url, id, err)
			}
			if tc.wantReq != "" && canonical(t, got) != canonical(t, tc.wantReq) {
				t.Errorf("request\n%s\nwant\n%s", got, tc.wantReq)
			}
		})
	}
	if _, err := ProviderFor(NewClient("k", 0), database.InvoiceTypeCispay, "shop", false); err == nil {
		t.Error("foreign invoice type accepted")
	}
}

func canonical(t *testing.T, s string) string {
	t.Helper()
	var v any
	if err := json.Unmarshal([]byte(s), &v); err != nil {
		t.Fatalf("bad json %q: %v", s, err)
	}
	b, _ := json.Marshal(v)
	return string(b)
}

func TestClientErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, `{"message":"slow down"}`, http.StatusTooManyRequests)
	}))
	defer srv.Close()
	_, err := NewClientWithBaseURL(srv.URL, "an_test_k", 0).GetPayment(context.Background(), testID)
	var apiErr *APIError
	if !errors.As(err, &apiErr) || !apiErr.IsRateLimited() {
		t.Fatalf("err = %v", err)
	}
	if NewClient("", 0).IsConfigured() || !NewClient("an_test_k", 0).IsTestKey() || NewClient("an_live_k", 0).IsTestKey() {
		t.Error("key checks are wrong")
	}
}

func TestOrderIDRoundTrip(t *testing.T) {
	if id, ok := ParseOrderID("my-shop", OrderID("my-shop", 42)); !ok || id != 42 {
		t.Errorf("got %d %v", id, ok)
	}
	for _, s := range []string{"", "42", "shop42", "shop-", "shop-0", "shop--1", "shop-1x", "shop-stand-1"} {
		if _, ok := ParseOrderID("shop", s); ok {
			t.Errorf("%q accepted", s)
		}
	}
}

func TestMethodMapping(t *testing.T) {
	for _, id := range []string{"all", "sbp", "card", "crypto"} {
		it, ok := InvoiceTypeForMethod(id)
		if !ok || !database.InvoiceTypeIsAnore(it) {
			t.Errorf("%s: %q %v", id, it, ok)
		}
		if !MethodEnabled(it, func(got string) bool { return got == id }) {
			t.Errorf("%s: method is not enabled", id)
		}
	}
	if MethodEnabled(database.InvoiceTypeCispay, func(string) bool { return true }) {
		t.Error("foreign type enabled")
	}
}
