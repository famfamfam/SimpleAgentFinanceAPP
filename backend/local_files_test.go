package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAnonymousXLSXConversionIsStateless(t *testing.T) {
	app := integrationApp(t)
	server := httptest.NewServer(app.routes())
	defer server.Close()
	client := testClient()
	state := initialState()
	entry := sampleEntry(state)
	entry.Time = "00:00"
	state.Entries = []Entry{entry}
	request, _ := http.NewRequest("POST", server.URL+"/api/local-files/export", bytes.NewReader(jsonBytes(state)))
	request.Header.Set("Content-Type", "application/json")
	response, err := client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || len(response.Cookies()) != 0 {
		t.Fatalf("anonymous export: %d %s", response.StatusCode, data)
	}
	var form bytes.Buffer
	writer := multipart.NewWriter(&form)
	catalogs := state
	catalogs.Entries = nil
	writer.WriteField("state", string(jsonBytes(catalogs)))
	file, _ := writer.CreateFormFile("file", "sample.xlsx")
	file.Write(data)
	writer.Close()
	request, _ = http.NewRequest("POST", server.URL+"/api/local-files/preview", &form)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	response, err = client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var proposal ImportProposal
	if response.StatusCode != 200 {
		raw, _ := io.ReadAll(response.Body)
		t.Fatalf("preview %d %s", response.StatusCode, raw)
	}
	if err = json.NewDecoder(response.Body).Decode(&proposal); err != nil {
		t.Fatal(err)
	}
	if len(proposal.FileHash) != 64 || len(proposal.Entries) != 1 || proposal.Entries[0].Time != "00:00" || len(proposal.Errors) > 0 {
		t.Fatalf("invalid preview: %+v", proposal)
	}
	state.Entries[0].Amount = "-1.00"
	call(t, client, "POST", server.URL+"/api/local-files/export", state, 400)
	call(t, client, "POST", server.URL+"/api/local-files/export", map[string]any{"bookId": newID()}, 400)
	call(t, client, "GET", server.URL+"/api/books/"+newID()+"/export", nil, 401)
	var rows int
	if err = app.db.QueryRow(context.Background(), "SELECT (SELECT count(*) FROM users)+(SELECT count(*) FROM books)+(SELECT count(*) FROM imports)").Scan(&rows); err != nil || rows != 0 {
		t.Fatal("conversion persisted personal data", rows, err)
	}
}
