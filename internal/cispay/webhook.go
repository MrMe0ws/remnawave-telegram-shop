package cispay

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"remnawave-tg-shop-bot/internal/database"
)

type PurchaseProcessor interface {
	ProcessPurchaseById(ctx context.Context, purchaseId int64) error
}

// PaymentGetter — перезапрос платежа в API cisPay.
type PaymentGetter interface {
	GetPaymentStatus(ctx context.Context, id string) (*PaymentStatusResponse, error)
}

// ErrSandboxIgnored — тестовый платёж из Песочницы cisPay при CISPAY_ACCEPT_SANDBOX=false.
// Это не ошибка сверки: платёж осознанно не зачисляется, вебхуку отвечаем 200.
var ErrSandboxIgnored = errors.New("sandbox payment is not accepted")

// CheckPayment сверяет платёж из API cisPay с покупкой: тип счёта, id платежа,
// order_id, песочницу, валюту и сумму (в копейках, точное равенство).
//
// Обычный платёж: currency == RUB и amount == сумма покупки. Крипта: amount в
// центах USD, поэтому сверяются source_currency == RUB и source_amount.
func CheckPayment(st *PaymentStatusResponse, pu *database.Purchase, orderPrefix string, acceptSandbox bool) error {
	if !database.InvoiceTypeIsCispay(pu.InvoiceType) {
		return fmt.Errorf("purchase invoice type is %q", pu.InvoiceType)
	}
	if pu.CispayID == nil || strings.TrimSpace(*pu.CispayID) != strings.TrimSpace(st.ID) {
		return fmt.Errorf("purchase cispay_id %v differs from payment %q", pu.CispayID, st.ID)
	}
	if want := OrderID(orderPrefix, pu.ID); st.OrderID != want {
		return fmt.Errorf("payment order_id %q differs from expected %q", st.OrderID, want)
	}
	if st.IsSandbox && !acceptSandbox {
		return ErrSandboxIgnored
	}
	want := Kopecks(pu.Amount)
	if st.IsCrypto() {
		if st.SourceCurrency == nil || !strings.EqualFold(*st.SourceCurrency, CurrencyRUB) || st.SourceAmount == nil {
			return fmt.Errorf("crypto payment has no RUB source amount")
		}
		if *st.SourceAmount != want {
			return fmt.Errorf("crypto payment source amount %d differs from purchase amount %d kopecks", *st.SourceAmount, want)
		}
		return nil
	}
	if !strings.EqualFold(st.Currency, CurrencyRUB) {
		return fmt.Errorf("payment currency is %q, want RUB", st.Currency)
	}
	if st.Amount != want {
		return fmt.Errorf("payment amount %d differs from purchase amount %d kopecks", st.Amount, want)
	}
	return nil
}

// VerifySignature проверяет X-Signature: hex(HMAC-SHA256(сырое тело, API-ключ)).
// Сравнение выполняется hmac.Equal по байтам, а не строкой.
func VerifySignature(body []byte, signatureHex, apiKey string) bool {
	if apiKey == "" {
		return false
	}
	got, err := hex.DecodeString(strings.TrimSpace(signatureHex))
	if err != nil || len(got) == 0 {
		return false
	}
	mac := hmac.New(sha256.New, []byte(apiKey))
	mac.Write(body)
	return hmac.Equal(mac.Sum(nil), got)
}

type WebhookHandler struct {
	purchaseRepo  *database.PurchaseRepository
	processor     PurchaseProcessor
	client        PaymentGetter
	apiKey        string
	orderPrefix   string
	acceptSandbox bool
}

func NewWebhookHandler(
	purchaseRepo *database.PurchaseRepository,
	processor PurchaseProcessor,
	client PaymentGetter,
	apiKey, orderPrefix string,
	acceptSandbox bool,
) *WebhookHandler {
	return &WebhookHandler{
		purchaseRepo:  purchaseRepo,
		processor:     processor,
		client:        client,
		apiKey:        apiKey,
		orderPrefix:   orderPrefix,
		acceptSandbox: acceptSandbox,
	}
}

