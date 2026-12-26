const $ = (id) => document.getElementById(id);
let settings = {};
let parsed = null;
let quality = '1080';
const tasks = new Map();

const QUALITIES = [
  { v: 'best', label: '最高画质' },
  { v: '2160', label: '4K' },
  { v: '1440', label: '2K' },
  { v: '1080', label: '1080p' },
  { v: '720', label: '720p' },
  { v: '480', label: '480p' },
  { v: '360', label: '360p' },
  { v: 'audio', label: '仅音频 MP3' }
];

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmtDuration(sec) {
  if (!sec) return '';
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}

// ---------- 初始化 ----------
(async () => {
  settings = await window.api.getSettings();
  quality = settings.quality || '1080';
  $('saveDir').textContent = settings.saveDir;
  $('saveDir').title = settings.saveDir;
  $('proxy').value = settings.proxy || '';
  $('cookieBrowser').value = settings.cookieBrowser || '';
  $('coreVer').textContent = 'yt-dlp ' + await window.api.coreVersion();
})();

$('chooseDirBtn').onclick = async () => {
  const dir = await window.api.chooseDir();
  settings.saveDir = dir;
  $('saveDir').textContent = dir; $('saveDir').title = dir;
};
$('openDirBtn').onclick = () => window.api.openSaveDir();
$('proxy').onchange = async () => {
  settings = await window.api.setSettings({ proxy: $('proxy').value.trim() });
};
$('cookieBrowser').onchange = async () => {
  settings = await window.api.setSettings({ cookieBrowser: $('cookieBrowser').value });
  if ($('cookieBrowser').value) alert('已启用 ' + $('cookieBrowser').value + ' 的登录 Cookie。\n\n注意:解析/下载前请先完全关闭该浏览器,否则 Cookie 文件被占用读不到。Cookie 只在本机读取使用,不会上传;请勿把自己的 Cookie 发给任何人。');
};
$('updateBtn').onclick = async () => {
  const btn = $('updateBtn');
  btn.disabled = true; btn.textContent = '更新中…';
  const r = await window.api.updateCore();
  btn.disabled = false; btn.textContent = '更新内核';
  $('coreVer').textContent = 'yt-dlp ' + await window.api.coreVersion();
  alert(r.message);
};
$('pasteBtn').onclick = async () => {
  const text = await window.api.paste();
  if (text) { $('url').value = text.trim(); parse(); }
};
$('parseBtn').onclick = parse;
$('url').addEventListener('keydown', e => { if (e.key === 'Enter') parse(); });

// ---------- 解析 ----------
async function parse() {
  const url = $('url').value.trim();
  if (!url) return;
  const btn = $('parseBtn');
  btn.disabled = true; btn.textContent = '解析中…';
  $('parseError').innerHTML = '';
  try {
    const r = await window.api.parse(url);
    if (!r.ok) {
      $('parseError').innerHTML = '解析失败:' + esc(r.error) + (r.raw ? `<details class="raw"><summary>原始错误</summary><pre>${esc(r.raw)}</pre></details>` : '');
      $('resultCard').style.display = 'none';
      return;
    }
    parsed = r;
    renderResult();
  } finally {
    btn.disabled = false; btn.textContent = '解析';
  }
}

function qualityChips(availableHeights) {
  return QUALITIES.filter(q => {
    if (q.v === 'best' || q.v === 'audio') return true;
    if (!availableHeights || !availableHeights.length) return true;
    return availableHeights.some(h => h >= parseInt(q.v, 10) * 0.9);
  }).map(q =>
    `<button class="chip ${quality === q.v ? 'on' : ''}" data-q="${q.v}">${q.label}</button>`
  ).join('');
}

function bindChips() {
  document.querySelectorAll('.chip').forEach(chip => {
    chip.onclick = async () => {
      quality = chip.dataset.q;
      settings = await window.api.setSettings({ quality });
      document.querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c.dataset.q === quality));
    };
  });
}

