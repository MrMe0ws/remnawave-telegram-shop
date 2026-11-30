package nodecert

import (
	"context"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"errors"
	"net"
	"syscall"
	"testing"
	"time"

	"remnawave-tg-shop-bot/internal/remnawave"
)

func sp(s string) *string { return &s }

func TestDiscover(t *testing.T) {
	tlsRaw := json.RawMessage(`{"streamSettings":{"security":"tls","tlsSettings":{"serverName":"DE1.Example.com.","certificates":[{"certificateFile":"/etc/letsencrypt/live/cdn.example.com/fullchain.pem"}]}}}`)
	realityRaw := json.RawMessage(`{"streamSettings":{"security":"reality","realitySettings":{"serverNames":["www.microsoft.com"]}}}`)
	inbounds := []Inbound{
		{UUID: "i-tls", Tag: "vless-ws", Port: 8443, Raw: tlsRaw},
		{UUID: "i-reality", Tag: "vless-reality", Port: 443, Raw: realityRaw},
	}
	hosts := []remnawave.Host{
		{Remark: "b-sni", Address: "1.2.3.4", ConfigProfileInbound: "i-tls", SNI: sp("front.example.com")},
		{Remark: "a-addr", Address: "edge.example.com", ConfigProfileInbound: "i-tls"},
		{Remark: "reality", Address: "x.example.com", ConfigProfileInbound: "i-reality", SNI: sp("www.microsoft.com")},
		{Remark: "other-node", Address: "other.example.com", ConfigProfileInbound: "i-tls", NodeUUIDs: []string{"n2"}},
		{Remark: "disabled", Address: "off.example.com", ConfigProfileInbound: "i-tls", IsDisabled: true},
		{Remark: "ip-only", Address: "5.6.7.8", ConfigProfileInbound: "i-tls"},
	}
	got := Discover("n1", "node.example.com", inbounds, hosts)
	want := []Candidate{
		{"de1.example.com", 8443, SourceProfile, "vless-ws"},
		{"cdn.example.com", 8443, SourceProfile, "vless-ws"},
		{"edge.example.com", 8443, SourceHost, "a-addr"},
		{"front.example.com", 8443, SourceHost, "b-sni"},
		{"node.example.com", 443, SourceAddress, ""},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d candidates: %+v", len(got), got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("[%d] got %+v, want %+v", i, got[i], want[i])
		}
	}
}

func TestDiscoverIPAddressAndNoTLS(t *testing.T) {
	if got := Discover("n1", "203.0.113.5", nil, nil); len(got) != 0 {
		t.Fatalf("IP address must not be a domain: %+v", got)
	}
}

