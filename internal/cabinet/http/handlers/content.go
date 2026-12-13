package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	cabcfg "remnawave-tg-shop-bot/internal/cabinet/config"
	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/translation"
	translationfs "remnawave-tg-shop-bot/translations"
)

// CabinetContentHandler отдаёт runtime-контент кабинета из файлов /translations/*.
// Это позволяет менять FAQ/тексты без пересборки Docker-образа.
type CabinetContentHandler struct {
	faqCandidates       []string
	appConfigCandidates []string
	i18nCandidates      []string

	// Гайд, сохранённый в админке, важнее файла. nil — только файл (тесты, кабинет без БД).
	appConfigStore AppConfigStore
	customMu       sync.RWMutex
	customLoaded   bool
	custom         *database.CabinetAppConfig
}

// AppConfigStore — где лежит гайд подключения, отредактированный в админке.
type AppConfigStore interface {
	Get(ctx context.Context) (*database.CabinetAppConfig, error)
	Save(ctx context.Context, body []byte, updatedBy *int64) (time.Time, error)
	Delete(ctx context.Context) error
}

// SetAppConfigStore подключает гайд из админки.
func (h *CabinetContentHandler) SetAppConfigStore(store AppConfigStore) {
	h.customMu.Lock()
	defer h.customMu.Unlock()
	h.appConfigStore = store
	h.customLoaded = false
	h.custom = nil
}

func NewCabinetContentHandler() *CabinetContentHandler {
	return &CabinetContentHandler{
		faqCandidates: []string{
			"/translations/cabinet/FAQ.json",
			filepath.Join("translations", "cabinet", "FAQ.json"),
		},
		appConfigCandidates: []string{
			"/translations/cabinet/app-config.json",
			filepath.Join("translations", "cabinet", "app-config.json"),
		},
		i18nCandidates: []string{
			"/translations/cabinet/i18n",
			filepath.Join("translations", "cabinet", "i18n"),
			filepath.Join("web", "cabinet", "src", "i18n"),
		},
	}
}

