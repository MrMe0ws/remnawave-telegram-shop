package payment

import (
	"errors"
	"testing"

	"remnawave-tg-shop-bot/internal/anore"
	"remnawave-tg-shop-bot/internal/config"
	"remnawave-tg-shop-bot/internal/database"
)

func TestMapAnoreCreateError(t *testing.T) {
	for _, status := range []int{400} {
		err := mapAnoreCreateError(&anore.APIError{StatusCode: status, Body: `{"detail":"amount too small"}`})
		if !errors.Is(err, ErrMethodNotAvailableForAmount) {
			t.Errorf("status %d: not mapped to ErrMethodNotAvailableForAmount: %v", status, err)
		}
		var apiErr *anore.APIError
		if !errors.As(err, &apiErr) {
			t.Errorf("status %d: original API error lost", status)
		}
	}
	for _, status := range []int{401, 404, 429, 500, 502} {
		if err := mapAnoreCreateError(&anore.APIError{StatusCode: status}); errors.Is(err, ErrMethodNotAvailableForAmount) {
			t.Errorf("status %d must stay an availability failure", status)
		}
	}
	if err := mapAnoreCreateError(errors.New("dial tcp: timeout")); errors.Is(err, ErrMethodNotAvailableForAmount) {
		t.Error("network error mapped to ErrMethodNotAvailableForAmount")
	}
}

// Чеки в «Мой налог» по Anore зависят только от своего токена.
func TestInvoiceUsesMoynalogReceipt_Anore(t *testing.T) {
	for _, tc := range []struct {
		receiptFor string
		want       bool
	}{{"yookassa,anore", true}, {"yookassa,cispay", false}, {"", false}} {
		for k, v := range map[string]string{
			"DISABLE_ENV_FILE": "true", "ADMIN_TELEGRAM_ID": "1", "TELEGRAM_TOKEN": "1:test",
			"REMNAWAVE_URL": "http://127.0.0.1", "REMNAWAVE_TOKEN": "test", "DATABASE_URL": "postgres://unused",
			"TRIAL_TRAFFIC_LIMIT": "10", "TRIAL_DAYS": "3", "HWID_ADD_PRICE": "50", "REFERRAL_DAYS": "7", "MOYNALOG_RECEIPT_FOR": tc.receiptFor,
		} {
			t.Setenv(k, v)
		}
		config.InitConfig()
		for _, it := range database.AnoreInvoiceTypes() {
			if got := invoiceUsesMoynalogReceipt(&database.Purchase{InvoiceType: it}); got != tc.want {
				t.Errorf("RECEIPT_FOR=%q %s: got %v, want %v", tc.receiptFor, it, got, tc.want)
			}
		}
	}
}
