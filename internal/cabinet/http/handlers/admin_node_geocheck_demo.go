package handlers

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"html"
	"strconv"
	"strings"
	"time"
)

// Демо GeoCheck для ТЕСТОВОГО стенда (ADMIN_NODES_DEMO=1, см. admin_node_demo.go).
// Ноды тестовой панели не в сети, и настоящую проверку там не запустить. В демо запуск не идёт
// в панель: задача «выполняется» несколько секунд, потом отдаётся выдуманный отчёт
// (адреса из документационных диапазонов) и грубая картинка в стиле отчёта ноды.

const demoGeocheckPrefix = "demo-"
const demoGeocheckDelay = 6 * time.Second

func demoGeocheckJobID(now time.Time) string {
	return demoGeocheckPrefix + strconv.FormatInt(now.UnixMilli(), 10)
}

// demoGeocheckResult — ответ на опрос демо-задачи; ok=false, если jobID не демо.
func demoGeocheckResult(jobID, nodeID string, now time.Time) (adminGeocheckResultDTO, bool) {
	ms, err := strconv.ParseInt(strings.TrimPrefix(jobID, demoGeocheckPrefix), 10, 64)
	if !strings.HasPrefix(jobID, demoGeocheckPrefix) || err != nil {
		return adminGeocheckResultDTO{}, false
	}
	if now.Sub(time.UnixMilli(ms)) < demoGeocheckDelay {
		return adminGeocheckResultDTO{State: "pending"}, true
	}
	report := demoGeocheckReport(nodeID)
	raw, _ := json.Marshal(report)
	return adminGeocheckResultDTO{
		State:    "done",
		ImageSVG: base64.StdEncoding.EncodeToString([]byte(demoGeocheckSVG(report))),
		Report:   raw,
	}, true
}

type demoGcHop struct {
	TTL    int      `json:"ttl"`
	Addr   string   `json:"addr,omitempty"`
	Host   string   `json:"host,omitempty"`
	ASN    int      `json:"asn,omitempty"`
	ASName string   `json:"as_name,omitempty"`
	Sent   int      `json:"sent"`
	Recv   int      `json:"recv"`
	Loss   float64  `json:"loss"`
	Best   float64  `json:"best_ms"`
	Avg    float64  `json:"avg_ms"`
	Worst  float64  `json:"worst_ms"`
	Addrs  []string `json:"addrs,omitempty"`
}

type demoGcTransit struct {
	ASN  int    `json:"asn"`
	Name string `json:"name"`
	TTL  int    `json:"ttl"`
}

type demoGcTarget struct {
	ID         string          `json:"id"`
	Name       string          `json:"name"`
	Host       string          `json:"host"`
	Resolved   string          `json:"resolved"`
	Method     string          `json:"method"`
	Anycast    bool            `json:"anycast"`
	DestASN    int             `json:"dest_asn"`
	DestASName string          `json:"dest_as_name"`
	Verdict    string          `json:"verdict"`
	Score      int             `json:"score"`
	RTT        float64         `json:"rtt_ms"`
	Excess     float64         `json:"excess_ms"`
	Jitter     float64         `json:"jitter_ms"`
	Loss       float64         `json:"loss"`
	Hops       []demoGcHop     `json:"hops"`
	Transits   []demoGcTransit `json:"transits,omitempty"`
	Notes      []string        `json:"notes"`
}