// FAQ — GET /cabinet/api/content/faq
func (h *CabinetContentHandler) FAQ(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	body, err := h.readMerged("cabinet/FAQ.json", h.faqCandidates)
	if err != nil {
		http.Error(w, "faq config not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

// I18n — GET /cabinet/api/content/i18n/{lang}
func (h *CabinetContentHandler) I18n(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	lang := strings.TrimSpace(r.PathValue("lang"))
	if lang == "" {
		http.Error(w, "language required", http.StatusBadRequest)
		return
	}
	if strings.Contains(lang, "..") || strings.ContainsAny(lang, `/\`) {
		http.Error(w, "invalid language", http.StatusBadRequest)
		return
	}

	body, err := h.readFirstExisting(h.i18nFileCandidates(lang))
	if err != nil {
		http.Error(w, "i18n bundle not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

func (h *CabinetContentHandler) i18nFileCandidates(lang string) []string {
	fileName := lang + ".json"
	out := make([]string, 0, len(h.i18nCandidates))
	for _, dir := range h.i18nCandidates {
		out = append(out, filepath.Join(dir, fileName))
	}
	return out
}

// AppConfig — GET /cabinet/api/content/app-config
func (h *CabinetContentHandler) AppConfig(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	body, err := h.effectiveAppConfig(r.Context())
	if err != nil {
		http.Error(w, "app config not found", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(body)
}

// standardAppConfig — гайд без правок из админки: файл с тома поверх вшитого.
func (h *CabinetContentHandler) standardAppConfig() ([]byte, error) {
	return h.readMerged("cabinet/app-config.json", h.appConfigCandidates)
}

// customAppConfig — гайд из админки (nil, если его нет). Читается из БД один раз,
// дальше из памяти: сохраняет его только этот же процесс.
func (h *CabinetContentHandler) customAppConfig(ctx context.Context) (*database.CabinetAppConfig, error) {
	h.customMu.RLock()
	if h.appConfigStore == nil || h.customLoaded {
		c := h.custom
		h.customMu.RUnlock()
		return c, nil
	}
	h.customMu.RUnlock()

	h.customMu.Lock()
	defer h.customMu.Unlock()
	if h.customLoaded {
		return h.custom, nil
	}
	c, err := h.appConfigStore.Get(ctx)
	if err != nil {
		return nil, err
	}
	h.custom = c
	h.customLoaded = true
	return c, nil
}

func (h *CabinetContentHandler) effectiveAppConfig(ctx context.Context) ([]byte, error) {
	c, err := h.customAppConfig(ctx)
	if err != nil {
		// База недоступна — клиенту лучше стандартный гайд, чем пустая страница.
		slog.Error("cabinet app-config: read custom", "error", err)
	}
	if c != nil {
		return c.Body, nil
	}
	return h.standardAppConfig()
}

func (h *CabinetContentHandler) saveCustomAppConfig(ctx context.Context, body []byte, updatedBy *int64) (*database.CabinetAppConfig, error) {
	h.customMu.Lock()
	defer h.customMu.Unlock()
	if h.appConfigStore == nil {
		return nil, errors.New("app config store is not configured")
	}
	at, err := h.appConfigStore.Save(ctx, body, updatedBy)
	if err != nil {
		return nil, err
	}
	h.custom = &database.CabinetAppConfig{Body: body, UpdatedAt: at}
	h.customLoaded = true
	return h.custom, nil
}

func (h *CabinetContentHandler) deleteCustomAppConfig(ctx context.Context) error {
	h.customMu.Lock()
	defer h.customMu.Unlock()
	if h.appConfigStore == nil {
		return errors.New("app config store is not configured")
	}
	if err := h.appConfigStore.Delete(ctx); err != nil {
		return err
	}
	h.custom = nil
	h.customLoaded = true
	return nil
}

// PWAManifest — GET /cabinet/api/public/pwa-manifest.webmanifest
func (h *CabinetContentHandler) PWAManifest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	iconSrc := "/cabinet/favicon.svg"
	iconType := "image/svg+xml"
	if u := strings.TrimSpace(cabcfg.BrandLogoURLForClient()); u != "" {
		iconSrc = u
		ext := strings.ToLower(filepath.Ext(u))
		if mt := mime.TypeByExtension(ext); mt != "" {
			iconType = mt
		}
	}
	manifest := map[string]any{
		"name":             cabcfg.PWAAppName(),
		"short_name":       cabcfg.PWAShortName(),
		"start_url":        "/cabinet/",
		"scope":            "/cabinet/",
		"display":          "standalone",
		"background_color": "#0a0f1e",
		"theme_color":      "#0a0f1e",
		"icons": []map[string]any{
			{
				"src":   iconSrc,
				"sizes": "any",
				"type":  iconType,
			},
		},
	}
	w.Header().Set("Content-Type", "application/manifest+json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(manifest)
}

func (h *CabinetContentHandler) readFirstExisting(candidates []string) ([]byte, error) {
	var lastErr error
	for _, p := range candidates {
		b, err := os.ReadFile(p)
		if err == nil {
			return b, nil
		}
		lastErr = err
	}
	if lastErr == nil {
		lastErr = os.ErrNotExist
	}
	if errors.Is(lastErr, os.ErrNotExist) {
		return nil, os.ErrNotExist
	}
	return nil, lastErr
}

// readMerged отдаёт файл с диска поверх вшитого в бинарник: ключи, которых на
// томе ещё нет (том отстал от релиза), приходят из образа, правки владельца
// на диске сохраняются. Массивы с диска заменяют вшитые целиком.
func (h *CabinetContentHandler) readMerged(bundledPath string, candidates []string) ([]byte, error) {
	bundled, bundErr := translationfs.FS.ReadFile(bundledPath)
	disk, diskErr := h.readFirstExisting(candidates)
	switch {
	case bundErr == nil && diskErr == nil:
		merged, err := translation.DeepMergeJSON(bundled, disk)
		if err != nil {
			// Битый файл на диске лучше обойти, чем отдать 500.
			return bundled, nil
		}
		return merged, nil
	case bundErr == nil:
		return bundled, nil
	case diskErr == nil:
		return disk, nil
	default:
		return nil, diskErr
	}
}
