package main

import (
	"io/fs"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWebUIRejectsUnknownModeAndMissingBuild(t *testing.T) {
	if _, err := webFiles("typo"); err == nil {
		t.Fatal("invalid UI must not silently select another client")
	}
	if _, err := webFiles("legacy"); err != nil {
		t.Fatal(err)
	}
	_, built := fs.Stat(assets, "react-web/dist/index.html")
	_, err := webFiles("react")
	if (built == nil) != (err == nil) {
		t.Fatalf("React mode must require its build, stat=%v mode=%v", built, err)
	}
}

func TestWebUIModeChangeInvalidatesWorkerWithoutChangingDataModules(t *testing.T) {
	if assetDigest("react") == assetDigest("legacy") {
		t.Fatal("UI setting alone must change worker identity")
	}
	for _, mode := range []string{"legacy", "react"} {
		if _, err := webFiles(mode); err != nil {
			continue
		}
		handler := staticFilesFor(mode)
		for _, path := range []string{"/", "/db.js", "/chat-db.js", "/sw.js"} {
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, httptest.NewRequest("GET", path, nil))
			if response.Code != 200 {
				t.Fatalf("%s %s: %d", mode, path, response.Code)
			}
			if path == "/sw.js" {
				worker := response.Body.String()
				if !strings.Contains(worker, "finance-"+assetDigest(mode)) || !strings.Contains(worker, "ACTIVATE_UPDATE") {
					t.Fatal("worker must preserve identity and safe activation")
				}
				if mode == "react" && (!strings.Contains(worker, "/assets/") || strings.Contains(worker, `"/app.js"`)) {
					t.Fatal("React worker must cache actual build, not legacy entrypoint")
				}
			}
			if path == "/db.js" || path == "/chat-db.js" {
				expected, _ := assets.ReadFile("web" + path)
				if response.Body.String() != string(expected) {
					t.Fatalf("%s changed canonical module %s", mode, path)
				}
			}
		}
	}
}
