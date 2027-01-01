// Native WebView2 host. HTML, media and map data are read straight from PE resources.
#define NOMINMAX
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <shellapi.h>
#include <wrl.h>
#include <iterator>
#include <WebView2.h>
#include <algorithm>
#include <cwchar>
#include <memory>
#include <string>
#include <string_view>

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
struct Asset { int id; const wchar_t* name; const wchar_t* mime; };
#include "catalog.h"

namespace {
constexpr wchar_t origin[]=L"https://changthang.invalid/";
constexpr wchar_t title[]=L"羌塘无人区 · Changthang Drive 5.1";
HWND window{};
ComPtr<ICoreWebView2Environment> environment;
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2> browser;
WINDOWPLACEMENT placement{sizeof(WINDOWPLACEMENT)};
bool fullscreen=false, closing=false;
struct AutoString {
    LPWSTR value=nullptr;
    ~AutoString(){CoTaskMemFree(value);}
    const wchar_t* text()const{return value ? value : L"";}
};

void resize(){
    RECT r{};GetClientRect(window,&r);
    if(controller && r.right>0 && r.bottom>0)controller->put_Bounds(r);
}

void toggle(bool enter){
    if(enter==fullscreen)return;
    fullscreen=enter;
    if(enter){
        GetWindowPlacement(window,&placement);
        MONITORINFO mi{sizeof(mi)};
        GetMonitorInfoW(MonitorFromWindow(window,MONITOR_DEFAULTTONEAREST),&mi);
        const auto &r=mi.rcMonitor;
        SetWindowLongPtrW(window,GWL_STYLE,WS_POPUP|WS_VISIBLE);
        SetWindowPos(window,HWND_TOP,r.left,r.top,r.right-r.left,r.bottom-r.top,SWP_FRAMECHANGED);
    }else{
        SetWindowLongPtrW(window,GWL_STYLE,WS_OVERLAPPEDWINDOW|WS_VISIBLE);
        SetWindowPlacement(window,&placement);
        SetWindowPos(window,nullptr,0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_FRAMECHANGED);
    }
    resize();
}
HRESULT fail(HRESULT hr,const wchar_t* why){
    wchar_t msg[640];
    swprintf_s(msg,L"%s\n\n错误代码 0x%08X",why,static_cast<unsigned>(hr));
    MessageBoxW(window,msg,title,MB_OK|MB_ICONERROR);
    PostMessageW(window,WM_CLOSE,0,0);
    return S_OK;
}

HRESULT serve(ICoreWebView2*,ICoreWebView2WebResourceRequestedEventArgs* e){
    ComPtr<ICoreWebView2WebResourceRequest> req;
    if(FAILED(e->get_Request(&req)))return E_FAIL;
    AutoString url,verb;
    req->get_Uri(&url.value);req->get_Method(&verb.value);
    const std::wstring_view uri(url.text());
    if(!uri.starts_with(origin))return S_OK;
    auto path=uri.substr(std::size(origin)-1);
    path=path.substr(0,path.find_first_of(L"?#"));
    if(path.empty())path=L"index.html";
    ComPtr<ICoreWebView2WebResourceResponse> response;
    auto reply=[&](int status,const wchar_t* reason,const std::wstring& headers,IStream* body=nullptr){
        HRESULT hr=environment->CreateWebResourceResponse(body,status,reason,headers.c_str(),&response);
        return FAILED(hr)?hr:e->put_Response(response.Get());
    };
    const bool head=!wcscmp(verb.text(),L"HEAD");
    if(!head && wcscmp(verb.text(),L"GET"))return reply(405,L"Method Not Allowed",L"Allow: GET, HEAD");
    const auto* entry=std::find_if(std::begin(assets),std::end(assets),[&](const Asset& a){return path==a.name;});
    if(entry==std::end(assets))return reply(404,L"Not Found",L"Content-Length: 0");
    auto res=FindResourceW(nullptr,MAKEINTRESOURCEW(entry->id),RT_RCDATA);
    if(!res)return E_FAIL;
    DWORD length=SizeofResource(nullptr,res);
    auto data=static_cast<const BYTE*>(LockResource(LoadResource(nullptr,res)));
    if(!data||!length)return E_FAIL;
    std::wstring headers=std::wstring(L"Content-Type: ")+entry->mime+
        L"\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: https://changthang.invalid"
        L"\r\nAccept-Ranges: bytes\r\nX-Content-Type-Options: nosniff";
    if(path==L"index.html")headers+=L"\r\nContent-Security-Policy: default-src 'self' blob: data:; script-src 'self' blob: 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'";
    DWORD start=0,end=length-1;
    ComPtr<ICoreWebView2HttpRequestHeaders> requestHeaders;
    AutoString range;
    bool partial=false;
    if(SUCCEEDED(req->get_Headers(&requestHeaders)) &&
       SUCCEEDED(requestHeaders->GetHeader(L"Range",&range.value)) &&
       std::wstring_view(range.text()).starts_with(L"bytes=")){
        const auto* p=range.text()+6;
        wchar_t* stop=nullptr;
        start=wcstoul(p,&stop,10);
        if(stop!=p&&*stop==L'-'){
            if(stop[1])end=std::min(end,wcstoul(stop+1,nullptr,10));
        }else if(*p==L'-'){
            start=length-std::min(length,wcstoul(p+1,nullptr,10));
        }else start=length;
        if(start>end)return reply(416,L"Range Not Satisfiable",L"Content-Range: bytes */"+std::to_wstring(length));
        partial=true;
        headers+=L"\r\nContent-Range: bytes "+std::to_wstring(start)+L"-"+std::to_wstring(end)+L"/"+std::to_wstring(length);
    }
    const DWORD count=end-start+1;
    headers+=L"\r\nContent-Length: "+std::to_wstring(count);
    ComPtr<IStream> body;
    if(!head){
        body.Attach(SHCreateMemStream(data+start,count));
        if(!body)return E_OUTOFMEMORY;
    }
    return reply(partial?206:200,partial?L"Partial Content":L"OK",headers,body.Get());
}

HRESULT ready(HRESULT hr,ICoreWebView2Controller* ctl){
    if(closing)return S_OK;
    if(FAILED(hr)||!ctl)return fail(hr,L"游戏窗口创建失败。请检查 WebView2 运行时和可用磁盘空间。");
    controller=ctl;
    if(FAILED(hr=ctl->get_CoreWebView2(&browser)))return fail(hr,L"游戏引擎初始化失败。");
    ComPtr<ICoreWebView2Settings> settings;
    browser->get_Settings(&settings);
    settings->put_AreDefaultContextMenusEnabled(FALSE);
    settings->put_IsStatusBarEnabled(FALSE);
    settings->put_IsZoomControlEnabled(FALSE);
    ComPtr<ICoreWebView2Controller2> c2;
    if(SUCCEEDED(controller.As(&c2)))c2->put_DefaultBackgroundColor({255,11,25,32});
    EventRegistrationToken token{};
    if(FAILED(hr=browser->AddWebResourceRequestedFilter(L"https://changthang.invalid/*",COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)))
        return fail(hr,L"无法读取内置资源。");
    if(FAILED(hr=browser->add_WebResourceRequested(Callback<ICoreWebView2WebResourceRequestedEventHandler>(serve).Get(),&token)))
        return fail(hr,L"无法绑定内置资源。");
    browser->add_NavigationStarting(Callback<ICoreWebView2NavigationStartingEventHandler>(
        [](ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs* e)->HRESULT{
            AutoString location;e->get_Uri(&location.value);
            const std::wstring_view u(location.text());
            if(!u.starts_with(origin)&&!u.starts_with(L"blob:https://changthang.invalid/")&&!u.starts_with(L"data:image/"))e->put_Cancel(TRUE);
            return S_OK;
        }).Get(),&token);
    browser->add_NewWindowRequested(Callback<ICoreWebView2NewWindowRequestedEventHandler>(
        [](ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs* e)->HRESULT{return e->put_Handled(TRUE);}).Get(),&token);
    browser->add_ContainsFullScreenElementChanged(Callback<ICoreWebView2ContainsFullScreenElementChangedEventHandler>(
        [](ICoreWebView2* b,IUnknown*)->HRESULT{BOOL requested=FALSE;b->get_ContainsFullScreenElement(&requested);toggle(requested!=FALSE);return S_OK;}).Get(),&token);
    resize();
    controller->put_IsVisible(TRUE);
    controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
    if(FAILED(hr=browser->Navigate(origin)))return fail(hr,L"无法启动游戏。");
    return S_OK;
}
HRESULT init(HRESULT hr,ICoreWebView2Environment* env){
    if(closing)return S_OK;
    if(FAILED(hr)||!env)return fail(hr,L"请先安装或修复 Microsoft Edge WebView2 运行时，再启动游戏。");
    environment=env;
    hr=env->CreateCoreWebView2Controller(window,Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(ready).Get());
    return FAILED(hr)?fail(hr,L"无法启动 WebView2。"):S_OK;
}
LRESULT CALLBACK events(HWND w,UINT msg,WPARAM a,LPARAM b){
    switch(msg){
    case WM_ACTIVATE:
        if(controller && LOWORD(a)!=WA_INACTIVE)controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        break;
    case WM_DPICHANGED:{
        auto r=reinterpret_cast<RECT*>(b);
        SetWindowPos(w,nullptr,r->left,r->top,r->right-r->left,r->bottom-r->top,SWP_NOZORDER|SWP_NOACTIVATE);
        return 0;
    }
    case WM_SIZE:
        if(controller){controller->put_IsVisible(a!=SIZE_MINIMIZED);resize();}
        return 0;
    case WM_MOVE:
        if(controller)controller->NotifyParentWindowPositionChanged();
        break;
    case WM_GETMINMAXINFO:
        reinterpret_cast<MINMAXINFO*>(b)->ptMinTrackSize={640,410};return 0;
    case WM_PAINT:{
        PAINTSTRUCT ps;auto dc=BeginPaint(w,&ps);RECT r;GetClientRect(w,&r);
        SetBkMode(dc,TRANSPARENT);SetTextColor(dc,RGB(245,211,165));
        DrawTextW(dc,L"CHANGTHANG   /   正在加载高原旅程",-1,&r,DT_SINGLELINE|DT_CENTER|DT_VCENTER);
        EndPaint(w,&ps);return 0;
    }
    case WM_CLOSE:
        if(closing)return 0;
        closing=true;
        if(browser){
            SetTimer(w,1,1200,nullptr);
            if(SUCCEEDED(browser->ExecuteScript(L"window.dispatchEvent(new Event('pagehide'))",
                Callback<ICoreWebView2ExecuteScriptCompletedHandler>([w](HRESULT,LPCWSTR)->HRESULT{
                    PostMessageW(w,WM_APP+1,0,0);return S_OK;}).Get())))return 0;
        }
        [[fallthrough]];
    case WM_APP+1: case WM_TIMER:
        if(msg==WM_TIMER && (a!=1 || !closing))break;
        if(controller)controller->Close();
        browser.Reset();controller.Reset();environment.Reset();DestroyWindow(w);return 0;
    case WM_DESTROY:PostQuitMessage(0);return 0;
    }
    return DefWindowProcW(w,msg,a,b);
}
}

