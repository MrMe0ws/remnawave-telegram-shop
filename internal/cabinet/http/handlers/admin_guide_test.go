package handlers

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"remnawave-tg-shop-bot/internal/database"
	translationfs "remnawave-tg-shop-bot/translations"
)

type memAppConfigStore struct {
	row *database.CabinetAppConfig
}

func (m *memAppConfigStore) Get(context.Context) (*database.CabinetAppConfig, error) {
	return m.row, nil
}
func (m *memAppConfigStore) Save(_ context.Context, body []byte, _ *int64) (time.Time, error) {
	at := time.Date(2026, 12, 13, 14, 2, 0, 0, time.UTC)
	m.row = &database.CabinetAppConfig{Body: append([]byte(nil), body...), UpdatedAt: at}
	return at, nil
}
func (m *memAppConfigStore) Delete(context.Context) error { m.row = nil; return nil }

const guideOK = `{"config":{},"platforms":{"windows":[{"id":"happ","name":"Happ","urlScheme":"happ://add/",` +
	`"installationStep":{"buttons":[{"buttonLink":"https://happ.su","buttonText":{"ru":"Скачать"}}]},` +
	`"addSubscriptionStep":{"description":{"ru":"Нажмите кнопку"}}}],"ios":[]}}`

func TestNormalizeAppConfig(t *testing.T) {
	bundled, err := translationfs.FS.ReadFile("cabinet/app-config.json")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := normalizeAppConfig(bundled); err != nil {
		t.Fatalf("bundled app-config must pass: %v", err)
	}
	out, err := normalizeAppConfig(json.RawMessage("  " + guideOK + "\n"))
	if err != nil {
		t.Fatal(err)
	}
	// Порядок ключей сохраняется: windows раньше ios, как прислали.
	if !strings.Contains(string(out), `"platforms":{"windows"`) {
		t.Fatalf("key order changed: %s", out)
	}

	// Выключенное (disabled) сохраняется как есть, но проверяется наравне с включённым.
	off := strings.Replace(guideOK, `"name":"Happ"`, `"name":"Happ","disabled":true`, 1)
	off = strings.Replace(off, `"buttonLink":`, `"disabled":true,"buttonLink":`, 1)
	if out, err = normalizeAppConfig(json.RawMessage(off)); err != nil || string(out) != off {
		t.Fatalf("disabled flags must survive: %v, %s", err, out)
	}

	bad := map[string]string{
		"not object":   `[]`,
		"no platforms": `{"config":{}}`,
		"bad platform": `{"platforms":{"win dows":[]}}`,
		"no name":      strings.Replace(guideOK, `"name":"Happ"`, `"name":" "`, 1),
		"no install":   strings.Replace(guideOK, `"installationStep"`, `"installStep"`, 1),
		"js button":    strings.Replace(guideOK, `https://happ.su`, `javascript:alert(1)`, 1),
		"js in off":    strings.Replace(off, `https://happ.su`, `javascript:alert(1)`, 1),
		"empty button": strings.Replace(guideOK, `https://happ.su`, ``, 1),
		"data scheme":  strings.Replace(guideOK, `happ://add/`, `data:text/html,x`, 1),
		"duplicate id": `{"platforms":{"ios":[{"id":"a","name":"A","installationStep":{},"addSubscriptionStep":{}},{"id":"a","name":"B","installationStep":{},"addSubscriptionStep":{}}]}}`,
		"wrong type":   `{"platforms":{"ios":"happ"}}`,
	}
	for name, body := range bad {
		if _, err := normalizeAppConfig(json.RawMessage(body)); err == nil {
			t.Errorf("%s: expected error", name)
		}
	}
}

func TestAdminGuideFlow(t *testing.T) {
	content := NewCabinetContentHandler()
	store := &memAppConfigStore{}
	content.SetAppConfigStore(store)
	h := NewAdminGuide(content)

	call := func(method, body string) adminGuideResp {
		t.Helper()
		req := httptest.NewRequest(method, "/cabinet/api/admin/guide", strings.NewReader(body))
		rec := httptest.NewRecorder()
		h.Handle(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("%s: status %d: %s", method, rec.Code, rec.Body.String())
		}
		var resp adminGuideResp
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		return resp
	}
	public := func() string {
		rec := httptest.NewRecorder()
		content.AppConfig(rec, httptest.NewRequest(http.MethodGet, "/cabinet/api/content/app-config", nil))
		return rec.Body.String()
	}

	if got := call(http.MethodGet, ""); got.Source != "standard" || got.UpdatedAt != nil {
		t.Fatalf("initial source = %q", got.Source)
	}
	standard := public()

	saved := call(http.MethodPut, `{"config":`+guideOK+`}`)
	if saved.Source != "custom" || saved.UpdatedAt == nil {
		t.Fatalf("after save source = %q", saved.Source)
	}
	if public() != guideOK {
		t.Fatalf("public app-config must be the saved guide, got %s", public())
	}

	// Неверный гайд не сохраняется и не трогает текущий.
	req := httptest.NewRequest(http.MethodPut, "/cabinet/api/admin/guide",
		strings.NewReader(`{"config":`+strings.Replace(guideOK, "https://happ.su", "javascript:x", 1)+`}`))
	rec := httptest.NewRecorder()
	h.Handle(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("bad guide: status %d", rec.Code)
	}
	if public() != guideOK {
		t.Fatal("rejected save changed the guide")
	}

	if got := call(http.MethodDelete, ""); got.Source != "standard" {
		t.Fatalf("after reset source = %q", got.Source)
	}
	if public() != standard {
		t.Fatal("after reset public guide must be the standard one")
	}
}
