package notification

import (
	"context"
	"fmt"
	"html"
	"log/slog"
	"strings"
	"time"

	"remnawave-tg-shop-bot/internal/adminalert"
	"remnawave-tg-shop-bot/internal/adminevents"
	"remnawave-tg-shop-bot/internal/config"
	"remnawave-tg-shop-bot/utils"
)

// Оповещения «панель Remnawave не отвечает». Идут по виду «Система»: этот сбой
// касается всего кабинета, и вид «Серверы» у владельцев бывает выключен.
// Напоминаний нет: одно сообщение при падении и одно при восстановлении.

type panelAlertWords struct {
	down, up                                                     string
	unauthorized, forbidden, server, unreachable, other, restore string
	since, lasted, open                                          string
	lessMinute, minutes, hours                                   string
}

var panelAlertRU = panelAlertWords{
	down:         "🔴 <b>Панель Remnawave не отвечает</b>",
	up:           "✅ <b>Связь с панелью Remnawave восстановлена</b>",
	unauthorized: "Панель не приняла API-токен (ответ 401). Скорее всего, он просрочен или отозван. Выпустите новый токен в панели и обновите REMNAWAVE_TOKEN.",
	forbidden:    "Панель отказала в доступе (ответ 403). Проверьте права токена и доступ к панели с адреса бота: защищённый вход панели, фильтр по IP.",
	server:       "Панель ответила ошибкой (код %d). Проверьте, что она запущена и не перегружена: логи контейнера панели.",
	unreachable:  "До панели не достучаться: нет ответа или соединение не устанавливается. Проверьте адрес REMNAWAVE_URL, сеть между ботом и панелью и что панель запущена.",
	other:        "Панель ответила кодом %d. Проверьте REMNAWAVE_URL и версию панели.",
	restore:      "Пока связи нет, не работают выдача и продление подписок, статусы нод и данные пользователей из панели.",
	since:        "недоступна с %s",
	lasted:       "сбой длился %s",
	open:         "Открыть мониторинг",
	lessMinute:   "меньше минуты",
	minutes:      "%d мин",
	hours:        "%d ч",
}

var panelAlertEN = panelAlertWords{
	down:         "🔴 <b>Remnawave panel is not responding</b>",
	up:           "✅ <b>Connection to the Remnawave panel is back</b>",
	unauthorized: "The panel rejected the API token (401). It has most likely expired or been revoked. Issue a new token in the panel and update REMNAWAVE_TOKEN.",
	forbidden:    "The panel denied access (403). Check the token permissions and whether the panel accepts requests from the bot's address: protected panel login, IP filter.",
	server:       "The panel answered with an error (code %d). Check that it is running and not overloaded: look at the panel container logs.",
	unreachable:  "The panel cannot be reached: no response or the connection fails. Check REMNAWAVE_URL, the network between the bot and the panel, and that the panel is running.",
	other:        "The panel answered with code %d. Check REMNAWAVE_URL and the panel version.",
	restore:      "While the link is down, subscriptions cannot be issued or renewed, and node statuses and user data from the panel are unavailable.",
	since:        "down since %s",
	lasted:       "outage lasted %s",
	open:         "Open monitoring",
	lessMinute:   "under a minute",
	minutes:      "%d min",
	hours:        "%d h",
}

func panelWords(lang string) panelAlertWords {
	if strings.HasPrefix(strings.ToLower(lang), "en") {
		return panelAlertEN
	}
	return panelAlertRU
}

// PanelDownText — сообщение о недоступной панели. loc — часовой пояс для времени начала сбоя.
func PanelDownText(out adminevents.PanelOutage, lang, publicURL string, loc *time.Location) string {
	w := panelWords(lang)
	var cause string
	switch out.Fault {
	case adminevents.PanelFaultUnauthorized:
		cause = w.unauthorized
	case adminevents.PanelFaultForbidden:
		cause = w.forbidden
	case adminevents.PanelFaultServer:
		cause = fmt.Sprintf(w.server, out.Status)
	case adminevents.PanelFaultOther:
		cause = fmt.Sprintf(w.other, out.Status)
	default:
		cause = w.unreachable
	}
	var b strings.Builder
	b.WriteString(w.down + "\n\n" + html.EscapeString(cause))
	if !out.Since.IsZero() {
		if loc == nil {
			loc = time.UTC
		}
		b.WriteString("\n\n" + fmt.Sprintf(w.since, out.Since.In(loc).Format("02.01 15:04 MST")))
	}
	b.WriteString("\n" + w.restore)
	b.WriteString(monitoringLink(w, publicURL))
	return b.String()
}

// PanelUpText — сообщение о восстановлении связи.
func PanelUpText(lasted time.Duration, lang, publicURL string) string {
	w := panelWords(lang)
	var b strings.Builder
	b.WriteString(w.up + "\n\n" + fmt.Sprintf(w.lasted, panelDuration(w, lasted)))
	b.WriteString(monitoringLink(w, publicURL))
	return b.String()
}

func monitoringLink(w panelAlertWords, publicURL string) string {
	base := strings.TrimRight(strings.TrimSpace(publicURL), "/")
	if base == "" {
		return ""
	}
	return "\n\n<a href=\"" + html.EscapeString(base+"/cabinet/admin/monitoring") + "\">" + w.open + "</a>"
}

func panelDuration(w panelAlertWords, d time.Duration) string {
	minutes := int(d / time.Minute)
	if minutes < 1 {
		return w.lessMinute
	}
	if minutes < 60 {
		return fmt.Sprintf(w.minutes, minutes)
	}
	s := fmt.Sprintf(w.hours, minutes/60)
	if rest := minutes % 60; rest > 0 {
		s += " " + fmt.Sprintf(w.minutes, rest)
	}
	return s
}

// PanelAlerts возвращает пару обработчиков для adminevents.NodeWatcher.SetPanelAlerts.
func PanelAlerts(publicURL string) (down func(adminevents.PanelOutage), up func(adminevents.PanelOutage, time.Duration)) {
	send := func(text, what string) {
		utils.Go("panel alert", func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			if err := adminalert.Send(ctx, config.AdminAlertSystem, text, nil); err != nil {
				slog.Error("panel alert: send failed", "what", what, "error", err)
			}
		})
	}
	down = func(out adminevents.PanelOutage) {
		send(PanelDownText(out, config.DefaultLanguage(), publicURL, time.Local), "down")
	}
	up = func(_ adminevents.PanelOutage, lasted time.Duration) {
		send(PanelUpText(lasted, config.DefaultLanguage(), publicURL), "up")
	}
	return down, up
}
