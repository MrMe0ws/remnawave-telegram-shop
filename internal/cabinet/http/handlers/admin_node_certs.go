package handlers

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/google/uuid"

	"remnawave-tg-shop-bot/internal/nodecert"
)

// SetCerts подключает «Сертификаты» нод. Без него ручки отвечают 503.
func (h *AdminNodesHandler) SetCerts(svc *nodecert.Service, store *nodecert.Store) {
	h.certs, h.certStore = svc, store
}

type nodeCertDTO struct {
	Domain     string  `json:"domain"`
	Port       int     `json:"port"`
	Source     string  `json:"source"`
	SourceName string  `json:"source_name,omitempty"`
	Watch      bool    `json:"watch"`
	Issuer     string  `json:"issuer,omitempty"`
	ExpiresAt  *string `json:"expires_at"`
	// DaysLeft — целых дней до окончания, -1 — истёк, null — ещё не проверяли.
	DaysLeft  *int    `json:"days_left"`
	Error     string  `json:"error,omitempty"`
	Via       string  `json:"via,omitempty"`
	CheckedAt *string `json:"checked_at"`
}

type nodeCertsDTO struct {
	Items  []nodeCertDTO `json:"items"`
	Hidden int           `json:"hidden"`
}

func certToDTO(d nodecert.Domain, now time.Time) nodeCertDTO {
	out := nodeCertDTO{
		Domain: d.Domain, Port: d.Port, Source: d.Source, SourceName: d.SourceName, Watch: d.Watch,
		Issuer: d.Issuer, Error: d.LastError, Via: d.Via,
	}
	if d.NotAfter != nil {
		s := d.NotAfter.UTC().Format(time.RFC3339)
		days := nodecert.DaysLeft(*d.NotAfter, now)
		out.ExpiresAt, out.DaysLeft = &s, &days
	}
	if d.CheckedAt != nil {
		s := d.CheckedAt.UTC().Format(time.RFC3339)
		out.CheckedAt = &s
	}
	return out
}

func certsToDTO(list []nodecert.Domain) nodeCertsDTO {
	now := time.Now()
	out := nodeCertsDTO{Items: []nodeCertDTO{}}
	for _, d := range list {
		if d.Hidden {
			out.Hidden++
			continue
		}
		out.Items = append(out.Items, certToDTO(d, now))
	}
	return out
}

type nodeCertSummaryDTO struct {
	Domain   string `json:"domain"`
	Port     int    `json:"port"`
	DaysLeft *int   `json:"days_left"`
	Error    string `json:"error,omitempty"`
}

