package main

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// The packaging script stages only audited content in a fresh build directory.
//
//go:embed all:host
var bundle embed.FS

// Request a synchronous localStorage flush in the game before WebView2 exits.
// Never wait on the window thread. Close even if the renderer has crashed.
func closing() func(context.Context) bool {
	var flushing, ready atomic.Bool
	return func(ctx context.Context) bool {
		if ready.Load() {
			return false
		}
		if flushing.CompareAndSwap(false, true) {
			go func() {
				done := make(chan struct{})
				off := runtime.EventsOnce(ctx, "drive:flushed", func(...interface{}) { close(done) })
				defer off()
				runtime.EventsEmit(ctx, "drive:flush")
				select {
				case <-done:
				case <-time.After(1800 * time.Millisecond):
				}
				ready.Store(true)
				runtime.Quit(ctx)
			}()
		}
		return true
	}
}

func run() error {
	root, err := fs.Sub(bundle, "host")
	if err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	app, err := newGame(root, filepath.Join(filepath.Dir(exe), "music"))
	if err != nil {
		return err
	}
	defer app.Close()
	home, err := os.UserCacheDir()
	if err != nil {
		return err
	}
	edition, title := "Standard", "高清基础版"
	if app.info.Private {
		edition, title = "Personal", "高清写实版"
	}
	profile := filepath.Join(home, "ChangthangDrive", "Wails", edition)
	qa := len(os.Args) == 2 && os.Args[1] == "--self-test"
	if qa {
		profile = filepath.Join(os.TempDir(), "drive-qa-webview")
	}
	if err := os.MkdirAll(profile, 0700); err != nil {
		return err
	}
	msg := windows.DefaultMessages()
	msg.MissingRequirements = "缺少运行组件"
	msg.Webview2NotInstalled = "请安装 Microsoft Edge WebView2 运行时后重新打开游戏。"
	msg.WebView2ProcessCrash = "图形进程已退出，请重新打开羌塘驾驶。"
	optionsApp := &options.App{
		Title: "羌塘驾驶 · V" + app.info.Version + " " + title,
		Width: 1440, Height: 900, MinWidth: 960, MinHeight: 600,
		WindowStartState:                 options.Maximised,
		BackgroundColour:                 options.NewRGB(13, 25, 32),
		AssetServer:                      &assetserver.Options{Handler: app},
		DragAndDrop:                      &options.DragAndDrop{DisableWebViewDrop: true},
		EnableFraudulentWebsiteDetection: true,
		OnBeforeClose:                    closing(),
		Windows: &windows.Options{
			Theme: windows.Dark, WebviewUserDataPath: profile, Messages: msg,
			DisablePinchZoom: true, WindowClassName: "ChangthangDrive" + edition,
		},
	}
	if qa {
		enableSelfTest(optionsApp, app.info)
	}
	return wails.Run(optionsApp)
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
