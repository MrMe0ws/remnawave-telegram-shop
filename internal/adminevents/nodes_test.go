package adminevents

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestNodeWatcherTransitions(t *testing.T) {
	prev := botActionsEnabled
	botActionsEnabled = func() bool { return false }
	t.Cleanup(func() { botActionsEnabled = prev; SetDefault(nil) })

	store := &fakeInserter{}
	w := newWriter(store)
	SetDefault(w)

	online := true
	var listErr error
	clock := time.Date(2026, 11, 12, 10, 0, 0, 0, time.UTC)
	nw := NewNodeWatcher(func(context.Context) ([]NodeStatus, error) {
		if listErr != nil {
			return nil, listErr
		}
		return []NodeStatus{
			{UUID: "a", Name: "NL-1", Online: online},
			{UUID: "b", Name: "DE-1", Online: true},
		}, nil
	})
	nw.now = func() time.Time { return clock }
	ctx := context.Background()

	nw.poll(ctx) // базовая линия — без событий
	online = false
	nw.poll(ctx) // один пропуск — ещё не сбой
	if s := nw.Snapshot(); s.Online != 2 {
		t.Fatalf("single offline poll must not count, online=%d", s.Online)
	}
	clock = clock.Add(time.Minute)
	nw.poll(ctx) // второй подряд — упала
	s := nw.Snapshot()
	if s.Online != 1 || len(s.Down) != 1 || s.Down[0].Name != "NL-1" {
		t.Fatalf("snapshot after down: %+v", s)
	}
	clock = clock.Add(5 * time.Minute)
	online = true
	nw.poll(ctx) // поднялась

	listErr = errors.New("panel down")
	nw.poll(ctx)
	if nw.Snapshot().PanelDown {
		t.Fatal("single failed poll must not raise panel_down")
	}
	nw.poll(ctx)
	if !nw.Snapshot().PanelDown {
		t.Fatal("two failed polls in a row must raise panel_down")
	}

	if len(w.ch) != 3 {
		t.Fatalf("queued %d events, want node down+up and panel down", len(w.ch))
	}
	if e := <-w.ch; e.Type != NodeDown {
		t.Fatalf("first event %s", e.Type)
	}
	if e := <-w.ch; e.Type != NodeUp || e.Payload["down_minutes"] != 5 {
		t.Fatalf("second event %+v", e)
	}
	if e := <-w.ch; e.Type != PanelDown || e.Payload["fault"] != PanelFaultUnreachable {
		t.Fatalf("third event %+v", e)
	}
}

type statusErr struct{ code int }

func (e statusErr) Error() string   { return "api error" }
func (e statusErr) HTTPStatus() int { return e.code }

func TestNodeWatcherPanelAlerts(t *testing.T) {
	prev := botActionsEnabled
	botActionsEnabled = func() bool { return false }
	t.Cleanup(func() { botActionsEnabled = prev; SetDefault(nil) })
	SetDefault(newWriter(&fakeInserter{}))

	var downs []PanelOutage
	var ups []time.Duration
	var listErr error
	clock := time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC)
	nw := NewNodeWatcher(func(context.Context) ([]NodeStatus, error) { return nil, listErr })
	nw.now = func() time.Time { return clock }
	nw.SetPanelAlerts(
		func(o PanelOutage) { downs = append(downs, o) },
		func(_ PanelOutage, d time.Duration) { ups = append(ups, d) },
	)
	ctx := context.Background()

	// 401: токен не примут и через минуту, оповещаем с первого опроса.
	listErr = statusErr{401}
	nw.poll(ctx)
	if len(downs) != 1 || downs[0].Fault != PanelFaultUnauthorized || downs[0].Status != 401 {
		t.Fatalf("401 must alert at once: %+v", downs)
	}
	clock = clock.Add(time.Minute)
	nw.poll(ctx) // сбой тот же — второго сообщения нет
	if len(downs) != 1 {
		t.Fatalf("repeated failure must not alert again: %d", len(downs))
	}
	clock = clock.Add(9 * time.Minute)
	listErr = nil
	nw.poll(ctx)
	if len(ups) != 1 || ups[0] != 10*time.Minute {
		t.Fatalf("recovery: %v", ups)
	}
	nw.poll(ctx) // ровная работа — тишина
	if len(ups) != 1 || len(downs) != 1 {
		t.Fatalf("steady state alerted: downs=%d ups=%d", len(downs), len(ups))
	}

	// 500 и сетевая ошибка: один пропуск — ещё не сбой, второй подряд — сбой.
	for name, tc := range map[string]struct {
		err   error
		fault string
		code  int
	}{
		"500":     {statusErr{500}, PanelFaultServer, 500},
		"403":     {statusErr{403}, PanelFaultForbidden, 403},
		"network": {errors.New("dial tcp: refused"), PanelFaultUnreachable, 0},
	} {
		downs = nil
		listErr = tc.err
		nw.poll(ctx)
		if tc.code != 403 && len(downs) != 0 {
			t.Fatalf("%s: one failed poll must not alert", name)
		}
		nw.poll(ctx)
		if len(downs) != 1 || downs[0].Fault != tc.fault || downs[0].Status != tc.code {
			t.Fatalf("%s: %+v", name, downs)
		}
		listErr = nil
		nw.poll(ctx)
	}
}

func TestNodeWatcherPanelStillDownAfterRestartAlertsAgain(t *testing.T) {
	prev := botActionsEnabled
	botActionsEnabled = func() bool { return false }
	t.Cleanup(func() { botActionsEnabled = prev; SetDefault(nil) })
	SetDefault(newWriter(&fakeInserter{}))

	// Новый наблюдатель — как после рестарта бота: помнит ноль, панель всё ещё лежит.
	var downs int
	nw := NewNodeWatcher(func(context.Context) ([]NodeStatus, error) { return nil, statusErr{502} })
	nw.SetPanelAlerts(func(PanelOutage) { downs++ }, nil)
	nw.poll(context.Background())
	nw.poll(context.Background())
	if downs != 1 {
		t.Fatalf("must alert once after restart, got %d", downs)
	}
}
