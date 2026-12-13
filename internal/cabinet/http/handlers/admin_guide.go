package handlers

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"time"

	"remnawave-tg-shop-bot/internal/cabinet/http/middleware"
)

// AdminGuide — редактор гайда подключения устройств (app-config) в админке.
//
//	GET    /cabinet/api/admin/guide — текущий гайд и откуда он: свой или стандартный;
//	PUT    /cabinet/api/admin/guide — сохранить свой гайд целиком;
//	DELETE /cabinet/api/admin/guide — вернуть стандартный (файл из релиза / с тома).
type AdminGuide struct {
	content *CabinetContentHandler
}

func NewAdminGuide(content *CabinetContentHandler) *AdminGuide {
	return &AdminGuide{content: content}
}

// Гайд с десятком ОС и длинными текстами весит десятки килобайт; мегабайта хватит с запасом.
const adminGuideMaxBytes = 1 << 20

type adminGuideResp struct {
	Source    string          `json:"source"` // custom | standard
	UpdatedAt *time.Time      `json:"updated_at,omitempty"`
	Config    json.RawMessage `json:"config"`
}

type adminGuideSaveReq struct {
	Config json.RawMessage `json:"config"`
}

func (h *AdminGuide) Handle(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	switch r.Method {
	case http.MethodGet:
		h.get(w, r)
	case http.MethodPut:
		h.put(w, r)
	case http.MethodDelete:
		if err := h.content.deleteCustomAppConfig(r.Context()); err != nil {
			slog.Error("admin guide: reset", "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		h.get(w, r)
	default:
		w.Header().Set("Allow", "GET, PUT, DELETE")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func (h *AdminGuide) get(w http.ResponseWriter, r *http.Request) {
	custom, err := h.content.customAppConfig(r.Context())
	if err != nil {
		slog.Error("admin guide: read custom", "error", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	if custom != nil {
		at := custom.UpdatedAt
		writeJSON(w, http.StatusOK, adminGuideResp{Source: "custom", UpdatedAt: &at, Config: custom.Body})
		return
	}
	body, err := h.content.standardAppConfig()
	if err != nil {
		// Нет ни файла, ни вшитого — редактор начнёт с пустого гайда.
		body = []byte(`{"config":{},"platforms":{}}`)
	}
	writeJSON(w, http.StatusOK, adminGuideResp{Source: "standard", Config: body})
}

func (h *AdminGuide) put(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, adminGuideMaxBytes+4096)
	var req adminGuideSaveReq
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(&req); err != nil {
		http.Error(w, "invalid json", http.StatusBadRequest)
		return
	}
	body, err := normalizeAppConfig(req.Config)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	var updatedBy *int64
	if claims := middleware.AuthClaims(r); claims != nil {
		id := claims.AccountID
		updatedBy = &id
	}
	if _, err := h.content.saveCustomAppConfig(r.Context(), body, updatedBy); err != nil {
		slog.Error("admin guide: save", "error", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	h.get(w, r)
}

type guideButton struct {
	ButtonLink string            `json:"buttonLink"`
	ButtonText map[string]string `json:"buttonText"`
}

type guideStep struct {
	Title       map[string]string `json:"title"`
	Description map[string]string `json:"description"`
	Buttons     []guideButton     `json:"buttons"`
}

type guideApp struct {
	ID                                 string     `json:"id"`
	Name                               string     `json:"name"`
	URLScheme                          string     `json:"urlScheme"`
	InstallationStep                   *guideStep `json:"installationStep"`
	AddSubscriptionStep                *guideStep `json:"addSubscriptionStep"`
	AdditionalAfterAddSubscriptionStep *guideStep `json:"additionalAfterAddSubscriptionStep"`
	ConnectAndUseStep                  *guideStep `json:"connectAndUseStep"`
}

type guideConfig struct {
	Platforms map[string][]guideApp `json:"platforms"`
}

var (
	guidePlatformKeyRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,32}$`)
	guideSchemeRe      = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9+.-]*:`)
)

// guideLinkOK — ссылка кнопки или схема приложения. Пускаем http(s), tg и схемы
// приложений (happ://, incy://); javascript:/data:/vbscript: в кабинете стали бы XSS.
func guideLinkOK(link string) bool {
	link = strings.TrimSpace(link)
	if link == "" || len(link) > 2048 || !guideSchemeRe.MatchString(link) {
		return false
	}
	scheme := strings.ToLower(link[:strings.IndexByte(link, ':')])
	switch scheme {
	case "javascript", "data", "vbscript", "file":
		return false
	}
	return true
}

// normalizeAppConfig проверяет гайд перед сохранением и возвращает его компактным,
// не меняя порядок ключей. Формат — шаблон subscription-page Remnawave.
func normalizeAppConfig(raw json.RawMessage) ([]byte, error) {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || raw[0] != '{' {
		return nil, errors.New("config must be a JSON object")
	}
	if len(raw) > adminGuideMaxBytes {
		return nil, errors.New("config is too large")
	}
	var cfg guideConfig
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return nil, fmt.Errorf("invalid config format: %v", err)
	}
	if cfg.Platforms == nil {
		return nil, errors.New("config has no platforms")
	}
	for key, apps := range cfg.Platforms {
		if !guidePlatformKeyRe.MatchString(key) {
			return nil, fmt.Errorf("invalid platform key %q", key)
		}
		if len(apps) > 50 {
			return nil, fmt.Errorf("%s: too many apps", key)
		}
		seen := make(map[string]struct{}, len(apps))
		for i, app := range apps {
			where := fmt.Sprintf("%s #%d", key, i+1)
			id, name := strings.TrimSpace(app.ID), strings.TrimSpace(app.Name)
			if id == "" || len(id) > 64 {
				return nil, fmt.Errorf("%s: app id is required (up to 64 chars)", where)
			}
			if name == "" || len(name) > 64 {
				return nil, fmt.Errorf("%s: app name is required (up to 64 chars)", where)
			}
			if _, dup := seen[id]; dup {
				return nil, fmt.Errorf("%s: duplicate app id %q", key, id)
			}
			seen[id] = struct{}{}
			if app.URLScheme != "" && !guideLinkOK(app.URLScheme) {
				return nil, fmt.Errorf("%s (%s): invalid urlScheme", where, name)
			}
			if app.InstallationStep == nil || app.AddSubscriptionStep == nil {
				return nil, fmt.Errorf("%s (%s): installationStep and addSubscriptionStep are required", where, name)
			}
			for _, st := range []*guideStep{app.InstallationStep, app.AddSubscriptionStep, app.AdditionalAfterAddSubscriptionStep, app.ConnectAndUseStep} {
				if st == nil {
					continue
				}
				for _, b := range st.Buttons {
					if !guideLinkOK(b.ButtonLink) {
						return nil, fmt.Errorf("%s (%s): invalid button link %q", where, name, b.ButtonLink)
					}
				}
			}
		}
	}
	var buf bytes.Buffer
	if err := json.Compact(&buf, raw); err != nil {
		return nil, fmt.Errorf("invalid config format: %v", err)
	}
	return buf.Bytes(), nil
}
