package handlers

import (
	"context"
	"log/slog"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"remnawave-tg-shop-bot/internal/cabinet/http/middleware"
	"remnawave-tg-shop-bot/internal/config"
	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/statusprobe"
	"remnawave-tg-shop-bot/internal/tariffdefaults"
)

// «Первые шаги» нового админа: карточка на «Обзоре», пункт меню и метки «позже».
//
// Галочки ставятся по реальному состоянию магазина, а не по кликам: тариф
// есть, способ оплаты включён, прошла своя тестовая оплата. Два решения по
// цифрам не видны, их храним отметками в bot_runtime_settings — на сервере,
// чтобы карточка не всплывала заново на телефоне и у второго админа:
//   - триал по умолчанию уже включён, и понять, решал ли админ, нельзя;
//   - «Скрыть, я разберусь сам» / «Убрать» после всех шагов.
//
// Главное правило: есть хоть одна успешная оплата от клиента (не от админа) —
// онбординга нет вообще. Опытный админ его никогда не увидит.
//
// Когда все пять шагов сделаны, карточка переходит во вторую фазу «Дальше
// стоит настроить»: необязательные, но важные вещи. Переход запоминаем
// отметкой — после первой оплаты клиента подсказки не пропадают, а панель,
// на минуту переставшая отвечать, не возвращает админа к шагам.

const (
	onboardingHiddenKey    = config.OnboardingKeyPrefix + "hidden"
	onboardingTrialKey     = config.OnboardingKeyPrefix + "trial"
	onboardingStepsDoneKey = config.OnboardingKeyPrefix + "steps_done"
	onboardingBackupKey    = config.OnboardingKeyPrefix + "backup"
	onboardingSkipPrefix   = config.OnboardingKeyPrefix + "skip_"

	onboardingPhaseSteps = "steps"
	onboardingPhaseNext  = "next"
)

// onboardingNextIDs — пункты «Дальше стоит настроить», в порядке карточки.
var onboardingNextIDs = []string{"status", "alerts", "moynalog", "links", "backup"}

type onboardingNextDTO struct {
	ID      string `json:"id"`
	Done    bool   `json:"done"`
	Skipped bool   `json:"skipped"`
}

// AdminOnboardingHandler — GET/POST /cabinet/api/admin/onboarding.
type AdminOnboardingHandler struct {
	pool    *pgxpool.Pool
	repo    *database.RuntimeSettingsRepository
	tariffs *database.TariffRepository
	// panel — отвечает ли панель Remnawave (берётся кэш «Обзора»).
	panel func(ctx context.Context) bool
}

// NewAdminOnboarding — конструктор. panel может быть nil: тогда шаг панели не засчитан.
func NewAdminOnboarding(pool *pgxpool.Pool, repo *database.RuntimeSettingsRepository, tariffs *database.TariffRepository, panel func(ctx context.Context) bool) *AdminOnboardingHandler {
	return &AdminOnboardingHandler{pool: pool, repo: repo, tariffs: tariffs, panel: panel}
}

type onboardingTariffDTO struct {
	// State: none — тарифов нет; auto — только авто-«Стандарт», его не правили; ok — готово.
	State  string `json:"state"`
	ID     int64  `json:"id,omitempty"`
	Prices []int  `json:"prices,omitempty"`
}

type onboardingTrialDTO struct {
	Decided   bool `json:"decided"`
	Enabled   bool `json:"enabled"`
	Days      int  `json:"days"`
	TrafficGB int  `json:"traffic_gb"`
}

type adminOnboardingResp struct {
	// Active — показывать ли онбординг вообще (нет оплат клиентов и его не скрыли).
	Active       bool                `json:"active"`
	Hidden       bool                `json:"hidden"`
	ClientPaid   bool                `json:"client_paid"`
	Panel        bool                `json:"panel"`
	Tariff       onboardingTariffDTO `json:"tariff"`
	Payment      bool                `json:"payment"`
	Trial        onboardingTrialDTO  `json:"trial"`
	TestPurchase bool                `json:"test_purchase"`
	// Phase: steps — пять шагов до первой оплаты; next — они пройдены, идут рекомендации.
	Phase string              `json:"phase"`
	Next  []onboardingNextDTO `json:"next,omitempty"`
}

type adminOnboardingAction struct {
	Action string `json:"action"`
}

