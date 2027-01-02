package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
	"time"
)

type buildInfo struct {
	Version string
	Private bool
	Songs   []string
}

type gameFiles struct {
	info     buildInfo
	assets   fs.FS
	tracks   map[string]string
	external *os.Root
	playlist []byte
}

func (g *gameFiles) Close() {
	if g.external != nil {
		_ = g.external.Close()
	}
}

func songName(s string) bool {
	return fs.ValidPath(s) && !strings.ContainsAny(s, "/\\:") && strings.EqualFold(path.Ext(s), ".mp3")
}

func newGame(assets fs.FS, folder string) (*gameFiles, error) {
	g := &gameFiles{assets: assets, tracks: map[string]string{}}
	data, err := fs.ReadFile(assets, "build.json")
	if err != nil {
		return nil, fmt.Errorf("missing desktop assets, run npm run build:wails: %w", err)
	}
	if err = json.Unmarshal(data, &g.info); err != nil {
		return nil, err
	}
	if !g.info.Private && len(g.info.Songs) > 0 {
		return nil, errors.New("private playlist in public build")
	}
	if _, err = fs.Stat(assets, "index.html"); err != nil {
		return nil, err
	}
	names := []string{}
	for i, name := range g.info.Songs {
		if !songName(name) {
			return nil, fmt.Errorf("invalid track %d", i)
		}
		asset := fmt.Sprintf("audio/%04d.mp3", i)
		if _, err = fs.Stat(assets, asset); err != nil {
			return nil, err
		}
		g.tracks[name] = asset
		names = append(names, name)
	}
	// Enumerate only plain MP3 files next to the executable. No system-wide
	// library scan. External tracks with identical names override built-ins.
	if info, e := os.Lstat(folder); e == nil && info.IsDir() && info.Mode()&os.ModeSymlink == 0 {
		if root, e := os.OpenRoot(folder); e == nil {
			g.external = root
			entries, _ := fs.ReadDir(root.FS(), ".")
			for _, entry := range entries {
				name := entry.Name()
				if !songName(name) || !entry.Type().IsRegular() {
					continue
				}
				if _, ok := g.tracks[name]; !ok {
					names = append(names, name)
				}
				g.tracks[name] = ""
			}
		}
	}
	raw, err := json.Marshal(names)
	if err != nil {
		g.Close()
		return nil, err
	}
	g.playlist = append([]byte("globalThis.__DRIVE_SONGS__="), raw...)
	return g, nil
}

var types = map[string]string{
	".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
	".txt": "text/plain; charset=utf-8", ".wasm": "application/wasm",
	".ktx2": "image/ktx2", ".glb": "model/gltf-binary", ".jpg": "image/jpeg",
	".webp": "image/webp", ".wav": "audio/wav", ".mp3": "audio/mpeg",
	".meshopt": "application/octet-stream", ".bin": "application/octet-stream",
}

func (g *gameFiles) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Cache-Control", "no-store")
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		h.Set("Allow", "GET, HEAD")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	file := strings.TrimPrefix(r.URL.Path, "/")
	if file == "" {
		file = "index.html"
	}
	if !fs.ValidPath(file) || strings.ContainsAny(file, "\\:") {
		http.NotFound(w, r)
		return
	}
	if file == "playlist.js" {
		h.Set("Content-Type", types[".js"])
		http.ServeContent(w, r, file, time.Time{}, bytes.NewReader(g.playlist))
		return
	}
	src := g.assets
	switch {
	case strings.HasPrefix(file, "music/"):
		name := strings.TrimPrefix(file, "music/")
		embedded, ok := g.tracks[name]
		if !ok {
			http.NotFound(w, r)
			return
		}
		if embedded != "" {
			file = embedded
		} else {
			src = g.external.FS()
			file = name
		}
	case file == "index.html" || file == "desktop.js" || file == "notice.txt":
	case strings.HasPrefix(file, "media/"):
	default:
		http.NotFound(w, r)
		return
	}
	kind := types[strings.ToLower(path.Ext(file))]
	if kind == "" {
		http.NotFound(w, r)
		return
	}
	handle, err := src.Open(file)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer handle.Close()
	stream, ok := handle.(io.ReadSeeker)
	stat, err := handle.Stat()
	if err != nil || !ok || !stat.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	// ServeContent preserves seeking and 206/416 responses for WebView2 audio.
	h.Set("Content-Type", kind)
	http.ServeContent(w, r, file, time.Time{}, stream)
}
