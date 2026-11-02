package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

func TestCategoryStyleValidatesCachesAndSharesBudget(t *testing.T) {
	a := integrationApp(t)
	a.openrouter = "mock"
	var calls atomic.Int32
	styles := []CategoryStyle{{"apple", "#123456"}, {"cake", "#654321"}, {"pizza", "#abcdef"}}
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		respond(w, map[string]any{"choices": []any{map[string]any{"message": map[string]any{"tool_calls": []any{map[string]any{"function": map[string]any{"name": "suggest_category_styles", "arguments": string(jsonBytes(map[string]any{"suggestions": styles}))}}}}}}, "usage": map[string]any{"cost": 0.0001}})
	}))
	defer provider.Close()
	t.Setenv("OPENROUTER_URL", provider.URL)
	server := httptest.NewServer(a.routes())
	defer server.Close()
	client, user, _ := registerClient(t, server.URL, "Styles")
	book := newID()
	call(t, client, "POST", server.URL+"/api/books", map[string]string{"id": book, "name": "Styles"}, 200)
	var in CategoryStyleInput
	json.Unmarshal([]byte(`{"name":"Еда","kind":"expense","icons":[{"id":"apple","label":"Яблоко"},{"id":"cake","label":"Торт"},{"id":"pizza","label":"Пицца"}],"colors":["#123456","#654321","#abcdef"]}`), &in)
	in.ID = newID()
	url := server.URL + "/api/books/" + book + "/category-style"
	for _, key := range []string{"finance:ai-ip:127.0.0.1", "finance:ai-user:" + user, "finance:ai-global"} {
		if err := a.redis.Set(context.Background(), key, 10000, 0).Err(); err != nil {
			t.Fatal(err)
		}
	}
	call(t, client, "POST", url, in, 200)
	call(t, client, "POST", url, in, 200)
	if calls.Load() != 1 {
		t.Fatal("cached request called provider again")
	}
	in.Name = "Другой"
	call(t, client, "POST", url, in, 400)
	in.ID = newID()
	in.Exclude = styles
	call(t, client, "POST", url, in, 502)
	in.ID = newID()
	in.Exclude = nil
	in.Icons[0].ID = "unknown"
	call(t, client, "POST", url, in, 502)
	in.Name = ""
	call(t, client, "POST", url, in, 400)
}
