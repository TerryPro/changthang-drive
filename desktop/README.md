# 羌塘驾驶 · Wails 桌面版

## 直接运行

在 Windows x64 上双击 `羌塘驾驶-V7.1.3-高清写实版-Wails.exe`。本机需要支持 WebGL 2 的显卡与 [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。程序以普通用户权限运行。运行时无需 Go、Node.js 或浏览器窗口，关闭游戏不会影响原来的 51871 服务。外部图文链接需要联网。

- `F1` 查看桌面版说明与组件许可，`F11` 切换全屏，`F3` 显示帧率，`L` 行程设置，`Tab` 旅途，`J` 自动驾驶，`Z` 换座。其他操作见[玩家手册](../使用说明.md)。
- 进度与相册使用 WebView2 的本机存储。个人写实版目录为 `%LOCALAPPDATA%\ChangthangDrive\Wails\Personal`，基础版为同级的 `Standard`。浏览器、旧 C++ 版和安卓存档彼此独立。迁移前在原入口按 `Tab`，点「相册与存档 → 导出存档」，然后在 EXE 中选择「导入存档」并选中 JSON。
- 加歌时将 MP3 放进 EXE 旁边的 `music` 子目录，重启后选右上音符。只读取第一层常规 MP3。完全同名的文件会优先于写实版内置个人歌曲，移开后重启即可恢复。音符菜单的临时添加仍有效。

## 构建

使用项目根目录的 npm 命令。它会先运行原有 Three.js 高清构建和资源校验，再创建临时 Wails 项目，编译后只复制 EXE。直接在 desktop 目录运行裸 `go build` 不会生成场景资源。

1. 准备 Windows x64、Go 1.24 或更新版本、Node.js 22.12 或更新版本，核对根目录的 `assets` 和 `hd`。首次搭建时执行以下命令。

```powershell
npm ci
go install github.com/wailsapp/wails/v2/cmd/wails@v2.12.0
npm run photos:routes
```

2. 构建基础版执行 `npm run build:wails`，验证执行 `npm run test:wails`。需要写实版时预先准备本项目的私人车模目录 `.tools/local-tank`，然后执行下列命令。

```powershell
npm run build:wails:local
npm run test:wails:local
```

3. EXE 默认写入 `desktop/build/bin`。可预先设置 `CHANGTHANG_OUT` 指定输出目录，`CHANGTHANG_WINDOWS` 指定临时工作区，`CHANGTHANG_QA` 指定验证截图目录。脚本会查找 Go 安装的 wails.exe，也可以用 `WAILS_CLI` 指定路径。基础版不会封入个人车模与歌曲。写实版会封入项目 `music` 目录的个人 MP3，仅供自己使用，请勿上传或再分发。

## 运行方式与验收

- [main.go](main.go) 创建 Windows 窗口，使用 Go embed.FS 和 [Wails AssetServer](https://v2.wails.io/docs/reference/options/) 直接响应 WebView2 资源请求。应用不监听 TCP 端口，不启动外置进程提供页面。三维渲染继续由 Three.js 和 WebGL 负责。
- [resources.go](resources.go) 只开放游戏资源、许可和播放器需要的路径。音频支持 Range 分段请求。可选曲库由 Go 的 os.Root 限制在 EXE 旁的 music 目录。退出时通过事件通知前端刷新本地存档，并保留超时退出路径。
- 在 desktop 目录执行 `go test ./...`、`go vet ./...` 和 `go mod verify`。在项目根目录执行对应的 test:wails 命令。集成测试把 EXE 放进独立的中文路径，给它独立的临时用户目录并限制运行时 PATH，测试真实大厅、自动驾驶、音频、七线场景及地图，关闭后重启检查持久化与外部歌曲。自检只在传入 `--self-test` 时执行，无需调试端口。
- 默认测试七条实景路线的精华驾驶模式。临时设置 `ROADS=g318,namco` 可做局部诊断。测试不代表整段帧率验收。项目原有的 `build:exe` / `build:exe:local` 保留，使用的是原生 C++ 构建链。

## 资源与分发

游戏代码和素材说明见 [ASSETS.md](../ASSETS.md) 和 [COMMERCIAL.md](../COMMERCIAL.md)。Wails 与 Go WebView2 等组件的许可可在应用中按 F1 查看。未提供 Windows 代码签名。公开仓库不包含私人车模、个人 MP3、校准图库及写实版二进制。