int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,LPWSTR,int show){
    if(FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED)))return 1;
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    WNDCLASSW wc{};
    wc.lpfnWndProc=events;wc.hInstance=instance;wc.lpszClassName=L"ChangthangDrive";
    wc.hIcon=LoadIconW(instance,MAKEINTRESOURCEW(1));wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);
    wc.hbrBackground=CreateSolidBrush(RGB(11,25,32));
    if(!RegisterClassW(&wc))return 1;
    RECT area{};SystemParametersInfoW(SPI_GETWORKAREA,0,&area,0);
    int width=std::min(1536L,(area.right-area.left)*9/10),height=std::min(960L,(area.bottom-area.top)*9/10);
    window=CreateWindowW(wc.lpszClassName,title,WS_OVERLAPPEDWINDOW,area.left+(area.right-area.left-width)/2,
        area.top+(area.bottom-area.top-height)/2,width,height,nullptr,nullptr,instance,nullptr);
    if(!window)return 1;
    ShowWindow(window,show);UpdateWindow(window);
    AutoString appData;
    HRESULT hr=SHGetKnownFolderPath(FOLDERID_LocalAppData,KF_FLAG_CREATE,nullptr,&appData.value);
    if(FAILED(hr))return 1;
    std::wstring folder=std::wstring(appData.text())+L"\\ChangthangDrive\\"+profile;
    if(SHCreateDirectoryExW(nullptr,folder.c_str(),nullptr)!=ERROR_SUCCESS && !PathIsDirectoryW(folder.c_str()))
        return fail(E_ACCESSDENIED,L"无法创建本地存档目录。");
    hr=CreateCoreWebView2EnvironmentWithOptions(nullptr,folder.c_str(),nullptr,
        Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(init).Get());
    if(FAILED(hr))fail(hr,L"请先安装或修复 Microsoft Edge WebView2 运行时，再启动游戏。");
    MSG msg{};
    while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
    CoUninitialize();
    return 0;
}
