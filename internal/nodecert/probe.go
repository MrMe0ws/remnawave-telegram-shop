package nodecert

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// Коды ошибок проверки: кабинет переводит их сам.
const (
	ErrCodeTimeout  = "timeout"  // не дождались ответа
	ErrCodeRefused  = "refused"  // порт закрыт
	ErrCodeDNS      = "dns"      // домен не резолвится
	ErrCodeTLS      = "tls"      // TLS не поднялся (не тот порт, нет сертификата)
	ErrCodeMismatch = "mismatch" // сертификат выдан на другой домен
)

// ProbeTimeout — на одно подключение.
var ProbeTimeout = 8 * time.Second

// dialTLS — подменяется в тестах.
var dialTLS = func(ctx context.Context, addr, serverName string) (*x509.Certificate, error) {
	d := &tls.Dialer{
		NetDialer: &net.Dialer{Timeout: ProbeTimeout},
		// Проверяем только срок и имя, цепочку не валидируем: просроченный или
		// самоподписанный сертификат тоже должен дать дату, а не ошибку.
		Config: &tls.Config{ServerName: serverName, InsecureSkipVerify: true}, //nolint:gosec
	}
	ctx, cancel := context.WithTimeout(ctx, ProbeTimeout)
	defer cancel()
	conn, err := d.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, err
	}
	defer func() { _ = conn.Close() }()
	certs := conn.(*tls.Conn).ConnectionState().PeerCertificates
	if len(certs) == 0 {
		return nil, errors.New("no peer certificate")
	}
	return certs[0], nil
}

// Probe узнаёт срок сертификата домена на ноде. Сначала — на адрес ноды с SNI домена:
// так видно сертификат именно этой ноды, даже если домен за CDN или смотрит на другой
// сервер. Если нода не ответила или отдала сертификат на другое имя — по самому домену
// (обратный прокси, ручной домен на отдельном сервере).
func Probe(ctx context.Context, nodeAddress, domain string, port int) Result {
	p := strconv.Itoa(port)
	var first Result
	if host := strings.TrimSpace(nodeAddress); host != "" && !strings.EqualFold(host, domain) {
		first = probeOnce(ctx, net.JoinHostPort(host, p), domain, "node")
		if first.Err == "" {
			return first
		}
	}
	second := probeOnce(ctx, net.JoinHostPort(domain, p), domain, "dns")
	if second.Err == "" || first.Via == "" {
		return second
	}
	// Оба пути не сработали: показываем причину с ноды, она важнее.
	return first
}

func probeOnce(ctx context.Context, addr, domain, via string) Result {
	cert, err := dialTLS(ctx, addr, domain)
	if err != nil {
		return Result{Err: classify(err), Via: via}
	}
	na := cert.NotAfter.UTC()
	r := Result{Issuer: issuerName(cert), NotAfter: &na, Via: via}
	if cert.VerifyHostname(domain) != nil {
		r.Err = ErrCodeMismatch
	}
	return r
}

func issuerName(c *x509.Certificate) string {
	if len(c.Issuer.Organization) > 0 && c.Issuer.Organization[0] != "" {
		return c.Issuer.Organization[0]
	}
	return c.Issuer.CommonName
}

func classify(err error) string {
	var dnsErr *net.DNSError
	switch {
	case errors.As(err, &dnsErr):
		return ErrCodeDNS
	case errors.Is(err, syscall.ECONNREFUSED):
		return ErrCodeRefused
	case errors.Is(err, context.DeadlineExceeded) || isTimeout(err):
		return ErrCodeTimeout
	default:
		return ErrCodeTLS
	}
}

func isTimeout(err error) bool {
	var ne net.Error
	return errors.As(err, &ne) && ne.Timeout()
}

// DaysLeft — целых дней до окончания; -1 — уже истёк.
func DaysLeft(notAfter, now time.Time) int {
	if !now.Before(notAfter) {
		return -1
	}
	return int(notAfter.Sub(now).Hours() / 24)
}
