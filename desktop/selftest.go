package main

import (
	"context"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed selftest.js
var checks string

// Only run the built-in checks on explicit request. WebView2 needs no open
// debug port. The test launcher provides an empty, temporary profile.
func enableSelfTest(opt *options.App, info buildInfo) {
	cfg, _ := json.Marshal(map[string]interface{}{
		"private": info.Private, "count": len(info.Songs), "resume": os.Getenv("DRIVE_CHECK_RESUME") == "1",
		"routes": os.Getenv("DRIVE_CHECK_ROADS"),
	})
	opt.OnStartup = func(ctx context.Context) {
		runtime.EventsOn(ctx, "drive:check", func(args ...interface{}) {
			if len(args) != 1 {
				return
			}
			line, ok := args[0].(string)
			if !ok {
				return
			}
			if len(line) > 6 && line[:6] == "frame:" {
				if image, err := base64.StdEncoding.DecodeString(line[6:]); err == nil {
					_ = os.WriteFile(filepath.Join(os.TempDir(), "drive-qa-view.jpg"), image, 0600)
				}
				return
			}
			fmt.Println(line)
			if line == "COMPLETE" || len(line) >= 4 && line[:4] == "FAIL" {
				go runtime.Quit(ctx)
			}
		})
	}
	opt.OnDomReady = func(ctx context.Context) {
		runtime.WindowExecJS(ctx, "("+checks+")("+string(cfg)+")")
	}
}
