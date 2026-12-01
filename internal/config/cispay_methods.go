package config

import (
	"fmt"
	"strings"
)

// Способы оплаты внутри cisPay (CISPAY_PAYMENT_METHODS).
//
// Каждый способ из списка — отдельная кнопка в боте и кабинете, порядок —
// как в списке. Для всех, кроме "all", при создании платежа передаётся
// payment_method и покупатель сразу попадает на нужный способ.
//
// "all" — общая форма cisPay без payment_method: способ плательщик выбирает на
// её странице из подключённых у магазина. Пусто — "all".
//
// Список id дублируется во фронте (features/checkout/paymentMethods.tsx).

// CispayPaymentMethodAll — общая форма cisPay.
const CispayPaymentMethodAll = "all"

// CispayPaymentMethodIDs — допустимые значения в порядке опций админки.
var CispayPaymentMethodIDs = []string{
	CispayPaymentMethodAll,
	"sbp",
	"card",
	"crypto",
}

// ParseCispayPaymentMethods разбирает «sbp,crypto». Пустая строка — только "all".
func ParseCispayPaymentMethods(value string) ([]string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return []string{CispayPaymentMethodAll}, nil
	}
	out := make([]string, 0, len(CispayPaymentMethodIDs))
	for _, p := range strings.Split(value, ",") {
		id := strings.ToLower(strings.TrimSpace(p))
		if id == "" {
			continue
		}
		if !isCispayPaymentMethodID(id) {
			return nil, fmt.Errorf("unknown cisPay payment method %q", p)
		}
		for _, prev := range out {
			if prev == id {
				return nil, fmt.Errorf("cisPay payment method %q is used twice", id)
			}
		}
		out = append(out, id)
	}
	if len(out) == 0 {
		return []string{CispayPaymentMethodAll}, nil
	}
	return out, nil
}

func isCispayPaymentMethodID(id string) bool {
	for _, known := range CispayPaymentMethodIDs {
		if known == id {
			return true
		}
	}
	return false
}

// CispayPaymentMethods — действующий список кнопок cisPay. Битое значение
// не должно ломать оплату: тогда работает общая форма.
func CispayPaymentMethods() []string {
	ids, err := ParseCispayPaymentMethods(EffectiveEnv("CISPAY_PAYMENT_METHODS"))
	if err != nil {
		return []string{CispayPaymentMethodAll}
	}
	return ids
}

// CispayMethodEnabled — есть ли способ в списке кнопок и включена ли сама cisPay.
func CispayMethodEnabled(id string) bool {
	if !IsCispayEnabled() {
		return false
	}
	for _, m := range CispayPaymentMethods() {
		if m == id {
			return true
		}
	}
	return false
}

func applyCispayPaymentMethods() func(string) error {
	return func(value string) error {
		ids, err := ParseCispayPaymentMethods(value)
		if err != nil {
			return err
		}
		norm := strings.Join(ids, ",")
		if norm == CispayPaymentMethodAll {
			norm = ""
		}
		setRuntimeOverride("CISPAY_PAYMENT_METHODS", norm)
		return nil
	}
}

func cispayPaymentMethodsCurrent() func() string {
	return func() string {
		ids, err := ParseCispayPaymentMethods(effectiveEnvUnderRLock("CISPAY_PAYMENT_METHODS"))
		if err != nil || (len(ids) == 1 && ids[0] == CispayPaymentMethodAll) {
			return ""
		}
		return strings.Join(ids, ",")
	}
}
