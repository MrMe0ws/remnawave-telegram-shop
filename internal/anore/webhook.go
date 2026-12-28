package anore

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"remnawave-tg-shop-bot/internal/database"
)

// VerifySignature проверяет Anore-Signature: hex(HMAC-SHA256(сырое тело, секрет вебхука)).
func VerifySignature(body []byte, signatureHex, secret string) bool {
	if secret == "" {
		return false
	}
	got, err := hex.DecodeString(strings.TrimSpace(signatureHex))
	if err != nil || len(got) == 0 {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return hmac.Equal(mac.Sum(nil), got)
}

// WebhookHandler принимает вебхуки Anore. Тело — только повод проверить счёт:
// статус и суммы Reconciler берёт из API.
type WebhookHandler struct {
	reconciler *Reconciler
	secret     string
}

func NewWebhookHandler(reconciler *Reconciler, secret string) *WebhookHandler {
	return &WebhookHandler{reconciler: reconciler, secret: secret}
}

func (h *WebhookHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	defer r.Body.Close()

	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 60*time.Second)
	defer cancel()

	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil {
		slog.Error("anore webhook: read body error", "error", err)
		http.Error(w, "invalid body", http.StatusBadRequest)
		return
	}

	// Подпись — по сырым байтам тела и до любого разбора JSON.
	if !VerifySignature(body, r.Header.Get("Anore-Signature"), h.secret) {
		slog.Warn("anore webhook: invalid signature")
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}

	var payload WebhookPayload
	if err := json.Unmarshal(body, &payload); err != nil {
		slog.Error("anore webhook: unmarshal error", "error", err)
		http.Error(w, "invalid json", http.StatusBadRequest)
		return
	}

	// На тот же адрес приходят события выплат (payout.*) — они нам не нужны.
	if !strings.HasPrefix(payload.Event, "payment.") {
		slog.Info("anore webhook: event ignored", "event", payload.Event)
		w.WriteHeader(http.StatusOK)
		return
	}
	slog.Info("anore webhook received", "event", payload.Event, "payment_id", payload.ID, "order_id", payload.OrderID)

	purchaseID, ok := ParseOrderID(h.reconciler.orderPrefix, payload.OrderID)
	if !ok {
		// Счёт другого стенда или заведённый вручную в кабинете Anore.
		slog.Warn("anore webhook: order id is not ours", "payment_id", payload.ID, "order_id", payload.OrderID)
		w.WriteHeader(http.StatusOK)
		return
	}
	purchase, err := h.reconciler.store.FindById(ctx, purchaseID)
	if err != nil {
		slog.Error("anore webhook: find purchase failed", "purchase_id", purchaseID, "error", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	if purchase == nil {
		slog.Warn("anore webhook: purchase not found", "purchase_id", purchaseID)
		w.WriteHeader(http.StatusOK)
		return
	}
	if !strings.EqualFold(purchaseAnoreID(purchase), strings.TrimSpace(payload.ID)) {
		if purchase.Status == database.PurchaseStatusNew {
			// Вебхук обогнал запись id счёта в базу — пусть придёт ещё раз.
			slog.Warn("anore webhook: purchase has no payment id yet", "purchase_id", purchaseID, "payment_id", payload.ID)
			http.Error(w, "purchase is not ready", http.StatusServiceUnavailable)
			return
		}
		slog.Error("anore webhook: payment id differs from purchase", "purchase_id", purchaseID, "payment_id", payload.ID)
		w.WriteHeader(http.StatusOK)
		return
	}

	switch purchase.Status {
	case database.PurchaseStatusPaid:
		slog.Info("anore webhook: purchase already paid", "purchase_id", purchaseID)
	case database.PurchaseStatusCancel:
		if payload.Event == EventPaymentSucceeded {
			// Деньги списаны, а покупка уже отменена — подписка не выдана.
			h.reconciler.alert(ctx, purchase, string(StatusPaid), reasonPaidAfterCancel)
		}
	default:
		if err := h.reconciler.Reconcile(ctx, purchase); err != nil {
			slog.Error("anore webhook: reconcile failed", "purchase_id", purchaseID, "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
	}
	w.WriteHeader(http.StatusOK)
}
