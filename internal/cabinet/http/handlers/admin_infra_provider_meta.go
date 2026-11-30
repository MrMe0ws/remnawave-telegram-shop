package handlers

import (
	"log/slog"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/remnawave"
)

const infraMaxProviderNote = 1000

type infraProviderMetaDTO struct {
	Rating *int   `json:"rating"` // 1 — плохой, 2 — нормальный, 3 — хороший; null — не ставили
	Note   string `json:"note"`
}

// infraProvidersDTO — список провайдеров панели как есть плюс наши оценки и заметки.
type infraProvidersDTO struct {
	*remnawave.InfraBillingProvidersBody
	// Meta — по UUID провайдера; только у тех, кому что-то поставили.
	Meta map[string]infraProviderMetaDTO `json:"meta"`
}

func buildInfraProviders(body *remnawave.InfraBillingProvidersBody, meta map[uuid.UUID]database.InfraProviderMeta) infraProvidersDTO {
	out := infraProvidersDTO{InfraBillingProvidersBody: body, Meta: make(map[string]infraProviderMetaDTO, len(meta))}
	for id, m := range meta {
		out.Meta[id.String()] = infraProviderMetaDTO{Rating: m.Rating, Note: m.Note}
	}
	return out
}

type infraProviderMetaReq struct {
	ProviderUUID string `json:"provider_uuid"`
	Rating       *int   `json:"rating"`
	Note         string `json:"note"`
}

// ProviderMeta — PUT /cabinet/api/admin/infra/provider-meta: оценка и заметка провайдера.
// rating null и пустая заметка — запись удаляется.
func (h *AdminInfraHandler) ProviderMeta(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPut {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if h.meta == nil {
		http.Error(w, "storage not configured", http.StatusServiceUnavailable)
		return
	}
	var req infraProviderMetaReq
	if !decodeJSON(w, r, &req) {
		return
	}
	id, err := uuid.Parse(req.ProviderUUID)
	if err != nil {
		http.Error(w, "invalid provider_uuid", http.StatusBadRequest)
		return
	}
	if req.Rating != nil && (*req.Rating < 1 || *req.Rating > 3) {
		http.Error(w, "invalid rating", http.StatusBadRequest)
		return
	}
	note := strings.TrimSpace(strings.ReplaceAll(req.Note, "\r\n", "\n"))
	if utf8.RuneCountInString(note) > infraMaxProviderNote {
		http.Error(w, "note too long", http.StatusBadRequest)
		return
	}
	if err := h.meta.UpsertProviderMeta(r.Context(), id, req.Rating, note); err != nil {
		slog.Error("admin infra: save provider meta", "error", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, infraProviderMetaDTO{Rating: req.Rating, Note: note})
}
