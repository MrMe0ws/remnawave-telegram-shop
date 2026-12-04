package adminevents

import (
	"context"
	"errors"
	"log/slog"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

// NodeStatus — нода панели глазами «Мониторинга».
type NodeStatus struct {
	UUID    string
	Name    string
	Country string
	Online  bool
}

// DownNode — нода, которая сейчас не в сети.
type DownNode struct {
	Name  string    `json:"name"`
	Since time.Time `json:"since"`
}

// NodeSnapshot — состояние нод на последний опрос панели.
type NodeSnapshot struct {
	Ready      bool
	Online     int
	Total      int
	Down       []DownNode
	PanelDown  bool
	PanelSince time.Time
}

// nodeDownStreak — столько опросов подряд нода должна быть не в сети, чтобы
// считаться упавшей. Один пропущенный пинг панели — ещё не сбой.
const nodeDownStreak = 2

const nodePollInterval = time.Minute

type nodeState struct {
	name, country string
	online        bool // подтверждённое состояние
	offlineStreak int
	since         time.Time
}

// NodeWatcher раз в минуту опрашивает панель и пишет «нода упала / поднялась».
// Отключённые в панели ноды сюда не попадают — список готовит вызывающий.
type NodeWatcher struct {
	list func(ctx context.Context) ([]NodeStatus, error)
	now  func() time.Time

	mu         sync.Mutex
	nodes      map[string]*nodeState
	ready      bool
	panelFails int
	panelDown  bool
	panelSince time.Time

	panelFault  string
	panelStatus int
	onPanelDown func(PanelOutage)
	onPanelUp   func(PanelOutage, time.Duration)
}

// NewNodeWatcher создаёт наблюдателя. list возвращает включённые ноды панели.
func NewNodeWatcher(list func(ctx context.Context) ([]NodeStatus, error)) *NodeWatcher {
	return &NodeWatcher{list: list, now: time.Now, nodes: map[string]*nodeState{}}
}

// Run опрашивает панель, пока жив ctx.
func (w *NodeWatcher) Run(ctx context.Context) {
	w.poll(ctx)
	t := time.NewTicker(nodePollInterval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			w.poll(ctx)
		}
	}
}

// Причины, по которым панель не отвечает. Бот не вызывает панель сам, а только
// читает ответ, поэтому деление грубое: ключ не принят, панель сломалась, до неё не достучаться.
const (
	PanelFaultUnauthorized = "unauthorized" // 401: токен просрочен или отозван
	PanelFaultForbidden    = "forbidden"    // 403: токен есть, но прав у него нет
	PanelFaultServer       = "server"       // 5xx: панель ответила ошибкой
	PanelFaultUnreachable  = "unreachable"  // таймаут, отказ соединения, DNS, TLS
	PanelFaultOther        = "other"        // любой другой код 4xx
)

// PanelOutage — что известно о недоступной панели.
type PanelOutage struct {
	Since  time.Time
	Fault  string
	Status int // HTTP-код, 0 — ответа не было
}

// panelFault разбирает ошибку запроса. Код ответа берётся у любой ошибки,
// у которой есть метод HTTPStatus (так adminevents не зависит от пакета remnawave).
func panelFault(err error) (fault string, status int) {
	var h interface{ HTTPStatus() int }
	if errors.As(err, &h) {
		status = h.HTTPStatus()
	}
	switch {
	case status == 401:
		return PanelFaultUnauthorized, status
	case status == 403:
		return PanelFaultForbidden, status
	case status >= 500:
		return PanelFaultServer, status
	case status >= 400:
		return PanelFaultOther, status
	}
	return PanelFaultUnreachable, 0
}

// SetPanelAlerts подключает отправку админу: down вызывается один раз, когда панель
// признана недоступной, up — один раз, когда ответила снова (с длительностью сбоя).
// Колбэки зовутся вне замка и не должны блокировать опрос.
func (w *NodeWatcher) SetPanelAlerts(down func(PanelOutage), up func(PanelOutage, time.Duration)) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.onPanelDown, w.onPanelUp = down, up
}

func (w *NodeWatcher) poll(ctx context.Context) {
	pctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	list, err := w.list(pctx)
	now := w.now()
	if after := w.apply(ctx, list, err, now); after != nil {
		after()
	}
}

