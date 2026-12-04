package notification

import (
	"strings"
	"testing"
	"time"

	"remnawave-tg-shop-bot/internal/adminevents"
)

func TestPanelDownTextByFault(t *testing.T) {
	since := time.Date(2026, 12, 4, 11, 18, 0, 0, time.UTC)
	cases := []struct {
		fault  string
		status int
		want   string
	}{
		{adminevents.PanelFaultUnauthorized, 401, "REMNAWAVE_TOKEN"},
		{adminevents.PanelFaultForbidden, 403, "403"},
		{adminevents.PanelFaultServer, 500, "код 500"},
		{adminevents.PanelFaultUnreachable, 0, "REMNAWAVE_URL"},
	}
	for _, c := range cases {
		out := adminevents.PanelOutage{Since: since, Fault: c.fault, Status: c.status}
		got := PanelDownText(out, "ru", "https://cab.example", time.UTC)
		if !strings.Contains(got, c.want) || !strings.Contains(got, "04.12 11:18 UTC") || !strings.Contains(got, "/cabinet/admin/monitoring") {
			t.Errorf("%s: %q", c.fault, got)
		}
		en := PanelDownText(out, "en", "", time.UTC)
		if !strings.Contains(en, "Remnawave panel is not responding") || strings.Contains(en, "href") {
			t.Errorf("%s en: %q", c.fault, en)
		}
	}
}

func TestPanelUpText(t *testing.T) {
	if got := PanelUpText(75*time.Minute, "ru", ""); !strings.Contains(got, "1 ч 15 мин") {
		t.Errorf("%q", got)
	}
	if got := PanelUpText(20*time.Second, "en", ""); !strings.Contains(got, "under a minute") {
		t.Errorf("%q", got)
	}
}
