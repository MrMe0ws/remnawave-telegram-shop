package config

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Свои названия кнопок способов оплаты в кабинете (CABINET_PAYMENT_METHOD_LABELS).
//
// Значение — JSON-объект {"<id кнопки>": "<название>"}, id тот же, что у
// CABINET_CHECKOUT_DEFAULT_METHOD («yookassa:sbp», «platega_sbp», «telegram»…).
// Название заменяет верхнюю строку кнопки на оформлении оплаты, только в русском
// интерфейсе кабинета; в Telegram-боте кнопки не меняются. Пусто — переименований
// нет. Редактируется карандашами в админке, отдельным полем не показывается.

const (
	// PaymentMethodLabelMaxRunes — предельная длина названия.
	PaymentMethodLabelMaxRunes = 40
	paymentMethodLabelsKey     = "CABINET_PAYMENT_METHOD_LABELS"
)

// isKnownPaymentMethodLabelID — id кнопки, которую можно переименовать.
func isKnownPaymentMethodLabelID(id string) bool {
	if m, ok := strings.CutPrefix(id, CheckoutMethodYookassaPrefix); ok {
		return isYookasaPaymentMethodID(m)
	}
	for _, p := range CheckoutMethodProviders {
		if p == id {
			return true
		}
	}
	return false
}

// ParsePaymentMethodLabels проверяет JSON и возвращает нормализованные названия:
// значения без пробелов по краям, пустые выкинуты. Пустая строка — нет названий.
func ParsePaymentMethodLabels(value string) (map[string]string, error) {
	value = strings.TrimSpace(value)
	out := map[string]string{}
	if value == "" {
		return out, nil
	}
	var raw map[string]any
	if err := json.Unmarshal([]byte(value), &raw); err != nil || raw == nil {
		return nil, fmt.Errorf("must be a JSON object {\"<method id>\": \"<name>\"}")
	}
	for k, v := range raw {
		id := strings.ToLower(strings.TrimSpace(k))
		if !isKnownPaymentMethodLabelID(id) {
			return nil, fmt.Errorf("unknown payment method %q", k)
		}
		s, ok := v.(string)
		if !ok {
			return nil, fmt.Errorf("name of %q must be a string", id)
		}
		s = strings.TrimSpace(s)
		if s == "" {
			continue
		}
		if utf8.RuneCountInString(s) > PaymentMethodLabelMaxRunes {
			return nil, fmt.Errorf("name of %q is longer than %d characters", id, PaymentMethodLabelMaxRunes)
		}
		for _, r := range s {
			if unicode.IsControl(r) || r == ' ' || r == ' ' {
				return nil, fmt.Errorf("name of %q must not contain control characters or line breaks", id)
			}
		}
		out[id] = s
	}
	return out, nil
}

// normalizePaymentMethodLabels — JSON с отсортированными ключами; нет названий — "".
func normalizePaymentMethodLabels(labels map[string]string) string {
	if len(labels) == 0 {
		return ""
	}
	keys := make([]string, 0, len(labels))
	for k := range labels {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	b.WriteByte('{')
	for i, k := range keys {
		if i > 0 {
			b.WriteByte(',')
		}
		kb, _ := json.Marshal(k)
		vb, _ := json.Marshal(labels[k])
		b.Write(kb)
		b.WriteByte(':')
		b.Write(vb)
	}
	b.WriteByte('}')
	return b.String()
}

// PaymentMethodLabels — действующие названия; битое значение — пустой объект.
func PaymentMethodLabels() map[string]string {
	labels, err := ParsePaymentMethodLabels(EffectiveEnv(paymentMethodLabelsKey))
	if err != nil {
		return map[string]string{}
	}
	return labels
}

func applyPaymentMethodLabels() func(string) error {
	return func(value string) error {
		labels, err := ParsePaymentMethodLabels(value)
		if err != nil {
			return err
		}
		setRuntimeOverride(paymentMethodLabelsKey, normalizePaymentMethodLabels(labels))
		return nil
	}
}

func paymentMethodLabelsCurrent() func() string {
	return func() string {
		labels, err := ParsePaymentMethodLabels(effectiveEnvUnderRLock(paymentMethodLabelsKey))
		if err != nil {
			return ""
		}
		return normalizePaymentMethodLabels(labels)
	}
}