// apply обновляет состояние под замком и возвращает действие, которое надо
// выполнить уже без замка (отправка оповещения).
func (w *NodeWatcher) apply(ctx context.Context, list []NodeStatus, err error, now time.Time) func() {
	w.mu.Lock()
	defer w.mu.Unlock()
	if err != nil {
		if ctx.Err() != nil {
			return nil
		}
		w.panelFails++
		if w.panelFails == 1 {
			w.panelSince = now
		}
		fault, status := panelFault(err)
		w.panelFault, w.panelStatus = fault, status
		// Ответ 401/403 — не случайный сбой сети: токен не примут и через минуту,
		// поэтому ждать второго опроса незачем.
		need := nodeDownStreak
		if fault == PanelFaultUnauthorized || fault == PanelFaultForbidden {
			need = 1
		}
		if w.panelDown || w.panelFails < need {
			return nil
		}
		w.panelDown = true
		slog.Warn("admin events: panel unreachable", "fault", fault, "status", status, "error", err)
		out := PanelOutage{Since: w.panelSince, Fault: fault, Status: status}
		Emit(Event{Type: PanelDown, Level: LevelImportant, Source: SourcePanel, Payload: map[string]any{
			"fault": fault, "status": status,
		}})
		if cb := w.onPanelDown; cb != nil {
			return func() { cb(out) }
		}
		return nil
	}
	w.panelFails = 0
	var after func()
	if w.panelDown {
		out := PanelOutage{Since: w.panelSince, Fault: w.panelFault, Status: w.panelStatus}
		lasted := now.Sub(w.panelSince)
		Emit(Event{Type: PanelUp, Level: LevelImportant, Source: SourcePanel, Payload: map[string]any{
			"fault": out.Fault, "status": out.Status, "down_minutes": int(lasted.Minutes()),
		}})
		if cb := w.onPanelUp; cb != nil {
			after = func() { cb(out, lasted) }
		}
	}
	w.panelDown = false
	w.panelFault, w.panelStatus = "", 0

	seen := make(map[string]bool, len(list))
	for _, n := range list {
		if n.UUID == "" {
			continue
		}
		seen[n.UUID] = true
		st, ok := w.nodes[n.UUID]
		if !ok {
			// Первая встреча — запоминаем как есть, без события: при старте бота
			// уже лежащая нода не должна выглядеть как свежий сбой.
			w.nodes[n.UUID] = &nodeState{name: n.Name, country: n.Country, online: n.Online, since: now}
			continue
		}
		st.name, st.country = n.Name, n.Country
		if n.Online {
			st.offlineStreak = 0
			if !st.online {
				down := now.Sub(st.since)
				st.online, st.since = true, now
				Emit(Event{Type: NodeUp, Source: SourcePanel, Payload: map[string]any{
					"name": n.Name, "country": n.Country, "down_minutes": int(down.Minutes()),
				}})
			}
			continue
		}
		st.offlineStreak++
		if st.online && st.offlineStreak >= nodeDownStreak {
			st.online, st.since = false, now
			Emit(Event{Type: NodeDown, Source: SourcePanel, Payload: map[string]any{
				"name": n.Name, "country": n.Country,
			}})
		}
	}
	for id := range w.nodes {
		if !seen[id] {
			delete(w.nodes, id)
		}
	}
	w.ready = true
	return after
}

// Snapshot — состояние на последний опрос.
func (w *NodeWatcher) Snapshot() NodeSnapshot {
	if w == nil {
		return NodeSnapshot{}
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	s := NodeSnapshot{Ready: w.ready, Total: len(w.nodes), PanelDown: w.panelDown, PanelSince: w.panelSince}
	for _, n := range w.nodes {
		if n.online {
			s.Online++
			continue
		}
		s.Down = append(s.Down, DownNode{Name: n.name, Since: n.since})
	}
	sort.Slice(s.Down, func(i, j int) bool { return s.Down[i].Since.Before(s.Down[j].Since) })
	return s
}

var defaultNodes atomic.Pointer[NodeWatcher]

// SetNodeWatcher делает наблюдателя общим: его читают «Требует внимания» и счётчики.
func SetNodeWatcher(w *NodeWatcher) { defaultNodes.Store(w) }

// Nodes — общий наблюдатель или nil.
func Nodes() *NodeWatcher { return defaultNodes.Load() }
