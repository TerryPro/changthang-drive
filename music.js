// One media element shared by the HUD, physical screen and both vehicles.
// Manual pause is a preference. Muting and game overlays only suspend playback.
const songs = [
  { file: 'lake-light.mp3', title: '湖岸初光', style: '木吉他 · 竹笛' },
  { file: 'high-pass.mp3', title: '越过唐古拉', style: '电吉他 · 公路摇滚' },
  { file: 'night-rain.mp3', title: '雨落羌塘', style: '电钢琴 · 氛围电子' },
];

export function formatTime(seconds) {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export function createMusic(assets, toast, testMode) {
  const $ = id => document.getElementById(id);
  const audio = $('soundtrack'), panel = $('music-panel'), button = $('btn-music');
  const volume = $('music-volume'), toggle = $('music-toggle');
  const storageKey = 'changthang.music.v1';
  let saved;
  try { if (!testMode) saved = JSON.parse(localStorage.getItem(storageKey)); } catch { /* 离线隐私模式 */ }
  let index = songs.findIndex(song => song.file === saved?.file);
  if (index < 0) index = 0;
  let allowed = false, started = false, enabled = saved?.enabled !== false;
  audio.volume = Number.isFinite(saved?.volume) ? Math.max(0, Math.min(1, saved.volume)) : 0.32;
  volume.value = Math.round(audio.volume * 100);
  const tracks = songs.map((song, i) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.innerHTML = '<span>0' + (i+1) + '</span><b>' + song.title + '</b><small>' + song.style + '</small>';
    row.addEventListener('click', () => select(i));
    $('music-list').append(row);
    return row;
  });

  function save() {
    if (testMode) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ file:songs[index].file, volume:audio.volume, enabled }));
    } catch { /* 禁用存储时仍能播放 */ }
  }
  function update() {
    const playing = started && enabled;
    button.classList.toggle('playing', playing && allowed);
    button.setAttribute('aria-label', '驾驶音乐 · ' + songs[index].title);
    toggle.setAttribute('aria-label', playing ? '暂停音乐' : '播放音乐');
    toggle.classList.toggle('playing', playing);
    tracks.forEach((row, i) => row.setAttribute('aria-current', String(i === index)));
    $('music-level').textContent = volume.value + '%';
    $('music-title').textContent = songs[index].title;
    $('music-state').textContent = !playing ? (started ? '已暂停' : '待播放') : allowed ? '正在播放' : '已静音';
    progress();
  }
  function progress() {
    if (panel.hidden) return;
    const duration = audio.duration || 0;
    $('music-elapsed').textContent = formatTime(audio.currentTime);
    $('music-duration').textContent = formatTime(duration);
    $('music-progress').value = duration ? audio.currentTime / duration : 0;
  }
  function show(open) {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) update();
  }
  function sync() {
    if (started && enabled && allowed) {
      if (audio.paused) audio.play().catch(error => {
        if (error.name === 'AbortError') return;
        started = false;
        enabled = false;
        update();
        toast(error.name === 'NotAllowedError' ? '点击音乐面板的播放键开启配乐' : '音乐未能播放，请切换曲目');
      });
    } else audio.pause();
    update();
  }
  function select(i) {
    index = (i + songs.length) % songs.length;
    audio.src = assets[songs[index].file];
    enabled = started = true;
    sync();
    save();
    toast('♫  ' + songs[index].title + (allowed ? '' : ' · 已静音'));
  }
  function command(name) {
    if (name === 'music') return show(panel.hidden);
    if (name === 'previous') return select(index - 1);
    if (name === 'next') return select(index + 1);
    if (name === 'play') {
      if (!started) return select(index);
      enabled = !enabled;
      sync();
      save();
      toast(enabled ? (allowed ? '♫  ' + songs[index].title : '已静音') : '音乐已暂停');
    }
  }

  volume.addEventListener('input', () => {
    audio.volume = Number(volume.value) / 100;
    update();
    save();
  });
  volume.addEventListener('change', () => volume.blur());
  audio.addEventListener('ended', () => select(index + 1));
  audio.addEventListener('timeupdate', progress);
  audio.addEventListener('loadedmetadata', progress);
  document.addEventListener('pointerdown', e => {
    if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) show(false);
  }, true);
  update();
  return {
    command, songs, select,
    close() { show(false); },
    get open() { return !panel.hidden; },
    get song() { return songs[index]; },
    get playing() { return started && enabled; },
    get elapsed() { return audio.currentTime; },
    get duration() { return audio.duration || 0; },
    get started() { return started; },
    drive() { if (!started && enabled && allowed) select(index); },
    allow(value) {
      if (allowed !== value) { allowed = value; sync(); }
    },
  };
}
