'use strict';

// Video player pages: one generated HTML page per uploaded video, like the audio player.
// The page is written at once (the player reads size and resolution from the video itself) and
// rewritten with the ffprobe details (codec, bitrate, fps, audio) once the background probe is done.

const fs = require('fs');
const path = require('path');
const safeFs = require('./safeFs');
const appOffer = require('./appOffer');
const publicUrls = require('./publicUrls');

const FONTS_CSS_URL = publicUrls.pageUrl('/fonts/fonts.css');

// Containers a browser can usually play; anything else keeps only the raw link
const PLAYABLE = new Set(['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-m4v', 'video/x-matroska']);

const ICONS = {
    play: `<svg viewBox="0 0 24 24" fill="none"><path d="M7 5.5c0-1.2 1.3-1.9 2.3-1.3l10 6.5c1 .6 1 2 0 2.6l-10 6.5c-1 .6-2.3-.1-2.3-1.3v-13Z" fill="currentColor"/></svg>`,
    pause: `<svg viewBox="0 0 24 24" fill="none"><rect x="6" y="4.5" width="4.5" height="15" rx="1.4" fill="currentColor"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="1.4" fill="currentColor"/></svg>`,
    volume: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9.5v5h3.6l5 4V5.5l-5 4H4Z" fill="currentColor"/><path d="M16.2 8.8a5 5 0 0 1 0 6.4M19 6.3a9 9 0 0 1 0 11.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>`,
    mute: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9.5v5h3.6l5 4V5.5l-5 4H4Z" fill="currentColor"/><path d="M15.5 10 19.5 14M19.5 10 15.5 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    loop: `<svg viewBox="0 0 24 24" fill="none"><path d="M4.5 11.5V10a3.5 3.5 0 0 1 3.5-3.5h11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path d="M16 3.6 19 6.5l-3 2.9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M19.5 12.5V14a3.5 3.5 0 0 1-3.5 3.5H5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path d="M8 20.4 5 17.5l3-2.9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
    pip: `<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" stroke-width="1.8"/><rect x="12" y="11.5" width="7" height="5.5" rx="1.2" fill="currentColor"/></svg>`,
    fs: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9V5.5C4 4.7 4.7 4 5.5 4H9M15 4h3.5c.8 0 1.5.7 1.5 1.5V9M20 15v3.5c0 .8-.7 1.5-1.5 1.5H15M9 20H5.5c-.8 0-1.5-.7-1.5-1.5V15" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,
    fsExit: `<svg viewBox="0 0 24 24" fill="none"><path d="M9 4v3.5C9 8.3 8.3 9 7.5 9H4M20 9h-3.5C15.7 9 15 8.3 15 7.5V4M15 20v-3.5c0-.8.7-1.5 1.5-1.5H20M4 15h3.5c.8 0 1.5.7 1.5 1.5V20" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,
    stats: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.6" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v5.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="7.8" r="1.1" fill="currentColor"/></svg>`,
    back: `<svg viewBox="0 0 24 24" fill="none"><path d="M15 4.5 7.5 12l7.5 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3.5v11.3" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M7.2 10.5 12 15.3l4.8-4.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M5 17.5v1.8c0 .9.8 1.7 1.7 1.7h10.6c.9 0 1.7-.8 1.7-1.7v-1.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/></svg>`,
    copy: `<svg viewBox="0 0 24 24" fill="none"><rect x="8" y="8" width="12" height="12" rx="2.5" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V6.5C16 5.1 14.9 4 13.5 4h-7C5.1 4 4 5.1 4 6.5v7C4 14.9 5.1 16 6.5 16H8" stroke="currentColor" stroke-width="1.8"/></svg>`,
};

