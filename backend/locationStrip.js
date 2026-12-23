// Removes the GPS location from uploaded photos and videos (on by default; the uploader can keep it).
// Only the location goes: camera model, time and everything else stay. The file is edited in place with
// bytes of the same length, so nothing is re-encoded, the size does not change and a download that has
// already started still reads a valid file.
//   Photos (JPEG, HEIC/AVIF, WebP, PNG, TIFF...): the EXIF GPS block is emptied, right away.
//   Videos up to 1 GB (MP4 / MOV / 3GP): the location atoms are renamed to "free" (ignored by every
//   player), in a queue that runs one file at a time, after the rest of the work.
'use strict';

const fs = require('fs');

const VIDEO_MAX = 1024 * 1024 * 1024;
// photos keep EXIF near the start; HEIC may put it a little further in
const PHOTO_SCAN = 4 * 1024 * 1024;

// ─── EXIF (TIFF structure, shared by every photo format) ──────────────────────

// Empties the GPS IFD of a TIFF block at `t` in `buf`. Returns true when something was removed.
function wipeExifGps(buf, t) {
    if (t + 8 > buf.length) return false;
    const order = buf.toString('latin1', t, t + 2);
    if (order !== 'II' && order !== 'MM') return false;
    const le = order === 'II';
    const u16 = o => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
    const u32 = o => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
    if (u16(t + 2) !== 42) return false;
    const ifd0 = t + u32(t + 4);
    if (ifd0 + 2 > buf.length) return false;
    const n = u16(ifd0);
    for (let i = 0; i < n; i++) {
        const e = ifd0 + 2 + i * 12;
        if (e + 12 > buf.length) return false;
        if (u16(e) !== 0x8825) continue; // GPSInfo pointer
        const gps = t + u32(e + 8);
        if (gps + 2 > buf.length) return false;
        const count = u16(gps);
        const size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
        let changed = false;
        for (let k = 0; k < count; k++) {
            const g = gps + 2 + k * 12;
            if (g + 12 > buf.length) break;
            const type = u16(g + 2), cnt = u32(g + 4);
            const bytes = (size[type] || 1) * cnt;
            // values longer than 4 bytes (coordinates, timestamps) live elsewhere: zero them too
            if (bytes > 4) {
                const off = t + u32(g + 8);
                if (off + bytes <= buf.length) buf.fill(0, off, off + bytes);
            }
            buf.fill(0, g, g + 12);
            changed = true;
        }
        // an empty GPS block: readers find no location in it
        if (le) buf.writeUInt16LE(0, gps); else buf.writeUInt16BE(0, gps);
        return changed || count > 0;
    }
    return false;
}

// Every EXIF block in the first part of a photo: "Exif\0\0" followed by a TIFF header (JPEG APP1, HEIC Exif
// item, WebP EXIF chunk) or a bare TIFF header at the very start (TIFF / DNG).
function stripPhoto(filePath) {
    const fd = fs.openSync(filePath, 'r+');
    try {
        const len = Math.min(fs.fstatSync(fd).size, PHOTO_SCAN);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, 0);
        let changed = false;
        if (len > 4 && (buf.toString('latin1', 0, 4) === 'II*\0' || buf.toString('latin1', 0, 4) === 'MM\0*')) {
            changed = wipeExifGps(buf, 0) || changed;
        }
        // PNG keeps EXIF in an eXIf chunk without the "Exif\0\0" prefix
        const png = buf.indexOf('eXIf', 0, 'latin1');
        if (png > 4 && buf.readUInt32BE(png - 4) > 8) changed = wipeExifGps(buf, png + 4) || changed;
        for (let at = buf.indexOf('Exif\0\0', 0, 'latin1'); at >= 0; at = buf.indexOf('Exif\0\0', at + 6, 'latin1')) {
            changed = wipeExifGps(buf, at + 6) || changed;
        }
        if (changed) fs.writeSync(fd, buf, 0, len, 0);
        return changed;
    } finally {
        fs.closeSync(fd);
    }
}

// ─── MP4 / MOV ────────────────────────────────────────────────────────────────

// Reads the boxes of [start, end) in the file and calls fn(type, start, size, headerSize) for each.
function eachBox(fd, start, end, fn) {
    const h = Buffer.alloc(16);
    let pos = start;
    while (pos + 8 <= end) {
        fs.readSync(fd, h, 0, 16, pos);
        let size = h.readUInt32BE(0), head = 8;
        const type = h.toString('latin1', 4, 8);
        if (size === 1) { size = Number(h.readBigUInt64BE(8)); head = 16; }
        else if (size === 0) size = end - pos;
        if (size < head || pos + size > end) return;
        if (fn(type, pos, size, head) === false) return;
        pos += size;
    }
}

const LOCATION_KEY = 'com.apple.quicktime.location';

