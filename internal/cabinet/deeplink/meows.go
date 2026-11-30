package deeplink

import (
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	_ "embed"
	"encoding/base64"
	"encoding/pem"
	"errors"
	"fmt"
	"strings"
	"sync"
)

// Приложение Meows (Android, Windows) принимает ссылку подписки в виде
// meows://crypt/<base64url(RSA-OAEP(ссылка))>. Закрытый ключ есть только в
// приложении, поэтому клиент не видит ссылку подписки и не может открыть JSON
// конфигураций серверов. Формат и ключ выдаёт команда приложения.
//
// Параметры: RSA-4096, OAEP, хэш SHA-256, MGF1 тоже SHA-256, метка пустая,
// base64 URL-вариант без «=». Открытый текст — до 446 байт (4096/8 − 2·32 − 2).
const meowsCryptPrefix = "meows://crypt/"

//go:embed meows_pub.pem
var meowsPublicKeyPEM []byte

var (
	meowsKeyOnce sync.Once
	meowsKey     *rsa.PublicKey
	meowsKeyErr  error
)

func meowsPublicKey() (*rsa.PublicKey, error) {
	meowsKeyOnce.Do(func() {
		meowsKey, meowsKeyErr = parseRSAPublicKey(meowsPublicKeyPEM)
	})
	return meowsKey, meowsKeyErr
}

func parseRSAPublicKey(pemBytes []byte) (*rsa.PublicKey, error) {
	block, _ := pem.Decode(pemBytes)
	if block == nil {
		return nil, errors.New("meows: public key is not PEM")
	}
	parsed, err := x509.ParsePKIXPublicKey(block.Bytes)
	if err != nil {
		return nil, fmt.Errorf("meows: parse public key: %w", err)
	}
	key, ok := parsed.(*rsa.PublicKey)
	if !ok {
		return nil, errors.New("meows: public key is not RSA")
	}
	return key, nil
}

// EncryptMeows превращает ссылку подписки в meows://crypt/…. Результат разный
// при каждом вызове (случайный padding) — это нормально. Ссылку не логируем.
func EncryptMeows(subscriptionURL string) (string, error) {
	key, err := meowsPublicKey()
	if err != nil {
		return "", err
	}
	return encryptMeowsWithKey(key, subscriptionURL)
}

func encryptMeowsWithKey(key *rsa.PublicKey, subscriptionURL string) (string, error) {
	subscriptionURL = strings.TrimSpace(subscriptionURL)
	if subscriptionURL == "" {
		return "", errors.New("meows: empty subscription url")
	}
	enc, err := rsa.EncryptOAEP(sha256.New(), rand.Reader, key, []byte(subscriptionURL), nil)
	if err != nil {
		return "", fmt.Errorf("meows: encrypt: %w", err)
	}
	return meowsCryptPrefix + base64.RawURLEncoding.EncodeToString(enc), nil
}
