package anore

import "fmt"

// maxErrorBody — сколько байт ответа Anore попадает в текст ошибки (и в лог).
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
	return fmt.Sprintf("anore API error: status=%d, body=%s", e.StatusCode, body)
}

func (e *APIError) IsNotFound() bool {
	return e.StatusCode == 404
}

// IsBadRequest — 400: обязательные поля, shopId, user_identity, лимиты суммы.
func (e *APIError) IsBadRequest() bool {
	return e.StatusCode == 400
}

// IsRateLimited — 429: частота запросов превышена, нужна пауза.
func (e *APIError) IsRateLimited() bool {
	return e.StatusCode == 429
}
