package config

import (
	"reflect"
	"strings"
	"testing"
)

func TestParsePaymentMethodLabels_ok(t *testing.T) {
	got, err := ParsePaymentMethodLabels(`{" YooKassa:SBP ":"  Система быстрых платежей ","telegram":"   ","platega":"Карта РФ"}`)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{"yookassa:sbp": "Система быстрых платежей", "platega": "Карта РФ"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
	for _, in := range []string{"", "  ", "{}", `{"telegram":""}`} {
		got, err := ParsePaymentMethodLabels(in)
		if err != nil || len(got) != 0 {
			t.Errorf("%q: got %v, %v", in, got, err)
		}
	}
}

func TestParsePaymentMethodLabels_errors(t *testing.T) {
	long := strings.Repeat("я", PaymentMethodLabelMaxRunes+1)
	bad := []string{
		`not json`,
		`[]`,
		`null`,
		`{"unknown":"x"}`,
		`{"yookassa:nope":"x"}`,
		`{"telegram":5}`,
		`{"telegram":"a\nb"}`,
		`{"telegram":"a\tb"}`,
		`{"telegram":"` + long + `"}`,
	}
	for _, in := range bad {
		if _, err := ParsePaymentMethodLabels(in); err == nil {
			t.Errorf("%q: want error", in)
		}
	}
	// ровно 40 рун — допустимо
	if _, err := ParsePaymentMethodLabels(`{"telegram":"` + strings.Repeat("я", PaymentMethodLabelMaxRunes) + `"}`); err != nil {
		t.Errorf("40 runes must pass: %v", err)
	}
}

func TestPaymentMethodLabels_allKnownIDs(t *testing.T) {
	ids := []string{"yookassa:all"}
	for _, m := range YookasaPaymentMethodIDs {
		ids = append(ids, "yookassa:"+m)
	}
	ids = append(ids, CheckoutMethodProviders...)
	for _, id := range ids {
		if !isKnownPaymentMethodLabelID(id) {
			t.Errorf("%s must be renamable", id)
		}
	}
}

func TestPaymentMethodLabels_patchNormalizesAndSorts(t *testing.T) {
	t.Cleanup(func() {
		confMu.Lock()
		delete(runtimeOverrides, paymentMethodLabelsKey)
		delete(runtimeOverrideSet, paymentMethodLabelsKey)
		confMu.Unlock()
	})
	if _, err := ApplyRuntimePatch(map[string]string{
		paymentMethodLabelsKey: `{"telegram":" Звёзды ","cryptopay":"","heleket":"Крипта"}`,
	}); err != nil {
		t.Fatal(err)
	}
	var cur string
	for _, f := range RuntimeSettingsRegistry() {
		if f.Key == paymentMethodLabelsKey {
			ReadConfRL(func() { cur = f.Current() })
		}
	}
	if want := `{"heleket":"Крипта","telegram":"Звёзды"}`; cur != want {
		t.Fatalf("current = %s, want %s", cur, want)
	}
	if got := PaymentMethodLabels(); got["telegram"] != "Звёзды" || len(got) != 2 {
		t.Fatalf("labels = %v", got)
	}
	if _, err := ApplyRuntimePatch(map[string]string{paymentMethodLabelsKey: `{"nope":"x"}`}); err == nil {
		t.Fatal("unknown id must be rejected")
	}
	if got := PaymentMethodLabels(); len(got) != 2 {
		t.Fatalf("rejected patch must keep old value, got %v", got)
	}
	if _, err := ApplyRuntimePatch(map[string]string{paymentMethodLabelsKey: ``}); err != nil {
		t.Fatal(err)
	}
	if got := PaymentMethodLabels(); len(got) != 0 {
		t.Fatalf("empty must clear, got %v", got)
	}
}
