// 下载 yt-dlp.exe 与 ffmpeg.exe 到 resources/bin(二进制不进仓库,构建时拉官方 release)
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFileSync } = require('child_process');

const binDir = path.join(__dirname, '..', 'resources', 'bin');
fs.mkdirSync(binDir, { recursive: true });

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    const req = (u) => https.get(u, { headers: { 'User-Agent': 'xiaocha-downloader-build' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return req(res.headers.location);
      if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode + ' ' + u));
      res.pipe(file);
      file.on('finish', () => file.close(() => resolve()));
    }).on('error', reject);
    req(url);
  });
}

(async () => {
  const ytdlp = path.join(binDir, 'yt-dlp.exe');
  console.log('下载 yt-dlp.exe ...');
  await download('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', ytdlp);
  console.log('yt-dlp.exe', fs.statSync(ytdlp).size, 'bytes');

  const ffmpeg = path.join(binDir, 'ffmpeg.exe');
  if (fs.existsSync(ffmpeg) && fs.statSync(ffmpeg).size > 10 * 1024 * 1024) {
    console.log('ffmpeg.exe 已存在,跳过');
    return;
  }
  const zip = path.join(binDir, 'ffmpeg-essentials.zip');
  console.log('下载 ffmpeg essentials ...');
  await download('https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip', zip);
  console.log('解压 ffmpeg.exe ...');
  if (process.platform === 'win32') {
    execFileSync('powershell', ['-NoProfile', '-Command',
      `Expand-Archive -Force '${zip}' '${binDir}\\ffmpeg-tmp'; ` +
      `Copy-Item (Get-ChildItem -Recurse '${binDir}\\ffmpeg-tmp' -Filter ffmpeg.exe | Select-Object -First 1).FullName '${ffmpeg}'; ` +
      `Remove-Item -Recurse -Force '${binDir}\\ffmpeg-tmp'`], { stdio: 'inherit' });
  } else {
    execFileSync('python3', ['-c',
      "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); " +
      "[open(sys.argv[2],'wb').write(z.read(i.filename)) for i in z.infolist() if i.filename.endswith('/bin/ffmpeg.exe')]",
      zip, ffmpeg], { stdio: 'inherit' });
  }
  fs.unlinkSync(zip);
  console.log('ffmpeg.exe', fs.statSync(ffmpeg).size, 'bytes');
})().catch(e => { console.error(e); process.exit(1); });