// Handle — GET (состояние), POST {action: hide|keep_trial|create_tariff|backup_done|skip:<id>|unskip:<id>}.
func (h *AdminOnboardingHandler) Handle(w http.ResponseWriter, r *http.Request) {
	if h.pool == nil || h.repo == nil {
		http.Error(w, "unavailable", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	switch r.Method {
	case http.MethodGet:
		h.get(w, r)
	case http.MethodPost:
		h.post(w, r)
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
	}
}

func (h *AdminOnboardingHandler) get(w http.ResponseWriter, r *http.Request) {
	resp, err := h.state(r.Context())
	if err != nil {
		slog.Error("admin onboarding: state", "error", err)
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *AdminOnboardingHandler) post(w http.ResponseWriter, r *http.Request) {
	var body adminOnboardingAction
	if !decodeJSON(w, r, &body) {
		return
	}
	ctx := r.Context()
	var updatedBy *int64
	if claims := middleware.AuthClaims(r); claims != nil {
		id := claims.AccountID
		updatedBy = &id
	}
	action := strings.TrimSpace(body.Action)
	if verb, id, ok := strings.Cut(action, ":"); ok && (verb == "skip" || verb == "unskip") {
		if !isOnboardingNextID(id) {
			http.Error(w, "unknown item", http.StatusBadRequest)
			return
		}
		val := "0"
		if verb == "skip" {
			val = "1"
		}
		if err := h.repo.UpsertBatch(ctx, map[string]string{onboardingSkipPrefix + id: val}, updatedBy); err != nil {
			slog.Error("admin onboarding: skip", "action", action, "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
		h.get(w, r)
		return
	}
	switch action {
	case "backup_done":
		if err := h.repo.UpsertBatch(ctx, map[string]string{onboardingBackupKey: "1"}, updatedBy); err != nil {
			slog.Error("admin onboarding: backup", "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
	case "hide":
		if err := h.repo.UpsertBatch(ctx, map[string]string{onboardingHiddenKey: "1"}, updatedBy); err != nil {
			slog.Error("admin onboarding: hide", "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
	case "keep_trial":
		if err := h.repo.UpsertBatch(ctx, map[string]string{onboardingTrialKey: "1"}, updatedBy); err != nil {
			slog.Error("admin onboarding: keep trial", "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
	case "create_tariff":
		if h.tariffs == nil {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		if _, err := tariffdefaults.EnsureStandard(ctx, h.tariffs); err != nil {
			slog.Error("admin onboarding: create tariff", "error", err)
			http.Error(w, "internal error", http.StatusInternalServerError)
			return
		}
	default:
		http.Error(w, "unknown action", http.StatusBadRequest)
		return
	}
	h.get(w, r)
}

// MarkOnboardingTrialDecided — админ сохранил настройки триала: решение принято.
func MarkOnboardingTrialDecided(ctx context.Context, repo *database.RuntimeSettingsRepository, updatedBy *int64) {
	if repo == nil {
		return
	}
	if err := repo.UpsertBatch(ctx, map[string]string{onboardingTrialKey: "1"}, updatedBy); err != nil {
		slog.Warn("admin onboarding: mark trial decided", "error", err)
	}
}

func (h *AdminOnboardingHandler) state(ctx context.Context) (adminOnboardingResp, error) {
	var resp adminOnboardingResp
	admins := config.GetAdminTelegramIds()

	// Оплаты: от клиентов (кто угодно, кроме админов) и своя тестовая. Нулевые
	// «оплаты» — ручная выдача тарифа, это не деньги.
	err := h.pool.QueryRow(ctx, `
SELECT
  EXISTS (SELECT 1 FROM purchase p JOIN customer c ON c.id = p.customer_id
          WHERE p.status = 'paid' AND p.amount > 0
            AND (c.telegram_id IS NULL OR NOT (c.telegram_id = ANY($1::bigint[])))),
  EXISTS (SELECT 1 FROM purchase p JOIN customer c ON c.id = p.customer_id
          WHERE p.status = 'paid' AND p.amount > 0 AND c.telegram_id = ANY($1::bigint[]))`,
		admins).Scan(&resp.ClientPaid, &resp.TestPurchase)
	if err != nil {
		return resp, err
	}

	stored, err := h.repo.GetAll(ctx)
	if err != nil {
		return resp, err
	}
	resp.Hidden = stored[onboardingHiddenKey] == "1"
	stepsDone := stored[onboardingStepsDoneKey] == "1"
	resp.Active = !resp.Hidden && (!resp.ClientPaid || stepsDone)
	if !resp.Active {
		// Карточки не будет — остальное не считаем и панель не дёргаем.
		return resp, nil
	}
	if stepsDone {
		resp.Phase = onboardingPhaseNext
		resp.Next = h.nextState(ctx, stored)
		return resp, nil
	}
	resp.Phase = onboardingPhaseSteps

	if h.panel != nil {
		resp.Panel = h.panel(ctx)
	}

	tariff, err := h.tariffState(ctx)
	if err != nil {
		return resp, err
	}
	resp.Tariff = tariff

	resp.Payment = config.IsYookasaEnabled() || config.IsCryptoPayEnabled() || config.IsTelegramStarsEnabled() ||
		config.IsPlategaEnabled() || config.IsCispayEnabled() || config.IsAnoreEnabled() || config.IsHeleketEnabled()

	// Решение по триалу: кнопка «Оставить так» или любая сохранённая настройка
	// триала (в том числе сохранённая до появления «Первых шагов»).
	decided := stored[onboardingTrialKey] == "1"
	if !decided {
		for key := range stored {
			if strings.HasPrefix(key, "TRIAL_") {
				decided = true
				break
			}
		}
	}
	resp.Trial = onboardingTrialDTO{
		Decided:   decided,
		Enabled:   config.TrialEnabled(),
		Days:      config.TrialDays(),
		TrafficGB: config.TrialTrafficLimit() / (1 << 30),
	}

	// Все пять шагов — запоминаем и сразу показываем вторую фазу.
	if resp.Panel && resp.Tariff.State == "ok" && resp.Payment && decided && resp.TestPurchase {
		if err := h.repo.UpsertBatch(ctx, map[string]string{onboardingStepsDoneKey: "1"}, nil); err != nil {
			slog.Warn("admin onboarding: mark steps done", "error", err)
		} else {
			resp.Phase = onboardingPhaseNext
			resp.Next = h.nextState(ctx, stored)
		}
	}
	return resp, nil
}

func isOnboardingNextID(id string) bool {
	for _, x := range onboardingNextIDs {
		if x == id {
			return true
		}
	}
	return false
}

// nextState — галочки «Дальше стоит настроить» по реальным настройкам.
// Только «Резервные копии» админ отмечает сам: бот бэкапы не делает и не видит.
func (h *AdminOnboardingHandler) nextState(ctx context.Context, stored map[string]string) []onboardingNextDTO {
	done := map[string]bool{
		"moynalog": config.IsMoynalogEnabled(),
		"links": (config.EffectiveEnv("PUBLIC_OFFER_URL") != "" || config.EffectiveEnv("TOS_URL") != "") &&
			config.EffectiveEnv("PRIVACY_POLICY_URL") != "",
		"backup": stored[onboardingBackupKey] == "1",
	}
	if targets, err := statusprobe.NewKVTargets(h.repo).Load(ctx); err == nil {
		for _, t := range targets {
			if t.Enabled {
				done["status"] = true
				break
			}
		}
	}
	// Оповещения: задан общий чат или сохранена любая настройка группы —
	// значит, админ туда заходил и решил, куда что слать.
	if config.AdminAlertsChatID() != 0 {
		done["alerts"] = true
	} else {
		for _, f := range config.RuntimeSettingsRegistry() {
			if f.Group != "admin_alerts" {
				continue
			}
			if _, ok := stored[f.Key]; ok {
				done["alerts"] = true
				break
			}
		}
	}
	out := make([]onboardingNextDTO, 0, len(onboardingNextIDs))
	for _, id := range onboardingNextIDs {
		out = append(out, onboardingNextDTO{ID: id, Done: done[id], Skipped: stored[onboardingSkipPrefix+id] == "1"})
	}
	return out
}

// tariffState — есть ли тариф и не авто-«Стандарт» ли это, которого никто не открывал.
func (h *AdminOnboardingHandler) tariffState(ctx context.Context) (onboardingTariffDTO, error) {
	rows, err := h.pool.Query(ctx,
		`SELECT id, slug, updated_at - created_at < interval '2 seconds' FROM tariff ORDER BY id LIMIT 2`)
	if err != nil {
		return onboardingTariffDTO{}, err
	}
	type row struct {
		id        int64
		slug      string
		untouched bool
	}
	list, err := pgx.CollectRows(rows, func(rr pgx.CollectableRow) (row, error) {
		var x row
		err := rr.Scan(&x.id, &x.slug, &x.untouched)
		return x, err
	})
	if err != nil {
		return onboardingTariffDTO{}, err
	}
	if len(list) == 0 {
		return onboardingTariffDTO{State: "none"}, nil
	}
	if len(list) == 1 && list[0].slug == tariffdefaults.StandardSlug && list[0].untouched {
		out := onboardingTariffDTO{State: "auto", ID: list[0].id}
		if h.tariffs != nil {
			if prices, perr := h.tariffs.ListPricesForTariff(ctx, list[0].id); perr == nil {
				for _, p := range prices {
					out.Prices = append(out.Prices, p.AmountRub)
				}
			}
		}
		return out, nil
	}
	return onboardingTariffDTO{State: "ok"}, nil
}