// Renames the location atoms inside moov to "free". Returns how many were removed.
function stripVideo(filePath) {
    const fd = fs.openSync(filePath, 'r+');
    let removed = 0;
    const free = Buffer.from('free', 'latin1');
    const rename = at => { fs.writeSync(fd, free, 0, 4, at + 4); removed++; };
    try {
        const total = fs.fstatSync(fd).size;
        const walk = (start, end, depth) => {
            if (depth > 6) return;
            eachBox(fd, start, end, (type, pos, size, head) => {
                const body = pos + head;
                if (type === '\u00a9xyz' || type === 'loci') { rename(pos); return; }
                if (type === 'moov' || type === 'udta' || type === 'trak') { walk(body, pos + size, depth + 1); return; }
                // "meta" in udta is a full box (4 bytes of version/flags) in MP4, a plain container in QuickTime
                if (type === 'meta') {
                    const peek = Buffer.alloc(8);
                    fs.readSync(fd, peek, 0, 8, body);
                    const full = peek.readUInt32BE(0) === 0 && !/^[a-z]{4}$/i.test(peek.toString('latin1', 4, 8));
                    stripAppleKeys(fd, full ? body + 4 : body, pos + size, rename);
                }
            });
        };
        walk(0, total, 0);
    } finally {
        fs.closeSync(fd);
    }
    return removed;
}

// QuickTime metadata: "keys" names the entries, "ilst" holds their values by 1-based index.
function stripAppleKeys(fd, start, end, rename) {
    const locIdx = new Set();
    let ilst = null;
    eachBox(fd, start, end, (type, pos, size, head) => {
        if (type === 'keys') {
            const b = Buffer.alloc(Math.min(size, 64 * 1024));
            fs.readSync(fd, b, 0, b.length, pos);
            let p = head + 8, idx = 1;
            const n = b.readUInt32BE(head + 4);
            for (let i = 0; i < n && p + 8 <= b.length; i++, idx++) {
                const klen = b.readUInt32BE(p);
                if (klen < 8) break;
                const name = b.toString('latin1', p + 8, p + klen);
                if (name.startsWith(LOCATION_KEY)) locIdx.add(idx);
                p += klen;
            }
        } else if (type === 'ilst') {
            ilst = [pos + head, pos + size];
        }
    });
    if (!ilst || locIdx.size === 0) return;
    const h = Buffer.alloc(8);
    let pos = ilst[0];
    while (pos + 8 <= ilst[1]) {
        fs.readSync(fd, h, 0, 8, pos);
        const size = h.readUInt32BE(0);
        if (size < 8) return;
        if (locIdx.has(h.readUInt32BE(4))) rename(pos);
        pos += size;
    }
}

// ─── queue for videos ─────────────────────────────────────────────────────────

const queue = [];
let running = false;

function runQueue() {
    if (running) return;
    const job = queue.shift();
    if (!job) return;
    running = true;
    // setImmediate: every request and timer waiting now goes first (lowest priority)
    setImmediate(() => {
        try {
            if (fs.existsSync(job.path)) {
                const n = stripVideo(job.path);
                if (n) console.log(`📍 [LOCATION] removed ${n} location entr${n === 1 ? 'y' : 'ies'} from ${job.name}`);
            }
        } catch (e) {
            console.warn(`⚠️  [LOCATION] ${job.name}: ${e.message}`);
        }
        running = false;
        // a short pause between files keeps the disk free for uploads and downloads
        setTimeout(runQueue, 250).unref();
    });
}

// What the file really is, from its first bytes (browsers send .mov / .heic often without a media type).
function sniff(filePath, category) {
    const h = Buffer.alloc(12);
    const fd = fs.openSync(filePath, 'r');
    try { fs.readSync(fd, h, 0, 12, 0); } finally { fs.closeSync(fd); }
    if (h.toString('latin1', 4, 8) === 'ftyp') {
        // HEIC / AVIF photos are ISO media files too
        return /^(heic|heix|heim|heis|hevc|mif1|msf1|avif|avis)$/.test(h.toString('latin1', 8, 12)) ? 'image' : 'video';
    }
    if (h[0] === 0xff && h[1] === 0xd8) return 'image';
    if (h.toString('latin1', 0, 4) === '\x89PNG' || (h.toString('latin1', 0, 4) === 'RIFF' && h.toString('latin1', 8, 12) === 'WEBP') ||
        h.toString('latin1', 0, 4) === 'II*\0' || h.toString('latin1', 0, 4) === 'MM\0*') return 'image';
    return category;
}

// Called once a file is stored. keep: the uploader asked to keep the location.
function afterUpload(filePath, category, name, keep) {
    if (keep) return;
    try {
        category = sniff(filePath, category);
        if (category === 'image') {
            if (stripPhoto(filePath)) console.log(`📍 [LOCATION] removed from ${name}`);
        } else if (category === 'video') {
            const size = fs.statSync(filePath).size;
            if (size <= VIDEO_MAX) { queue.push({ path: filePath, name }); runQueue(); }
        }
    } catch (e) {
        console.warn(`⚠️  [LOCATION] ${name}: ${e.message}`);
    }
}

// "1", "true", "on", "keep" from a form field or JSON body
function wantsKeep(v) {
    return v === true || v === 1 || /^(1|true|on|yes|keep)$/i.test(String(v || ''));
}

module.exports = { afterUpload, wantsKeep, stripPhoto, stripVideo, VIDEO_MAX };
