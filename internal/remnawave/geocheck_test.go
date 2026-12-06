package remnawave

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestGeocheck_startAndResult(t *testing.T) {
	var gotBody map[string]string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/api/connections/geocheck/node-1":
			b, _ := io.ReadAll(r.Body)
			_ = json.Unmarshal(b, &gotBody)
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte(`{"response":{"jobId":"job-7"}}`))
		case r.Method == http.MethodGet && r.URL.Path == "/api/connections/geocheck/job-7":
			_, _ = w.Write([]byte(`{"response":{"isCompleted":true,"isFailed":false,"result":{"success":true,"nodeUuid":"node-1",
				"image":{"format":"svg","media_type":"image/svg+xml","encoding":"base64","data":"PHN2Zz4="},
				"rawReport":{"schema":1,"connectivity":{"score":93}},"message":null}}}`))
		case r.Method == http.MethodGet && r.URL.Path == "/api/connections/geocheck/job-wait":
			_, _ = w.Write([]byte(`{"response":{"isCompleted":false,"isFailed":false,"result":null}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()
	c := NewClient(srv.URL, "t", "remote")
	ctx := context.Background()

	id, err := c.StartNodeGeocheck(ctx, "node-1", "", "eth1")
	if err != nil || id != "job-7" {
		t.Fatalf("start: id=%q err=%v", id, err)
	}
	if gotBody["interface"] != "eth1" || gotBody["ip"] != "" {
		t.Fatalf("body: %+v", gotBody)
	}

	res, err := c.GetNodeGeocheck(ctx, "job-7")
	if err != nil {
		t.Fatal(err)
	}
	if !res.Completed || !res.Success || res.NodeUUID != "node-1" || res.ImageSVG != "PHN2Zz4=" || len(res.Report) == 0 {
		t.Fatalf("result: %+v", res)
	}

	wait, err := c.GetNodeGeocheck(ctx, "job-wait")
	if err != nil || wait.Completed || wait.Failed || wait.Report != nil {
		t.Fatalf("pending: %+v err=%v", wait, err)
	}
}
