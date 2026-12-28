package anore

import "math"

// PaymentMethod — значение в methods при создании счёта.
type PaymentMethod string

const (
	PaymentMethodSBP    PaymentMethod = "sbp"
	PaymentMethodCard   PaymentMethod = "card"
	PaymentMethodCrypto PaymentMethod = "crypto"
)

// PaymentStatus — статус счёта в ответе GET /payments/{id}.
type PaymentStatus string

const (
	StatusNew        PaymentStatus = "new"
	StatusPaid       PaymentStatus = "paid"
	StatusExpired    PaymentStatus = "expired"
	StatusWrittenOff PaymentStatus = "written_off"
	StatusRefunded   PaymentStatus = "refunded" // полный или частичный возврат
)

// EventPaymentSucceeded — событие вебхука об оплате.
const EventPaymentSucceeded = "payment.succeeded"

// CurrencyRUB — валюта всех наших счетов.
const CurrencyRUB = "RUB"

// Kopecks переводит рубли в копейки с округлением: суммы сравниваем целыми.
func Kopecks(rub float64) int64 {
	return int64(math.Round(rub * 100))
}

// UserIdentity — идентификатор покупателя. Касса может требовать его, а SDK
// Anore предупреждает, что он станет обязательным, поэтому передаём всегда.
type UserIdentity struct {
	Type  string `json:"type"`
	Value string `json:"value"`
}

// CreatePaymentRequest — тело POST /payments. Суммы — в рублях, не в копейках.
type CreatePaymentRequest struct {
	Amount       float64         `json:"amount"`
	Currency     string          `json:"currency"`
	Description  string          `json:"description"`
	OrderID      string          `json:"orderId"`
	ShopID       int64           `json:"shopId,omitempty"`
	Methods      []PaymentMethod `json:"methods,omitempty"` // нет — на форме все способы кассы
	UserIdentity UserIdentity    `json:"user_identity"`
	GetBackURL   string          `json:"getbackurl,omitempty"`
	SuccessURL   string          `json:"successurl,omitempty"`
	FailURL      string          `json:"failurl,omitempty"`
}

// Payment — счёт в ответах POST /payments и GET /payments/{id} (нужные нам поля).
type Payment struct {
	ID         string        `json:"id"`
	OrderID    string        `json:"orderId"` // GET /payments/{id} его может не вернуть
	Amount     float64       `json:"amount"`  // в валюте счёта
	Currency   string        `json:"currency"`
	Status     PaymentStatus `json:"status"`
	Test       bool          `json:"test"`
	PaymentURL string        `json:"paymentUrl"`
	SBPURL     string        `json:"sbpUrl"` // только у касс с H2H СБП
}

// WebhookPayload — тело вебхука. Статус и суммы из него не используются: счёт
// перезапрашивается в API.
type WebhookPayload struct {
	Event   string `json:"event"`
	ID      string `json:"id"`
	OrderID string `json:"orderId"`
}
