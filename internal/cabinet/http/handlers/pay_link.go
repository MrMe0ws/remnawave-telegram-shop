package handlers

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	cabmetrics "remnawave-tg-shop-bot/internal/cabinet/metrics"
	"remnawave-tg-shop-bot/internal/cabinet/payments"
)

// PayLinkHandler — ссылки «оплатить подписку за другого».
//
//   - Admin  (за RequireAdmin + CSRF) — выпуск, список, отзыв, расчёт суммы;
//   - Public (без авторизации)        — просмотр ссылки и создание счёта.
type PayLinkHandler struct {
	svc *payments.PayLinkService
}

// NewPayLink — конструктор.
func NewPayLink(svc *payments.PayLinkService) *PayLinkHandler {
	return &PayLinkHandler{svc: svc}
}

func writePayLinkErr(w http.ResponseWriter, err error, op string) {
	switch {
	case errors.Is(err, payments.ErrPayLinkNotFound):
		http.Error(w, "not found", http.StatusNotFound)
	case errors.Is(err, payments.ErrPayLinkClosed):
		http.Error(w, "pay_link_closed", http.StatusConflict)
	default:
		writePaymentsErr(w, err, op)
	}
}

type payLinkCreateReq struct {
	TariffID *int64 `json:"tariff_id,omitempty"`
	Months   int    `json:"months"`
}

// Admin — /cabinet/api/admin/users/{id}/payment-links[/quote|/{linkId}].
func (h *PayLinkHandler) Admin(w http.ResponseWriter, r *http.Request) {
	customerID, ok := adminUsersExtractID(r.URL.Path)
	if !ok {
		http.Error(w, "invalid id", http.StatusBadRequest)
		return
	}
	_, tail, _ := strings.Cut(r.URL.Path, "/payment-links")
	tail = strings.Trim(tail, "/")
	w.Header().Set("Cache-Control", "no-store")

	switch {
	case tail == "" && r.Method == http.MethodGet:
		items, err := h.svc.ListLinks(r.Context(), customerID)
		if err != nil {
			writePayLinkErr(w, err, "pay_link_list")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"items": items})

	case tail == "" && r.Method == http.MethodPost:
		var req payLinkCreateReq
		if !decodeJSON(w, r, &req) {
			return
		}
		item, err := h.svc.CreateLink(r.Context(), customerID, req.TariffID, req.Months, adminAccountID(r))
		if err != nil {
			writePayLinkErr(w, err, "pay_link_create")
			return
		}
		slog.Info("admin: payment link created", "customer_id", customerID, "link_id", item.ID, "months", req.Months, "admin_account_id", adminAccountID(r))
		writeJSON(w, http.StatusCreated, item)

	case tail == "quote" && r.Method == http.MethodGet:
		months, err := strconv.Atoi(r.URL.Query().Get("months"))
		if err != nil {
			http.Error(w, "bad months", http.StatusBadRequest)
			return
		}
		var tariffID *int64
		if v := r.URL.Query().Get("tariff_id"); v != "" {
			id, perr := strconv.ParseInt(v, 10, 64)
			if perr != nil {
				http.Error(w, "bad tariff_id", http.StatusBadRequest)
				return
			}
			tariffID = &id
		}
		quote, err := h.svc.QuoteForAdmin(r.Context(), customerID, tariffID, months)
		if err != nil {
			writePayLinkErr(w, err, "pay_link_quote")
			return
		}
		writeJSON(w, http.StatusOK, quote)

	case tail != "" && r.Method == http.MethodDelete:
		linkID, err := strconv.ParseInt(tail, 10, 64)
		if err != nil {
			http.Error(w, "invalid id", http.StatusBadRequest)
			return
		}
		if err := h.svc.RevokeLink(r.Context(), customerID, linkID); err != nil {
			writePayLinkErr(w, err, "pay_link_revoke")
			return
		}
		slog.Info("admin: payment link revoked", "customer_id", customerID, "link_id", linkID, "admin_account_id", adminAccountID(r))
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})

	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

type payLinkCheckoutReq struct {
	Provider       string `json:"provider"`
	YookassaMethod string `json:"yookassa_method,omitempty"`
}

// PublicGet — GET /cabinet/api/public/pay/{token}.
func (h *PayLinkHandler) PublicGet(w http.ResponseWriter, r *http.Request) {
	view, err := h.svc.PublicView(r.Context(), r.PathValue("token"))
	if err != nil {
		writePayLinkErr(w, err, "pay_link_view")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, view)
}

// PublicCheckout — POST /cabinet/api/public/pay/{token}/checkout.
//
// Без CSRF: сессии здесь нет, подделывать от чужого имени нечего. Перебор и
// засыпание кассы счетами ограничивают длина токена и rate-limit по IP.
func (h *PayLinkHandler) PublicCheckout(w http.ResponseWriter, r *http.Request) {
	var req payLinkCheckoutReq
	if !decodeJSON(w, r, &req) {
		return
	}
	provider := strings.ToLower(strings.TrimSpace(req.Provider))
	res, err := h.svc.Pay(r.Context(), r.PathValue("token"), provider, strings.ToLower(strings.TrimSpace(req.YookassaMethod)))
	if err != nil {
		writePayLinkErr(w, err, "pay_link_checkout")
		return
	}
	cabmetrics.RecordCheckoutStarted(provider)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, res)
}
