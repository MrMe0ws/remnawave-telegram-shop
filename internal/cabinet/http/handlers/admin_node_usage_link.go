package handlers

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"strings"

	"remnawave-tg-shop-bot/internal/database"
)

// usageCustomers — то, что нужно «Статистике использования» и «Активным сессиям»,
// чтобы связать юзера панели с карточкой клиента в админке.
type usageCustomers interface {
	FindByIds(ctx context.Context, ids []int64) ([]database.Customer, error)
	ListPaged(ctx context.Context, scope database.CustomerListScope, offset, limit int) ([]database.Customer, error)
	FindByRemnawaveUserIDs(ctx context.Context, ids []int64) (map[int64]database.Customer, error)
	FindByTelegramIds(ctx context.Context, telegramIDs []int64) ([]database.Customer, error)
	CabinetAccountEmailsByCustomerIDs(ctx context.Context, customerIDs []int64) (map[int64]string, error)
	SetRemnawaveIdentity(ctx context.Context, customerID int64, remnawaveUserID int64, shortUUID string) error
}

// SetCustomers подключает базу клиентов. Без неё строки статистики и сессий остаются без ссылок.
func (h *AdminNodesHandler) SetCustomers(c usageCustomers) {
	h.customers = c
}

// parseShopUsername разбирает имя юзера в панели, которое магазин даёт сам
// (remnawave.generateUsername): "<customer id>_<telegram id>". У web-only
// клиентов telegram id синтетический и может быть отрицательным.
func parseShopUsername(username string) (customerID, telegramID int64, ok bool) {
	head, tail, found := strings.Cut(strings.TrimSpace(username), "_")
	if !found {
		return 0, 0, false
	}
	cid, err := strconv.ParseInt(head, 10, 64)
	if err != nil || cid <= 0 {
		return 0, 0, false
	}
	tid, err := strconv.ParseInt(tail, 10, 64)
	if err != nil || tid == 0 {
		return 0, 0, false
	}
	return cid, tid, true
}

// usageCustomerIDs возвращает id клиента для каждого имени (0 — не нашли).
// Ссылка ставится, только если в базе есть клиент с этим id и тем же
// telegram id: имя, заведённое в панели вручную, на чужую карточку не уведёт.
func (h *AdminNodesHandler) usageCustomerIDs(ctx context.Context, usernames []string) []int64 {
	out := make([]int64, len(usernames))
	if h.customers == nil || len(usernames) == 0 {
		return out
	}
	want := make(map[int64]int64, len(usernames))
	for _, u := range usernames {
		if cid, tid, ok := parseShopUsername(u); ok {
			want[cid] = tid
		}
	}
	if len(want) == 0 {
		return out
	}
	ids := make([]int64, 0, len(want))
	for cid := range want {
		ids = append(ids, cid)
	}
	found, err := h.customers.FindByIds(ctx, ids)
	if err != nil {
		slog.Error("admin nodes: usage customers", "error", err)
		return out
	}
	tgByID := make(map[int64]int64, len(found))
	for _, c := range found {
		tgByID[c.ID] = c.TelegramID
	}
	for i, u := range usernames {
		cid, tid, ok := parseShopUsername(u)
		if !ok {
			continue
		}
		if got, exists := tgByID[cid]; exists && got == tid {
			out[i] = cid
		}
	}
	return out
}

// demoUsageRealNames — на стенде (ADMIN_NODES_DEMO=1) выдуманные имена из
// demoUsage подменяются настоящими клиентами, чтобы клик по строке открывал
// живую карточку. Каждое пятое имя остаётся выдуманным: так видно строку без ссылки.
func (h *AdminNodesHandler) demoUsageRealNames(ctx context.Context, usernames []string) {
	if h.customers == nil || len(usernames) == 0 {
		return
	}
	list, err := h.customers.ListPaged(ctx, database.CustomerListScopeAll, 0, len(usernames))
	if err != nil || len(list) == 0 {
		return
	}
	k := 0
	for i := range usernames {
		if i%5 == 4 {
			continue
		}
		if k >= len(list) {
			return
		}
		usernames[i] = fmt.Sprintf("%d_%d", list[k].ID, list[k].TelegramID)
		k++
	}
}
