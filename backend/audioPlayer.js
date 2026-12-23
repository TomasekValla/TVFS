'use strict';

const fs = require('fs');
const path = require('path');
const mediaQueue = require('./mediaQueue');
const { analyzeAudio } = require('./bpmAnalyzer');
const safeFs = require('./safeFs');
const songInfo = require('./songInfo');
const appOffer = require('./appOffer');

const FONTS_CSS_URL = require('./publicUrls').pageUrl('/fonts/fonts.css');

// ─── BPM → font ladder ──────────────────────────────────────────────────────
// 10 fonts, oldest/most-classical feel → newest/most-futuristic feel.
// (JP fonts and the dyslexia-friendly set are deliberately excluded — this
// is a vibe ladder, not the accessibility list from the text reader.)
// <70 BPM always gets the oldest, >160 BPM always gets the newest, and the
// 70–160 range is split into 10 even steps in between.
const BPM_FONT_LADDER = [
    { id: 'garamond',     label: 'EB Garamond',     stack: "'EB Garamond',serif" },
    { id: 'ptserif',      label: 'PT Serif',        stack: "'PT Serif',serif" },
    { id: 'merriweather', label: 'Merriweather',    stack: "'Merriweather',serif" },
    { id: 'lora',         label: 'Lora',            stack: "'Lora',serif" },
    { id: 'quicksand',    label: 'Quicksand',       stack: "'Quicksand',sans-serif" },
    { id: 'poppins',      label: 'Poppins',         stack: "'Poppins',sans-serif" },
    { id: 'jakarta',      label: 'Plus Jakarta Sans', stack: "'Plus Jakarta Sans',sans-serif" },
    { id: 'manrope',      label: 'Manrope',         stack: "'Manrope',sans-serif" },
    { id: 'sora',         label: 'Sora',            stack: "'Sora',sans-serif" },
    { id: 'spacegrotesk', label: 'Space Grotesk',   stack: "'Space Grotesk',sans-serif" },
];

function fontForBpm(bpm) {
    if (!bpm || !Number.isFinite(bpm)) return BPM_FONT_LADDER[4]; // neutral-ish default
    const lo = 70, hi = 160;
    if (bpm <= lo) return BPM_FONT_LADDER[0];
    if (bpm >= hi) return BPM_FONT_LADDER[BPM_FONT_LADDER.length - 1];
    const frac = (bpm - lo) / (hi - lo);
    const idx = Math.min(BPM_FONT_LADDER.length - 1, Math.floor(frac * BPM_FONT_LADDER.length));
    return BPM_FONT_LADDER[idx];
}

function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
}

