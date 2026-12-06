package handlers

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"

	"remnawave-tg-shop-bot/internal/remnawave"
)

// GeoCheck ноды (панель 3.3+): нода проверяет, где её IP видят GeoIP-базы и сервисы,
// как напрямую она достаёт до популярных сайтов. Задача идёт до минуты, поэтому
// кабинет её только запускает и опрашивает — запрос не висит всё это время.

var (
	geocheckJobIDRe = regexp.MustCompile(`^[A-Za-z0-9_.:-]{1,128}$`)
	// Имя сетевого интерфейса Linux: до 15 символов, без пробелов и слэшей; с запасом на алиасы вида eth0:1.
	geocheckIfaceRe = regexp.MustCompile(`^[A-Za-z0-9_.:@-]{1,32}$`)
)

type geocheckStartBody struct {
	IP        string `json:"ip"`
	Interface string `json:"interface"`
}

// startGeocheck — POST /admin/nodes/{uuid}/geocheck {ip?, interface?} → {job_id}.
func (h *AdminNodesHandler) startGeocheck(w http.ResponseWriter, r *http.Request, nodeID string) {
	var body geocheckStartBody
	if r.ContentLength != 0 {
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
			http.Error(w, "invalid body", http.StatusBadRequest)
			return
		}
	}
	ip := strings.TrimSpace(body.IP)
	iface := strings.TrimSpace(body.Interface)
	if ip != "" && iface != "" {
		http.Error(w, "ip and interface are mutually exclusive", http.StatusBadRequest)
		return
	}
	if ip != "" && net.ParseIP(ip) == nil {
		http.Error(w, "invalid ip", http.StatusBadRequest)
		return
	}
	if iface != "" && !geocheckIfaceRe.MatchString(iface) {
		http.Error(w, "invalid interface", http.StatusBadRequest)
		return
	}
	if h.demo {
		writeJSON(w, http.StatusOK, map[string]string{"job_id": demoGeocheckJobID(time.Now())})
		return
	}
	jobID, err := h.rw.StartNodeGeocheck(r.Context(), nodeID, ip, iface)
	if err != nil {
		slog.Error("admin nodes: geocheck start", "node", nodeID, "error", err)
		writeGeocheckPanelError(w, err)
		return
	}
	slog.Info("admin nodes: geocheck started", "node", nodeID, "by_ip", ip != "", "by_interface", iface != "")
	writeJSON(w, http.StatusOK, map[string]string{"job_id": jobID})
}

// geocheckResult — GET /admin/nodes/{uuid}/geocheck/{jobId}.
// state: pending — нода ещё проверяет; done — отчёт готов; failed — проверка не удалась (message — почему).
func (h *AdminNodesHandler) geocheckResult(w http.ResponseWriter, r *http.Request, nodeID, jobID string) {
	if !geocheckJobIDRe.MatchString(jobID) {
		http.Error(w, "invalid job id", http.StatusBadRequest)
		return
	}
	if h.demo {
		if out, ok := demoGeocheckResult(jobID, nodeID, time.Now()); ok {
			w.Header().Set("Cache-Control", "no-store")
			writeJSON(w, http.StatusOK, out)
			return
		}
	}
	res, err := h.rw.GetNodeGeocheck(r.Context(), jobID)
	if err != nil {
		if errors.Is(err, remnawave.ErrNotFound) {
			http.Error(w, "geocheck job not found", http.StatusNotFound)
			return
		}
		slog.Error("admin nodes: geocheck result", "node", nodeID, "error", err)
		writeGeocheckPanelError(w, err)
		return
	}
	// Задача другой ноды под этим адресом — не отдаём: окно ноды показывает только её проверку.
	if res.NodeUUID != "" && !strings.EqualFold(res.NodeUUID, nodeID) {
		http.Error(w, "geocheck job not found", http.StatusNotFound)
		return
	}
	out := geocheckResultDTO(res)
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, out)
}

type adminGeocheckResultDTO struct {
	State    string          `json:"state"`
	Message  string          `json:"message,omitempty"`
	ImageSVG string          `json:"image_svg,omitempty"`
	Report   json.RawMessage `json:"report,omitempty"`
}

func geocheckResultDTO(res *remnawave.GeocheckResult) adminGeocheckResultDTO {
	switch {
	case res.Failed:
		return adminGeocheckResultDTO{State: "failed", Message: res.Message}
	case !res.Completed:
		return adminGeocheckResultDTO{State: "pending"}
	case !res.Success || (res.ImageSVG == "" && len(res.Report) == 0):
		return adminGeocheckResultDTO{State: "failed", Message: res.Message}
	default:
		return adminGeocheckResultDTO{State: "done", Message: res.Message, ImageSVG: res.ImageSVG, Report: res.Report}
	}
}

// writeGeocheckPanelError переводит ошибку панели в ответ кабинета. 404 от панели на запуске значит,
// что ручки нет (панель старше 3.3) или ноды нет; 400 — нода/панель отвергла параметры.
func writeGeocheckPanelError(w http.ResponseWriter, err error) {
	if errors.Is(err, remnawave.ErrNotFound) {
		http.Error(w, "geocheck is not available", http.StatusNotFound)
		return
	}
	var apiErr *remnawave.APIError
	if errors.As(err, &apiErr) && apiErr.Status == http.StatusBadRequest {
		http.Error(w, "panel rejected geocheck request", http.StatusBadRequest)
		return
	}
	http.Error(w, "geocheck failed", http.StatusBadGateway)
}
