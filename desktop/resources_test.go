package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

func fixture() fstest.MapFS {
	return fstest.MapFS{
		"index.html":                  {Data: []byte("<html>drive</html>")},
		"build.json":                  {Data: []byte(`{"version":"7.1.3","private":true,"songs":["高原 #1.mp3"]}`)},
		"audio/0000.mp3":              {Data: []byte("0123456789")},
		"media/rock.ktx2":             {Data: []byte("sample")},
		"media/basis_transcoder.wasm": {Data: []byte("wasm")},
	}
}

func request(t *testing.T, g *gameFiles, method, p, rng string, want int) *httptest.ResponseRecorder {
	t.Helper()
	w := httptest.NewRecorder()
	r := httptest.NewRequest(method, "http://wails.localhost"+p, nil)
	if rng != "" {
		r.Header.Set("Range", rng)
	}
	g.ServeHTTP(w, r)
	if w.Code != want {
		t.Fatalf("%s %s: got %d, expected %d", method, p, w.Code, want)
	}
	return w
}

func TestBundle(t *testing.T) {
	g, err := newGame(fixture(), filepath.Join(t.TempDir(), "missing"))
	if err != nil {
		t.Fatal(err)
	}
	defer g.Close()
	for _, p := range []string{"/", "/?route=g318&drive=1", "/index.html"} {
		if r := request(t, g, "GET", p, "", 200); r.Body.String() != "<html>drive</html>" {
			t.Error(p)
		}
	}
	for _, p := range []string{"/music/", "/audio/0000.mp3", "/build.json", "/../index.html", "/media/%2e%2e/build.json", "/music/..%5cbuild.json", "/media", "/music/none.mp3"} {
		request(t, g, "GET", p, "", 404)
	}
	request(t, g, "POST", "/index.html", "", 405)
	for p, mime := range map[string]string{"/media/rock.ktx2": "image/ktx2", "/media/basis_transcoder.wasm": "application/wasm"} {
		r := request(t, g, "HEAD", p, "", 200)
		if r.Body.Len() != 0 || r.Header().Get("Content-Type") != mime {
			t.Error(p)
		}
	}
	p := "/music/" + url.PathEscape("高原 #1.mp3")
	w := request(t, g, "GET", p, "bytes=3-6", http.StatusPartialContent)
	if w.Body.String() != "3456" || w.Header().Get("Content-Range") != "bytes 3-6/10" {
		t.Fatal("incorrect byte range")
	}
	request(t, g, "GET", p, "bytes=10-", 416)
}
func TestMusic(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"高原 #1.mp3", "新歌&+%.MP3", "notes.txt"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("on disk"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	g, err := newGame(fixture(), dir)
	if err != nil {
		t.Fatal(err)
	}
	defer g.Close()
	list := request(t, g, "GET", "/playlist.js", "", 200).Body.String()
	if strings.Count(list, "高原") != 1 || !strings.Contains(list, "新歌") || strings.Contains(list, "notes.txt") {
		t.Fatal(list)
	}
	for _, name := range []string{"高原 #1.mp3", "新歌&+%.MP3"} {
		w := request(t, g, "GET", "/music/"+url.PathEscape(name), "", 200)
		data, _ := io.ReadAll(w.Result().Body)
		if string(data) != "on disk" {
			t.Error("incorrect file source")
		}
	}
	request(t, g, "GET", "/music/notes.txt", "", 404)
	if err := os.WriteFile(filepath.Join(dir, "later.mp3"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	request(t, g, "GET", "/music/later.mp3", "", 404)
	f := fixture()
	f["build.json"].Data = []byte(`{"private":false,"songs":["test.mp3"]}`)
	if _, err := newGame(f, dir); err == nil {
		t.Fatal("public package accepted private playlist")
	}
}
