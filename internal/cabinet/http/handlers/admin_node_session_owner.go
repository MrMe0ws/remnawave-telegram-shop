package handlers

import (
	"context"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/remnawave"
	"remnawave-tg-shop-bot/utils"
)

// sessionOwner — кто стоит за юзером панели в «Активных сессиях».
// CustomerID — клиент магазина (nil — не нашли, строка без ссылки);
// Name — подпись, как на странице пользователей; пусто — «Пользователь N».
type sessionOwner struct {
	CustomerID *int64
	Name       string
}

// Сколько профилей панели готовы дозапросить за одно открытие окна: у клиентов
// без сохранённой привязки. Дальше строки останутся «Пользователь N» — привязки,
// найденные в этот раз, запоминаются, и следующее открытие доберёт остальных.
const (
	sessionOwnerLookupLimit   = 60
	sessionOwnerLookupWorkers = 8
	sessionOwnerLookupTimeout = 5 * time.Second
)

// panelUserByID — GET /api/users/{id}; в тестах подменяется.
type panelUserByID func(ctx context.Context, id int64) (*remnawave.User, error)

// sessionOwners сопоставляет числовые id профилей панели (сессии отдают только их)
// с клиентами магазина. Сначала по сохранённой привязке remnawave_user_id; для
// остальных дозапрашивает профиль в панели и ищет клиента по telegram id или по
// имени "<customer id>_<telegram id>", а найденную привязку запоминает.
func (h *AdminNodesHandler) sessionOwners(ctx context.Context, panelIDs []int64, lookup panelUserByID) map[int64]sessionOwner {
	out := make(map[int64]sessionOwner, len(panelIDs))
	if h.customers == nil || len(panelIDs) == 0 {
		return out
	}
	matched, err := h.customers.FindByRemnawaveUserIDs(ctx, panelIDs)
	if err != nil {
		slog.Error("admin nodes: sessions customers", "error", err)
		matched = map[int64]database.Customer{}
	}

	var missing []int64
	for _, id := range panelIDs {
		if _, ok := matched[id]; !ok && len(missing) < sessionOwnerLookupLimit {
			missing = append(missing, id)
		}
	}
	profiles := fetchPanelProfiles(ctx, missing, lookup)
	panelNames := make(map[int64]string, len(profiles))
	for id, u := range profiles {
		panelNames[id] = strings.TrimSpace(u.Username)
	}
	for id, c := range h.matchPanelProfiles(ctx, profiles) {
		matched[id] = c
	}

	logins := h.webLogins(ctx, matched)
	for _, id := range panelIDs {
		if c, ok := matched[id]; ok {
			cid := c.ID
			out[id] = sessionOwner{CustomerID: &cid, Name: customerLabel(c, logins[c.ID])}
			continue
		}
		out[id] = sessionOwner{Name: panelNames[id]}
	}
	return out
}

// fetchPanelProfiles дозапрашивает профили панели параллельно и с общим сроком:
// окно сессий не должно висеть из-за медленной панели. Не нашлось — просто нет в ответе.
func fetchPanelProfiles(ctx context.Context, ids []int64, lookup panelUserByID) map[int64]remnawave.User {
	out := make(map[int64]remnawave.User, len(ids))
	if len(ids) == 0 || lookup == nil {
		return out
	}
	ctx, cancel := context.WithTimeout(ctx, sessionOwnerLookupTimeout)
	defer cancel()
	var (
		mu  sync.Mutex
		wg  sync.WaitGroup
		sem = make(chan struct{}, sessionOwnerLookupWorkers)
	)
	for _, id := range ids {
		wg.Add(1)
		sem <- struct{}{}
		go func(id int64) {
			defer wg.Done()
			defer func() { <-sem }()
			u, err := lookup(ctx, id)
			if err != nil || u == nil {
				return
			}
			mu.Lock()
			out[id] = *u
			mu.Unlock()
		}(id)
	}
	wg.Wait()
	return out
}