func TestNormalizeDomain(t *testing.T) {
	cases := map[string]string{
		"Example.COM":             "example.com",
		"a.b.example.ru.":         "a.b.example.ru",
		"1.2.3.4":                 "",
		"localhost":               "",
		"*.example.com":           "",
		"exa mple.com":            "",
		"https://x.com":           "",
		"1.2.3":                   "",
		"xn--80ak6aa92e.xn--p1ai": "xn--80ak6aa92e.xn--p1ai",
	}
	for in, want := range cases {
		if got := normalizeDomain(in); got != want {
			t.Errorf("normalizeDomain(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestShouldNotify(t *testing.T) {
	ip := func(v int) *int { return &v }
	cases := []struct {
		days     int
		notified *int
		th       int
		ok       bool
	}{
		{30, nil, 0, false},
		{14, nil, 14, true},
		{10, ip(14), 0, false},
		{7, ip(14), 7, true},
		{5, nil, 7, true}, // включили наблюдение, когда осталось 5 дней
		{2, ip(7), 3, true},
		{1, ip(3), 1, true},
		{0, ip(1), 0, false}, // 0 дней — ещё в пороге «1»
		{-1, ip(1), 0, true},
		{-1, ip(0), 0, false},
	}
	for _, c := range cases {
		th, ok := shouldNotify(c.days, c.notified)
		if th != c.th || ok != c.ok {
			t.Errorf("shouldNotify(%d, %v) = %d,%v want %d,%v", c.days, c.notified, th, ok, c.th, c.ok)
		}
	}
}

func TestDaysLeft(t *testing.T) {
	now := time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)
	if d := DaysLeft(now.Add(12*24*time.Hour+time.Hour), now); d != 12 {
		t.Errorf("12d: %d", d)
	}
	if d := DaysLeft(now.Add(-time.Minute), now); d != -1 {
		t.Errorf("expired: %d", d)
	}
}

func fakeCert(name string, notAfter time.Time) *x509.Certificate {
	return &x509.Certificate{
		DNSNames: []string{name},
		NotAfter: notAfter,
		Issuer:   pkix.Name{Organization: []string{"Let's Encrypt"}},
	}
}

func TestProbeFallsBackToDNS(t *testing.T) {
	old := dialTLS
	defer func() { dialTLS = old }()
	exp := time.Date(2027, 1, 30, 0, 0, 0, 0, time.UTC)
	var calls []string
	dialTLS = func(_ context.Context, addr, sni string) (*x509.Certificate, error) {
		calls = append(calls, addr)
		if addr == "203.0.113.5:443" {
			return nil, &net.OpError{Op: "dial", Err: syscall.ECONNREFUSED}
		}
		return fakeCert(sni, exp), nil
	}
	r := Probe(context.Background(), "203.0.113.5", "a.example.com", 443)
	if r.Err != "" || r.Via != "dns" || r.NotAfter == nil || !r.NotAfter.Equal(exp) || r.Issuer != "Let's Encrypt" {
		t.Fatalf("unexpected result %+v (calls %v)", r, calls)
	}
}

func TestProbeNodeFirst(t *testing.T) {
	old := dialTLS
	defer func() { dialTLS = old }()
	exp := time.Now().Add(48 * time.Hour)
	dialTLS = func(_ context.Context, addr, sni string) (*x509.Certificate, error) {
		if addr != "203.0.113.5:8443" {
			t.Fatalf("dialed %s, node must be first", addr)
		}
		return fakeCert(sni, exp), nil
	}
	r := Probe(context.Background(), "203.0.113.5", "a.example.com", 8443)
	if r.Err != "" || r.Via != "node" {
		t.Fatalf("unexpected %+v", r)
	}
}

func TestProbeBothFailKeepsNodeReason(t *testing.T) {
	old := dialTLS
	defer func() { dialTLS = old }()
	dialTLS = func(_ context.Context, addr, sni string) (*x509.Certificate, error) {
		if addr == "203.0.113.5:443" {
			return fakeCert("other.example.com", time.Now().Add(time.Hour)), nil
		}
		return nil, &net.DNSError{Err: "no such host", Name: sni}
	}
	r := Probe(context.Background(), "203.0.113.5", "a.example.com", 443)
	if r.Err != ErrCodeMismatch || r.Via != "node" || r.NotAfter == nil {
		t.Fatalf("unexpected %+v", r)
	}
}

func TestClassify(t *testing.T) {
	if c := classify(&net.DNSError{Err: "x"}); c != ErrCodeDNS {
		t.Error(c)
	}
	if c := classify(context.DeadlineExceeded); c != ErrCodeTimeout {
		t.Error(c)
	}
	if c := classify(errors.New("tls: handshake failure")); c != ErrCodeTLS {
		t.Error(c)
	}
}

func TestApplyResultResetsNotifiedOnRenewal(t *testing.T) {
	th := 7
	old := time.Now().Add(5 * 24 * time.Hour)
	d := Domain{NotAfter: &old, NotifiedThreshold: &th}
	renewed := time.Now().Add(90 * 24 * time.Hour)
	got := applyResult(d, Result{NotAfter: &renewed, Via: "node"}, time.Now())
	if got.NotifiedThreshold != nil || !got.NotAfter.Equal(renewed) {
		t.Fatalf("renewal must reset notified: %+v", got)
	}
	same := applyResult(d, Result{NotAfter: &old}, time.Now())
	if same.NotifiedThreshold == nil {
		t.Fatal("same date must keep notified")
	}
}
