'use strict';
// Link previews (Open Graph) for batch, reader and player pages: a text and a picture. The picture is drawn when
// somebody asks for it the first time, kept in the data folder while its file or batch exists, and is the first thing
// to go when space runs out. Users Only shares never get here: their names stay behind the login.
const fs = require('fs');
const path = require('path');
const paths = require('../paths');
const limits = require('../limits');
const instance = require('../instance');
const publicUrls = require('../publicUrls');
const mediaQueue = require('../mediaQueue');
const songInfo = require('../songInfo');
const textStats = require('../textStats');
const thumbnails = require('../thumbnails');
const audioPlayer = require('../audioPlayer');
const draw = require('./draw');
const tree = require('./text');

const DIR = path.join(paths.DATA_DIR, 'embeds');
const ID = /^[\w-]{4,80}$/;
const MAX_WAITING = 20;
const html = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Number(v).toLocaleString('en-US');
const files = count => `${n(count)} ${count === 1 ? 'file' : 'files'}`;
const bare = name => String(name).replace(/\.[^.]{1,8}$/, '');
const fileOf = id => path.join(DIR, id + '.jpg');

function duration(sec) {
    if (!(sec > 0)) return null;
    const t = Math.round(sec), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = String(t % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
function until(expiresAt) {
    const left = expiresAt - Date.now();
    if (!expiresAt || left > 5 * 365 * 86400e3) return 'No expiry';
    const day = { month: 'long', day: 'numeric', timeZone: instance.TIME_ZONE };
    return 'Until ' + new Intl.DateTimeFormat('en-US', left < 48 * 3600e3 ? { ...day, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { ...day, year: 'numeric' }).format(expiresAt);
}

// ── the text ──
function kindOf(f) {
    if (/\.(txt|md|markdown)$/i.test(f.originalName) || /^text\/(plain|markdown)/.test(f.mimeType || '')) return 'text';
    return ['image', 'video', 'audio'].includes(f.category) ? f.category : 'file';
}
const inFolder = f => ({ path: (f.folder ? f.folder + '/' : '') + f.originalName, size: f.size || 0, file: f });
function batchName(batch, list) {
    if (batch.name) return batch.name;
    const roots = new Set(list.map(f => (f.folder || '').split('/')[0]));
    return roots.size === 1 && !roots.has('') ? [...roots][0] : null;
}

// `video: true`: the page has its own title and type tags
function tags({ title, description, id, picture, video }) {
    const meta = (key, value, attr = 'property') => `<meta ${attr}="${key}" content="${html(value).replace(/\n/g, '&#10;')}">`;
    const image = publicUrls.pageUrl(`/api/embed/${id}.jpg`);
    return [
        '<!-- link preview -->',
        meta('og:site_name', instance.NAME),
        ...(video ? [] : [meta('og:title', title), meta('og:type', 'website')]),
        meta('og:description', description),
        meta('description', description, 'name'),
        ...(picture ? [meta('og:image', image), meta('og:image:type', 'image/jpeg'), meta('og:image:width', 1920), meta('og:image:height', 1080),
            meta('twitter:card', 'summary_large_image', 'name'), meta('twitter:image', image, 'name')] : []),
        '<!-- /link preview -->',
    ].join('\n');
}

function batchTags(batch, list) {
    const size = tree.bytes(list.reduce((s, f) => s + (f.size || 0), 0)), name = batchName(batch, list);
    return tags({
        id: batch.id, picture: (list[0] && list[0].ownerTier) !== 0,
        title: [name, files(list.length), size].filter(Boolean).join(' · '),
        description: tree.treeText(list.map(inFolder)) + '\n' + until(batch.expiresAt),
    });
}

function describe(f, { probe, audio } = {}) {
    const size = tree.bytes(f.size), end = until(f.expiresAt);
    if (f.videoPlayerLink) {
        const v = (probe && probe.video) || {};
        return [v.height && v.height + 'p', v.codec, v.bitrate && (v.bitrate / 1e6).toFixed(1).replace(/\.0$/, '') + ' Mbps', v.fps && Math.round(v.fps) + ' fps', probe && duration(probe.durationSec), size, end].filter(Boolean).join(' · ');
    }
    if (f.audioPlayerLink) {
        const a = audio || {};
        return [duration(a.durationSec), !f.voiceNote && a.bpm && a.bpm + ' BPM', !f.voiceNote && a.codec, a.bitrateKbps && a.bitrateKbps + ' kbps', size, end].filter(Boolean).join(' · ');
    }
    const s = textStats.forFile(f.path, f.originalName);
    return [s && s.readingMinutes + ' min read', s && n(s.words) + ' words', size, end].filter(Boolean).join(' · ');
}

// Writes the tags into the generated page(s) of a file; again after a page was rewritten. Never throws.
function decorate(f, details) {
    const done = [];
    for (const [link, dir] of [[f.mdReaderLink, 'text'], [f.textReaderLink, 'text'], [f.audioPlayerLink, 'players'], [f.videoPlayerLink, 'players']]) {
        if (!link) continue;
        try {
            const page = path.join(paths.FILES_DIR, dir, path.basename(new URL(link).pathname));
            const block = tags({ id: f.id, title: f.voiceNote ? 'Voice note' : f.originalName, description: describe(f, details), picture: f.ownerTier !== 0, video: link === f.videoPlayerLink });
            const old = fs.readFileSync(page, 'utf8').replace(/\n<!-- link preview -->[\s\S]*?<!-- \/link preview -->/, '');
            const out = old.replace('</title>', () => '</title>\n' + block);
            fs.writeFileSync(page, out);
            done.push({ storedName: path.basename(page), size: Buffer.byteLength(out) });
        } catch (e) { console.error('[EMBED] No preview text for a page:', e.message); }
    }
    return done;
}

// ── the picture ──
let sharp;
function getSharp() {
    if (sharp !== undefined) return sharp;
    try {
        // Inter comes from this folder; names in other scripts use the system's fonts
        const xml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const conf = path.join(DIR, 'fonts.conf');
        fs.writeFileSync(conf, `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig>\n<include ignore_missing="yes">/etc/fonts/fonts.conf</include>\n<dir>${xml(__dirname)}</dir>\n<cachedir>${xml(path.join(DIR, 'font-cache'))}</cachedir>\n</fontconfig>\n`);
        process.env.FONTCONFIG_FILE = conf;
        sharp = require('sharp');
    } catch (e) {
        console.error('[EMBED] sharp is not available, link previews stay without a picture:', String(e.message).split('\n')[0]);
        sharp = null;
    }
    return sharp;
}

const dataUri = buf => 'data:image/jpeg;base64,' + buf.toString('base64');
let logo;
function logoUri() {
    if (logo === undefined) {
        try { logo = 'data:image/png;base64,' + fs.readFileSync(path.join(paths.FILES_WEB_DIR, 'icon-192.png')).toString('base64'); } catch (e) { logo = null; }
    }
    return logo;
}

// One frame of a video, or the cover inside an audio file
async function still(file, width, seek) {
    if (await thumbnails.tooLarge(file)) return null;
    const r = await mediaQueue.run('ffmpeg', ['-v', 'error', '-threads', '1', ...(seek ? ['-ss', String(seek)] : []), '-i', file, '-map', '0:v:0', '-frames:v', '1',
        '-vf', `scale='min(${width},iw)':-2`, '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', '-'], { timeoutMs: 20000, maxBytes: 6 * 1024 * 1024 });
    return r.code === 0 && r.stdout.length ? dataUri(r.stdout) : null;
}

async function tile(f) {
    const kind = kindOf(f), name = f.originalName;
    if (kind !== 'image' && kind !== 'video') return { kind, name };
    const find = () => ['avif', 'webp'].map(e => path.join(thumbnails.THUMB_DIR, `${f.id}.${e}`)).find(p => fs.existsSync(p));
    let thumb = find();
    // right after an upload the thumbnail may still be on its way
    for (let i = 0; !thumb && i < 8 && Date.now() - (f.uploadedAt || 0) < 120e3; i++) { await new Promise(r => setTimeout(r, 500)); thumb = find(); }
    if (!thumb || !getSharp()) return { kind, name };
    try { return { kind, name, uri: dataUri(await getSharp()(thumb).resize(260, 260, { fit: 'cover' }).jpeg({ quality: 80 }).toBuffer()) }; }
    catch (e) { return { kind, name }; }
}

async function batchPicture(batch, list) {
    const size = tree.bytes(list.reduce((s, f) => s + (f.size || 0), 0)), name = batchName(batch, list);
    const count = {};
    for (const f of list) count[kindOf(f)] = (count[kindOf(f)] || 0) + 1;
    const label = { image: 'Pictures', video: 'Videos', audio: 'Music', text: 'Documents', file: 'Other files' };
    const facts = Object.keys(label).filter(k => count[k]).map(k => [label[k], n(count[k]), k]);
    if (facts.length < 4) facts.push(['Total size', size]);
    const rows = tree.rows(tree.build(list.map(inFolder))).map(r => ({ kind: r.folder ? 'folder' : kindOf(r.file.file), depth: r.depth, name: r.name, size: tree.bytes(r.size) }));
    const seen = [...list].sort((a, b) => ['image', 'video'].includes(kindOf(b)) - ['image', 'video'].includes(kindOf(a))).slice(0, 8);
    const tiles = await Promise.all(seen.map(tile));
    return { label: 'SHARED FILES', name: name || files(list.length), sub: name ? `${files(list.length)} · ${size}` : size, facts, foot: until(batch.expiresAt), onLaptop: draw.treeScreen(rows, 0), onPhone: draw.tilesScreen(tiles) };
}

async function filePicture(f, probeMedia) {
    const size = tree.bytes(f.size), foot = until(f.expiresAt);
    if (f.videoPlayerLink) {
        const p = (await probeMedia(f.path, 'video')) || {}, v = p.video || {}, time = duration(p.durationSec) || '';
        const frame = await still(f.path, 1280, p.durationSec > 3 ? 1 : 0), mbps = v.bitrate && (v.bitrate / 1e6).toFixed(1).replace(/\.0$/, '') + ' Mbps', name = bare(f.originalName);
        const facts = [['Resolution', v.height && v.height + 'p'], ['Frame rate', v.fps && Math.round(v.fps) + ' fps'], ['Length', time], ['Size', size], ['Bitrate', mbps], ['Codec', v.codec]].filter(x => x[1]);
        return { label: 'VIDEO PLAYER', name, sub: [v.codec, mbps, p.audio && p.audio.codec && p.audio.codec + ' audio'].filter(Boolean).join(' · '), facts, foot, onLaptop: draw.videoScreen(frame, time), onPhone: draw.videoPhone(frame, name, [v.codec, v.width && `${v.width} × ${v.height}`, size].filter(Boolean)) };
    }
    if (f.audioPlayerLink) {
        const p = (await probeMedia(f.path, 'audio')) || {}, a = p.audio || {};
        const wave = await audioPlayer.computeVoicePeaks(f.path), time = duration(p.durationSec || (wave && wave.durationSec)) || '';
        const uri = !f.voiceNote && p.video ? await still(f.path, 640, 0) : null;
        const tag = f.voiceNote ? {} : await songInfo.tags(f.path), name = f.voiceNote ? 'Voice note' : tag.title || bare(f.originalName), artist = tag.artist || '';
        const facts = [['Tempo', !f.voiceNote && f.trackBpm && Math.round(f.trackBpm) + ' BPM'], ['Quality', a.bitrate && n(Math.round(a.bitrate / 1000)) + ' kbps'], ['Length', time], ['Format', a.codec], ['Size', size]].filter(x => x[1]);
        const show = { uri, name, artist, time, peaks: ((wave && wave.peaks) || new Array(64).fill(12)).map(v => v / 100) };
        return { label: f.voiceNote ? 'VOICE NOTE' : 'AUDIO PLAYER', name, sub: artist, facts, foot, onLaptop: draw.audioScreen(show), onPhone: draw.audioPhone(show) };
    }
    if (!f.mdReaderLink && !f.textReaderLink) return null;
    const markdown = !!f.mdReaderLink, s = textStats.forFile(f.path, f.originalName);
    const buf = Buffer.alloc(32 * 1024), fd = fs.openSync(f.path, 'r');
    let source;
    try { source = buf.toString('utf8', 0, fs.readSync(fd, buf, 0, buf.length, 0)).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'); } finally { fs.closeSync(fd); }
    const facts = [['Reading time', s && s.readingMinutes + ' min'], ['Words', s && n(s.words)], markdown ? ['Headings', s && s.headings ? n(s.headings) : null] : ['Lines', s && n(s.lines)], ['Size', size]].filter(x => x[1]);
    return { label: markdown ? 'MARKDOWN' : 'TEXT', name: f.originalName, facts, foot, onLaptop: draw.docScreen(source, markdown), onPhone: draw.docScreen(source, markdown, true) };
}

// The SVG for a file or batch id, or null when it has no preview
async function svgFor(id, registry, probeMedia) {
    const batch = registry.batches.find(b => b.id === id), f = batch ? null : registry.files.find(x => x.id === id);
    const alive = x => x && (!x.expiresAt || x.expiresAt > Date.now());
    let p = null;
    if (alive(batch) && batch.landingPage) {
        const ids = new Set(batch.files), list = registry.files.filter(x => ids.has(x.id));
        if (list.length && list[0].ownerTier !== 0) p = await batchPicture(batch, list);
    } else if (alive(f) && f.ownerTier !== 0) p = await filePicture(f, probeMedia);
    return p && draw.picture({ ...p, host: new URL(publicUrls.PAGE).host, logo: logoUri() });
}

const running = new Map();
let last = Promise.resolve();
// One picture at a time; everybody asking for the same one waits for the same drawing
function get(id, registry, probeMedia) {
    const file = fileOf(id);
    if (fs.existsSync(file)) return Promise.resolve(file);
    if (running.has(id)) return running.get(id);
    if (running.size >= MAX_WAITING || limits.availableBytes() === 0) return Promise.resolve(null);
    const job = last.then(async () => {
        fs.mkdirSync(DIR, { recursive: true });
        const lib = getSharp();
        const svg = lib && await svgFor(id, registry(), probeMedia);
        if (!svg) return null;
        const jpg = await lib(Buffer.from(svg)).flatten({ background: '#03070a' }).jpeg({ quality: 84, chromaSubsampling: '4:4:4', progressive: true }).toBuffer();
        fs.writeFileSync(file + '.tmp', jpg);
        fs.renameSync(file + '.tmp', file);
        return file;
    }).catch(e => { console.error(`[EMBED] No picture for ${id}:`, e.message); return null; }).finally(() => running.delete(id));
    running.set(id, job);
    last = job;
    return job;
}

function remove(id) { if (ID.test(String(id))) try { fs.unlinkSync(fileOf(id)); } catch (e) {} }
// Deletes the pictures whose file or batch is gone; without `registry` all of them
function prune(registry) {
    let names;
    try { names = fs.readdirSync(DIR).filter(x => x.endsWith('.jpg')); } catch (e) { return 0; }
    const keep = new Set(registry ? [...registry.files, ...registry.batches].map(x => x.id) : []);
    const gone = names.filter(x => !keep.has(x.slice(0, -4)));
    for (const x of gone) remove(x.slice(0, -4));
    return gone.length;
}

function route(registry, probeMedia) {
    return async (req, res) => {
        const m = /^([\w-]+)\.jpg$/.exec(req.params.name);
        const file = m && ID.test(m[1]) ? await get(m[1], registry, probeMedia) : null;
        if (!file) return res.set('Cache-Control', 'no-store').status(404).json({ error: 'No preview' });
        res.set('Cache-Control', 'public, max-age=3600').type('image/jpeg');
        res.sendFile(file, { dotfiles: 'allow', cacheControl: false }, err => { if (err && !res.headersSent) res.status(404).end(); });
    };
}

module.exports = { batchTags, batchName, decorate, route, remove, prune, svgFor, useSharp: lib => { sharp = lib; } };
