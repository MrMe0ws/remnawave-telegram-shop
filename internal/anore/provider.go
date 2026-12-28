package anore

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"

	"remnawave-tg-shop-bot/internal/database"
)

// ErrNoPaymentURL — Anore завела счёт, но ссылку не вернула (так бывает у касс с
// H2H СБП: success=false и id). Счёт может оказаться живым, поэтому его id нужно
// сохранить и проверять, а не терять.
var ErrNoPaymentURL = errors.New("anore returned payment without url")

// OrderID — orderId счёта: префикс разделяет стенд и прод, если они ходят в одну кассу.
func OrderID(prefix string, purchaseID int64) string {
	return prefix + "-" + strconv.FormatInt(purchaseID, 10)
}

// ParseOrderID — id покупки из orderId вида «<префикс>-<id>».
func ParseOrderID(prefix, orderID string) (int64, bool) {
	s, ok := strings.CutPrefix(orderID, prefix+"-")
	if !ok {
		return 0, false
	}
	id, err := strconv.ParseInt(s, 10, 64)
	return id, err == nil && id > 0
}

// ErrTestPayment — Anore вернула тестовый счёт, а тестовые оплаты не принимаются.
var ErrTestPayment = errors.New("anore returned a test payment")

// Provider создаёт ссылку на оплату Anore для одного типа счёта.
type Provider struct {
	client      *Client
	methods     []PaymentMethod // nil — общая форма
	orderPrefix string
	acceptTest  bool
}

// CreateInvoice создаёт счёт в рублях и возвращает ссылку на оплату и id счёта.
// При ErrNoPaymentURL id непустой: счёт заведён, но отправить покупателя некуда.
func (p *Provider) CreateInvoice(
	ctx context.Context,
	purchaseID int64,
	customerID int64,
	amount float64,
	description string,
	returnURL string,
) (paymentURL string, paymentID string, err error) {
	if !p.client.IsConfigured() {
		return "", "", errors.New("anore client not configured")
	}
	resp, err := p.client.CreatePayment(ctx, CreatePaymentRequest{
		Amount:      math.Round(amount*100) / 100,
		Currency:    CurrencyRUB,
		Description: description,
		OrderID:     OrderID(p.orderPrefix, purchaseID),
		Methods:     p.methods,
		// Наш id, а не Telegram: кабинетом пользуются и без Telegram. Префикс —
		// чтобы клиенты стенда и прода в одной кассе не склеивались.
		UserIdentity: UserIdentity{Type: "external_id", Value: OrderID(p.orderPrefix, customerID)},
		GetBackURL:   returnURL,
		SuccessURL:   returnURL,
		FailURL:      returnURL,
	})
	if err != nil {
		return "", "", fmt.Errorf("create anore payment: %w", err)
	}
	id := strings.TrimSpace(resp.ID)
	if id == "" {
		return "", "", errors.New("anore returned no payment id")
	}
	if resp.Test && !p.acceptTest {
		return "", "", ErrTestPayment
	}
	link := strings.TrimSpace(resp.PaymentURL)
	if link == "" {
		link = strings.TrimSpace(resp.SBPURL)
	}
	if link == "" {
		return "", id, ErrNoPaymentURL
	}
	return link, id, nil
}

// methodIDs — id способа в ANORE_PAYMENT_METHODS для каждого типа счёта.
var methodIDs = map[database.InvoiceType]string{
	database.InvoiceTypeAnore:       "all",
	database.InvoiceTypeAnoreSBP:    "sbp",
	database.InvoiceTypeAnoreCard:   "card",
	database.InvoiceTypeAnoreCrypto: "crypto",
}

// Общая форма (InvoiceTypeAnore) — без methods; остальные — с одним способом.
var invoiceTypeToMethod = map[database.InvoiceType]PaymentMethod{
	database.InvoiceTypeAnoreSBP:    PaymentMethodSBP,
	database.InvoiceTypeAnoreCard:   PaymentMethodCard,
	database.InvoiceTypeAnoreCrypto: PaymentMethodCrypto,
}

func ProviderFor(client *Client, invoiceType database.InvoiceType, orderPrefix string, acceptTest bool) (*Provider, error) {
	p := &Provider{client: client, orderPrefix: orderPrefix, acceptTest: acceptTest}
	if invoiceType == database.InvoiceTypeAnore {
		return p, nil
	}
	method, ok := invoiceTypeToMethod[invoiceType]
	if !ok {
		return nil, fmt.Errorf("unsupported anore invoice type: %s", invoiceType)
	}
	p.methods = []PaymentMethod{method}
	return p, nil
}

// InvoiceTypeForMethod — тип счёта для id способа.
func InvoiceTypeForMethod(id string) (database.InvoiceType, bool) {
	for t, m := range methodIDs {
		if m == id {
			return t, true
		}
	}
	return "", false
}

// MethodEnabled — можно ли сейчас создавать счёт этого типа: Anore включена и
// способ есть в списке кнопок.
func MethodEnabled(t database.InvoiceType, enabled func(id string) bool) bool {
	id, ok := methodIDs[t]
	return ok && enabled(id)
}