// matchPanelProfiles ищет клиентов для профилей панели без сохранённой привязки:
// по telegram id (кроме синтетических у web-клиентов) и по имени, которое магазин
// даёт сам, — с той же сверкой telegram id, что в «Статистике использования».
// Найденное запоминается: дальше профиль находится по remnawave_user_id сразу.
func (h *AdminNodesHandler) matchPanelProfiles(ctx context.Context, profiles map[int64]remnawave.User) map[int64]database.Customer {
	out := make(map[int64]database.Customer, len(profiles))
	if len(profiles) == 0 {
		return out
	}
	var tgIDs, cids []int64
	for _, u := range profiles {
		if u.TelegramID != nil && *u.TelegramID != 0 && !utils.IsSyntheticTelegramID(*u.TelegramID) {
			tgIDs = append(tgIDs, *u.TelegramID)
		}
		if cid, _, ok := parseShopUsername(u.Username); ok {
			cids = append(cids, cid)
		}
	}
	byTG := map[int64]database.Customer{}
	if len(tgIDs) > 0 {
		found, err := h.customers.FindByTelegramIds(ctx, tgIDs)
		if err != nil {
			slog.Error("admin nodes: sessions customers by telegram", "error", err)
		}
		for _, c := range found {
			byTG[c.TelegramID] = c
		}
	}
	byID := map[int64]database.Customer{}
	if len(cids) > 0 {
		found, err := h.customers.FindByIds(ctx, cids)
		if err != nil {
			slog.Error("admin nodes: sessions customers by id", "error", err)
		}
		for _, c := range found {
			byID[c.ID] = c
		}
	}
	remembered := map[int64]bool{}
	for id, u := range profiles {
		var (
			c  database.Customer
			ok bool
		)
		if u.TelegramID != nil {
			c, ok = byTG[*u.TelegramID]
		}
		if !ok {
			if cid, tid, parsed := parseShopUsername(u.Username); parsed {
				if got, exists := byID[cid]; exists && got.TelegramID == tid {
					c, ok = got, true
				}
			}
		}
		if !ok {
			continue
		}
		// Привязку чужого профиля не перетираем: у клиента может быть свой профиль,
		// а этот — дубль. Ссылку всё равно ставим, клиент тот же.
		if c.RemnawaveUserID == nil && !remembered[c.ID] {
			remembered[c.ID] = true
			if err := h.customers.SetRemnawaveIdentity(ctx, c.ID, u.ID, u.ShortUUID); err != nil {
				slog.Warn("admin nodes: remember panel identity", "customer_id", c.ID, "error", err)
			}
		}
		out[id] = c
	}
	return out
}

// webLogins — логины web-клиентов в панели, одной пачкой (как в списке пользователей).
func (h *AdminNodesHandler) webLogins(ctx context.Context, matched map[int64]database.Customer) map[int64]string {
	out := map[int64]string{}
	var ids []int64
	for _, c := range matched {
		if isWebCustomer(c) && c.TelegramUsername == nil {
			ids = append(ids, c.ID)
		}
	}
	if len(ids) == 0 {
		return out
	}
	emails, err := h.customers.CabinetAccountEmailsByCustomerIDs(ctx, ids)
	if err != nil {
		slog.Warn("admin nodes: sessions web logins", "error", err)
		return out
	}
	for _, id := range ids {
		if login := utils.PanelLoginForCustomer(id, emails[id]); login != "" {
			out[id] = login
		}
	}
	return out
}

func isWebCustomer(c database.Customer) bool {
	return c.IsWebOnly || utils.IsSyntheticTelegramID(c.TelegramID)
}

// customerLabel — подпись клиента: @username → telegram id → логин web-клиента → #id.
func customerLabel(c database.Customer, webLogin string) string {
	if c.TelegramUsername != nil {
		if u := strings.TrimPrefix(strings.TrimSpace(*c.TelegramUsername), "@"); u != "" {
			return "@" + u
		}
	}
	if !isWebCustomer(c) && c.TelegramID > 0 {
		return strconv.FormatInt(c.TelegramID, 10)
	}
	if webLogin != "" {
		return webLogin
	}
	return "#" + strconv.FormatInt(c.ID, 10)
}

// demoSessionOwners — на стенде (ADMIN_NODES_DEMO=1) выдуманные сессии
// привязываются к настоящим клиентам, чтобы клик открывал живую карточку.
// Каждая пятая строка остаётся без клиента: так видно строку без ссылки.
func (h *AdminNodesHandler) demoSessionOwners(ctx context.Context, panelIDs []int64) map[int64]sessionOwner {
	out := make(map[int64]sessionOwner, len(panelIDs))
	if h.customers == nil || len(panelIDs) == 0 {
		return out
	}
	list, err := h.customers.ListPaged(ctx, database.CustomerListScopeAll, 0, len(panelIDs))
	if err != nil {
		return out
	}
	matched := map[int64]database.Customer{}
	k := 0
	for i, id := range panelIDs {
		if i%5 == 4 || k >= len(list) {
			continue
		}
		matched[id] = list[k]
		k++
	}
	logins := h.webLogins(ctx, matched)
	for id, c := range matched {
		cid := c.ID
		out[id] = sessionOwner{CustomerID: &cid, Name: customerLabel(c, logins[c.ID])}
	}
	return out
}
