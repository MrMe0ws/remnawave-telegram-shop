package handlers

import (
	"context"
	"reflect"
	"testing"

	"remnawave-tg-shop-bot/internal/database"
)

type fakeUsageCustomers struct {
	byID       map[int64]database.Customer
	emails     map[int64]string
	remembered map[int64]int64 // customer id -> panel id
	calls      int
}

func (f *fakeUsageCustomers) FindByIds(_ context.Context, ids []int64) ([]database.Customer, error) {
	f.calls++
	var out []database.Customer
	for _, id := range ids {
		if c, ok := f.byID[id]; ok {
			out = append(out, c)
		}
	}
	return out, nil
}

func (f *fakeUsageCustomers) ListPaged(_ context.Context, _ database.CustomerListScope, _, limit int) ([]database.Customer, error) {
	out := []database.Customer{{ID: 7, TelegramID: 70}, {ID: 8, TelegramID: -80}}
	if limit < len(out) {
		out = out[:limit]
	}
	return out, nil
}

func (f *fakeUsageCustomers) FindByRemnawaveUserIDs(_ context.Context, ids []int64) (map[int64]database.Customer, error) {
	out := map[int64]database.Customer{}
	for _, id := range ids {
		for _, c := range f.byID {
			if c.RemnawaveUserID != nil && *c.RemnawaveUserID == id {
				out[id] = c
			}
		}
	}
	return out, nil
}

func (f *fakeUsageCustomers) FindByTelegramIds(_ context.Context, tgIDs []int64) ([]database.Customer, error) {
	var out []database.Customer
	for _, tid := range tgIDs {
		for _, c := range f.byID {
			if c.TelegramID == tid {
				out = append(out, c)
			}
		}
	}
	return out, nil
}

func (f *fakeUsageCustomers) CabinetAccountEmailsByCustomerIDs(_ context.Context, ids []int64) (map[int64]string, error) {
	out := map[int64]string{}
	for _, id := range ids {
		if e, ok := f.emails[id]; ok {
			out[id] = e
		}
	}
	return out, nil
}

func (f *fakeUsageCustomers) SetRemnawaveIdentity(_ context.Context, customerID, panelID int64, _ string) error {
	if f.remembered == nil {
		f.remembered = map[int64]int64{}
	}
	f.remembered[customerID] = panelID
	return nil
}

func TestParseShopUsername(t *testing.T) {
	cases := []struct {
		in       string
		cid, tid int64
		ok       bool
	}{
		{"177_839123456", 177, 839123456, true},
		{"12_-5000000001", 12, -5000000001, true},
		{" 5_6 ", 5, 6, true},
		{"u_0123abcd", 0, 0, false},
		{"alice", 0, 0, false},
		{"0_123", 0, 0, false},
		{"12_0", 0, 0, false},
		{"12_34_56", 0, 0, false},
		{"_123", 0, 0, false},
	}
	for _, c := range cases {
		cid, tid, ok := parseShopUsername(c.in)
		if cid != c.cid || tid != c.tid || ok != c.ok {
			t.Errorf("parseShopUsername(%q) = %d, %d, %v; want %d, %d, %v", c.in, cid, tid, ok, c.cid, c.tid, c.ok)
		}
	}
}

func TestUsageCustomerIDs(t *testing.T) {
	f := &fakeUsageCustomers{byID: map[int64]database.Customer{
		177: {ID: 177, TelegramID: 839},
		29:  {ID: 29, TelegramID: 555},
	}}
	h := &AdminNodesHandler{customers: f}
	got := h.usageCustomerIDs(context.Background(), []string{
		"177_839", // совпало
		"29_111",  // клиент есть, но telegram id другой — чужая карточка
		"44_1",    // клиента нет
		"alice",   // имя заведено вручную
	})
	if want := []int64{177, 0, 0, 0}; !reflect.DeepEqual(got, want) {
		t.Fatalf("usageCustomerIDs = %v, want %v", got, want)
	}
	if f.calls != 1 {
		t.Fatalf("FindByIds calls = %d, want 1 (one query per list)", f.calls)
	}
}

func TestUsageCustomerIDsWithoutRepo(t *testing.T) {
	h := &AdminNodesHandler{}
	if got := h.usageCustomerIDs(context.Background(), []string{"1_2"}); !reflect.DeepEqual(got, []int64{0}) {
		t.Fatalf("usageCustomerIDs without repo = %v", got)
	}
}

func TestDemoUsageRealNames(t *testing.T) {
	h := &AdminNodesHandler{customers: &fakeUsageCustomers{}}
	names := []string{"a", "b", "c", "d", "e", "f"}
	h.demoUsageRealNames(context.Background(), names)
	want := []string{"7_70", "8_-80", "c", "d", "e", "f"}
	if !reflect.DeepEqual(names, want) {
		t.Fatalf("demoUsageRealNames = %v, want %v", names, want)
	}
}