const CLIENT_DIR = path.join(__dirname, 'videoPlayerClient');
let clientCache = null;
function client() {
    if (!clientCache) {
        const safe = s => s.replace(/<\/(script|style)/gi, '<\\/$1');
        clientCache = {
            css: safe(fs.readFileSync(path.join(CLIENT_DIR, 'player.css'), 'utf8')),
            js: safe(fs.readFileSync(path.join(CLIENT_DIR, 'player.js'), 'utf8')),
        };
    }
    return clientCache;
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function safeScriptJson(v) {
    return JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
function formatBytes(b) {
    if (!b) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
    return (b / Math.pow(1024, i)).toFixed(i ? 1 : 0).replace(/\.0$/, '') + ' ' + u[i];
}
function formatDuration(sec) {
    if (!(sec > 0)) return null;
    const t = Math.round(sec), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
}

// probe: probeMedia() result from upload.js, or null
function metaFromProbe(probe) {
    if (!probe) return {};
    const v = probe.video || {}, a = probe.audio || {};
    return {
        width: v.width || null, height: v.height || null, fps: v.fps || null, codec: v.codec || null, bitrate: v.bitrate || null,
        audioCodec: a.codec || null, audioBitrate: a.bitrate || null, channels: a.channels || null,
        durationSec: probe.durationSec || null,
    };
}

// "1080p · H.264 · 8.2 Mbps · 60 fps · 2:31"
function summary(meta, size) {
    const bits = [];
    if (meta.height) bits.push(meta.height + 'p');
    if (meta.codec) bits.push(meta.codec);
    if (meta.bitrate) bits.push((meta.bitrate / 1e6).toFixed(1).replace(/\.0$/, '') + ' Mbps');
    if (meta.fps) bits.push(Math.round(meta.fps) + ' fps');
    const d = formatDuration(meta.durationSec);
    if (d) bits.push(d);
    if (!bits.length && size) bits.push(formatBytes(size));
    return bits.join(' · ');
}

function buildHtml({ videoUrl, originalName, meta, size, backUrl, usersOnly }) {
    const brand = usersOnly ? 'TVFS Users Only' : 'TVFS';
    const C = client();
    const metaLine = [summary(meta, 0), size ? formatBytes(size) : null, meta.audioCodec ? meta.audioCodec + ' audio' : null].filter(Boolean).join(' · ');
    const cfg = { videoUrl, size, meta, icons: { play: ICONS.play, pause: ICONS.pause, volume: ICONS.volume, mute: ICONS.mute, fs: ICONS.fs, fsExit: ICONS.fsExit } };
    const ar = meta.width && meta.height ? ` style="--ar:${meta.width}/${meta.height}"` : '';
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#03070a">
<title>${escapeHtml(originalName)} — ${brand} Video Player</title>
<meta property="og:title" content="${escapeHtml(originalName)}">
<meta property="og:type" content="video.other">
<meta property="og:video" content="${escapeHtml(videoUrl)}">
${meta.width && meta.height ? `<meta property="og:video:width" content="${meta.width}"><meta property="og:video:height" content="${meta.height}">` : ''}
<link rel="stylesheet" href="${FONTS_CSS_URL}">
<style>
${C.css}
${usersOnly ? '' : appOffer.css()}
</style>
</head>
<body>
${usersOnly ? '' : appOffer.html({ audio: false })}
<header class="topbar">
  <a class="icon-btn" href="${escapeHtml(backUrl)}" title="Back">${ICONS.back}</a>
  <h1>${brand} <span>Video Player</span></h1>
  <span style="width:34px"></span>
</header>
<main class="shell">
  <div class="stage" id="stage"${ar}>
    <video id="video" playsinline></video>
    <button class="big-play" id="bigPlay" title="Play">${ICONS.play}</button>
    <div class="spinner"></div>
    <div class="flash" id="flash"></div>
    <div class="stats" id="stats"><button class="x" id="statsClose" title="Close">×</button><div id="statsBody"></div></div>
    <div class="menu" id="menu"></div>
    <div class="bar">
      <div class="seek" id="seek"><div class="track"><div class="buf"></div><div class="done"></div></div><div class="knob"></div><div class="tip"></div></div>
      <div class="row">
        <button class="cb" id="btnPlay" title="Play / Pause (Space)">${ICONS.play}</button>
        <span class="volwrap"><button class="cb" id="btnMute" title="Mute (M)">${ICONS.volume}</button><input class="vol" id="vol" type="range" min="0" max="1" step="0.01" aria-label="Volume"></span>
        <span class="time" id="time">0:00 / 0:00</span>
        <span class="sp"></span>
        <button class="cb text" id="btnSpeed" title="Speed (&lt; &gt;)">1×</button>
        <button class="cb hide-sm" id="btnLoop" title="Loop">${ICONS.loop}</button>
        <button class="cb" id="btnStats" title="Statistics (I)">${ICONS.stats}</button>
        <button class="cb" id="btnPip" title="Picture in picture">${ICONS.pip}</button>
        <button class="cb" id="btnFs" title="Fullscreen (F)">${ICONS.fs}</button>
      </div>
    </div>
  </div>
  <div class="err glass" id="err"></div>
  <section class="glass info">
    <div class="t">
      <h2>${escapeHtml(originalName)}</h2>
      <div class="meta">${escapeHtml(metaLine)}</div>
    </div>
    <div class="acts">
      <a class="pill" href="${escapeHtml(videoUrl)}" download>${ICONS.download}<span>Download</span></a>
      ${usersOnly ? '' : `<button class="pill" id="btnCopyRaw" title="The direct video link: Discord and chat apps show it as an embedded video">${ICONS.copy}<span>Copy video link</span></button>`}
    </div>
    <div class="keys"><kbd>Space</kbd> play · <kbd>←</kbd><kbd>→</kbd> 5 s · <kbd>J</kbd><kbd>L</kbd> 10 s · <kbd>,</kbd><kbd>.</kbd> frame · <kbd>&lt;</kbd><kbd>&gt;</kbd> speed · <kbd>F</kbd> fullscreen · <kbd>I</kbd> statistics · <kbd>0</kbd>–<kbd>9</kbd> jump</div>
  </section>
</main>
<script>window.TVFS_VIDEO = ${safeScriptJson(cfg)};</script>
<script>
${C.js}
// a file opened from the device (www/local.html) has no link to copy or download
if (window.TVFS_LOCAL) { document.querySelector('.info .acts').remove(); document.querySelector('.info .meta').textContent = (window.TVFS_LOCAL.size / 1048576).toFixed(1) + ' MB · opened locally, not uploaded'; }
else if (document.getElementById('btnCopyRaw')) document.getElementById('btnCopyRaw').addEventListener('click', function () {
  var b = this, s = b.querySelector('span');
  navigator.clipboard.writeText(window.TVFS_VIDEO.videoUrl).then(function () { s.textContent = 'Copied'; setTimeout(function () { s.textContent = 'Copy video link'; }, 1500); });
});
</script>
</body>
</html>`;
}

function isPlayable(mimeType) {
    return PLAYABLE.has(String(mimeType || '').toLowerCase());
}

// Writes the page; returns { playerFilename, playerPath, html } or null when the type is not played in a browser.
function create(originalName, mimeType, playersDir, videoUrl, size, backUrl) {
    if (!isPlayable(mimeType)) return null;
    if (!fs.existsSync(playersDir)) fs.mkdirSync(playersDir, { recursive: true });
    const slug = originalName.replace(/\.[^.]+$/, '').replace(/[^\w\-]/g, '_').replace(/_+/g, '_').slice(0, 40) || 'video';
    const html = buildHtml({ videoUrl, originalName, meta: {}, size, backUrl: backUrl || '/upload.html' });
    const { filename, filePath } = safeFs.writeFileUnique(playersDir, `${slug}_${Date.now()}_video.html`, html);
    return { playerFilename: filename, playerPath: filePath, html };
}

// Rewrites an existing page with the probe details; returns the new byte size (or null).
function addDetails(playerPath, { videoUrl, originalName, size, backUrl }, probe) {
    try {
        const html = buildHtml({ videoUrl, originalName, meta: metaFromProbe(probe), size, backUrl: backUrl || '/upload.html' });
        fs.writeFileSync(playerPath, html);
        return Buffer.byteLength(html);
    } catch (e) {
        return null;
    }
}

// The Discord-friendly block: the player as a named link, then the raw file as a short named link on its own line
// (Discord still embeds the video from a named link, without showing the long URL).
function styledBlock(originalName, playerUrl, rawUrl, probe, size) {
    const s = summary(metaFromProbe(probe), size);
    return `[${originalName} - TVFS Video Player${s ? ' (' + s + ')' : ''}](${playerUrl})\n[TVFS Direct](${rawUrl})`;
}

module.exports = { create, addDetails, styledBlock, isPlayable, metaFromProbe, summary, buildHtml };