func (h *WebhookHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	defer r.Body.Close()

	if h.apiKey == "" {
		http.Error(w, "cispay not configured", http.StatusServiceUnavailable)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
	defer cancel()

	// Вебхук cisPay — несколько килобайт. Без лимита любой мог прислать
	// гигабайтное тело и держать его в памяти целиком.
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil {
		slog.Error("cispay webhook: read body error", "error", err)
		http.Error(w, "invalid body", http.StatusBadRequest)
		return
	}

	// Подпись — по сырым байтам тела и до любого разбора JSON.
	if !VerifySignature(body, r.Header.Get("X-Signature"), h.apiKey) {
		slog.Warn("cispay webhook: invalid signature")
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var payload WebhookPayload
	if err := json.Unmarshal(body, &payload); err != nil {
		slog.Error("cispay webhook: unmarshal error", "error", err)
		http.Error(w, "invalid json", http.StatusBadRequest)
		return
	}

	// События подписки нам не нужны: подписки cisPay не используются.
	// По документации признак — поле event в теле (только если его нет, тело —
	// платёж); на заголовок X-CISPay-Event не опираемся, чтобы не потерять платёж.
	if event := strings.TrimSpace(payload.Event); event != "" {
		slog.Info("cispay webhook: subscription event ignored", "event", event)
		w.WriteHeader(http.StatusOK)
		return
	}

	slog.Info("cispay webhook received",
		"payment_id", payload.ID,
		"order_id", payload.OrderID,
		"status", payload.Status,
		"payment_method", payload.PaymentMethod,
	)

	purchaseID, ok := h.parsePurchaseID(&payload)
	if !ok {
		slog.Warn("cispay webhook: purchase id not found in payload", "payment_id", payload.ID, "order_id", payload.OrderID)
		w.WriteHeader(http.StatusOK)
		return
	}

	purchase, err := h.purchaseRepo.FindById(ctx, purchaseID)
	if err != nil {
		slog.Error("cispay webhook: find purchase failed", "purchase_id", purchaseID, "error", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	if purchase == nil {
		slog.Warn("cispay webhook: purchase not found", "purchase_id", purchaseID)
		w.WriteHeader(http.StatusOK)
		return
	}

	if purchase.Status == database.PurchaseStatusPaid || purchase.Status == database.PurchaseStatusCancel {
		if purchase.Status == database.PurchaseStatusCancel && payload.Status == StatusPaid {
			// Деньги списаны, а покупка уже отменена — подписка не выдана.
			slog.Error("cispay webhook: PAID for cancelled purchase — check manually",
				"purchase_id", purchaseID, "payment_id", payload.ID, "customer_id", purchase.CustomerID)
		} else if purchase.Status == database.PurchaseStatusPaid && payload.Status == StatusRefunded {
			// Подписка уже выдана, деньги вернули. Автоматически ничего не
			// отзываем — решение за админом, но молча это терять нельзя.
			slog.Warn("cispay webhook: REFUND on paid purchase — check manually",
				"purchase_id", purchaseID, "payment_id", payload.ID, "customer_id", purchase.CustomerID)
		} else {
			slog.Info("cispay webhook: purchase already finalized", "purchase_id", purchaseID, "status", purchase.Status)
		}
		w.WriteHeader(http.StatusOK)
		return
	}

	// Статус из тела не используем: перезапрашиваем платёж этой покупки в
	// API cisPay и сверяем его с покупкой. Тело вебхука — только повод проверить.
	if purchase.CispayID == nil || strings.TrimSpace(*purchase.CispayID) == "" {
		slog.Warn("cispay webhook: purchase has no cispay_id", "purchase_id", purchaseID)
		w.WriteHeader(http.StatusOK)
		return
	}
	st, err := h.client.GetPaymentStatus(ctx, strings.TrimSpace(*purchase.CispayID))
	if err != nil {
		slog.Error("cispay webhook: get payment status failed", "purchase_id", purchaseID, "error", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	if err := CheckPayment(st, purchase, h.orderPrefix, h.acceptSandbox); err != nil {
		if errors.Is(err, ErrSandboxIgnored) {
			slog.Warn("cispay webhook: sandbox payment ignored", "purchase_id", purchaseID, "payment_id", st.ID)
		} else {
			slog.Error("cispay webhook: payment does not match purchase", "purchase_id", purchaseID, "error", err)
		}
		w.WriteHeader(http.StatusOK)
		return
	}
	if st.ID != payload.ID {
		slog.Warn("cispay webhook: body payment id differs from purchase", "purchase_id", purchaseID, "body_id", payload.ID, "payment_id", st.ID)
	}

	switch st.Status {
	case StatusPaid:
		if err := h.processor.ProcessPurchaseById(ctx, purchaseID); err != nil {
			slog.Error("cispay webhook: process purchase failed", "purchase_id", purchaseID, "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
	case StatusFailed:
		// Не конечный статус: на странице cisPay покупатель может повторить
		// оплату того же счёта. Отменяем только по EXPIRED.
		slog.Info("cispay webhook: payment attempt failed, waiting for retry or expiry", "purchase_id", purchaseID)
	case StatusExpired:
		if _, err := h.purchaseRepo.CancelIfOpen(ctx, purchaseID); err != nil {
			slog.Error("cispay webhook: cancel purchase failed", "purchase_id", purchaseID, "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
	case StatusRefunded:
		slog.Warn("cispay webhook: payment refunded before the purchase was finalized",
			"purchase_id", purchaseID, "payment_id", st.ID, "customer_id", purchase.CustomerID)
	default:
		slog.Debug("cispay webhook: status ignored", "purchase_id", purchaseID, "status", st.Status)
	}

	w.WriteHeader(http.StatusOK)
}

// parsePurchaseID берёт id покупки из payload (мы кладём туда id строкой), а
// если его нет — из order_id вида "<префикс>-<id>".
func (h *WebhookHandler) parsePurchaseID(p *WebhookPayload) (int64, bool) {
	if s := strings.TrimSpace(p.Payload); s != "" {
		if id, err := strconv.ParseInt(s, 10, 64); err == nil && id > 0 {
			return id, true
		}
	}
	if s, ok := strings.CutPrefix(p.OrderID, h.orderPrefix+"-"); ok {
		if id, err := strconv.ParseInt(s, 10, 64); err == nil && id > 0 {
			return id, true
		}
	}
	return 0, false
}
