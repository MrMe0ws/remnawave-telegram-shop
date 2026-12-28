package payments

import (
	"testing"
	"time"

	"remnawave-tg-shop-bot/internal/cabinet/repository"
)

func TestPayLinkState(t *testing.T) {
	now := time.Now()
	id := int64(1)
	for _, c := range []struct {
		name string
		link repository.PaymentLink
		want string
	}{
		{"active", repository.PaymentLink{ExpiresAt: now.Add(time.Hour)}, PayLinkActive},
		{"expired", repository.PaymentLink{ExpiresAt: now}, PayLinkExpired},
		{"revoked", repository.PaymentLink{ExpiresAt: now.Add(time.Hour), RevokedAt: &now}, PayLinkRevoked},
		{"paid after revoke and expiry", repository.PaymentLink{ExpiresAt: now.Add(-time.Hour), RevokedAt: &now, PaidPurchaseID: &id}, PayLinkPaid},
	} {
		if got := payLinkState(&c.link, now); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

func TestMaskName(t *testing.T) {
	for in, want := range map[string]string{"i": "i***", "bob": "b***", "ivan": "iv***", "иванов": "ив***"} {
		if got := maskName(in); got != want {
			t.Errorf("maskName(%q) = %q, want %q", in, got, want)
		}
	}
}
