// What a song says about itself: title, artist, album and the cover picture inside the file.
// Used by the audio player pages, the Users Only player (after login) and the link previews.
const mediaQueue = require('./mediaQueue');
const thumbnails = require('./thumbnails');

const COVER_SIZE = 480;
const TAGS = ['title', 'artist', 'album'];

// { title, artist, album, hasCover }, only what the file has
async function tags(file) {
    const r = await mediaQueue.run('ffprobe', ['-v', 'error',
        '-show_entries', `format_tags=${TAGS}:stream_tags=${TAGS}:stream=codec_type:stream_disposition=attached_pic`, '-of', 'json', file],
        { timeoutMs: 10000, maxBytes: 256 * 1024 });
    const out = {};
    try {
        const d = JSON.parse(r.stdout.toString('utf8')), streams = d.streams || [];
        // Ogg keeps the tags on the audio stream; the title of a cover's stream is not the song's
        const audio = streams.find(s => s.codec_type === 'audio') || {};
        for (const t of [(d.format || {}).tags, audio.tags]) for (const [k, v] of Object.entries(t || {})) {
            const key = k.toLowerCase(), value = String(v).replace(/\s+/g, ' ').trim().slice(0, 200);
            if (TAGS.includes(key) && !out[key] && value) out[key] = value;
        }
        out.hasCover = streams.some(s => s.disposition && s.disposition.attached_pic === 1);
    } catch (e) {}
    return out;
}

// The cover as a square JPEG data: URI, or null
async function cover(file) {
    if (await thumbnails.tooLarge(file)) return null;
    const r = await mediaQueue.run('ffmpeg', ['-v', 'error', '-nostdin', '-threads', '1', '-i', file, '-map', '0:v:0', '-frames:v', '1',
        '-vf', `crop='min(iw,ih)':'min(iw,ih)',scale='min(${COVER_SIZE},iw)':-1`, '-pix_fmt', 'yuvj420p', '-c:v', 'mjpeg', '-q:v', '4', '-f', 'image2pipe', '-'],
        { timeoutMs: 20000, maxBytes: 2 * 1024 * 1024 });
    return r.code === 0 && r.stdout.length ? 'data:image/jpeg;base64,' + r.stdout.toString('base64') : null;
}

async function read(file) {
    try {
        const { hasCover, ...song } = await tags(file);
        song.cover = hasCover ? await cover(file) : null;
        return song;
    } catch (e) { return { cover: null }; }
}

module.exports = { tags, read };
