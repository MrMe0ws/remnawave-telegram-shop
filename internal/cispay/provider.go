package cispay

import (
	"context"
	"fmt"
	"strconv"

	"remnawave-tg-shop-bot/internal/database"
)

// MinCardAmountRub — минимальная сумма для CARD по документации cisPay (50 ₽).
// Дублируется во фронте (features/checkout/paymentMethods.tsx, CISPAY_CARD_MIN_RUB).
const MinCardAmountRub = 50.0

// MethodAvailableForAmount — можно ли оплатить счёт этого типа на такую сумму.
// Сейчас ограничен только CARD: меньше 50 ₽ cisPay его не принимает.
func MethodAvailableForAmount(t database.InvoiceType, amountRub float64) bool {
	if t == database.InvoiceTypeCispayCard {
		return Kopecks(amountRub) >= Kopecks(MinCardAmountRub)
	}
	return true
}

// OrderID — order_id счёта в cisPay: уникален в пределах магазина, префикс
// разделяет стенд и прод, если они ходят в один магазин.
func OrderID(prefix string, purchaseID int64) string {
	return prefix + "-" + strconv.FormatInt(purchaseID, 10)
}

// Provider создаёт ссылку на оплату cisPay для одного типа счёта.
type Provider struct {
	client      *Client
	invoiceType database.InvoiceType
	method      *PaymentMethod // nil — общая форма
	orderPrefix string
}

func (p *Provider) InvoiceType() database.InvoiceType {
	return p.invoiceType
}

func (p *Provider) IsConfigured() bool {
	return p.client != nil && p.client.IsConfigured()
}

// CreateInvoice создаёт платёж. Сумма — рубли, в cisPay уходит в копейках;
// валюта всегда RUB (крипту cisPay пересчитывает сама). Возвращает ссылку на
// оплату и id платежа в cisPay.
func (p *Provider) CreateInvoice(
	ctx context.Context,
	purchaseID int64,
	customerID int64,
	amount float64,
	description string,
	returnURL string,
) (paymentURL string, paymentID string, err error) {
	if p.client == nil {
		return "", "", fmt.Errorf("cispay client not configured")
	}
	var method *string
	if p.method != nil {
		m := string(*p.method)
		method = &m
	}
	resp, err := p.client.CreatePayment(ctx, &CreatePaymentRequest{
		Amount:             Kopecks(amount),
		Currency:           CurrencyRUB,
		OrderID:            OrderID(p.orderPrefix, purchaseID),
		PaymentMethod:      method,
		CustomerID:         strconv.FormatInt(customerID, 10),
		RedirectSuccessURL: returnURL,
		RedirectFailURL:    returnURL,
		Description:        description,
		Payload:            strconv.FormatInt(purchaseID, 10),
	})
	if err != nil {
		return "", "", fmt.Errorf("create cispay payment: %w", err)
	}
	if resp.ID == "" || resp.PaymentURL == "" {
		return "", "", fmt.Errorf("cispay returned no payment id or url")
	}
	return resp.PaymentURL, resp.ID, nil
}

// Общая форма (InvoiceTypeCispay) — без метода; остальные — с кодом способа.
var invoiceTypeToMethod = map[database.InvoiceType]PaymentMethod{
	database.InvoiceTypeCispaySBP:    PaymentMethodSBP,
	database.InvoiceTypeCispayCard:   PaymentMethodCard,
	database.InvoiceTypeCispayCrypto: PaymentMethodCrypto,
}

func ProviderFor(client *Client, invoiceType database.InvoiceType, orderPrefix string) (*Provider, error) {
	p := &Provider{client: client, invoiceType: invoiceType, orderPrefix: orderPrefix}
	if invoiceType == database.InvoiceTypeCispay {
		return p, nil
	}
	method, ok := invoiceTypeToMethod[invoiceType]
	if !ok {
		return nil, fmt.Errorf("unsupported cispay invoice type: %s", invoiceType)
	}
	p.method = &method
	return p, nil
}

// methodIDs — id способа в CISPAY_PAYMENT_METHODS для каждого типа счёта.
var methodIDs = map[database.InvoiceType]string{
	database.InvoiceTypeCispay:       "all",
	database.InvoiceTypeCispaySBP:    "sbp",
	database.InvoiceTypeCispayCard:   "card",
	database.InvoiceTypeCispayCrypto: "crypto",
}

// InvoiceTypeForMethod — тип счёта для id способа; пусто, если способа нет.
func InvoiceTypeForMethod(id string) (database.InvoiceType, bool) {
	for t, m := range methodIDs {
		if m == id {
			return t, true
		}
	}
	return "", false
}

// MethodEnabled — можно ли сейчас создавать счёт этого типа: cisPay включена
// и способ есть в списке кнопок.
func MethodEnabled(t database.InvoiceType, enabled func(id string) bool) bool {
	id, ok := methodIDs[t]
	return ok && enabled(id)
}