func demoGeocheckReport(nodeID string) map[string]any {
	r := demoRand(nodeID, "geocheck")
	const floor = 0.56
	type dest struct {
		asn  int
		name string
	}
	host := dest{64500, "EXAMPLE-HOST - Example Hosting AB"}
	up := dest{64501, "UPSTREAM-NET - Upstream Carrier AB"}
	mk := func(i int, id, name, verdict string, rtt float64, score int, d dest, anycast bool, transit string) demoGcTarget {
		rtt = rtt * (0.9 + r.Float64()*0.2)
		resolved := fmt.Sprintf("198.51.100.%d", 10+i)
		hop := func(ttl int, addr string, dd dest, avg float64, hostName string) demoGcHop {
			if addr == "" {
				return demoGcHop{TTL: ttl, Sent: 5, Loss: 1}
			}
			return demoGcHop{TTL: ttl, Addr: addr, Host: hostName, ASN: dd.asn, ASName: dd.name, Sent: 5, Recv: 5,
				Best: avg * 0.9, Avg: avg, Worst: avg * 1.2, Addrs: []string{addr}}
		}
		t := demoGcTarget{
			ID: id, Name: name, Host: name, Resolved: resolved, Method: "icmp", Anycast: anycast,
			DestASN: d.asn, DestASName: d.name, Verdict: verdict, Score: score,
			RTT: round2(rtt), Excess: round2(rtt - floor), Jitter: 0.07, Loss: 0,
			Hops: []demoGcHop{
				hop(1, "203.0.113.1", host, 0.52, ""),
				hop(2, "203.0.113.130", up, 0.35, "core1.upstream.example"),
				hop(3, "", dest{}, 0, ""),
				hop(4, "203.0.113.200", up, 1.43, "edge2.upstream.example"),
				hop(5, "198.51.100.4", d, 0.69, ""),
				hop(6, resolved, d, round2(rtt), "edge-"+id+".example.net"),
			},
			Notes: []string{"loss shown at intermediate hops is usually router rate limiting; only loss that persists to the destination is real"},
		}
		if transit != "" {
			t.Transits = []demoGcTransit{{ASN: 174, Name: transit, TTL: 4}}
			t.Notes = append([]string{"carried by " + transit + " rather than handed over directly"}, t.Notes...)
		} else if rtt < 2 {
			t.Notes = append([]string{"as fast as this connection reaches anything, so the content sits in your own network or metro"}, t.Notes...)
		} else {
			t.Notes = append([]string{fmt.Sprintf("%.0f ms further than your best target, which puts the handover elsewhere on the continent", rtt-floor)}, t.Notes...)
		}
		return t
	}
	targets := []demoGcTarget{
		mk(0, "google", "google.com", "peered", 25.2, 70, dest{15169, "GOOGLE - Google LLC"}, false, ""),
		mk(1, "youtube", "youtube.com", "peered", 24.9, 70, dest{15169, "GOOGLE - Google LLC"}, false, ""),
		mk(2, "google_dns", "dns.google (8.8.8.8)", "direct", 1.14, 100, dest{15169, "GOOGLE - Google LLC"}, true, ""),
		mk(3, "cloudflare", "cloudflare.com", "direct", 1.14, 100, dest{13335, "CLOUDFLARENET - Cloudflare, Inc."}, true, ""),
		mk(4, "netflix", "netflix.com", "direct", 0.79, 100, dest{40027, "NETFLIX-ASN - Netflix Streaming Services Inc."}, false, ""),
		mk(5, "telegram", "Telegram DC2", "peered", 26.0, 70, dest{62041, "Telegram - Telegram Messenger Inc"}, false, ""),
		mk(6, "telegram_dc5", "Telegram DC5", "detour", 177, 30, dest{62014, "Telegram - Telegram Messenger Inc"}, false, ""),
		mk(7, "fastly", "fastly.com", "transit", 1.02, 88, dest{54113, "FASTLY - Fastly, Inc."}, true, "Cogent"),
		mk(8, "anthropic", "claude.ai", "direct", 1.21, 100, dest{399358, "ANTHROPIC - Anthropic, PBC"}, true, ""),
	}
	breakdown := map[string]int{"direct": 0, "peered": 0, "transit": 0, "detour": 0, "intercepted": 0, "failed": 0}
	for _, t := range targets {
		breakdown[t.Verdict]++
	}
	return map[string]any{
		"schema": 1, "tool": "demo", "timestamp": time.Now().UTC().Format(time.RFC3339), "duration_ms": 10602,
		"identity":  map[string]any{"ipv4": "203.0.113.171", "asn": 64500, "as_name": host.name, "org": "Example Hosting AB", "as_country": "SE"},
		"transport": map[string]any{"resolver": "Cloudflare"},
		"findings":  []any{},
		"reputation": map[string]any{"type": "Business", "risk": 0, "confidence": 100, "proxy": false, "vpn": false,
			"tor": false, "hosting": false, "city": "Stockholm", "country": "Sweden", "country_code": "SE"},
		"connectivity": map[string]any{"icmp_available": true, "score": 89, "latency_floor_ms": floor, "breakdown": breakdown, "targets": targets},
	}
}

func round2(f float64) float64 { return float64(int(f*100+0.5)) / 100 }

// demoGeocheckSVG — грубое подобие картинки, которую рисует нода: тёмный «терминал» с текстом.
func demoGeocheckSVG(report map[string]any) string {
	const w = 946
	var b strings.Builder
	y := 56
	text := func(x int, s, color string, bold bool) {
		weight := 400
		if bold {
			weight = 700
		}
		fmt.Fprintf(&b, `<text x="%d" y="%d" fill="%s" font-weight="%d">%s</text>`, x, y, color, weight, html.EscapeString(s))
	}
	text(28, "geocheck", "#58a6ff", true)
	text(98, "demo report — stand only", "#c9d1d9", false)
	y += 18
	text(28, "where the internet thinks you are, and how directly you reach it", "#8b949e", false)
	y += 34
	for _, kv := range [][2]string{{"IPv4", "203.0.113.171"}, {"Network", "AS64500  Example Hosting AB"}, {"Via", "DoH Cloudflare"}} {
		text(28, kv[0], "#8b949e", false)
		text(118, kv[1], "#e6edf3", true)
		y += 18
	}
	y += 22
	text(28, "Direct connectivity", "#58a6ff", true)
	y += 30
	colors := map[string]string{"direct": "#7ee787", "peered": "#7ee787", "transit": "#e3b341", "detour": "#f0883e"}
	conn, _ := report["connectivity"].(map[string]any)
	targets, _ := conn["targets"].([]demoGcTarget)
	for _, t := range targets {
		text(40, t.Name, "#c9d1d9", false)
		text(250, "● "+t.Verdict, colors[t.Verdict], false)
		text(400, fmt.Sprintf("%.2f ms", t.RTT), "#7ee787", false)
		text(490, "0%", "#8b949e", false)
		text(540, strconv.Itoa(len(t.Hops)), "#c9d1d9", false)
		text(580, fmt.Sprintf("AS%d %s", t.DestASN, t.DestASName), "#8b949e", false)
		y += 18
	}
	h := y + 40
	return fmt.Sprintf(`<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d"><rect width="%d" height="%d" rx="14" fill="#0d1117"/><g font-family="ui-monospace, Menlo, Consolas, monospace" font-size="12.5">%s</g></svg>`,
		w, h, w, h, w, h, b.String())
}
