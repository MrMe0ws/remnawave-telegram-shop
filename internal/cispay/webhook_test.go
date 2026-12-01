package cispay

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"remnawave-tg-shop-bot/internal/database"
)

const testKey = "cis_sec_test"

func sign(body, key string) string {
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte(body))
	return hex.EncodeToString(mac.Sum(nil))
}

func sPtr(s string) *string { return &s }
func iPtr(i int64) *int64   { return &i }

func purchase(it database.InvoiceType, amount float64) *database.Purchase {
	return &database.Purchase{ID: 42, InvoiceType: it, CispayID: sPtr("pay-1"), Amount: amount}
}

func rubStatus(amount int64) *PaymentStatusResponse {
	return &PaymentStatusResponse{
		ID: "pay-1", OrderID: "shop-42", Status: StatusPaid,
		Amount: amount, Currency: "RUB", PaymentMethod: sPtr("SBP"),
	}
}

func TestMethodAvailableForAmount(t *testing.T) {
	cases := []struct {
		it     database.InvoiceType
		amount float64
		want   bool
	}{
		{database.InvoiceTypeCispayCard, 49.99, false},
		{database.InvoiceTypeCispayCard, 50, true},
		{database.InvoiceTypeCispayCard, 50.01, true},
		{database.InvoiceTypeCispayCard, 1, false},
		{database.InvoiceTypeCispaySBP, 1, true},
		{database.InvoiceTypeCispay, 1, true},
		{database.InvoiceTypeCispayCrypto, 1, true},
	}
	for _, c := range cases {
		if got := MethodAvailableForAmount(c.it, c.amount); got != c.want {
			t.Errorf("%s %v: got %v, want %v", c.it, c.amount, got, c.want)
		}
	}
}

func TestKopecksRounds(t *testing.T) {
	cases := map[float64]int64{199: 19900, 199.99: 19999, 0.29: 29, 1.15: 115, 99.9: 9990}
	for rub, want := range cases {
		if got := Kopecks(rub); got != want {
			t.Errorf("Kopecks(%v) = %d, want %d", rub, got, want)
		}
	}
}

func TestCheckPayment(t *testing.T) {
	if err := CheckPayment(rubStatus(19900), purchase(database.InvoiceTypeCispaySBP, 199), "shop", false); err != nil {
		t.Fatalf("matching payment rejected: %v", err)
	}
	// Копейки: 199.99 ₽ должно быть ровно 19999, а не 19998 от усечения.
	if err := CheckPayment(rubStatus(19999), purchase(database.InvoiceTypeCispay, 199.99), "shop", false); err != nil {
		t.Fatalf("kopecks payment rejected: %v", err)
	}
	if err := CheckPayment(rubStatus(19900), purchase(database.InvoiceTypeCispay, 299), "shop", false); err == nil {
		t.Error("cheaper payment accepted")
	}
	if err := CheckPayment(rubStatus(29900), purchase(database.InvoiceTypeCispay, 199), "shop", false); err == nil {
		t.Error("amount differing upwards accepted: net amount must match exactly")
	}
	if err := CheckPayment(rubStatus(19900), purchase(database.InvoiceTypeYookasa, 199), "shop", false); err == nil {
		t.Error("non-cisPay purchase accepted")
	}
	other := rubStatus(19900)
	other.ID = "pay-other"
	if err := CheckPayment(other, purchase(database.InvoiceTypeCispay, 199), "shop", false); err == nil {
		t.Error("payment of another purchase accepted")
	}
	wrongOrder := rubStatus(19900)
	wrongOrder.OrderID = "stage-42"
	if err := CheckPayment(wrongOrder, purchase(database.InvoiceTypeCispay, 199), "shop", false); err == nil {
		t.Error("payment with foreign order prefix accepted")
	}
	usd := rubStatus(19900)
	usd.Currency = "USD"
	if err := CheckPayment(usd, purchase(database.InvoiceTypeCispay, 199), "shop", false); err == nil {
		t.Error("non-RUB payment accepted")
	}
}

func TestCheckPayment_Crypto(t *testing.T) {
	// 199 ₽ по курсу ~100 — это 199 центов USD; amount сверять нельзя.
	crypto := func(source *int64, cur *string) *PaymentStatusResponse {
		return &PaymentStatusResponse{
			ID: "pay-1", OrderID: "shop-42", Status: StatusPaid,
			Amount: 199, Currency: "USD", PaymentMethod: sPtr("CRYPTO"),
			SourceAmount: source, SourceCurrency: cur,
		}
	}
	pu := purchase(database.InvoiceTypeCispayCrypto, 199)
	if err := CheckPayment(crypto(iPtr(19900), sPtr("RUB")), pu, "shop", false); err != nil {
		t.Fatalf("crypto payment rejected: %v", err)
	}
	if err := CheckPayment(crypto(iPtr(100), sPtr("RUB")), pu, "shop", false); err == nil {
		t.Error("crypto payment with smaller source_amount accepted")
	}
	if err := CheckPayment(crypto(iPtr(19900), sPtr("USD")), pu, "shop", false); err == nil {
		t.Error("crypto payment with non-RUB source accepted")
	}
	if err := CheckPayment(crypto(nil, nil), pu, "shop", false); err == nil {
		t.Error("crypto payment without source amount accepted")
	}
}

