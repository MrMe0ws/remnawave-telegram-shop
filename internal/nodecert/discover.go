package nodecert

import (
	"encoding/json"
	"net"
	"sort"
	"strconv"
	"strings"

	"remnawave-tg-shop-bot/internal/remnawave"
)

// Inbound — включённый у ноды инбаунд с его Xray-конфигом.
type Inbound struct {
	UUID string
	Tag  string
	Port int
	Raw  json.RawMessage
}

type tlsInboundWire struct {
	StreamSettings struct {
		Security    string `json:"security"`
		TLSSettings struct {
			ServerName   string `json:"serverName"`
			Certificates []struct {
				CertificateFile string `json:"certificateFile"`
			} `json:"certificates"`
		} `json:"tlsSettings"`
	} `json:"streamSettings"`
}

// Discover находит домены ноды по настройкам панели:
//   - TLS-инбаунды профиля: serverName и домен из пути сертификата Let's Encrypt
//     (/etc/letsencrypt/live/<домен>/fullchain.pem) — сертификат лежит на самой ноде, он наш;
//   - хосты на этих TLS-инбаундах: SNI, иначе адрес хоста;
//   - адрес ноды, если это домен, а не IP.
//
// Reality-инбаунды пропускаются целиком: SNI там чужой (www.microsoft.com и т. п.),
// своего сертификата у ноды нет. Порт — порт инбаунда на ноде: проверка ходит на IP ноды.
func Discover(nodeUUID, nodeAddress string, inbounds []Inbound, hosts []remnawave.Host) []Candidate {
	seen := map[string]bool{}
	var out []Candidate
	add := func(domain string, port int, source, name string) {
		domain = normalizeDomain(domain)
		if domain == "" || port <= 0 {
			return
		}
		key := domain + "|" + strconv.Itoa(port)
		if seen[key] {
			return
		}
		seen[key] = true
		out = append(out, Candidate{Domain: domain, Port: port, Source: source, SourceName: name})
	}

	tlsPorts := map[string]int{}
	for _, in := range inbounds {
		var w tlsInboundWire
		if len(in.Raw) == 0 || json.Unmarshal(in.Raw, &w) != nil {
			continue
		}
		if !strings.EqualFold(w.StreamSettings.Security, "tls") {
			continue
		}
		tlsPorts[in.UUID] = in.Port
		add(w.StreamSettings.TLSSettings.ServerName, in.Port, SourceProfile, in.Tag)
		for _, c := range w.StreamSettings.TLSSettings.Certificates {
			add(domainFromCertPath(c.CertificateFile), in.Port, SourceProfile, in.Tag)
		}
	}

	sorted := append([]remnawave.Host(nil), hosts...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Remark < sorted[j].Remark })
	for _, h := range sorted {
		port, ok := tlsPorts[h.ConfigProfileInbound]
		if !ok || h.IsDisabled || strings.EqualFold(h.SecurityLayer, "NONE") {
			continue
		}
		if len(h.NodeUUIDs) > 0 && !containsFold(h.NodeUUIDs, nodeUUID) {
			continue
		}
		if h.SNI != nil && strings.TrimSpace(*h.SNI) != "" {
			add(*h.SNI, port, SourceHost, h.Remark)
			continue
		}
		add(h.Address, port, SourceHost, h.Remark)
	}

	add(nodeAddress, 443, SourceAddress, "")
	return out
}

// normalizeDomain — домен в нижнем регистре без точки на конце; IP, маски и мусор — "".
func normalizeDomain(s string) string {
	s = strings.ToLower(strings.TrimSpace(s))
	s = strings.TrimSuffix(s, ".")
	if s == "" || strings.ContainsAny(s, " /:*,") || !strings.Contains(s, ".") || len(s) > 253 {
		return ""
	}
	if net.ParseIP(s) != nil {
		return ""
	}
	for _, label := range strings.Split(s, ".") {
		if label == "" || len(label) > 63 {
			return ""
		}
		for _, r := range label {
			if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' || r > 127) {
				return ""
			}
		}
	}
	// Последняя часть из одних цифр — это не домен (например «1.2.3»).
	last := s[strings.LastIndex(s, ".")+1:]
	if strings.Trim(last, "0123456789") == "" {
		return ""
	}
	return s
}

// NormalizeDomain — то же для ручного ввода; ok=false — это не домен.
func NormalizeDomain(s string) (string, bool) {
	d := normalizeDomain(s)
	return d, d != ""
}

func domainFromCertPath(p string) string {
	parts := strings.Split(strings.ReplaceAll(p, "\\", "/"), "/")
	for i, part := range parts {
		if part == "live" && i+1 < len(parts) {
			return parts[i+1]
		}
	}
	return ""
}

func containsFold(list []string, v string) bool {
	for _, x := range list {
		if strings.EqualFold(x, v) {
			return true
		}
	}
	return false
}
