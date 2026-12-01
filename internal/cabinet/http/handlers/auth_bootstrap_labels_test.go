package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	botcfg "remnawave-tg-shop-bot/internal/config"
)

func TestAuthBootstrap_paymentMethodLabels(t *testing.T) {
	const key = "CABINET_PAYMENT_METHOD_LABELS"
	get := func() map[string]string {
		t.Helper()
		rec := httptest.NewRecorder()
		(&AuthHandler{}).AuthBootstrap(rec, httptest.NewRequest(http.MethodGet, "/cabinet/api/auth/bootstrap", nil))
		var body struct {
			Labels map[string]string `json:"payment_method_labels"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if body.Labels == nil {
			t.Fatal("payment_method_labels must be an object, not null")
		}
		return body.Labels
	}
	if got := get(); len(got) != 0 {
		t.Fatalf("no renames expected, got %v", got)
	}
	t.Cleanup(func() { _, _ = botcfg.ApplyRuntimePatch(map[string]string{key: ""}) })
	if _, err := botcfg.ApplyRuntimePatch(map[string]string{key: `{"yookassa:sbp":"СБП-платёж"}`}); err != nil {
		t.Fatal(err)
	}
	if got := get(); got["yookassa:sbp"] != "СБП-платёж" || len(got) != 1 {
		t.Fatalf("got %v", got)
	}
}