// CertsSummary — GET /cabinet/api/admin/nodes/certs: отслеживаемые домены всех нод для замка в списке.
// Нода без отслеживаемых доменов в ответ не попадает — у неё замка нет.
func (h *AdminNodesHandler) CertsSummary(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	if h.certStore == nil {
		writeJSON(w, http.StatusOK, map[string]any{"nodes": map[string]any{}})
		return
	}
	list, err := h.certStore.ListWatched(r.Context())
	if err != nil {
		slog.Error("admin nodes: certs summary", "error", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	now := time.Now()
	nodes := map[string][]nodeCertSummaryDTO{}
	for _, d := range list {
		s := nodeCertSummaryDTO{Domain: d.Domain, Port: d.Port, Error: d.LastError}
		if d.NotAfter != nil {
			days := nodecert.DaysLeft(*d.NotAfter, now)
			s.DaysLeft = &days
		}
		id := d.NodeUUID.String()
		nodes[id] = append(nodes[id], s)
	}
	writeJSON(w, http.StatusOK, map[string]any{"nodes": nodes})
}

type nodeCertKeyBody struct {
	Domain string `json:"domain"`
	Port   int    `json:"port"`
	Watch  *bool  `json:"watch,omitempty"`
}

// nodeCerts обслуживает /admin/nodes/{uuid}/certs[/check|/unhide]:
//
//	GET    certs          — найти домены в панели и отдать список
//	POST   certs          — добавить домен вручную {domain, port}; сразу проверяется
//	PATCH  certs          — {domain, port, watch}; при включении сразу проверяется
//	DELETE certs?domain=&port= — ручной удалить, найденный спрятать
//	POST   certs/check    — проверить сейчас (все отслеживаемые или {domain, port})
//	POST   certs/unhide   — вернуть спрятанные
func (h *AdminNodesHandler) nodeCerts(w http.ResponseWriter, r *http.Request, nodeID string, sub string) {
	if h.certs == nil || h.certStore == nil {
		http.Error(w, "certs not configured", http.StatusServiceUnavailable)
		return
	}
	node, err := uuid.Parse(nodeID)
	if err != nil {
		http.Error(w, "invalid uuid", http.StatusBadRequest)
		return
	}
	ctx := r.Context()

	switch {
	case sub == "" && r.Method == http.MethodGet:
		list, err := h.certs.NodeDomains(ctx, node)
		if err != nil {
			slog.Error("admin nodes: certs list", "node", nodeID, "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		writeJSON(w, http.StatusOK, certsToDTO(list))
		return

	case sub == "" && r.Method == http.MethodPost:
		var b nodeCertKeyBody
		if !decodeJSON(w, r, &b) {
			return
		}
		domain, ok := nodecert.IsManualDomain(b.Domain)
		if b.Port == 0 {
			b.Port = 443
		}
		if !ok || b.Port < 1 || b.Port > 65535 {
			http.Error(w, "invalid domain", http.StatusBadRequest)
			return
		}
		if err := h.certStore.AddManual(ctx, node, domain, b.Port); err != nil {
			slog.Error("admin nodes: certs add", "node", nodeID, "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		slog.Info("admin nodes: cert domain added", "node", nodeID, "domain", domain, "port", b.Port)
		h.checkOne(r, node, domain, b.Port)

	case sub == "" && r.Method == http.MethodPatch:
		var b nodeCertKeyBody
		if !decodeJSON(w, r, &b) {
			return
		}
		if b.Watch == nil {
			http.Error(w, "watch required", http.StatusBadRequest)
			return
		}
		if err := h.certStore.SetWatch(ctx, node, b.Domain, b.Port, *b.Watch); err != nil {
			h.certErr(w, err, "watch")
			return
		}
		slog.Info("admin nodes: cert watch", "node", nodeID, "domain", b.Domain, "port", b.Port, "watch", *b.Watch)
		if *b.Watch {
			h.checkOne(r, node, b.Domain, b.Port)
		}

	case sub == "" && r.Method == http.MethodDelete:
		port, _ := strconv.Atoi(r.URL.Query().Get("port"))
		domain := r.URL.Query().Get("domain")
		if err := h.certStore.Remove(ctx, node, domain, port); err != nil {
			h.certErr(w, err, "remove")
			return
		}
		slog.Info("admin nodes: cert domain removed", "node", nodeID, "domain", domain, "port", port)

	case sub == "check" && r.Method == http.MethodPost:
		var b nodeCertKeyBody
		if r.ContentLength > 0 && !decodeJSON(w, r, &b) {
			return
		}
		if b.Domain != "" {
			h.checkOne(r, node, b.Domain, b.Port)
		} else if err := h.certs.CheckNode(ctx, node, nil); err != nil {
			slog.Error("admin nodes: certs check", "node", nodeID, "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}

	case sub == "unhide" && r.Method == http.MethodPost:
		if err := h.certStore.Unhide(ctx, node); err != nil {
			h.certErr(w, err, "unhide")
			return
		}

	default:
		http.Error(w, "not found", http.StatusNotFound)
		return
	}

	// Все изменения отвечают свежим списком: окну не нужен второй запрос.
	list, err := h.certStore.ListNode(ctx, node)
	if err != nil {
		h.certErr(w, err, "reload")
		return
	}
	writeJSON(w, http.StatusOK, certsToDTO(list))
}

func (h *AdminNodesHandler) checkOne(r *http.Request, node uuid.UUID, domain string, port int) {
	d, err := h.certStore.Get(r.Context(), node, domain, port)
	if err != nil {
		return
	}
	if err := h.certs.CheckNode(r.Context(), node, d); err != nil {
		slog.Warn("admin nodes: cert check", "node", node, "domain", domain, "error", err)
	}
}

func (h *AdminNodesHandler) certErr(w http.ResponseWriter, err error, op string) {
	if errors.Is(err, nodecert.ErrNotFound) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	slog.Error("admin nodes: certs "+op, "error", err)
	http.Error(w, "internal error", http.StatusInternalServerError)
}
