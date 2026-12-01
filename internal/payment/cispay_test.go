package payment

import (
	"context"
	"errors"
	"testing"

	"remnawave-tg-shop-bot/internal/cispay"
	"remnawave-tg-shop-bot/internal/database"
)

func TestMapCispayCreateError(t *testing.T) {
	for _, status := range []int{400, 422} {
		err := mapCispayCreateError(&cispay.APIError{StatusCode: status, Body: `{"detail":"amount too small"}`})
		if !errors.Is(err, ErrMethodNotAvailableForAmount) {
			t.Errorf("status %d: not mapped to ErrMethodNotAvailableForAmount: %v", status, err)
		}
		var apiErr *cispay.APIError
		if !errors.As(err, &apiErr) {
			t.Errorf("status %d: original API error lost", status)
		}
	}
	for _, status := range []int{401, 404, 500, 502} {
		if err := mapCispayCreateError(&cispay.APIError{StatusCode: status}); errors.Is(err, ErrMethodNotAvailableForAmount) {
			t.Errorf("status %d must stay an availability failure", status)
		}
	}
	if err := mapCispayCreateError(errors.New("dial tcp: timeout")); errors.Is(err, ErrMethodNotAvailableForAmount) {
		t.Error("network error mapped to ErrMethodNotAvailableForAmount")
	}
}

// csp_card дешевле 50 ₽ сервер отклоняет сам, не заходя в cisPay и в БД
// (репозиторий nil — любое обращение к нему упало бы паникой).
func TestCreateCispayInvoice_CardMinimum(t *testing.T) {
	s := PaymentService{cispayClient: cispay.NewClient("shop", "key")}
	for _, amount := range []float64{49.99, 49, 1} {
		_, _, err := s.createCispayInvoice(context.Background(), amount, 1, 0, &database.Customer{ID: 1}, nil, nil, nil, database.InvoiceTypeCispayCard)
		if !errors.Is(err, ErrMethodNotAvailableForAmount) {
			t.Errorf("amount %v: got %v, want ErrMethodNotAvailableForAmount", amount, err)
		}
	}
}
