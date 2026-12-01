package cispay

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"remnawave-tg-shop-bot/internal/database"
)

type captured struct {
	method  string
	path    string
	header  http.Header
	body    map[string]json.RawMessage
	rawBody string
}

func newTestClient(t *testing.T, status int, response string) (*Client, *captured) {
	t.Helper()
	got := &captured{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.method = r.Method
		got.path = r.URL.RequestURI()
		got.header = r.Header.Clone()
		if r.Body != nil {
			_ = json.NewDecoder(r.Body).Decode(&got.body)
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(response))
	}))
	t.Cleanup(server.Close)
	c := NewClient("shop-uuid", "cis_sec_key")
	c.baseURL = server.URL
	return c, got
}

func createVia(t *testing.T, it database.InvoiceType) *captured {
	t.Helper()
	client, got := newTestClient(t, http.StatusCreated,
		`{"id":"pay-1","order_id":"shop-42","status":"PENDING","amount":19999,"charged_amount":19999,"payment_url":"https://pay.cispay.app/p/pay-1"}`)
	provider, err := ProviderFor(client, it, "shop")
	if err != nil {
		t.Fatalf("provider for %s: %v", it, err)
	}
	url, id, err := provider.CreateInvoice(context.Background(), 42, 7, 199.99, "test", "https://t.me/bot")
	if err != nil {
		t.Fatalf("create invoice: %v", err)
	}
	if url != "https://pay.cispay.app/p/pay-1" || id != "pay-1" {
		t.Fatalf("got url=%q id=%q", url, id)
	}
	return got
}

func TestGeneralFormSendsNullMethod(t *testing.T) {
	got := createVia(t, database.InvoiceTypeCispay)
	if got.method != http.MethodPost || got.path != "/payments" {
		t.Fatalf("unexpected request %s %s", got.method, got.path)
	}
	if string(got.body["payment_method"]) != "null" {
		t.Errorf("payment_method = %s, want null", got.body["payment_method"])
	}
}

func TestCreateRequestBodyAndHeaders(t *testing.T) {
	got := createVia(t, database.InvoiceTypeCispaySBP)
	if got.header.Get("X-Shop-ID") != "shop-uuid" || got.header.Get("X-Api-Key") != "cis_sec_key" {
		t.Errorf("auth headers: %v", got.header)
	}
	want := map[string]string{
		"amount":               "19999", // копейки, с округлением
		"currency":             `"RUB"`,
		"order_id":             `"shop-42"`,
		"payment_method":       `"SBP"`,
		"customer_id":          `"7"`,
		"redirect_success_url": `"https://t.me/bot"`,
		"redirect_fail_url":    `"https://t.me/bot"`,
		"description":          `"test"`,
		"payload":              `"42"`,
	}
	for k, v := range want {
		if string(got.body[k]) != v {
			t.Errorf("%s = %s, want %s", k, got.body[k], v)
		}
	}
}

func TestSpecificMethodsSendDocumentedCodes(t *testing.T) {
	cases := map[database.InvoiceType]string{
		database.InvoiceTypeCispaySBP:    `"SBP"`,
		database.InvoiceTypeCispayCard:   `"CARD"`,
		database.InvoiceTypeCispayCrypto: `"CRYPTO"`,
	}
	for it, want := range cases {
		got := createVia(t, it)
		if string(got.body["payment_method"]) != want {
			t.Errorf("%s: payment_method %s, want %s", it, got.body["payment_method"], want)
		}
		// Для крипты тоже рубли: cisPay сама пересчитает в USD.
		if string(got.body["currency"]) != `"RUB"` {
			t.Errorf("%s: currency %s, want RUB", it, got.body["currency"])
		}
	}
}

func TestUnsupportedInvoiceType(t *testing.T) {
	if _, err := ProviderFor(NewClient("s", "k"), database.InvoiceTypePlatega, "shop"); err == nil {
		t.Fatal("platega invoice type accepted")
	}
}

func TestCreatePaymentErrors(t *testing.T) {
	cases := map[int]func(*APIError) bool{
		400: (*APIError).IsBadRequest,
		422: (*APIError).IsValidation,
		401: (*APIError).IsUnauthorized,
		404: (*APIError).IsNotFound,
	}
	for status, is := range cases {
		client, _ := newTestClient(t, status, `{"detail":"nope"}`)
		_, err := client.CreatePayment(context.Background(), &CreatePaymentRequest{Amount: 1, OrderID: "x"})
		var apiErr *APIError
		if err == nil || !errors.As(err, &apiErr) || !is(apiErr) || apiErr.StatusCode != status {
			t.Errorf("status %d: got %v", status, err)
		}
	}
}

func TestGetPaymentStatus(t *testing.T) {
	client, got := newTestClient(t, http.StatusOK,
		`{"id":"pay-1","order_id":"shop-42","status":"PAID","amount":199,"currency":"USD","payment_method":"CRYPTO","is_sandbox":true,"source_currency":"RUB","source_amount":19900}`)
	st, err := client.GetPaymentStatus(context.Background(), "pay-1")
	if err != nil {
		t.Fatal(err)
	}
	if got.method != http.MethodGet || got.path != "/payments/status?id=pay-1" {
		t.Errorf("unexpected request %s %s", got.method, got.path)
	}
	if got.header.Get("X-Shop-ID") != "shop-uuid" || got.header.Get("X-Api-Key") != "cis_sec_key" {
		t.Errorf("auth headers: %v", got.header)
	}
	if st.Status != StatusPaid || !st.IsSandbox || !st.IsCrypto() || st.SourceAmount == nil || *st.SourceAmount != 19900 {
		t.Errorf("unexpected status %+v", st)
	}
}

func TestMethodMapping(t *testing.T) {
	enabled := func(id string) bool { return id == "sbp" }
	if !MethodEnabled(database.InvoiceTypeCispaySBP, enabled) || MethodEnabled(database.InvoiceTypeCispay, enabled) {
		t.Error("MethodEnabled mismatch")
	}
	for _, id := range []string{"all", "sbp", "card", "crypto"} {
		if _, ok := InvoiceTypeForMethod(id); !ok {
			t.Errorf("no invoice type for %q", id)
		}
	}
	if _, ok := InvoiceTypeForMethod("acquiring"); ok {
		t.Error("platega method id accepted")
	}
}
