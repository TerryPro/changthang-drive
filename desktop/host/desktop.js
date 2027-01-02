// Desktop-only controls. Browser, offline HTML and Android remain independent.
(() => {
  const w=window.runtime;
  if(!w)return;
  w.EventsOn('drive:flush',()=>{
    try{window.dispatchEvent(new Event('pagehide'))}
    finally{w.EventsEmit('drive:flushed')}
  });
  document.addEventListener('fullscreenchange',()=>{
    if(document.fullscreenElement)w.WindowFullscreen();
    else w.WindowUnfullscreen();
  });
  // Keep the game WebView on its local origin, including the photo credits.
  document.addEventListener('click',e=>{
    const a=e.target.closest?.('a[href]');
    if(!a||a.origin===location.origin||!['https:','http:'].includes(a.protocol))return;
    e.preventDefault();
    if(e.isTrusted && a.protocol==='https:')w.BrowserOpenURL(a.href);
  },true);
  window.addEventListener('keydown',async e=>{
    if(e.code!=='F1'&&e.code!=='F11')return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.repeat)return;
    if(e.code==='F11'){
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      return;
    }
    const prev=document.querySelector('#desktop-notice');
    if(prev){prev.close();return}
    const panel=document.createElement('dialog');
    panel.id='desktop-notice';
    panel.style='margin:auto;width:min(88vw,820px);max-height:85vh;padding:26px;border:1px solid #698784;border-radius:16px;background:#102832;color:#e6f0ee';
    const close=document.createElement('button');
    close.textContent='羌塘驾驶 · 桌面版说明与许可　　关闭 ×';
    close.style='background:#1d484e;color:white;border:0;padding:10px 18px;border-radius:8px;cursor:pointer';
    panel.append(close);document.body.append(panel);panel.showModal();
    close.onclick=()=>panel.close();panel.onclose=()=>panel.remove();
    const info=document.createElement('pre');
    info.style='white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;text-align:left;line-height:1.7;margin-top:18px;font:14px/1.7 "Microsoft YaHei",sans-serif';
    panel.append(info);
    info.textContent='F11　切换全屏　　F3　帧率　　L　行程　　Tab　旅途　　J　自动驾驶\n\n桌面版独立保存进度。换入口时，在旅途的「相册与存档」中导出或导入 JSON。\n可将个人 MP3 放到程序旁的 music 文件夹，重启游戏后可见。\n\n';
    info.textContent+=await (await fetch('/notice.txt')).text();
  },true);
})();
