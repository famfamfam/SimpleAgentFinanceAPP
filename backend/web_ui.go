package main

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"path"
	"strings"
)

var webMode = env("WEB_UI", "legacy")

// Shared modules and both builds stay addressable when another tab still uses the previous UI.
type clientFiles struct{ mode string }

func (f clientFiles) Open(name string) (fs.File, error) {
	if !fs.ValidPath(name) {
		return nil, &fs.PathError{Op: "open", Path: name, Err: fs.ErrInvalid}
	}
	if f.mode == "react" || strings.HasPrefix(name, "assets/") {
		if file, err := assets.Open(path.Join("react-web/dist", name)); err == nil {
			return file, nil
		}
	}
	return assets.Open(path.Join("web", name))
}

func webFiles(mode string) (fs.FS, error) {
	if mode != "legacy" && mode != "react" {
		return nil, fmt.Errorf("WEB_UI must be legacy or react, got %q", mode)
	}
	if mode == "react" {
		if _, err := assets.ReadFile("react-web/dist/index.html"); err != nil {
			return nil, fmt.Errorf("WEB_UI=react requires npm run build before compiling Go: %w", err)
		}
	}
	return clientFiles{mode}, nil
}

func workerScript(mode string) ([]byte, error) {
	if _, err := webFiles(mode); err != nil {
		return nil, err
	}
	content, err := assets.ReadFile("web/sw.js")
	if err != nil {
		return nil, err
	}
	script := strings.Replace(string(content), "finance-dev", "finance-"+assetDigest(mode), 1)
	if mode == "react" {
		paths := []string{"/", "/index.html", "/db.js", "/chat-db.js", "/sync.js", "/model.js", "/icons.js", "/release.js", "/manifest.webmanifest", "/icon.svg", "/icon-180.png", "/icon-192.png", "/icon-512.png"}
		err := fs.WalkDir(assets, "react-web/dist/assets", func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if !entry.IsDir() {
				paths = append(paths, "/"+strings.TrimPrefix(path, "react-web/dist/"))
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
		encoded, _ := json.Marshal(paths)
		start := strings.Index(script, "const ASSETS = ")
		if start < 0 {
			return nil, fmt.Errorf("service worker asset list missing")
		}
		end := strings.Index(script[start:], "];")
		if end < 0 {
			return nil, fmt.Errorf("service worker asset list missing")
		}
		script = script[:start] + "const ASSETS = " + string(encoded) + ";" + script[start+end+2:]
	}
	return []byte(script), nil
}

func staticFiles() http.Handler { return staticFilesFor(webMode) }

func staticFilesFor(mode string) http.Handler {
	client, err := webFiles(mode)
	if err != nil {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, err.Error(), http.StatusServiceUnavailable)
		})
	}
	files := http.FileServer(http.FS(client))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/sw.js" {
			content, err := workerScript(mode)
			if err != nil {
				http.Error(w, "Service worker unavailable", 500)
				return
			}
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			w.Write(content)
			return
		}
		files.ServeHTTP(w, r)
	})
}
