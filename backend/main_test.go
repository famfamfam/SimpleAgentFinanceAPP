package main

import (
	"context"
	"io"
	"net"
	"net/http"
	"testing"
	"time"
)

func TestShutdownFinishesAnActiveRequestBeforeReturning(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	address := make(chan string, 1)
	entered, finish := make(chan struct{}), make(chan struct{})
	server := &http.Server{Addr: "127.0.0.1:0", BaseContext: func(listener net.Listener) context.Context {
		address <- listener.Addr().String()
		return context.Background()
	}, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(entered)
		<-finish
		io.WriteString(w, "committed")
	})}
	stopped := make(chan error, 1)
	go func() { stopped <- serve(ctx, server) }()
	result := make(chan error, 1)
	go func() {
		client := http.Client{Timeout: 3 * time.Second}
		response, err := client.Get("http://" + <-address)
		if err == nil {
			defer response.Body.Close()
			var data []byte
			data, err = io.ReadAll(response.Body)
			if string(data) != "committed" {
				t.Error("active response lost", string(data))
			}
		}
		result <- err
	}()
	<-entered
	cancel()
	select {
	case err := <-stopped:
		close(finish)
		t.Fatal("server returned while a request was still active", err)
	case <-time.After(30 * time.Millisecond):
	}
	close(finish)
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	if err := <-stopped; err != nil {
		t.Fatal(err)
	}
}
