package config

import (
	"fmt"
	"strings"
)

// Способы оплаты внутри Anore (ANORE_PAYMENT_METHODS).
//
// Каждый способ из списка — отдельная кнопка в боте и кабинете, порядок —
// как в списке. Для всех, кроме "all", при создании платежа передаётся
// methods и покупатель сразу попадает на нужный способ.
//
// "all" — общая форма Anore без methods: способ плательщик выбирает на
// её странице из подключённых у кассы. Пусто — "all".
//
// Список id дублируется во фронте (features/checkout/paymentMethods.tsx).

// AnorePaymentMethodAll — общая форма Anore.
const AnorePaymentMethodAll = "all"

// AnorePaymentMethodIDs — допустимые значения в порядке опций админки.
var AnorePaymentMethodIDs = []string{
	AnorePaymentMethodAll,
	"sbp",
	"card",
	"crypto",
}

// ParseAnorePaymentMethods разбирает «sbp,crypto». Пустая строка — только "all".
func ParseAnorePaymentMethods(value string) ([]string, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return []string{AnorePaymentMethodAll}, nil
	}
	out := make([]string, 0, len(AnorePaymentMethodIDs))
	for _, p := range strings.Split(value, ",") {
		id := strings.ToLower(strings.TrimSpace(p))
		if id == "" {
			continue
		}
		if !isAnorePaymentMethodID(id) {
			return nil, fmt.Errorf("unknown anore payment method %q", p)
		}
		for _, prev := range out {
			if prev == id {
				return nil, fmt.Errorf("anore payment method %q is used twice", id)
			}
		}
		out = append(out, id)
	}
	if len(out) == 0 {
		return []string{AnorePaymentMethodAll}, nil
	}
	return out, nil
}

func isAnorePaymentMethodID(id string) bool {
	for _, known := range AnorePaymentMethodIDs {
		if known == id {
			return true
		}
	}
	return false
}

// AnorePaymentMethods — действующий список кнопок Anore. Битое значение
// не должно ломать оплату: тогда работает общая форма.
func AnorePaymentMethods() []string {
	ids, err := ParseAnorePaymentMethods(EffectiveEnv("ANORE_PAYMENT_METHODS"))
	if err != nil {
		return []string{AnorePaymentMethodAll}
	}
	return ids
}

// AnoreMethodEnabled — есть ли способ в списке кнопок и включена ли сама Anore.
func AnoreMethodEnabled(id string) bool {
	if !IsAnoreEnabled() {
		return false
	}
	for _, m := range AnorePaymentMethods() {
		if m == id {
			return true
		}
	}
	return false
}

func applyAnorePaymentMethods() func(string) error {
	return func(value string) error {
		ids, err := ParseAnorePaymentMethods(value)
		if err != nil {
			return err
		}
		norm := strings.Join(ids, ",")
		if norm == AnorePaymentMethodAll {
			norm = ""
		}
		setRuntimeOverride("ANORE_PAYMENT_METHODS", norm)
		return nil
	}
}

func anorePaymentMethodsCurrent() func() string {
	return func() string {
		ids, err := ParseAnorePaymentMethods(effectiveEnvUnderRLock("ANORE_PAYMENT_METHODS"))
		if err != nil || (len(ids) == 1 && ids[0] == AnorePaymentMethodAll) {
			return ""
		}
		return strings.Join(ids, ",")
	}
}
