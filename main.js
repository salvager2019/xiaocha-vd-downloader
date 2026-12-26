const { app, BrowserWindow, ipcMain, dialog, shell, clipboard, session } = require('electron');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

let win = null;

// ---------- 内核路径 ----------
function binDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bin')
    : path.join(__dirname, 'resources', 'bin');
}
function ytdlpPath() {
  return path.join(binDir(), process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
}

// ---------- 设置 ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { saveDir: '', quality: '1080', subtitles: false, proxy: '', concurrency: 2, cookieBrowser: '' };
function loadSettings() {
  try { Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8'))); } catch (e) { /* first run */ }
  if (!settings.saveDir) settings.saveDir = path.join(app.getPath('downloads'), '小茶下载');
}
function saveSettings() {
  try { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (e) { /* ignore */ }
}

// ---------- 代理:手动填写优先,否则跟随系统代理 ----------
async function proxyArgs(url) {
  let p = (settings.proxy || '').trim();
  if (p && !/^[a-z0-9]+:\/\//i.test(p)) p = 'http://' + p;
  if (!p) {
    try {
      const r = await session.defaultSession.resolveProxy(url || 'https://www.youtube.com');
      const m = /(PROXY|HTTPS|SOCKS5|SOCKS)\s+([^\s;]+)/i.exec(r || '');
      if (m) {
        const kind = m[1].toUpperCase();
        const scheme = kind === 'SOCKS5' || kind === 'SOCKS' ? 'socks5' : kind === 'HTTPS' ? 'https' : 'http';
        p = scheme + '://' + m[2];
      }
    } catch (e) { /* ignore */ }
  }
  return p ? ['--proxy', p] : [];
}

// ---------- Cookie:借用本机浏览器登录态(yt-dlp --cookies-from-browser) ----------
function cookieArgs() {
  const b = String(settings.cookieBrowser || '').trim().toLowerCase();
  return ['chrome', 'edge', 'firefox'].includes(b) ? ['--cookies-from-browser', b] : [];
}

// ---------- 错误中文化 ----------
function friendlyError(rawText) {
  const raw = String(rawText || '').trim();
  const t = raw.toLowerCase();
  const rules = [
    [/sign in to confirm|not a bot|confirm you.re not a bot/, 'YouTube 机器人验证:当前代理出口 IP 被 YouTube 标记了。解决办法:底部「Cookie」选一个已登录 YouTube 的浏览器(Chrome/Edge/Firefox,选之前先关闭该浏览器)再重试;或者换一个代理出口节点。'],
    [/cookies.*(locked|could not copy|failed to decrypt|dpapi)|could not copy.*cookie|failed to decrypt/, '浏览器 Cookie 读不到:请先完全关闭所选浏览器再重试;Chrome 新版加密可能读不到,可换 Edge 或 Firefox。'],
    [/private video|this video is private/, '这是私密视频:只有被授权的账号能看。底部「Cookie」选已登录且有权限的浏览器再试。'],
    [/members-only|join this channel|available to.*members/, '这是会员专享视频:需要账号开通该频道会员,底部「Cookie」选已登录的浏览器再试。'],
    [/confirm your age|age.restricted|inappropriate for some users/, '这是年龄限制视频:底部「Cookie」选已登录成年账号的浏览器再试。'],
    [/not available in your country|blocked it in your country|geo.?restrict|not made this video available in your country/, '地区限制:这个视频在当前代理出口所在地区看不了,换一个地区的代理出口节点再试。'],
    [/video unavailable|this video has been removed|video has been removed|account.*terminated|no longer available|removed by the uploader/, '视频不存在或已被删除/下架,换个链接试试。'],
    [/http error 429|too many requests/, '请求太频繁被限流了:等几分钟再试,或换一个代理出口节点。'],
    [/http error 403|forbidden/, '被站点拒绝(403):先点「更新内核」,还不行就底部「Cookie」选已登录浏览器,或换代理出口。'],
    [/requested format is not available|no video formats/, '所选画质在这个视频上不可用,降低一档画质再试。'],
    [/unsupported url|unable to extract|no suitable extractor/, '这个链接暂不支持,或站点改版了:先点「更新内核」再试。'],
    [/timed out|timeout|connection.*(refused|reset|failed)|unable to download webpage|ssl|eof occurred|name or service not known|getaddrinfo/, '网络连不上:检查代理软件是否开着(系统代理或 TUN),或在底部手动填代理地址如 http://127.0.0.1:7890。'],
    [/sign in|login required|please log in|authentication/, '这个内容需要登录才能看:底部「Cookie」选已登录该站点的浏览器(先关闭浏览器)再试。']
  ];
  for (const [re, msg] of rules) if (re.test(t)) return { message: msg, raw };
  const lines = raw.split('\n').filter(Boolean);
  return { message: lines.slice(-2).join(' ') || '失败,请重试', raw };
}

// ---------- 窗口 ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1020, height: 760, minWidth: 860, minHeight: 600,
    title: '小茶全网视频下载器',
    autoHideMenuBar: true,
    backgroundColor: '#f4f6f8',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
}
app.whenReady().then(() => { loadSettings(); createWindow(); });
app.on('window-all-closed', () => app.quit());

function send(channel, data) { if (win && !win.isDestroyed()) win.webContents.send(channel, data); }

// ---------- 解析链接 ----------
function runCapture(args, timeoutMs) {
  return new Promise((resolve) => {
    const proc = spawn(ytdlpPath(), args, { windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => { try { proc.kill(); } catch (e) {} resolve({ code: -1, out, err: err + '\n解析超时' }); }, timeoutMs || 120000);
    proc.stdout.on('data', d => { out += d.toString('utf8'); });
    proc.stderr.on('data', d => { err += d.toString('utf8'); });
    proc.on('error', e => { clearTimeout(timer); resolve({ code: -1, out, err: String(e) }); });
    proc.on('close', code => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

ipcMain.handle('parse', async (_e, url) => {
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url)) return { ok: false, error: '链接不对,要以 http:// 或 https:// 开头' };
  if (!fs.existsSync(ytdlpPath())) return { ok: false, error: '找不到 yt-dlp 内核,请先运行 npm run fetch-bin' };
  const args = ['-J', '--flat-playlist', '--no-warnings', '--socket-timeout', '30', ...cookieArgs(), ...(await proxyArgs(url)), url];
  const { code, out, err } = await runCapture(args, 180000);
  if (code !== 0 || !out.trim()) {
    const f = friendlyError(err);
    return { ok: false, error: f.message, raw: f.raw };
  }
  let d;
  try { d = JSON.parse(out); } catch (e) { return { ok: false, error: '解析结果读取失败' }; }
  if (d._type === 'playlist' && Array.isArray(d.entries)) {
    return {
      ok: true, type: 'playlist', title: d.title || '播放列表', url,
      entries: d.entries.filter(e => e && (e.url || e.webpage_url)).map(e => ({
        title: e.title || e.id || '未命名',
        url: e.url || e.webpage_url,
        duration: e.duration || null,
        thumbnail: (e.thumbnails && e.thumbnails.length) ? e.thumbnails[e.thumbnails.length - 1].url : (e.thumbnail || null)
      }))
    };
  }
  const heights = [...new Set((d.formats || [])
    .filter(f => f.vcodec && f.vcodec !== 'none' && f.height)
    .map(f => f.height))].sort((a, b) => b - a);
  const subLangs = Object.keys(d.subtitles || {});
  const autoLangs = Object.keys(d.automatic_captions || {});
  return {
    ok: true, type: 'video', url,
    title: d.title || '未命名', duration: d.duration || null,
    uploader: d.uploader || d.channel || '', extractor: d.extractor_key || '',
    thumbnail: d.thumbnail || null, heights,
    hasSubtitles: subLangs.length > 0 || autoLangs.length > 0,
    subtitleLangs: [...new Set([...subLangs, ...autoLangs])].slice(0, 12)
  };
});

// ---------- 下载队列 ----------
const tasks = new Map();
let nextId = 1;

function qualityArgs(q) {
  if (q === 'audio') return ['-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '0'];
  if (q === 'best') return ['-f', 'bv*+ba/b', '--merge-output-format', 'mkv'];
  const h = parseInt(q, 10) || 1080;
  if (h > 1080) return ['-f', `bv*[height<=${h}]+ba/b[height<=${h}]/b`, '--merge-output-format', 'mkv'];
  return ['-f', `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/bv*[height<=${h}]+ba/b[height<=${h}]/b`, '--merge-output-format', 'mp4'];
}

function sanitizeFolder(name) {
  return String(name || '').replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 60);
}

function publicTask(t) {
  const { proc, ...rest } = t;
  return rest;
}
function emitTask(t) { send('task-update', publicTask(t)); }

async function startTask(t) {
  t.status = 'downloading'; t.percent = t.percent || 0; t.speed = ''; t.eta = ''; t.error = ''; t.errorRaw = '';
  emitTask(t);
  const outDir = t.folder ? path.join(settings.saveDir, sanitizeFolder(t.folder)) : settings.saveDir;
  try { fs.mkdirSync(outDir, { recursive: true }); } catch (e) { /* ignore */ }
  const args = [
    '--no-warnings', '--newline', '--continue', '--socket-timeout', '30',
    '--ffmpeg-location', binDir(),
    ...qualityArgs(t.quality),
    '-P', outDir,
    '-o', '%(title).150B [%(id)s].%(ext)s',
    '--progress-template', 'download:PROGRESS:%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s',
    '--print', 'after_move:FILEPATH:%(filepath)s', '--no-simulate',
    ...(t.subtitles ? ['--write-subs', '--write-auto-subs', '--sub-langs', 'zh-Hans,zh-Hant,zh.*,en.*', '--convert-subs', 'srt'] : []),
    ...cookieArgs(),
    ...(await proxyArgs(t.url)),
    '--no-playlist', t.url
  ];
  const proc = spawn(ytdlpPath(), args, { windowsHide: true });
  t.proc = proc;
  let buf = '', errTail = [];
  const onLine = (line) => {
    line = line.trim();
    if (!line) return;
    if (line.startsWith('PROGRESS:')) {
      const [pct, speed, eta] = line.slice(9).split('|').map(s => (s || '').trim());
      const n = parseFloat(pct);
      if (!isNaN(n)) t.percent = Math.min(100, n);
      t.speed = speed && speed !== 'Unknown' ? speed : '';
      t.eta = eta && eta !== 'Unknown' ? eta : '';
      emitTask(t);
    } else if (line.startsWith('FILEPATH:')) {
      t.filepath = line.slice(9).trim();
    } else if (line.includes('[download] Destination:')) {
      t.dest = line.split('Destination:')[1].trim();
    } else if (line.includes('[Merger]') || line.includes('[ExtractAudio]')) {
      t.status = 'processing'; emitTask(t);
    }
  };
  proc.stdout.on('data', d => {
    buf += d.toString('utf8');
    const lines = buf.split(/\r?\n/); buf = lines.pop();
    lines.forEach(onLine);
  });
  proc.stderr.on('data', d => {
    errTail.push(d.toString('utf8'));
    if (errTail.length > 20) errTail.shift();
  });
  proc.on('error', e => { t.status = 'error'; t.error = String(e); t.proc = null; emitTask(t); pump(); });
  proc.on('close', code => {
    t.proc = null;
    if (t.status === 'paused' || t.status === 'cancelled') { emitTask(t); pump(); return; }
    if (code === 0) { t.status = 'done'; t.percent = 100; t.speed = ''; t.eta = ''; }
    else {
      t.status = 'error';
      const f = friendlyError(errTail.join(''));
      t.error = f.message; t.errorRaw = f.raw;
    }
    emitTask(t); pump();
  });
}

function pump() {
  const running = [...tasks.values()].filter(t => t.status === 'downloading' || t.status === 'processing').length;
  let slots = Math.max(1, settings.concurrency || 2) - running;
  for (const t of tasks.values()) {
    if (slots <= 0) break;
    if (t.status === 'queued') { slots--; startTask(t); }
  }
}

function killTree(proc) {
  if (!proc || proc.killed) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {});
  } else {
    try { proc.kill('SIGTERM'); } catch (e) { /* ignore */ }
  }
}

ipcMain.handle('add-tasks', (_e, list) => {
  const added = [];
  for (const item of list || []) {
    const t = {
      id: nextId++, url: item.url, title: item.title || item.url,
      quality: item.quality || settings.quality, subtitles: !!item.subtitles,
      folder: item.folder || '', status: 'queued', percent: 0, speed: '', eta: '',
      filepath: '', dest: '', error: '', errorRaw: '', proc: null
    };
    tasks.set(t.id, t); added.push(publicTask(t));
  }
  pump();
  return added;
});

ipcMain.handle('task-action', (_e, id, action) => {
  const t = tasks.get(id);
  if (!t) return false;
  if (action === 'pause' && (t.status === 'downloading' || t.status === 'processing')) {
    t.status = 'paused'; killTree(t.proc); emitTask(t);
  } else if (action === 'resume' && (t.status === 'paused' || t.status === 'error')) {
    t.status = 'queued'; t.error = ''; emitTask(t); pump();
  } else if (action === 'cancel') {
    t.status = 'cancelled'; killTree(t.proc);
    if (t.dest) { try { fs.unlinkSync(t.dest + '.part'); } catch (e) { /* ignore */ } }
    emitTask(t);
  } else if (action === 'remove') {
    killTree(t.proc); tasks.delete(id); send('task-remove', id);
  } else if (action === 'open-file' && t.filepath) {
    shell.showItemInFolder(t.filepath);
  } else if (action === 'open-folder') {
    const dir = t.filepath ? path.dirname(t.filepath) : settings.saveDir;
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) { /* ignore */ }
    shell.openPath(dir);
  }
  return true;
});

// ---------- 设置 / 杂项 ----------
ipcMain.handle('get-settings', () => settings);
ipcMain.handle('set-settings', (_e, patch) => { Object.assign(settings, patch || {}); saveSettings(); return settings; });
ipcMain.handle('choose-dir', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], defaultPath: settings.saveDir });
  if (!r.canceled && r.filePaths[0]) { settings.saveDir = r.filePaths[0]; saveSettings(); }
  return settings.saveDir;
});
ipcMain.handle('paste', () => clipboard.readText());
ipcMain.handle('open-save-dir', () => {
  try { fs.mkdirSync(settings.saveDir, { recursive: true }); } catch (e) { /* ignore */ }
  return shell.openPath(settings.saveDir);
});
ipcMain.handle('core-version', async () => {
  if (!fs.existsSync(ytdlpPath())) return '未找到内核';
  const { out } = await runCapture(['--version'], 30000);
  return out.trim() || '未知';
});
ipcMain.handle('update-core', async () => {
  if (!fs.existsSync(ytdlpPath())) return { ok: false, message: '找不到 yt-dlp 内核' };
  const { code, out, err } = await runCapture([...(await proxyArgs('https://github.com')), '-U'], 300000);
  const text = (out + '\n' + err).trim().split('\n').filter(Boolean);
  return { ok: code === 0, message: text.slice(-3).join('\n') || '更新完成' };
});
