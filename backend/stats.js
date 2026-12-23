'use strict';
// Statistics: opens of a file's link or page (counted from nginx through a mirror request) and plays
// (a signal from the player pages), once per client address and file per hour; plus global numbers
// over the whole history of TVFS.
const dataStore = require('./dataStore');

const HOUR_MS = 3600 * 1000;
const store = dataStore.open('stats.json', () => ({ global: { since: Date.now(), uploads: 0, uploadedBytes: 0, downloadedBytes: 0, opens: 0, plays: 0 }, files: {} }));
if (typeof store.data.global.downloadedBytes !== 'number') store.data.global.downloadedBytes = 0;
const seen = new Map(); // "kind|ip|fileId" -> until

setInterval(() => {
    const now = Date.now();
    for (const [k, until] of seen) if (until <= now) seen.delete(k);
}, 10 * 60 * 1000).unref();

function once(kind, ip, fileId) {
    const key = `${kind}|${ip}|${fileId}`;
    const now = Date.now();
    if ((seen.get(key) || 0) > now) return false;
    if (seen.size > 200000) seen.clear(); // a flood must not grow memory
    seen.set(key, now + HOUR_MS);
    return true;
}

function fileEntry(fileId) {
    const files = store.data.files;
    if (!Object.prototype.hasOwnProperty.call(files, fileId)) files[fileId] = { opens: 0, plays: 0 };
    return files[fileId];
}

function countOpen(fileId, ip) {
    if (!fileId || !once('open', ip, fileId)) return false;
    const e = fileEntry(fileId); e.opens++; e.lastAt = Date.now();
    store.data.global.opens++;
    store.save();
    return true;
}

function countPlay(fileId, ip) {
    if (!fileId || !once('play', ip, fileId)) return false;
    const e = fileEntry(fileId); e.plays++; e.lastAt = Date.now();
    store.data.global.plays++;
    store.save();
    return true;
}

// Bytes sent for one request of a stored file: the asked Range, else the whole file (an estimate:
// a download that is stopped early still counts as asked)
function countDownload(fileId, sizeBytes, rangeHeader) {
    const size = Math.max(0, Number(sizeBytes) || 0);
    let bytes = size;
    const m = /^bytes=(\d*)-(\d*)/.exec(String(rangeHeader || ''));
    if (m && size) {
        if (m[1] === '' && m[2] !== '') bytes = Math.min(size, +m[2]);                       // last N bytes
        else if (m[1] !== '') bytes = Math.max(0, Math.min(size - 1, m[2] === '' ? size - 1 : +m[2]) - +m[1] + 1);
    }
    if (!bytes) return;
    store.data.global.downloadedBytes += bytes;
    if (fileId) { const e = fileEntry(fileId); e.bytes = (e.bytes || 0) + bytes; e.lastAt = Date.now(); }
    store.save();
}

// Once: uploads before the statistics existed, from the request log (complete events and Users Only shares)
function backfillFromLogs(logDir) {
    const g = store.data.global;
    if (g.backfilled) return;
    const fs = require('fs'), path = require('path');
    let uploads = 0, bytes = 0, first = Date.now();
    try {
        for (const name of fs.readdirSync(logDir).filter(n => /^uploads-\d{4}-\d{2}\.jsonl$/.test(n)).sort()) {
            for (const line of fs.readFileSync(path.join(logDir, name), 'utf8').split('\n')) {
                if (!line) continue;
                let e; try { e = JSON.parse(line); } catch (err) { continue; }
                if (e.event === 'complete') { uploads++; bytes += Number(e.size) || 0; }
                else if (e.event === 'protected_share_upload_complete') { uploads += Number(e.fileCount) || 1; bytes += Number(e.totalSize) || 0; }
                else continue;
                const t = Date.parse(e.time); if (t && t < first) first = t;
            }
        }
    } catch (err) { return; }
    // the log already holds the uploads counted since the statistics started, so it replaces them
    g.uploads = uploads; g.uploadedBytes = bytes; g.since = Math.min(g.since || Date.now(), first); g.backfilled = true;
    store.saveNow();
}

function countUpload(bytes) {
    store.data.global.uploads++;
    store.data.global.uploadedBytes += Math.max(0, Number(bytes) || 0);
    store.save();
}

function forFiles(ids) {
    const out = {};
    for (const id of ids) if (Object.prototype.hasOwnProperty.call(store.data.files, id)) out[id] = { opens: store.data.files[id].opens, plays: store.data.files[id].plays, bytes: store.data.files[id].bytes || 0 };
    return out;
}

function global() { return { ...store.data.global }; }

// Per-file numbers of files that are gone are kept for 13 months (as long as a 410 page can live)
function prune(aliveIds) {
    const cutoff = Date.now() - 13 * 30 * 24 * HOUR_MS;
    let n = 0;
    for (const [id, e] of Object.entries(store.data.files)) if (!aliveIds.has(id) && (e.lastAt || 0) < cutoff) { delete store.data.files[id]; n++; }
    if (n) store.save();
}

module.exports = { countOpen, countPlay, countUpload, countDownload, backfillFromLogs, forFiles, global, prune, saveNow: store.saveNow };
