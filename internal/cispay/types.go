package cispay

import "math"

// PaymentMethod — payment_method в запросе и ответах cisPay.
type PaymentMethod string

const (
	PaymentMethodSBP    PaymentMethod = "SBP"
	PaymentMethodCard   PaymentMethod = "CARD"
	PaymentMethodCrypto PaymentMethod = "CRYPTO"
)

// PaymentStatus — публичный статус транзакции cisPay.
type PaymentStatus string

const (
	StatusPending  PaymentStatus = "PENDING"
	StatusPaid     PaymentStatus = "PAID"
	StatusFailed   PaymentStatus = "FAILED"
	StatusExpired  PaymentStatus = "EXPIRED" // не оплачен за 30 минут
	StatusRefunded PaymentStatus = "REFUNDED"
)

// IsTerminal — FAILED сюда не входит: покупатель может повторить оплату того
// же счёта на странице cisPay.
func (s PaymentStatus) IsTerminal() bool {
	return s == StatusPaid || s == StatusExpired || s == StatusRefunded
}

func (s PaymentStatus) IsSuccess() bool {
	return s == StatusPaid
}

// CurrencyRUB — валюта всех наших счетов; крипту cisPay сама пересчитывает в USD по курсу ЦБ.
const CurrencyRUB = "RUB"

// Kopecks переводит рубли в копейки с округлением (не обрезанием): 199.99*100
// в float64 даёт 19998.999…, и усечение потеряло бы копейку.
func Kopecks(rub float64) int64 {
	return int64(math.Round(rub * 100))
}

// CreatePaymentRequest — тело POST /payments.
type CreatePaymentRequest struct {
	Amount             int64   `json:"amount"` // копейки
	Currency           string  `json:"currency"`
	OrderID            string  `json:"order_id"`
	PaymentMethod      *string `json:"payment_method"` // null — общая форма, способ выбирает плательщик
	CustomerID         string  `json:"customer_id"`
	RedirectSuccessURL string  `json:"redirect_success_url,omitempty"`
	RedirectFailURL    string  `json:"redirect_fail_url,omitempty"`
	Description        string  `json:"description,omitempty"`
	Payload            string  `json:"payload,omitempty"`
}

// PaymentResponse — ответ 201 на POST /payments.
type PaymentResponse struct {
	ID             string        `json:"id"`
	OrderID        string        `json:"order_id"`
	Status         PaymentStatus `json:"status"`
	Amount         int64         `json:"amount"`
	ChargedAmount  int64         `json:"charged_amount"`
	PaymentURL     string        `json:"payment_url"`
	SourceCurrency *string       `json:"source_currency,omitempty"`
	SourceAmount   *int64        `json:"source_amount,omitempty"`
	Payload        *string       `json:"payload,omitempty"`
}

// PaymentStatusResponse — ответ GET /payments/status (нужные нам поля).
type PaymentStatusResponse struct {
	ID            string        `json:"id"`
	OrderID       string        `json:"order_id"`
	Status        PaymentStatus `json:"status"`
	Amount        int64         `json:"amount"`
	ChargedAmount int64         `json:"charged_amount"`
	PaymentMethod *string       `json:"payment_method"`
	Currency      string        `json:"currency"`
	IsSandbox     bool          `json:"is_sandbox"`
	PaidAt        *string       `json:"paid_at,omitempty"`
	// Для CRYPTO в рублях amount уже в центах USD, исходная сумма — здесь.
	SourceCurrency *string `json:"source_currency,omitempty"`
	SourceAmount   *int64  `json:"source_amount,omitempty"`
	Payload        *string `json:"payload,omitempty"`
}

// IsCrypto — платёж идёт через CRYPTO (тогда amount в центах USD).
func (s *PaymentStatusResponse) IsCrypto() bool {
	return s.PaymentMethod != nil && PaymentMethod(*s.PaymentMethod) == PaymentMethodCrypto
}

// WebhookPayload — тело вебхука cisPay. Статус и суммы из него не используются:
// платёж перезапрашивается в API. Event — только у событий подписки.
type WebhookPayload struct {
	Event         string        `json:"event"`
	ID            string        `json:"id"`
	OrderID       string        `json:"order_id"`
	Status        PaymentStatus `json:"status"`
	PaymentMethod string        `json:"payment_method"`
	Amount        int64         `json:"amount"`
	Currency      string        `json:"currency"`
	IsSandbox     bool          `json:"is_sandbox"`
	Payload       string        `json:"payload"`
}
