package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"

	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/remnawave"
)

func putProviderMeta(h *AdminInfraHandler, body any) *httptest.ResponseRecorder {
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPut, "/cabinet/api/admin/infra/provider-meta", bytes.NewReader(b))
	w := httptest.NewRecorder()
	h.ProviderMeta(w, req)
	return w
}

func TestInfraProviderMeta_SaveAndClear(t *testing.T) {
	store := &fakeInfraStore{}
	h := &AdminInfraHandler{meta: store}
	id := uuid.New()

	w := putProviderMeta(h, map[string]any{"provider_uuid": id.String(), "rating": 3, "note": "  пинг 28 мс\r\n"})
	if w.Code != http.StatusOK {
		t.Fatalf("save: %d %s", w.Code, w.Body.String())
	}
	m := store.provMeta[id]
	if m.Rating == nil || *m.Rating != 3 || m.Note != "пинг 28 мс" {
		t.Fatalf("saved = %+v", m)
	}

	// Без оценки и без заметки — запись убирается.
	if w := putProviderMeta(h, map[string]any{"provider_uuid": id.String(), "rating": nil, "note": " "}); w.Code != http.StatusOK {
		t.Fatalf("clear: %d", w.Code)
	}
	if _, ok := store.provMeta[id]; ok {
		t.Fatal("meta must be deleted when empty")
	}
}

func TestInfraProviderMeta_Validation(t *testing.T) {
	h := &AdminInfraHandler{meta: &fakeInfraStore{}}
	id := uuid.New().String()
	cases := map[string]map[string]any{
		"bad uuid":  {"provider_uuid": "x", "rating": 1},
		"rating 0":  {"provider_uuid": id, "rating": 0},
		"rating 4":  {"provider_uuid": id, "rating": 4},
		"long note": {"provider_uuid": id, "note": strings.Repeat("я", infraMaxProviderNote+1)},
	}
	for name, body := range cases {
		if w := putProviderMeta(h, body); w.Code != http.StatusBadRequest {
			t.Errorf("%s: code %d, want 400", name, w.Code)
		}
	}
	// Ровно 1000 символов кириллицей — можно (считаем руны, не байты).
	if w := putProviderMeta(h, map[string]any{"provider_uuid": id, "note": strings.Repeat("я", infraMaxProviderNote)}); w.Code != http.StatusOK {
		t.Errorf("1000 runes: code %d", w.Code)
	}
}

func TestBuildInfraProviders_AddsMeta(t *testing.T) {
	id := uuid.New()
	r := 1
	out := buildInfraProviders(&remnawave.InfraBillingProvidersBody{Total: 1}, map[uuid.UUID]database.InfraProviderMeta{id: {ProviderUUID: id, Rating: &r, Note: "n"}})
	b, _ := json.Marshal(out)
	if !strings.Contains(string(b), `"total":1`) || !strings.Contains(string(b), `"`+id.String()+`":{"rating":1,"note":"n"}`) {
		t.Fatalf("json = %s", b)
	}
	// Пустая карта всё равно приходит объектом, не null.
	b, _ = json.Marshal(buildInfraProviders(&remnawave.InfraBillingProvidersBody{}, nil))
	if !strings.Contains(string(b), `"meta":{}`) {
		t.Fatalf("json = %s", b)
	}
}
