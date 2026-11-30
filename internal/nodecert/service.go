package nodecert

import (
	"context"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"remnawave-tg-shop-bot/internal/remnawave"
)

// Пороги оповещений, дней до окончания. 0 — уже истёк.
var thresholds = []int{1, 3, 7, 14}

// thresholdFor — порог, в который попадает остаток дней. ok=false — ещё рано писать.
func thresholdFor(days int) (int, bool) {
	if days < 0 {
		return 0, true
	}
	for _, th := range thresholds {
		if days <= th {
			return th, true
		}
	}
	return 0, false
}

// shouldNotify — пора ли писать про этот порог: о нём (или о более близком) ещё не писали.
func shouldNotify(days int, notified *int) (int, bool) {
	th, ok := thresholdFor(days)
	if !ok {
		return 0, false
	}
	if notified != nil && *notified <= th {
		return 0, false
	}
	return th, true
}

// AlertFunc пишет админу. days — остаток (-1 — истёк). sent=false без ошибки — оповещения
// выключены: порог не отмечается, и после включения сообщение всё же придёт.
type AlertFunc func(ctx context.Context, d Domain, nodeName string, days int) (sent bool, err error)

// Panel — то, что нужно от клиента панели. В тестах подменяется.
type Panel interface {
	GetNodeDetail(ctx context.Context, nodeUUID string) (*remnawave.NodeDetail, error)
	ListConfigProfiles(ctx context.Context) ([]remnawave.ConfigProfile, error)
	ListHosts(ctx context.Context) ([]remnawave.Host, error)
	ListNodesOverview(ctx context.Context) ([]remnawave.NodeOverview, error)
}

type Service struct {
	store *Store
	panel Panel
	alert AlertFunc
	now   func() time.Time
	probe func(ctx context.Context, nodeAddress, domain string, port int) Result
}

func NewService(store *Store, panel Panel, alert AlertFunc) *Service {
	return &Service{store: store, panel: panel, alert: alert, now: time.Now, probe: Probe}
}

// NodeDomains ищет домены ноды в панели, сверяет с таблицей и отдаёт список.
// Если панель не ответила, отдаётся то, что уже есть в таблице.
func (s *Service) NodeDomains(ctx context.Context, node uuid.UUID) ([]Domain, error) {
	if err := s.discover(ctx, node); err != nil {
		slog.Warn("node certs: discover", "node", node, "error", err)
	}
	return s.store.ListNode(ctx, node)
}

func (s *Service) discover(ctx context.Context, node uuid.UUID) error {
	d, err := s.panel.GetNodeDetail(ctx, node.String())
	if err != nil {
		return err
	}
	var inbounds []Inbound
	if d.ConfigProfile.UUID != "" && len(d.ConfigProfile.Inbounds) > 0 {
		profiles, err := s.panel.ListConfigProfiles(ctx)
		if err != nil {
			return err
		}
		active := map[string]remnawave.NodeInbound{}
		for _, in := range d.ConfigProfile.Inbounds {
			active[in.UUID] = in
		}
		for _, p := range profiles {
			if p.UUID != d.ConfigProfile.UUID {
				continue
			}
			for _, in := range p.Inbounds {
				if a, ok := active[in.UUID]; ok {
					port := a.Port
					if port == 0 {
						port = in.Port
					}
					inbounds = append(inbounds, Inbound{UUID: in.UUID, Tag: in.Tag, Port: port, Raw: in.Raw})
				}
			}
		}
	}
	var hosts []remnawave.Host
	if len(inbounds) > 0 {
		if hosts, err = s.panel.ListHosts(ctx); err != nil {
			return err
		}
	}
	return s.store.SyncDiscovered(ctx, node, Discover(node.String(), d.Address, inbounds, hosts))
}

// CheckNode проверяет домены ноды, за которыми следят. only — проверить только этот домен.
func (s *Service) CheckNode(ctx context.Context, node uuid.UUID, only *Domain) error {
	d, err := s.panel.GetNodeDetail(ctx, node.String())
	address := ""
	if err == nil {
		address = d.Address
	} else {
		slog.Warn("node certs: node address", "node", node, "error", err)
	}
	var list []Domain
	if only != nil {
		list = []Domain{*only}
	} else {
		all, err := s.store.ListNode(ctx, node)
		if err != nil {
			return err
		}
		for _, x := range all {
			if x.Watch && !x.Hidden {
				list = append(list, x)
			}
		}
	}
	s.checkMany(ctx, list, map[uuid.UUID]string{node: address})
	return nil
}

// CheckAll — фоновая проверка всех отслеживаемых доменов и оповещения админу.
func (s *Service) CheckAll(ctx context.Context) error {
	list, err := s.store.ListWatched(ctx)
	if err != nil || len(list) == 0 {
		return err
	}
	nodes, err := s.panel.ListNodesOverview(ctx)
	if err != nil {
		return err
	}
	addr := map[uuid.UUID]string{}
	names := map[uuid.UUID]string{}
	for _, n := range nodes {
		if id, err := uuid.Parse(n.UUID); err == nil {
			addr[id], names[id] = n.Address, n.Name
		}
	}
	// Ноду удалили из панели — её домены не проверяем и не шумим о них.
	kept := list[:0]
	for _, d := range list {
		if _, ok := names[d.NodeUUID]; ok {
			kept = append(kept, d)
		}
	}
	checked := s.checkMany(ctx, kept, addr)
	if s.alert == nil {
		return nil
	}
	for _, d := range checked {
		if d.LastError != "" || d.NotAfter == nil {
			continue
		}
		days := DaysLeft(*d.NotAfter, s.now())
		th, ok := shouldNotify(days, d.NotifiedThreshold)
		if !ok {
			continue
		}
		sent, err := s.alert(ctx, d, names[d.NodeUUID], days)
		if err != nil {
			slog.Error("node certs: alert", "node", d.NodeUUID, "domain", d.Domain, "error", err)
			continue
		}
		if !sent {
			continue
		}
		if err := s.store.MarkNotified(ctx, d.NodeUUID, d.Domain, d.Port, th); err != nil {
			slog.Error("node certs: mark notified", "error", err)
		}
	}
	return nil
}

// checkMany проверяет домены по 4 за раз и возвращает их уже с новым результатом.
func (s *Service) checkMany(ctx context.Context, list []Domain, addr map[uuid.UUID]string) []Domain {
	out := make([]Domain, len(list))
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	for i, d := range list {
		wg.Add(1)
		go func(i int, d Domain) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			r := s.probe(ctx, addr[d.NodeUUID], d.Domain, d.Port)
			at := s.now()
			if err := s.store.SaveResult(ctx, d.NodeUUID, d.Domain, d.Port, r, at); err != nil {
				slog.Error("node certs: save", "domain", d.Domain, "error", err)
			}
			out[i] = applyResult(d, r, at)
		}(i, d)
	}
	wg.Wait()
	return out
}

// applyResult — то же, что делает SaveResult, но в памяти.
func applyResult(d Domain, r Result, at time.Time) Domain {
	if r.Issuer != "" {
		d.Issuer = r.Issuer
	}
	if r.NotAfter != nil {
		if d.NotAfter == nil || !d.NotAfter.Equal(*r.NotAfter) {
			d.NotifiedThreshold = nil
		}
		d.NotAfter = r.NotAfter
	}
	d.LastError, d.Via, d.CheckedAt = r.Err, r.Via, &at
	return d
}

// IsManualDomain — нормализует ручной ввод; ok=false — не домен.
func IsManualDomain(s string) (string, bool) {
	return NormalizeDomain(strings.TrimSpace(s))
}
