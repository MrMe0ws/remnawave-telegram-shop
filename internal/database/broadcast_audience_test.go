package database

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	sq "github.com/Masterminds/squirrel"
)

func TestNormalizeBroadcastAudiences(t *testing.T) {
	cases := []struct {
		name string
		in   []string
		want []string
	}{
		{name: "один сегмент", in: []string{"active_paid"}, want: []string{"active_paid"}},
		{
			name: "порядок канонический",
			in:   []string{"inactive_paid", "active_trial"},
			want: []string{"active_trial", "inactive_paid"},
		},
		{
			name: "повторы и пробелы",
			in:   []string{" active_trial ", "active_trial", ""},
			want: []string{"active_trial"},
		},
		{
			// «Все активные» уже содержат оплативших — второй сегмент ничего не добавляет.
			name: "дочерний под родителем",
			in:   []string{"active_paid", "active_all", "inactive_paid"},
			want: []string{"active_all", "inactive_paid"},
		},
		{
			name: "всё поглощает «Все»",
			in:   []string{"inactive_trial", "all", "active_all"},
			want: []string{"all"},
		},
		{
			name: "устаревшие active / inactive",
			in:   []string{"active", "inactive"},
			want: []string{"active_all", "inactive_all"},
		},
		{
			// «Истекающие» — часть «Всех активных»: вместе они дают только родителя.
			name: "истекающие под родителем",
			in:   []string{"expiring", "active_all"},
			want: []string{"active_all"},
		},
		{
			name: "истекающие под «Все»",
			in:   []string{"expiring", "all"},
			want: []string{"all"},
		},
		{
			// Оплатившие и «Истекающие» — разные ветки: пересекаются, но не вложены.
			name: "истекающие рядом с оплатившими, порядок канонический",
			in:   []string{"inactive_paid", "expiring", "active_paid", "active_trial"},
			want: []string{"active_paid", "active_trial", "expiring", "inactive_paid"},
		},
		{name: "тест один", in: []string{"test_broadcast"}, want: []string{"test_broadcast"}},
		{name: "пусто", in: nil, want: []string{}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := NormalizeBroadcastAudiences(tc.in)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestNormalizeBroadcastAudiencesErrors(t *testing.T) {
	if _, err := NormalizeBroadcastAudiences([]string{"active_all", "vip"}); err == nil {
		t.Fatal("unknown audience must fail")
	}
	// Даже под «Все» тест не прячется: иначе «проверка» ушла бы всем.
	_, err := NormalizeBroadcastAudiences([]string{"all", "test_broadcast"})
	if !errors.Is(err, ErrBroadcastTestCombined) {
		t.Fatalf("got %v, want ErrBroadcastTestCombined", err)
	}
}

func TestNormalizeBroadcastAudiencesTestNotWithExpiring(t *testing.T) {
	_, err := NormalizeBroadcastAudiences([]string{"expiring", "test_broadcast"})
	if !errors.Is(err, ErrBroadcastTestCombined) {
		t.Fatalf("got %v, want ErrBroadcastTestCombined", err)
	}
}

func TestResolveBroadcastExpiringDays(t *testing.T) {
	ptr := func(v int) *int { return &v }
	cases := []struct {
		name       string
		normalized []string
		raw        *int
		want       *int
		wantErr    bool
	}{
		{name: "по умолчанию 7", normalized: []string{"expiring"}, want: ptr(7)},
		{name: "заданное значение", normalized: []string{"active_trial", "expiring"}, raw: ptr(30), want: ptr(30)},
		{name: "нижняя граница", normalized: []string{"expiring"}, raw: ptr(1), want: ptr(1)},
		{name: "верхняя граница", normalized: []string{"expiring"}, raw: ptr(365), want: ptr(365)},
		{name: "ноль", normalized: []string{"expiring"}, raw: ptr(0), wantErr: true},
		{name: "отрицательное", normalized: []string{"expiring"}, raw: ptr(-3), wantErr: true},
		{name: "больше года", normalized: []string{"expiring"}, raw: ptr(366), wantErr: true},
		// Без сегмента (или если его поглотил родитель) поле игнорируется, даже кривое.
		{name: "сегмента нет", normalized: []string{"active_paid"}, raw: ptr(9999)},
		{name: "поглощён родителем", normalized: []string{"active_all"}, raw: ptr(0)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := ResolveBroadcastExpiringDays(tc.normalized, tc.raw)
			if tc.wantErr {
				if !errors.Is(err, ErrBroadcastExpiringDays) {
					t.Fatalf("got err %v, want ErrBroadcastExpiringDays", err)
				}
				return
			}
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

func TestBroadcastAudienceFilterExpiring(t *testing.T) {
	now := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)
	days := 3
	tariff := int64(5)

	filter, err := BroadcastAudienceFilter([]string{BroadcastAudienceExpiring}, &tariff, &days, now)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	query, args, err := sq.Select("1").From("customer").Where(filter).PlaceholderFormat(sq.Dollar).ToSql()
	if err != nil {
		t.Fatalf("build: %v", err)
	}
	// Активная подписка плюс верхняя граница; тариф «Истекающих» не режет.
	if !strings.Contains(query, "expire_at IS NOT NULL") || !strings.Contains(query, "expire_at > ") || !strings.Contains(query, "expire_at <= ") {
		t.Fatalf("unexpected query: %s", query)
	}
	if strings.Contains(query, "current_tariff_id") {
		t.Fatalf("tariff must not narrow expiring: %s", query)
	}
	until := now.Add(3 * 24 * time.Hour)
	var haveNow, haveUntil bool
	for _, a := range args {
		if ts, ok := a.(time.Time); ok {
			haveNow = haveNow || ts.Equal(now)
			haveUntil = haveUntil || ts.Equal(until)
		}
	}
	if !haveNow || !haveUntil {
		t.Fatalf("args %v must hold now and now+3d", args)
	}
}

func TestBroadcastAudienceFilterExpiringNeedsDays(t *testing.T) {
	now := time.Now()
	if _, err := BroadcastAudienceFilter([]string{BroadcastAudienceExpiring}, nil, nil, now); !errors.Is(err, ErrBroadcastExpiringDays) {
		t.Fatalf("nil days: got %v", err)
	}
	bad := 400
	if _, err := BroadcastAudienceFilter([]string{BroadcastAudienceExpiring}, nil, &bad, now); !errors.Is(err, ErrBroadcastExpiringDays) {
		t.Fatalf("out of range: got %v", err)
	}
	// Другие сегменты окно не требуют.
	if _, err := BroadcastAudienceFilter([]string{BroadcastAudienceActiveAll}, nil, nil, now); err != nil {
		t.Fatalf("active_all: %v", err)
	}
}