function safeScriptJson(v) {
    return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function formatDuration(sec) {
    if (!sec || !Number.isFinite(sec)) return null;
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
}

// ─── SVG icons (all self-made, single-color, currentColor) ─────────────────
const ICONS = {
    play: `<svg viewBox="0 0 24 24" fill="none"><path d="M7 5.5c0-1.2 1.3-1.9 2.3-1.3l10 6.5c1 .6 1 2 0 2.6l-10 6.5c-1 .6-2.3-.1-2.3-1.3v-13Z" fill="currentColor"/></svg>`,
    pause: `<svg viewBox="0 0 24 24" fill="none"><rect x="6" y="4.5" width="4.5" height="15" rx="1.4" fill="currentColor"/><rect x="13.5" y="4.5" width="4.5" height="15" rx="1.4" fill="currentColor"/></svg>`,
    restart: `<svg viewBox="0 0 24 24" fill="none"><rect x="4.5" y="4.5" width="2.6" height="15" rx="1" fill="currentColor"/><path d="M18.8 6.2c-1-1.2-2.7-2.1-4.6-2.1-3.6 0-6.5 3-6.5 6.7 0 3.7 2.9 6.7 6.5 6.7 2.9 0 5.3-1.9 6.1-4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path d="M19.5 4.8v3.6h-3.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
    stop: `<svg viewBox="0 0 24 24" fill="none"><rect x="5.5" y="5.5" width="13" height="13" rx="2.5" fill="currentColor"/></svg>`,
    download: `<svg viewBox="0 0 24 24" fill="none"><path d="M12 3.5v11.3" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M7.2 10.5 12 15.3l4.8-4.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M5 17.5v1.8c0 .9.8 1.7 1.7 1.7h10.6c.9 0 1.7-.8 1.7-1.7v-1.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/></svg>`,
    eq: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 18V13M4 10V6M9 18V11M9 8V6M14 18V15M14 12V6M19 18V9M19 6V6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="4" cy="11.5" r="1.7" fill="currentColor"/><circle cx="9" cy="9.5" r="1.7" fill="currentColor"/><circle cx="14" cy="13.5" r="1.7" fill="currentColor"/><circle cx="19" cy="7.5" r="1.7" fill="currentColor"/></svg>`,
    close: `<svg viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
    back: `<svg viewBox="0 0 24 24" fill="none"><path d="M15 4.5 7.5 12l7.5 7.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
    volume: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9.5v5h3.6l5 4V5.5l-5 4H4Z" fill="currentColor"/><path d="M16.2 8.8a5 5 0 0 1 0 6.4M19 6.3a9 9 0 0 1 0 11.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>`,
    mute: `<svg viewBox="0 0 24 24" fill="none"><path d="M4 9.5v5h3.6l5 4V5.5l-5 4H4Z" fill="currentColor"/><path d="M15.5 10 19.5 14M19.5 10 15.5 14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,
    speed: `<svg viewBox="0 0 24 24" fill="none"><path d="M4.2 17a8.5 8.5 0 1 1 15.6 0" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 13.6 15.8 9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="13.6" r="1.6" fill="currentColor"/></svg>`,
    disc: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>`,
    help: `<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.6" stroke="currentColor" stroke-width="1.8"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.9.7c0 1.7-2.5 2.1-2.5 3.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><circle cx="12" cy="16.9" r="1.1" fill="currentColor"/></svg>`,
    loop: `<svg viewBox="0 0 24 24" fill="none"><path d="M4.5 11.5V10a3.5 3.5 0 0 1 3.5-3.5h11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path d="M16 3.6 19 6.5l-3 2.9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M19.5 12.5V14a3.5 3.5 0 0 1-3.5 3.5H5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/><path d="M8 20.4 5 17.5l3-2.9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
    reset: `<svg viewBox="0 0 24 24" fill="none"><path d="M5.2 12a6.8 6.8 0 1 0 2-4.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" fill="none"/><path d="M6.6 3.8v3.9h3.9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
};

// ─── Client code ────────────────────────────────────────────────────────────
// The player UI lives in audioPlayerClient/ as plain CSS/JS files and is inlined
// into every generated page, so a player keeps working on its own even after this
// module changes (already generated players are never rewritten).
const CLIENT_DIR = path.join(__dirname, 'audioPlayerClient');
function readClient(name) {
    return fs.readFileSync(path.join(CLIENT_DIR, name), 'utf8');
}
// Inline <script>/<style> content must never contain its own closing tag.
function inlineSafe(src) {
    return src.replace(/<\/(script|style)/gi, '<\\/$1');
}
// Read on first use (not at require time), so a missing client folder can only
// break player generation, never the whole backend.
let clientCache = null;
function client() {
    if (!clientCache) {
        clientCache = {
            css: inlineSafe(readClient('player.css')),
            js: inlineSafe(readClient('player.js')),
            worklets: inlineSafe(readClient('worklets.js')),
            flac: inlineSafe(readClient('flac.js')),
        };
    }
    return clientCache;
}

let voiceClientCache = null;
function voiceClient() {
    if (!voiceClientCache) {
        voiceClientCache = {
            css: inlineSafe(readClient('voice.css')),
            js: inlineSafe(readClient('voice.js')),
        };
    }
    return voiceClientCache;
}

// Runs a tool without blocking the event loop. Resolves { code, stdout, stderr } (stdout/stderr as Buffers,
// each capped at maxBytes; the process is killed when it runs past timeoutMs or the cap).
// Every ffmpeg/ffprobe run goes through the shared queue (async, capped, local files only)
function runTool(cmd, args, { timeoutMs = 60000, maxBytes = 16 * 1024 * 1024 } = {}) {
    return mediaQueue.run(cmd, args, { timeoutMs, maxBytes });
}

// Below this the recording is practically silence: boosting it would only raise the noise floor
const SILENCE_LUFS = -58;

// Integrated loudness of the whole track (EBU R128, LUFS), or null if ffmpeg is missing, fails, times out
// or the track is near-silent. The player turns tracks louder than the target down to it.
async function measureLoudness(filePath) {
    const r = await runTool('ffmpeg', ['-hide_banner', '-nostats', '-i', filePath, '-vn', '-af', 'ebur128=framelog=verbose', '-f', 'null', '-'],
        { timeoutMs: 120000 });
    const m = /Integrated loudness:\s*I:\s*(-?\d+(?:\.\d+)?) LUFS/.exec(r.stderr.toString('utf8'));
    if (!m) return null;
    const v = parseFloat(m[1]);
    return v > SILENCE_LUFS ? v : null;
}

// Facts about a candidate voice note from ffprobe (never from what the client claimed):
// { hasAudio, durationSec }. Duration is null when unknown.
async function probeAudio(filePath) {
    const r = await runTool('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
        { timeoutMs: 15000, maxBytes: 8 * 1024 * 1024 });
    if (r.code !== 0) return null;
    try {
        const data = JSON.parse(r.stdout.toString('utf8'));
        const stream = (data.streams || []).find(s => s.codec_type === 'audio');
        const d = data.format && data.format.duration ? parseFloat(data.format.duration) : null;
        return { hasAudio: !!stream, durationSec: d > 0 ? d : null, data };
    } catch (e) { return null; }
}

// Voice notes are short recordings: anything bigger is a normal audio upload, not worth the extra decoding
const VOICE_MAX_SECONDS = 10 * 60;
const VOICE_MAX_BYTES = 40 * 1024 * 1024;

// Waveform of a voice note: 64 bar heights (integers 0-100) plus the exact duration, both from one
// ffmpeg decode to 8 kHz mono (at most VOICE_MAX_SECONDS, 9.6 MB). Returns null when ffmpeg is missing or
// fails (the page then computes the bars in the browser).
const VOICE_BARS = 64;
async function computeVoicePeaks(filePath) {
    const r = await runTool('ffmpeg', ['-v', 'error', '-nostdin', '-i', filePath, '-vn', '-ac', '1', '-ar', '8000', '-t', String(VOICE_MAX_SECONDS), '-f', 's16le', '-'],
        { timeoutMs: 60000, maxBytes: VOICE_MAX_SECONDS * 8000 * 2 + 1024 });
    const buf = r.stdout;
    if (r.code !== 0 || buf.length < VOICE_BARS * 2) return null;
    const n = buf.length >> 1;
    const level = new Array(VOICE_BARS).fill(0);
    let max = 0;
    for (let b = 0; b < VOICE_BARS; b++) {
        const from = Math.floor(b * n / VOICE_BARS), to = Math.floor((b + 1) * n / VOICE_BARS);
        let peak = 0, sum = 0;
        for (let i = from; i < to; i++) {
            const a = Math.abs(buf.readInt16LE(i * 2)) / 32768;
            if (a > peak) peak = a;
            sum += a * a;
        }
        const v = 0.65 * Math.sqrt(sum / Math.max(1, to - from)) + 0.35 * peak;
        level[b] = v;
        if (v > max) max = v;
    }
    const peaks = level.map(v => max > 1e-4 ? Math.round(Math.pow(v / max, 0.7) * 100) : 0);
    return { peaks, durationSec: n / 8000 };
}

// Shared "one-line" summary of the ffprobe/BPM metadata — used both on the
// player page itself and to build the copy-able styled link, so the two
// never drift out of sync with each other.
function formatMetaSummary(meta) {
    const channelLabel = meta.channels
        ? (meta.channels === 1 ? 'Mono' : meta.channels === 2 ? 'Stereo' : `${meta.channels}ch`)
        : null;
    return [
        meta.codec,
        channelLabel,
        meta.bitrateKbps ? `${meta.bitrateKbps}kbps` : null,
        meta.bitDepth ? `${meta.bitDepth}bit` : null,
        meta.sampleRateHz ? `${(meta.sampleRateHz / 1000).toFixed(1)}kHz` : null,
        meta.bpm ? `${meta.bpm} BPM` : null,
    ].filter(Boolean).join(' · ');
}

// ─── Page template (shared by the public and the TVFS Users Only player) ────
// usersOnly: the page of a Users Only share; the server sends it only to logged-in users (protectedViewer.js)
function buildPlayerHtml({ audioUrl, originalName, meta, backUrl, usersOnly }) {
    const font = fontForBpm(meta.bpm);
    const durationLabel = formatDuration(meta.durationSec);
    const metaBits = formatMetaSummary(meta);
    const title = originalName.replace(/\.[^./]+$/, '');
    const brand = usersOnly ? 'TVFS Users Only' : 'TVFS';
    const CLIENT = client();
    const cfg = {
        audioUrl,
        bpm: meta.bpm || null,
        lufs: Number.isFinite(meta.lufs) ? meta.lufs : null,
        // the export (FLAC) keeps the track's own sample rate and bit depth (lossy sources: 16-bit)
        sampleRateHz: Number.isFinite(meta.sampleRateHz) ? meta.sampleRateHz : null,
        bitDepth: Number.isFinite(meta.bitDepth) ? meta.bitDepth : null,
        exportName: originalName.replace(/.[^./]+$/, ''),
        fileName: originalName,
        song: meta.song || null,
        icons: { play: ICONS.play, pause: ICONS.pause, volume: ICONS.volume, mute: ICONS.mute },
    };

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#03070a">
<title>${escapeHtml(originalName)} — ${brand} Audio Player</title>
<link rel="stylesheet" href="${FONTS_CSS_URL}">
<style>
:root{ --track-font:${font.stack}; }
${CLIENT.css}
${usersOnly ? '' : appOffer.css()}
</style>
</head>
<body>
${usersOnly ? '' : appOffer.html({ audio: true })}
<canvas id="vis"></canvas>

<header class="topbar">
  <a class="icon-btn back" href="${escapeHtml(backUrl)}" title="Back">${ICONS.back}</a>
  <h1>${brand} <span>Audio Player</span></h1>
  <button class="icon-btn" id="btnHelp" title="How to use the player">${ICONS.help}</button>
</header>

<main class="shell">
  <section class="glass player" id="playerCard">
    <button class="icon-btn small cover-btn hidden" id="btnCover" aria-pressed="false">${ICONS.disc}</button>
    <div class="disc" id="disc"></div>
    <div class="title" id="title"><span class="mq-inner" id="titleInner">${escapeHtml(title)}</span></div>
    <div class="song hidden" id="song"><div id="songArtist"></div><div id="songAlbum"></div><div id="songFile"></div></div>

    <div class="seekwrap">
      <input type="range" class="seek" id="seek" min="0" max="1000" value="0" aria-label="Seek">
      <div class="times">
        <span id="tElapsed">0:00</span>
        <span id="tRemaining">${durationLabel ? '-' + durationLabel : '-0:00'}</span>
      </div>
    </div>

    <div class="controls">
      <button class="icon-btn" id="btnMute" title="Mute">${ICONS.volume}</button>
      <button class="ctrl-btn" id="btnRestart" title="Back to start">${ICONS.restart}</button>
      <button class="ctrl-btn primary" id="btnPlay" title="Play / Pause">${ICONS.play}</button>
      <button class="ctrl-btn" id="btnStop" title="Stop">${ICONS.stop}</button>
      <button class="icon-btn" id="btnLoop" title="Loop: play the track again and again" aria-pressed="false">${ICONS.loop}</button>
      <button class="icon-btn" id="btnVis" title="Visualizer on/off">${ICONS.disc}</button>
    </div>

    <div class="rowbtns">
      <a class="pill" id="btnDownload" download title="Download original file">${ICONS.download}<span>Download</span></a>
      <button class="pill" id="btnEq" title="Open the EQ">${ICONS.eq}<span>EQ</span></button>
    </div>

    <div class="meta">${escapeHtml(metaBits)}</div>
    <button class="norm-chip hidden" id="btnNorm"></button>
    <button class="export-link" id="btnExport" title="Save this track with the current sound settings (EQ, effects, tempo, pitch, width ...) as a lossless FLAC file, in the track's own quality. Everything is processed here on your device.">Export with these settings (FLAC)</button>
  </section>

  <section class="glass rack" id="rack" aria-label="Sound controls">
    <div class="rack-head">
      <h2>Sound</h2>
      <button class="icon-btn small" id="btnResetAll" title="Reset all sound controls">${ICONS.reset}</button>
    </div>
    <div class="presets" id="presets"></div>
    <div class="rack-groups" id="rackGroups"></div>
  </section>
</main>

<div class="eq-overlay" id="eqOverlay">
  <div class="eq-panel glass" role="dialog" aria-label="Parametric EQ">
    <div class="eq-head">
      <h2>Parametric EQ</h2>
      <div class="eq-head-actions">
        <button class="chip eq-bypass" id="eqBypass" title="Compare with the original sound (A/B)" aria-pressed="false">Bypass</button>
        <button class="icon-btn small" id="eqReset" title="Reset all bands">${ICONS.reset}</button>
        <button class="icon-btn small" id="eqClose" title="Close">${ICONS.close}</button>
      </div>
    </div>
    <div class="eq-body">
      <div class="eq-graph" id="eqGraph"><canvas id="eqCanvas"></canvas></div>
      <div class="eq-strip" id="eqStrip" aria-label="Bands"></div>
    </div>
    <div class="eq-hint" id="eqHint"></div>
    <div class="presets eq-presets" id="eqPresets"></div>
  </div>
</div>
<div class="eq-menu" id="eqMenu" role="menu"></div>

<audio id="audio" preload="metadata"></audio>

<script type="text/plain" id="workletSrc">${CLIENT.worklets}</script>
<script>window.TVFS_PLAYER = ${safeScriptJson(cfg)};</script>
<script>
${CLIENT.flac}
</script>
<script>
${CLIENT.js}
</script>
</body>
</html>`;
}

// ─── Voice note page ────────────────────────────────────────────────────────
// A voice note gets this chat-message page instead of the music player. The uploader's name is
// never shown: the label is always "Voice note".

function buildVoiceHtml({ audioUrl, meta, peaks, uploadedAt }) {
    const V = voiceClient();
    const cfg = {
        voiceNote: true,
        audioUrl,
        lufs: Number.isFinite(meta.lufs) ? meta.lufs : null,
        durationSec: Number.isFinite(meta.durationSec) && meta.durationSec > 0 ? meta.durationSec : null,
        peaks: Array.isArray(peaks) ? peaks : null,
        uploadedAt: uploadedAt || Date.now(),
        gated: false,
        icons: { play: ICONS.play, pause: ICONS.pause, volume: ICONS.volume, mute: ICONS.mute },
    };
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#03070a" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#eef1f8" media="(prefers-color-scheme: light)">
<title>Voice note — TVFS</title>
<link rel="stylesheet" href="${FONTS_CSS_URL}">
<style>
${V.css}
${appOffer.css()}
</style>
</head>
<body>
<div class="vn-page">
${appOffer.html({ audio: true })}
<main class="vn-wrap">
  <div class="vn-brand">TVFS <span>Voice</span></div>
  <section class="vn-chat" aria-label="Voice note">
    <div class="vn-msg">
      <div class="vn-col">
        <div class="vn-who">Voice note</div>
        <div class="vn-bubble">
          <button type="button" class="vn-play" id="vnPlay" aria-label="Play">${ICONS.play}</button>
          <div class="vn-mid">
            <div class="vn-wave" id="vnWave" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></div>
            <div class="vn-time" id="vnTime">0:00 / --:--</div>
          </div>
        </div>
        <div class="vn-date" id="vnDate"></div>
        <div class="vn-error" id="vnError" role="alert"></div>
      </div>
    </div>
    <div class="vn-tools">
      <button type="button" class="vn-chip" id="vnSpeed" title="Playback speed">1x</button>
      <div class="vn-vol">
        <button type="button" class="vn-mute" id="vnMute" aria-label="Mute">${ICONS.volume}</button>
        <input type="range" class="vn-range" id="vnVol" min="0" max="200" step="1" value="100" aria-label="Volume">
        <span class="vn-vol-pct" id="vnVolPct" aria-hidden="true">100 %</span>
      </div>
    </div>
  </section>
</main>
</div>
<audio id="audio" preload="metadata"></audio>
<script>window.TVFS_PLAYER = ${safeScriptJson(cfg)};</script>
<script>
${V.js}
</script>
</body>
</html>`;
}

function generateVoicePlayerHtml(audioUrl, meta, peaks, uploadedAt) {
    return buildVoiceHtml({ audioUrl, meta: meta || {}, peaks, uploadedAt });
}

function generateAudioPlayerHtml(audioUrl, originalName, meta, backUrl, usersOnly = false) {
    return buildPlayerHtml({ audioUrl, originalName, meta, backUrl: backUrl || '/upload.html', usersOnly });
}

// storedFilename: filename as saved on disk (in files/audio/)
// filePath: absolute path to that file (for ffprobe/aubio)
// playersDir: absolute dir to write the generated player HTML into
// opts.voiceNote: true asks for the voice note page. It is only honoured when ffprobe confirms an audio
// stream and the file is short and small; otherwise the upload gets the normal player (result.voiceNote false).
// Async: every external tool call runs without blocking the server.
async function maybeCreateAudioPlayer(storedFilename, originalName, mimeType, filePath, playersDir, publicAudioUrl, backUrl, opts) {
    const isAudio = mimeType && mimeType.split('/')[0] === 'audio';
    if (!isAudio) return null;
    let voiceNote = !!(opts && opts.voiceNote);

    if (!fs.existsSync(playersDir)) fs.mkdirSync(playersDir, { recursive: true });

    const emptyMeta = { codec: null, bitrateKbps: null, sampleRateHz: null, channels: null, durationSec: null, bpm: null };
    let meta;
    if (voiceNote) {
        let size = 0;
        try { size = fs.statSync(filePath).size; } catch (e) {}
        const probe = size > 0 && size <= VOICE_MAX_BYTES ? await probeAudio(filePath) : null;
        if (!probe || !probe.hasAudio || (probe.durationSec && probe.durationSec > VOICE_MAX_SECONDS)) {
            voiceNote = false;
        } else {
            const st = (probe.data.streams || []).find(x => x.codec_type === 'audio') || {};
            const fm = probe.data.format || {};
            meta = {
                ...emptyMeta,
                codec: st.codec_name ? st.codec_name.toUpperCase() : null,
                container: fm.format_name || null,
                bitrateKbps: fm.bit_rate ? Math.round(parseInt(fm.bit_rate, 10) / 1000) : null,
                sampleRateHz: st.sample_rate ? parseInt(st.sample_rate, 10) : null,
                channels: st.channels || null,
                durationSec: probe.durationSec,
            };
        }
    }

    const slug = voiceNote
        ? 'voice'
        : originalName.replace(/\.[^.]+$/, '').replace(/[^\w\-]/g, '_').replace(/_+/g, '_').slice(0, 40) || 'track';
    if (!meta) {
        try {
            meta = await analyzeAudio(filePath);
        } catch (e) {
            console.error('⚠️  [AUDIO PLAYER] Metadata/BPM analysis failed:', e.message);
            meta = emptyMeta;
        }
    }
    meta.lufs = await measureLoudness(filePath);

    let html;
    try {
        if (voiceNote) {
            const wf = await computeVoicePeaks(filePath);
            if (wf && !(meta.durationSec > 0)) meta.durationSec = wf.durationSec;
            html = generateVoicePlayerHtml(publicAudioUrl, meta, wf ? wf.peaks : null, Date.now());
        } else {
            meta.song = await songInfo.read(filePath);
            html = generateAudioPlayerHtml(publicAudioUrl, originalName, meta, backUrl);
        }
    } catch (e) {
        // The upload itself must still succeed, it just gets no player page.
        console.error('⚠️  [AUDIO PLAYER] Player page could not be generated:', e.message);
        return null;
    }
    const { filename: playerFilename, filePath: playerPath } =
        safeFs.writeFileUnique(playersDir, `${slug}_${Date.now()}_player.html`, html);

    return {
        playerFilename,
        playerPath,
        html,
        meta,
        font: fontForBpm(meta.bpm),
        voiceNote,
    };
}

// Everything the player page shows about a track; slow (tempo and loudness), so a share does it once, at upload
async function describe(filePath) {
    let meta;
    try { meta = await analyzeAudio(filePath); } catch (e) {
        console.error('⚠️  [AUDIO PLAYER] Metadata/BPM analysis failed:', e.message);
        meta = { codec: null, bitrateKbps: null, sampleRateHz: null, channels: null, durationSec: null, bpm: null };
    }
    meta.lufs = await measureLoudness(filePath);
    return meta;
}

module.exports = { computeVoicePeaks,
    maybeCreateAudioPlayer,
    generateAudioPlayerHtml,
    generateVoicePlayerHtml,
    describe,
    fontForBpm,
    formatMetaSummary,
    BPM_FONT_LADDER
};
