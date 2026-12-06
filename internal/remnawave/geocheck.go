package remnawave

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
)

// GeocheckResult — состояние задачи GeoCheck на ноде (панель 3.3+).
// Пока задача не готова, Completed и Failed оба false.
type GeocheckResult struct {
	Completed bool
	Failed    bool
	NodeUUID  string
	Success   bool
	Message   string
	// ImageSVG — отчёт картинкой: SVG в base64, как его отдала нода. Пусто, если картинки нет.
	ImageSVG string
	// Report — сырой отчёт ноды (без картинки) как есть; nil, если его нет.
	Report json.RawMessage
}

// StartNodeGeocheck — POST /api/connections/geocheck/{nodeUuid}: ставит проверку в очередь ноды и отдаёт jobId.
// ip и iface необязательны: без них нода проверяет свой маршрут по умолчанию.
func (r *Client) StartNodeGeocheck(ctx context.Context, nodeUUID, ip, iface string) (string, error) {
	body := map[string]string{}
	if ip != "" {
		body["ip"] = ip
	}
	if iface != "" {
		body["interface"] = iface
	}
	var job apiResponse[struct {
		JobID string `json:"jobId"`
	}]
	if err := r.doJSON(ctx, http.MethodPost, "/api/connections/geocheck/"+url.PathEscape(nodeUUID), body, &job); err != nil {
		return "", err
	}
	id := strings.TrimSpace(job.Response.JobID)
	if id == "" {
		return "", errors.New("panel returned empty geocheck job id")
	}
	return id, nil
}

// GetNodeGeocheck — GET /api/connections/geocheck/{jobId}: один опрос задачи, без ожидания.
// Ждать готовности — забота вызывающего (кабинет опрашивает сам, чтобы не держать запрос минуту).
func (r *Client) GetNodeGeocheck(ctx context.Context, jobID string) (*GeocheckResult, error) {
	var res apiResponse[struct {
		IsCompleted bool `json:"isCompleted"`
		IsFailed    bool `json:"isFailed"`
		Result      *struct {
			Success  bool   `json:"success"`
			NodeUUID string `json:"nodeUuid"`
			Image    *struct {
				Format string `json:"format"`
				Data   string `json:"data"`
			} `json:"image"`
			RawReport json.RawMessage `json:"rawReport"`
			Message   *string         `json:"message"`
		} `json:"result"`
	}]
	if err := r.doJSON(ctx, http.MethodGet, "/api/connections/geocheck/"+url.PathEscape(jobID), nil, &res); err != nil {
		return nil, err
	}
	out := &GeocheckResult{Completed: res.Response.IsCompleted, Failed: res.Response.IsFailed}
	if rr := res.Response.Result; rr != nil {
		out.NodeUUID = rr.NodeUUID
		out.Success = rr.Success
		if rr.Message != nil {
			out.Message = strings.TrimSpace(*rr.Message)
		}
		if rr.Image != nil && (rr.Image.Format == "" || rr.Image.Format == "svg") {
			out.ImageSVG = rr.Image.Data
		}
		if raw := strings.TrimSpace(string(rr.RawReport)); raw != "" && raw != "null" {
			out.Report = rr.RawReport
		}
	}
	return out, nil
}
