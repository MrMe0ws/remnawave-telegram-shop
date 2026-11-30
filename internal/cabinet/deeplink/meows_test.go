package deeplink

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"strings"
	"testing"
)

func TestEncryptMeowsRoundTrip(t *testing.T) {
	priv, err := rsa.GenerateKey(rand.Reader, 4096)
	if err != nil {
		t.Fatal(err)
	}
	url := "https://sub.example.com/sub/abcdef0123456789"
	link, err := encryptMeowsWithKey(&priv.PublicKey, url)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(link, "meows://crypt/") {
		t.Fatalf("prefix: %s", link)
	}
	payload := strings.TrimPrefix(link, "meows://crypt/")
	if strings.ContainsAny(payload, "+/=") {
		t.Fatalf("payload is not base64url without padding: %s", payload)
	}
	raw, err := base64.RawURLEncoding.DecodeString(payload)
	if err != nil {
		t.Fatal(err)
	}
	plain, err := rsa.DecryptOAEP(sha256.New(), nil, priv, raw, nil)
	if err != nil {
		t.Fatal(err)
	}
	if string(plain) != url {
		t.Fatalf("got %q", plain)
	}
	other, _ := encryptMeowsWithKey(&priv.PublicKey, url)
	if other == link {
		t.Fatal("OAEP must be randomized")
	}
}

func TestEncryptMeowsEmbeddedKey(t *testing.T) {
	key, err := meowsPublicKey()
	if err != nil {
		t.Fatalf("embedded key: %v", err)
	}
	if key.N.BitLen() != 4096 {
		t.Fatalf("expected RSA-4096, got %d", key.N.BitLen())
	}
	if _, err := EncryptMeows("https://sub.example.com/x"); err != nil {
		t.Fatal(err)
	}
	if _, err := EncryptMeows("  "); err == nil {
		t.Fatal("empty url must fail")
	}
}
