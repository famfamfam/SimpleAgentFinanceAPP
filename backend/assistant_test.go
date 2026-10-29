package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestParallelDraftToolCallsKeepEveryEntryWithDistinctStableIDs(t *testing.T) {
	a := integrationApp(t)
	a.openrouter = "mock"
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		tools := []any{}
		for i, amount := range []string{"250.00", "850.00"} {
			tools = append(tools, map[string]any{"id": fmt.Sprint("call", i), "type": "function", "function": map[string]string{"name": "prepare_transactions", "arguments": fmt.Sprintf(`{"entries":[{"kind":"expense","amount":%q,"accountId":%q,"categoryId":%q,"date":"2026-10-30"}]}`, amount, initialState().Accounts[0].ID, initialState().Categories[0].ID)}})
		}
		respond(w, map[string]any{"choices": []any{map[string]any{"message": map[string]any{"tool_calls": tools}}}, "usage": map[string]any{"cost": 0.0001}})
	}))
	defer provider.Close()
	t.Setenv("OPENROUTER_URL", provider.URL)
	server := httptest.NewServer(a.routes())
	defer server.Close()
	client, _, _ := registerClient(t, server.URL, "Parallel drafts")
	book := newID()
	call(t, client, "POST", server.URL+"/api/books", map[string]string{"id": book, "name": "AI"}, 200)
	in := AssistantInput{ID: newID(), Text: "Кофе 250 и продукты 850", Date: "2026-10-30", AccountID: initialState().Accounts[0].ID}
	response := call(t, client, "POST", server.URL+"/api/books/"+book+"/assistant", in, 200)
	var entries []Entry
	json.Unmarshal(response["entries"], &entries)
	if len(entries) != 2 || entries[0].Amount != "250.00" || entries[1].Amount != "850.00" || entries[0].ID == entries[1].ID {
		t.Fatal("drafts lost or IDs collided", entries)
	}
	if entries[0].ID != derivedID(in.ID, 0) || entries[1].ID != derivedID(in.ID, 1) {
		t.Fatal("draft IDs are not stable")
	}
}

func TestAssistantUsageIncludesEveryProviderStep(t *testing.T) {
	a := integrationApp(t)
	a.openrouter = "mock"
	var calls atomic.Int32
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		index := calls.Add(1)
		message := map[string]any{"content": "За период расходов нет"}
		if index == 1 {
			message = map[string]any{"tool_calls": []any{map[string]any{"id": "summary", "type": "function", "function": map[string]string{"name": "get_summary", "arguments": "{}"}}}}
		}
		respond(w, map[string]any{"choices": []any{map[string]any{"message": message}}, "usage": map[string]any{"cost": float64(index) * 0.0001, "total_tokens": 120, "prompt_tokens": 100, "completion_tokens": 20}})
	}))
	defer provider.Close()
	t.Setenv("OPENROUTER_URL", provider.URL)
	server := httptest.NewServer(a.routes())
	defer server.Close()
	client, _, _ := registerClient(t, server.URL, "AI usage")
	book := newID()
	call(t, client, "POST", server.URL+"/api/books", map[string]string{"id": book, "name": "AI"}, 200)
	response := call(t, client, "POST", server.URL+"/api/books/"+book+"/assistant", AssistantInput{ID: newID(), Text: "Сколько расходов?", Date: "2026-10-30"}, 200)
	var usage struct {
		Total int     `json:"total_tokens"`
		Cost  float64 `json:"cost"`
	}
	json.Unmarshal(response["usage"], &usage)
	if calls.Load() != 2 || usage.Total != 240 || math.Abs(usage.Cost-0.0003) > 1e-9 {
		t.Fatal("provider usage omitted", usage)
	}
}
