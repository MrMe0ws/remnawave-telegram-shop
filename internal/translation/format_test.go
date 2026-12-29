package translation

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// Прод 29.12.2026: в образе win-back принимает три аргумента, а на томе лежал
// старый текст с четырьмя — клиенты видели «%!d(string=2 дн)».
func TestInitTranslationsRejectsOutdatedPlaceholders(t *testing.T) {
	dir := t.TempDir()
	old := `{"lifecycle_winback": "Закончилась %d дн. назад, дарим -%d%% (до %d%%), ещё %s", "start_message": "Мой старт"}`
	if err := os.WriteFile(filepath.Join(dir, "ru.json"), []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}

	tm := &Manager{translations: map[string]Translation{}, defaultLanguage: "ru"}
	if err := tm.InitTranslations(dir, "ru"); err != nil {
		t.Fatal(err)
	}

	got := fmt.Sprintf(tm.GetText("ru", "lifecycle_winback"), 3, 20, "2 дн")
	if strings.Contains(got, "%!") || !strings.Contains(got, "2 дн") {
		t.Fatalf("сломанный текст ушёл бы клиенту: %q", got)
	}
	if got := tm.GetText("ru", "start_message"); got != "Мой старт" {
		t.Fatalf("исправная правка с диска потеряна: %q", got)
	}
}

func TestFormatCompatible(t *testing.T) {
	const bundled = "%d дн., -%d%%, ещё %s"
	cases := []struct {
		name, bundled, text string
		want                bool
	}{
		{"свой текст, те же подстановки", bundled, "Прошло %d дн. Скидка %d%%, осталось %s", true},
		{"лишняя подстановка", bundled, "%d, %d%%, %d%%, %s", false},
		{"не хватает подстановки", bundled, "%d, %d%%", false},
		{"другой тип", bundled, "%s, %d%%, %s", false},
		{"порядок через номера", bundled, "ещё %[3]s, -%[2]d%%, %[1]d дн.", true},
		{"часть аргументов через номера", bundled, "Скидка %[2]d%%", true},
		{"номера вне диапазона", bundled, "%[4]s", false},
		{"обычный процент без форматирования", "Скидка", "Скидка 20%", true},
	}
	for _, c := range cases {
		if got := formatCompatible(c.bundled, c.text); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}
