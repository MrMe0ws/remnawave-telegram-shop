package anore

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	DefaultBaseURL = "https://api.anore.cc/v1"
	DefaultTimeout = 30 * time.Second

	// testKeyPrefix — ключи тестового режима: оплата по ним не переводит деньги.
	testKeyPrefix = "an_test_"
)

// Client — клиент API Anore (https://anore.cc/docs).
type Client struct {
	baseURL    string
	apiKey     string
	shopID     int64 // 0 — ключ конкретной кассы, shopId не передаётся
	httpClient *http.Client
}

func NewClient(apiKey string, shopID int64) *Client {
	return &Client{
		baseURL:    DefaultBaseURL,
		apiKey:     apiKey,
		shopID:     shopID,
		httpClient: &http.Client{Timeout: DefaultTimeout},
	}
}

// NewClientWithBaseURL — клиент с другим адресом API (тесты с поддельной Anore).
func NewClientWithBaseURL(baseURL, apiKey string, shopID int64) *Client {
	c := NewClient(apiKey, shopID)
	c.baseURL = strings.TrimRight(baseURL, "/")
	return c
}

func (c *Client) IsConfigured() bool {
	return c != nil && c.apiKey != ""
}

// IsTestKey — ключ тестового режима (an_test_…).
func (c *Client) IsTestKey() bool {
	return c != nil && strings.HasPrefix(c.apiKey, testKeyPrefix)
}

func (c *Client) doRequest(ctx context.Context, method, endpoint string, body any, result any) error {
	var reqBody io.Reader
	if body != nil {
		jsonData, err := json.Marshal(body)
		if err != nil {
			return fmt.Errorf("marshal request body: %w", err)
		}
		reqBody = bytes.NewReader(jsonData)
	}

	req, err := http.NewRequestWithContext(ctx, method, c.baseURL+endpoint, reqBody)
	if err != nil {
		return fmt.Errorf("create request: %w", err)
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+c.apiKey)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("send request: %w", err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return fmt.Errorf("read response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return &APIError{StatusCode: resp.StatusCode, Body: string(respBody)}
	}
	if err := json.Unmarshal(respBody, result); err != nil {
		return fmt.Errorf("unmarshal response: %w", err)
	}
	return nil
}

// CreatePayment создаёт счёт (POST /payments). shopId подставляет сам клиент.
func (c *Client) CreatePayment(ctx context.Context, req CreatePaymentRequest) (*Payment, error) {
	req.ShopID = c.shopID
	var resp Payment
	if err := c.doRequest(ctx, http.MethodPost, "/payments", req, &resp); err != nil {
		return nil, fmt.Errorf("create payment failed: %w", err)
	}
	return &resp, nil
}

// GetPayment запрашивает счёт по id Anore (GET /payments/{id}).
func (c *Client) GetPayment(ctx context.Context, id string) (*Payment, error) {
	var resp Payment
	if err := c.doRequest(ctx, http.MethodGet, "/payments/"+url.PathEscape(id), nil, &resp); err != nil {
		return nil, fmt.Errorf("get payment failed: %w", err)
	}
	return &resp, nil
}
