package cispay

import "fmt"

// maxErrorBody — сколько байт ответа cisPay попадает в текст ошибки (и в лог).
const maxErrorBody = 512

type APIError struct {
	StatusCode int
	Body       string
}

func (e *APIError) Error() string {
	body := e.Body
	if len(body) > maxErrorBody {
		body = body[:maxErrorBody] + "…"
	}
	return fmt.Sprintf("cispay API error: status=%d, body=%s", e.StatusCode, body)
}

func (e *APIError) IsNotFound() bool {
	return e.StatusCode == 404
}

func (e *APIError) IsUnauthorized() bool {
	return e.StatusCode == 401 || e.StatusCode == 403
}

// IsBadRequest — 400: например, повторный order_id.
func (e *APIError) IsBadRequest() bool {
	return e.StatusCode == 400
}

// IsValidation — 422: запрос не прошёл проверку (сумма ниже минимума и т.п.).
func (e *APIError) IsValidation() bool {
	return e.StatusCode == 422
}
