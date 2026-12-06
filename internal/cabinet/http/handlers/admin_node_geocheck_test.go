package handlers

import (
	"encoding/json"
	"testing"
	"time"

	"remnawave-tg-shop-bot/internal/remnawave"
)

func TestGeocheckResultDTO(t *testing.T) {
	rep := json.RawMessage(`{"schema":1}`)
	cases := []struct {
		name string
		in   remnawave.GeocheckResult
		want string
	}{
		{"pending", remnawave.GeocheckResult{}, "pending"},
		{"failed job", remnawave.GeocheckResult{Failed: true, Message: "node offline"}, "failed"},
		{"completed, not success", remnawave.GeocheckResult{Completed: true, Message: "timeout"}, "failed"},
		{"completed, empty", remnawave.GeocheckResult{Completed: true, Success: true}, "failed"},
		{"done", remnawave.GeocheckResult{Completed: true, Success: true, ImageSVG: "x", Report: rep}, "done"},
	}
	for _, c := range cases {
		got := geocheckResultDTO(&c.in)
		if got.State != c.want {
			t.Errorf("%s: state %q, want %q", c.name, got.State, c.want)
		}
		if got.State != "done" && (got.ImageSVG != "" || got.Report != nil) {
			t.Errorf("%s: payload leaked into non-done state", c.name)
		}
	}
	if !geocheckIfaceRe.MatchString("eth0") || geocheckIfaceRe.MatchString("eth0; rm -rf /") || geocheckIfaceRe.MatchString("") {
		t.Error("interface validation")
	}
}

func TestDemoGeocheck(t *testing.T) {
	start := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	id := demoGeocheckJobID(start)
	if !geocheckJobIDRe.MatchString(id) {
		t.Fatalf("demo job id %q fails validation", id)
	}
	if out, ok := demoGeocheckResult(id, "n1", start.Add(time.Second)); !ok || out.State != "pending" {
		t.Fatalf("early: %+v ok=%v", out, ok)
	}
	out, ok := demoGeocheckResult(id, "n1", start.Add(demoGeocheckDelay+time.Second))
	if !ok || out.State != "done" || out.ImageSVG == "" || len(out.Report) == 0 {
		t.Fatalf("done: state=%q ok=%v", out.State, ok)
	}
	var rep struct {
		Connectivity struct {
			Targets []struct{ Verdict string } `json:"targets"`
		} `json:"connectivity"`
	}
	if err := json.Unmarshal(out.Report, &rep); err != nil || len(rep.Connectivity.Targets) == 0 {
		t.Fatalf("report: %v %+v", err, rep)
	}
	if _, ok := demoGeocheckResult("real-job", "n1", start); ok {
		t.Fatal("non-demo job treated as demo")
	}
}
