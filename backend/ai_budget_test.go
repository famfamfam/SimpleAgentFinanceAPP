package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func TestAIBudgetReservesAtomicallyAndSettlesKnownCosts(t *testing.T) {
	a := integrationApp(t)
	t.Setenv("AI_DAILY_BUDGET_USD", "0.50")
	ctx := context.Background()
	var group sync.WaitGroup
	keys := make(chan string, 3)
	for range 3 {
		group.Go(func() {
			key, err := a.reserveAICall(ctx)
			if err == nil {
				keys <- key
			}
		})
	}
	group.Wait()
	close(keys)
	if len(keys) != 2 {
		t.Fatal("parallel reservations exceeded budget", len(keys))
	}
	key := <-keys
	a.settleAICall(key, json.RawMessage(`{"cost":0.0001231}`))
	a.settleAICall(key, json.RawMessage(`{}`))
	spent, err := a.redis.Get(ctx, key).Int64()
	if err != nil || spent != aiCallReserveMicros+124 {
		t.Fatal("wrong conservative billing", spent, err)
	}
	if _, err := a.reserveAICall(ctx); err == nil {
		t.Fatal("budget overrun accepted")
	}
}

func TestAISlotsAreBoundedAndReleased(t *testing.T) {
	a := integrationApp(t)
	ctx := context.Background()
	first, err := a.acquireAISlot(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer first()
	second, err := a.acquireAISlot(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer second()
	if release, err := a.acquireAISlot(ctx); err == nil {
		release()
		t.Fatal("unbounded concurrent AI calls")
	}
	first()
	third, err := a.acquireAISlot(ctx)
	if err != nil {
		t.Fatal("slot not released", err)
	}
	third()
}

func TestAIReplaySkipsQuotaAndConcurrentDuplicateNeverCallsProvider(t *testing.T) {
	a := integrationApp(t)
	a.openrouter = "mock"
	entered, finish := make(chan struct{}), make(chan struct{})
	unblock := sync.OnceFunc(func() { close(finish) })
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(entered)
		<-finish
		respond(w, map[string]any{"choices": []any{map[string]any{"message": map[string]any{"content": "Готово"}}}, "usage": map[string]any{"cost": 0.0001}})
	}))
	defer provider.Close()
	defer unblock()
	t.Setenv("OPENROUTER_URL", provider.URL)
	server := httptest.NewServer(a.routes())
	defer server.Close()
	client, user, _ := registerClient(t, server.URL, "AI replay test")
	book := newID()
	call(t, client, "POST", server.URL+"/api/books", map[string]string{"id": book, "name": "AI"}, 200)
	in := AssistantInput{ID: newID(), Text: "Привет", Date: "2026-10-30", AccountID: initialState().Accounts[0].ID}
	endpoint := fmt.Sprintf("%s/api/books/%s/assistant", server.URL, book)
	done := make(chan struct{})
	go func() { defer close(done); call(t, client, "POST", endpoint, in, 200) }()
	select {
	case <-entered:
	case <-time.After(3 * time.Second):
		t.Fatal("provider not reached")
	}
	call(t, client, "POST", endpoint, in, 429)
	unblock()
	<-done
	call(t, client, "POST", endpoint, in, 200)
	count, err := a.redis.Get(context.Background(), "finance:ai-user:"+user).Int()
	if err != nil || count != 1 {
		t.Fatal("replay consumed request quota", count, err)
	}
}
