package cispay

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
	DefaultBaseURL = "https://api.cispay.app"
	DefaultTimeout = 30 * time.Second
)

type Client struct {
	baseURL    string
	shopID     string
	apiKey     string
	httpClient *http.Client
}

func NewClient(shopID, apiKey string) *Client {
	return &Client{
		baseURL: DefaultBaseURL,
		shopID:  shopID,
		apiKey:  apiKey,
		httpClient: &http.Client{
			Timeout: DefaultTimeout,
		},
	}
}

// NewClientWithBaseURL — клиент с другим адресом API (сквозные тесты с поддельным cisPay).
func NewClientWithBaseURL(baseURL, shopID, apiKey string) *Client {
	c := NewClient(shopID, apiKey)
	c.baseURL = strings.TrimRight(baseURL, "/")
	return c
}

func (c *Client) IsConfigured() bool {
	return c != nil && c.shopID != "" && c.apiKey != ""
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

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("X-Shop-ID", c.shopID)
	req.Header.Set("X-Api-Key", c.apiKey)

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("send request: %w", err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return fmt.Errorf("read response: %w", err)
	}

	if resp.StatusCode >= 400 {
		return &APIError{
			StatusCode: resp.StatusCode,
			Body:       string(respBody),
		}
	}

	if result != nil && len(respBody) > 0 {
		if err := json.Unmarshal(respBody, result); err != nil {
			return fmt.Errorf("unmarshal response: %w", err)
		}
	}

	return nil
}

// CreatePayment создаёт счёт (POST /payments, ответ 201).
func (c *Client) CreatePayment(ctx context.Context, req *CreatePaymentRequest) (*PaymentResponse, error) {
	var resp PaymentResponse
	if err := c.doRequest(ctx, http.MethodPost, "/payments", req, &resp); err != nil {
		return nil, fmt.Errorf("create payment failed: %w", err)
	}
	return &resp, nil
}

// GetPaymentStatus запрашивает платёж по id cisPay (GET /payments/status?id=).
func (c *Client) GetPaymentStatus(ctx context.Context, id string) (*PaymentStatusResponse, error) {
	var resp PaymentStatusResponse
	q := url.Values{"id": {id}}
	if err := c.doRequest(ctx, http.MethodGet, "/payments/status?"+q.Encode(), nil, &resp); err != nil {
		return nil, fmt.Errorf("get payment status failed: %w", err)
	}
	return &resp, nil
}
