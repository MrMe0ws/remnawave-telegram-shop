package handlers

import (
	"context"
	"errors"
	"testing"

	"remnawave-tg-shop-bot/internal/database"
	"remnawave-tg-shop-bot/internal/remnawave"
)

func ptr[T any](v T) *T { return &v }

func TestSessionOwners(t *testing.T) {
	f := &fakeUsageCustomers{
		byID: map[int64]database.Customer{
			// привязка к профилю панели уже сохранена
			1: {ID: 1, TelegramID: 111, TelegramUsername: ptr("alice"), RemnawaveUserID: ptr(int64(7))},
			// без @username и без привязки — найдётся по telegram id профиля
			2: {ID: 2, TelegramID: 222},
			// web-клиент: найдётся по имени "<id>_<telegram id>", подпись — логин
			3: {ID: 3, TelegramID: 5_000_000_003, IsWebOnly: true},
			// имя "4_999" указывает на клиента 4, но telegram id не тот — чужая карточка
			4: {ID: 4, TelegramID: 444},
		},
		emails: map[int64]string{3: "bob@example.com"},
	}
	h := &AdminNodesHandler{customers: f}
	panel := map[int64]*remnawave.User{
		20: {ID: 20, Username: "manual", TelegramID: ptr(int64(222)), ShortUUID: "s20"},
		30: {ID: 30, Username: "3_5000000003"},
		40: {ID: 40, Username: "4_999"},
	}
	lookup := func(_ context.Context, id int64) (*remnawave.User, error) {
		if u, ok := panel[id]; ok {
			return u, nil
		}
		return nil, errors.New("not found")
	}

	got := h.sessionOwners(context.Background(), []int64{7, 20, 30, 40, 50}, lookup)

	want := map[int64]struct {
		cid  int64 // 0 — без ссылки
		name string
	}{
		7:  {1, "@alice"},
		20: {2, "222"},
		30: {3, "3_bob"},
		40: {0, "4_999"},
		50: {0, ""},
	}
	for id, w := range want {
		o, ok := got[id]
		if !ok {
			t.Fatalf("panel %d: no owner", id)
		}
		var cid int64
		if o.CustomerID != nil {
			cid = *o.CustomerID
		}
		if cid != w.cid || o.Name != w.name {
			t.Errorf("panel %d: got customer %d %q, want %d %q", id, cid, o.Name, w.cid, w.name)
		}
	}
	if f.remembered[2] != 20 || f.remembered[3] != 30 {
		t.Errorf("remembered = %v, want 2→20 and 3→30", f.remembered)
	}
	if _, ok := f.remembered[1]; ok {
		t.Errorf("customer 1 already had a panel id, must not be rewritten")
	}
}

func TestSessionOwnersWithoutRepo(t *testing.T) {
	h := &AdminNodesHandler{}
	if got := h.sessionOwners(context.Background(), []int64{1}, nil); len(got) != 0 {
		t.Fatalf("sessionOwners without repo = %v", got)
	}
}

func TestCustomerLabel(t *testing.T) {
	cases := []struct {
		c     database.Customer
		login string
		want  string
	}{
		{database.Customer{ID: 1, TelegramID: 10, TelegramUsername: ptr("@neo")}, "", "@neo"},
		{database.Customer{ID: 2, TelegramID: 20}, "", "20"},
		{database.Customer{ID: 3, TelegramID: 5_000_000_003, IsWebOnly: true}, "3_bob", "3_bob"},
		{database.Customer{ID: 4, TelegramID: 5_000_000_004, IsWebOnly: true}, "", "#4"},
	}
	for _, c := range cases {
		if got := customerLabel(c.c, c.login); got != c.want {
			t.Errorf("customerLabel(%+v) = %q, want %q", c.c, got, c.want)
		}
	}
}

func TestDemoSessionOwners(t *testing.T) {
	h := &AdminNodesHandler{customers: &fakeUsageCustomers{}}
	got := h.demoSessionOwners(context.Background(), []int64{100, 200, 300})
	if o := got[100]; o.CustomerID == nil || *o.CustomerID != 7 || o.Name != "70" {
		t.Errorf("demo 100 = %+v", o)
	}
	if o := got[200]; o.CustomerID == nil || *o.CustomerID != 8 {
		t.Errorf("demo 200 = %+v", o)
	}
	if _, ok := got[300]; ok {
		t.Errorf("demo 300 should stay without customer (list has only two)")
	}
}
