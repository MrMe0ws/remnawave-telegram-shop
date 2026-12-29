package translation

import (
	"log/slog"
	"regexp"
	"strconv"
)

// Флаг «пробел» не поддерживаем намеренно: иначе «20% скидка / 20% off»
// в обычном тексте считалось бы подстановкой.
var formatVerbRe = regexp.MustCompile(`%%|%[-+#0]*(?:\[(\d+)\])?\d*(?:\.\d+)?([a-zA-Z])`)

// formatArgs возвращает подстановки текста: номер аргумента → глагол (d, s…).
// indexed — есть явные номера вида %[2]s; с ними fmt не ругается на лишние
// аргументы, поэтому такой текст вправе использовать не все.
func formatArgs(text string) (args map[int]string, indexed bool) {
	args = make(map[int]string)
	next := 1
	for _, m := range formatVerbRe.FindAllStringSubmatch(text, -1) {
		if m[0] == "%%" {
			continue
		}
		if m[1] != "" {
			indexed = true
			next, _ = strconv.Atoi(m[1])
		}
		args[next] = m[2]
		next++
	}
	return args, indexed
}

// formatCompatible — можно ли подставить в text те же аргументы, что и в bundled.
func formatCompatible(bundled, text string) bool {
	want, _ := formatArgs(bundled)
	if len(want) == 0 {
		// Вшитый текст без подстановок через Sprintf не проходит — «%» безопасен.
		return true
	}
	got, indexed := formatArgs(text)
	if !indexed && len(got) != len(want) {
		return false
	}
	for i, verb := range got {
		if w, ok := want[i]; !ok || (verb != w && verb != "v") {
			return false
		}
	}
	return true
}

func (tm *Manager) snapshot() map[string]Translation {
	out := make(map[string]Translation, len(tm.translations))
	for lang, tr := range tm.translations {
		cp := make(Translation, len(tr))
		mergeTranslations(cp, tr)
		out[lang] = cp
	}
	return out
}

// restoreBrokenFormats возвращает вшитый текст там, где у текста с диска другой
// набор подстановок. Том отстаёт от образа, и после смены аргументов в коде
// клиент получал бы «%!d(string=…)» и «%!s(MISSING)».
func (tm *Manager) restoreBrokenFormats(bundled map[string]Translation) {
	for lang, tr := range bundled {
		for key, base := range tr {
			current := tm.translations[lang][key]
			// Пустой текст GetText сам заменит на язык по умолчанию.
			if current.Text == "" || formatCompatible(base.Text, current.Text) {
				continue
			}
			slog.Warn("translation on disk has outdated placeholders, using bundled text",
				"lang", lang, "key", key)
			tm.translations[lang][key] = base
		}
	}
}
