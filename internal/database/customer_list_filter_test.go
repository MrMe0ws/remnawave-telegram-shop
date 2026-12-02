package database

import (
	"errors"
	"strings"
	"testing"

	sq "github.com/Masterminds/squirrel"
)

func TestCustomerTariffWhere(t *testing.T) {
	cases := []struct {
		in       string
		wantNil  bool
		wantErr  bool
		contains []string
		args     int
	}{
		{in: "", wantNil: true},
		{in: "  ", wantNil: true},
		{in: "trial", contains: []string{"NOT EXISTS (SELECT 1 FROM purchase", "customer.current_tariff_id IS NULL AND NOT EXISTS"}},
		{in: "none", contains: []string{"NOT (", "current_tariff_id IS NULL"}},
		{in: "7", contains: []string{"NOT (", "current_tariff_id = ?"}, args: 1},
		{in: "0", wantErr: true},
		{in: "-3", wantErr: true},
		{in: "basic", wantErr: true},
		{in: "1 OR 1=1", wantErr: true},
	}
	for _, c := range cases {
		w, err := customerTariffWhere(c.in)
		if c.wantErr {
			if !errors.Is(err, ErrBadTariffFilter) {
				t.Errorf("%q: want ErrBadTariffFilter, got %v", c.in, err)
			}
			continue
		}
		if err != nil {
			t.Fatalf("%q: unexpected error %v", c.in, err)
		}
		if c.wantNil {
			if w != nil {
				t.Errorf("%q: want no condition", c.in)
			}
			continue
		}
		sqlStr, args, err := w.ToSql()
		if err != nil {
			t.Fatalf("%q: ToSql: %v", c.in, err)
		}
		for _, sub := range c.contains {
			if !strings.Contains(sqlStr, sub) {
				t.Errorf("%q: %q not in %s", c.in, sub, sqlStr)
			}
		}
		if len(args) != c.args {
			t.Errorf("%q: want %d args, got %v", c.in, c.args, args)
		}
	}
}

// Фильтры статуса и тарифа складываются через AND, плейсхолдеры нумеруются подряд.
func TestCustomerListFilterApplyCombines(t *testing.T) {
	b, err := CustomerListFilter{Scope: CustomerListScopeActive, Tariff: "12"}.apply(
		sq.Select("COUNT(*)").From("customer").PlaceholderFormat(sq.Dollar))
	if err != nil {
		t.Fatal(err)
	}
	sqlStr, args, err := b.ToSql()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(sqlStr, "customer.expire_at > NOW()") || !strings.Contains(sqlStr, "current_tariff_id = $1") {
		t.Errorf("unexpected sql: %s", sqlStr)
	}
	if len(args) != 1 || args[0] != int64(12) {
		t.Errorf("unexpected args: %v", args)
	}
}

// Ключи графы совпадают с тем, что принимает фильтр, иначе клик из статистики уведёт в пустой список.
func TestCustomerTariffBucketKeysAcceptedByFilter(t *testing.T) {
	for _, k := range []string{CustomerTariffFilterTrial, CustomerTariffFilterNone, "42"} {
		if _, err := customerTariffWhere(k); err != nil {
			t.Errorf("bucket key %q rejected: %v", k, err)
		}
		if k != "42" && !strings.Contains(CustomerTariffBucketExpr, "'"+k+"'") {
			t.Errorf("bucket expr has no %q", k)
		}
	}
}