func TestCheckPayment_Sandbox(t *testing.T) {
	st := rubStatus(19900)
	st.IsSandbox = true
	pu := purchase(database.InvoiceTypeCispay, 199)
	if err := CheckPayment(st, pu, "shop", false); !errors.Is(err, ErrSandboxIgnored) {
		t.Fatalf("sandbox payment: got %v, want ErrSandboxIgnored", err)
	}
	if err := CheckPayment(st, pu, "shop", true); err != nil {
		t.Fatalf("sandbox payment with CISPAY_ACCEPT_SANDBOX rejected: %v", err)
	}
}

func TestVerifySignature(t *testing.T) {
	body := `{"id":"pay-1","status":"PAID"}`
	good := sign(body, testKey)
	if !VerifySignature([]byte(body), good, testKey) {
		t.Error("valid signature rejected")
	}
	if !VerifySignature([]byte(body), strings.ToUpper(good), testKey) {
		t.Error("upper-case hex signature rejected")
	}
	if VerifySignature([]byte(body+" "), good, testKey) {
		t.Error("signature of another body accepted")
	}
	if VerifySignature([]byte(body), sign(body, "other"), testKey) {
		t.Error("signature with another key accepted")
	}
	for _, bad := range []string{"", "zz", "00"} {
		if VerifySignature([]byte(body), bad, testKey) {
			t.Errorf("signature %q accepted", bad)
		}
	}
	if VerifySignature([]byte(body), sign(body, ""), "") {
		t.Error("empty api key accepted")
	}
}

func serve(t *testing.T, body, signature, eventHeader string) *httptest.ResponseRecorder {
	t.Helper()
	// Репозиторий nil: все проверенные здесь пути отвечают до обращения к БД.
	h := NewWebhookHandler(nil, nil, nil, testKey, "shop", false)
	r := httptest.NewRequest(http.MethodPost, "/cispay-hook", strings.NewReader(body))
	if signature != "" {
		r.Header.Set("X-Signature", signature)
	}
	if eventHeader != "" {
		r.Header.Set("X-CISPay-Event", eventHeader)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, r)
	return rec
}

func TestWebhook_RejectsBadSignature(t *testing.T) {
	body := `{"id":"pay-1","payload":"42","status":"PAID"}`
	for name, sig := range map[string]string{
		"missing": "",
		"garbage": "not-hex",
		"foreign": sign(body, "other-key"),
		"other":   sign(body+"x", testKey),
	} {
		if rec := serve(t, body, sig, ""); rec.Code != http.StatusUnauthorized {
			t.Errorf("%s: status %d, want 401", name, rec.Code)
		}
	}
}

func TestWebhook_NotConfigured(t *testing.T) {
	h := NewWebhookHandler(nil, nil, nil, "", "shop", false)
	r := httptest.NewRequest(http.MethodPost, "/cispay-hook", strings.NewReader(`{}`))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, r)
	if rec.Code != http.StatusServiceUnavailable {
		t.Errorf("status %d, want 503", rec.Code)
	}
}

func TestWebhook_SubscriptionEventIgnored(t *testing.T) {
	body := `{"event":"subscription.renewed","id":"sub-1"}`
	if rec := serve(t, body, sign(body, testKey), ""); rec.Code != http.StatusOK {
		t.Errorf("event in body: status %d, want 200", rec.Code)
	}
	// Событие без верной подписки всё равно отклоняется.
	if rec := serve(t, body, "", ""); rec.Code != http.StatusUnauthorized {
		t.Errorf("unsigned event: status %d, want 401", rec.Code)
	}
}

func TestWebhook_NoPurchaseIDIs200(t *testing.T) {
	body := `{"id":"pay-1","status":"PAID","order_id":"other-shop-7"}`
	if rec := serve(t, body, sign(body, testKey), ""); rec.Code != http.StatusOK {
		t.Errorf("status %d, want 200", rec.Code)
	}
}

func TestParsePurchaseID(t *testing.T) {
	h := NewWebhookHandler(nil, nil, nil, testKey, "shop", false)
	cases := []struct {
		p    WebhookPayload
		want int64
		ok   bool
	}{
		{WebhookPayload{Payload: "42"}, 42, true},
		{WebhookPayload{OrderID: "shop-43"}, 43, true},
		{WebhookPayload{Payload: "x", OrderID: "shop-44"}, 44, true},
		{WebhookPayload{OrderID: "stage-45"}, 0, false},
		{WebhookPayload{}, 0, false},
	}
	for _, c := range cases {
		got, ok := h.parsePurchaseID(&c.p)
		if got != c.want || ok != c.ok {
			t.Errorf("%+v: got %d,%v want %d,%v", c.p, got, ok, c.want, c.ok)
		}
	}
}