function renderResult() {
  const card = $('resultCard');
  card.style.display = 'block';
  if (parsed.type === 'video') {
    if (!QUALITIES.some(q => q.v === quality)) quality = '1080';
    card.innerHTML = `
      <div class="video">
        ${parsed.thumbnail ? `<img src="${esc(parsed.thumbnail)}" alt="">` : '<img alt="">'}
        <div class="meta">
          <div class="title">${esc(parsed.title)}</div>
          <div class="sub">${esc(parsed.uploader)}${parsed.duration ? ' · 时长 ' + fmtDuration(parsed.duration) : ''}${parsed.heights.length ? ' · 最高 ' + parsed.heights[0] + 'p' : ''}</div>
          <div class="chips">${qualityChips(parsed.heights)}</div>
          <div class="opts">
            ${parsed.hasSubtitles ? `<label class="check"><input type="checkbox" id="subs" ${settings.subtitles ? 'checked' : ''}> 下载字幕(中/英 srt)</label>` : '<span class="hint">无可用字幕</span>'}
            <button class="primary" id="dlBtn">下载</button>
          </div>
          <div class="hint">1080p 及以下存 MP4,2K/4K/最高画质存 MKV(画质不打折)。</div>
        </div>
      </div>`;
    bindChips();
    const subs = $('subs');
    if (subs) subs.onchange = async () => { settings = await window.api.setSettings({ subtitles: subs.checked }); };
    $('dlBtn').onclick = async () => {
      await window.api.addTasks([{
        url: parsed.url, title: parsed.title, quality,
        subtitles: subs ? subs.checked : false
      }]);
    };
  } else {
    card.innerHTML = `
      <div class="pl-head">
        <div><strong>${esc(parsed.title)}</strong> <span class="hint">共 ${parsed.entries.length} 个</span></div>
        <label class="check"><input type="checkbox" id="checkAll" checked> 全选</label>
      </div>
      <div class="pl-list">
        ${parsed.entries.map((e, i) => `
          <label class="pl-item">
            <input type="checkbox" class="pl-check" data-i="${i}" checked>
            <span class="t">${esc(e.title)}</span>
            <span class="d">${fmtDuration(e.duration)}</span>
          </label>`).join('')}
      </div>
      <div class="chips">${qualityChips(null)}</div>
      <div class="opts">
        <label class="check"><input type="checkbox" id="subs" ${settings.subtitles ? 'checked' : ''}> 下载字幕(中/英 srt)</label>
        <button class="primary" id="dlBtn">下载选中</button>
      </div>
      <div class="hint">批量下载会存到保存目录下的播放列表同名文件夹,同时下载 2 个,其余排队。</div>`;
    bindChips();
    $('checkAll').onchange = (e) => {
      document.querySelectorAll('.pl-check').forEach(c => { c.checked = e.target.checked; });
    };
    const subs = $('subs');
    subs.onchange = async () => { settings = await window.api.setSettings({ subtitles: subs.checked }); };
    $('dlBtn').onclick = async () => {
      const picked = [...document.querySelectorAll('.pl-check:checked')]
        .map(c => parsed.entries[parseInt(c.dataset.i, 10)]);
      if (!picked.length) { alert('先勾选要下载的视频'); return; }
      await window.api.addTasks(picked.map(e => ({
        url: e.url, title: e.title, quality,
        subtitles: subs.checked, folder: parsed.title
      })));
    };
  }
}

// ---------- 任务队列 ----------
const STATUS = {
  queued: '排队中', downloading: '下载中', processing: '合并/转换中',
  paused: '已暂停', done: '完成', error: '失败', cancelled: '已取消'
};

function renderTasks() {
  const list = $('taskList');
  if (!tasks.size) {
    list.innerHTML = '<div class="empty">还没有任务,粘贴链接解析后点下载</div>';
    return;
  }
  list.innerHTML = [...tasks.values()].reverse().map(t => `
    <div class="task">
      <div class="t" title="${esc(t.title)}">${esc(t.title)}</div>
      <div class="info">
        <span>${STATUS[t.status] || t.status}</span>
        <span>${t.percent ? t.percent.toFixed(1) + '%' : ''}</span>
        ${t.speed ? `<span>${esc(t.speed)}</span>` : ''}
        ${t.eta ? `<span>剩余 ${esc(t.eta)}</span>` : ''}
        <span>${esc((QUALITIES.find(q => q.v === t.quality) || {}).label || t.quality)}</span>
        ${t.error ? `<span class="err">${esc(t.error)}</span>` : ''}
        ${t.errorRaw ? `<details class="raw"><summary>原始错误</summary><pre>${esc(t.errorRaw)}</pre></details>` : ''}
      </div>
      <div class="bar ${t.status === 'done' ? 'done' : ''} ${t.status === 'error' ? 'error' : ''}">
        <div style="width:${t.percent || 0}%"></div>
      </div>
      <div class="actions">
        ${(t.status === 'downloading' || t.status === 'processing') ? `<button class="small" data-act="pause" data-id="${t.id}">暂停</button>` : ''}
        ${(t.status === 'paused' || t.status === 'error') ? `<button class="small" data-act="resume" data-id="${t.id}">${t.status === 'error' ? '重试' : '继续'}</button>` : ''}
        ${['queued', 'downloading', 'processing', 'paused'].includes(t.status) ? `<button class="small" data-act="cancel" data-id="${t.id}">取消</button>` : ''}
        ${t.status === 'done' && t.filepath ? `<button class="small" data-act="open-file" data-id="${t.id}">打开文件位置</button>` : ''}
        ${t.status === 'done' ? `<button class="small" data-act="open-folder" data-id="${t.id}">打开文件夹</button>` : ''}
        ${['done', 'error', 'cancelled'].includes(t.status) ? `<button class="small" data-act="remove" data-id="${t.id}">移除</button>` : ''}
      </div>
    </div>`).join('');
  list.querySelectorAll('button[data-act]').forEach(b => {
    b.onclick = () => window.api.taskAction(parseInt(b.dataset.id, 10), b.dataset.act);
  });
}

window.api.onTaskUpdate((t) => { tasks.set(t.id, t); renderTasks(); });
window.api.onTaskRemove((id) => { tasks.delete(id); renderTasks(); });
