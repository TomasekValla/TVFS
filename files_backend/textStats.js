// Counts for text and Markdown files: what File Check shows for them and what the styled link of a reader says.
// Markdown syntax (heading marks, list bullets, emphasis marks, link targets) is not counted as words.
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 8 * 1024 * 1024; // bigger files get no counts (the readers stop at the same size)
const TEXT_EXT = new Set(['.txt', '.md', '.markdown']);

function isTextFile(name) {
    return TEXT_EXT.has(path.extname(String(name || '')).toLowerCase());
}

function isMarkdown(name) {
    const ext = path.extname(String(name || '')).toLowerCase();
    return ext === '.md' || ext === '.markdown';
}

// Markdown -> roughly the words a reader sees
function markdownWords(text) {
    return text
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')           // links and images: keep the label
        .replace(/^\s{0,3}(#{1,6}|>+|[-*+]|\d+[.)])\s+/gm, '') // heading marks, quotes, bullets, numbers
        .replace(/^\s{0,3}(```|~~~).*$/gm, '')                  // code fence lines
        .replace(/^\s*\|?\s*:?-{3,}.*$/gm, '')                  // table separator rows
        .replace(/\*\*|__|~~|`/g, '')                            // emphasis and code marks
        .replace(/\|/g, ' ');                                    // table cell borders
}

function stats(buf, name) {
    const bom = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
    const text = buf.toString('utf8', bom ? 3 : 0);
    const validUtf8 = Buffer.from(text, 'utf8').equals(bom ? buf.subarray(3) : buf);
    const crlf = (text.match(/\r\n/g) || []).length;
    const lf = (text.match(/\n/g) || []).length - crlf;
    const body = text.replace(/\r\n?/g, '\n');
    const lines = body === '' ? 0 : body.split('\n').length - (body.endsWith('\n') ? 1 : 0);
    const md = isMarkdown(name);
    const words = ((md ? markdownWords(body) : body).match(/[^\s]+/g) || []).filter(w => /[\p{L}\p{N}]/u.test(w)).length;
    const chars = [...body.replace(/\n/g, '')];
    return {
        kind: md ? 'Markdown' : 'Plain text',
        encoding: validUtf8 ? (bom ? 'UTF-8 with BOM' : 'UTF-8') : 'not UTF-8',
        lineEndings: crlf && lf ? 'mixed' : crlf ? 'CRLF (Windows)' : lf ? 'LF' : '—',
        lines,
        words,
        characters: chars.length,
        charactersNoSpaces: chars.filter(c => !/\s/u.test(c)).length,
        readingMinutes: Math.max(words ? 1 : 0, Math.round(words / 200)),
        headings: md ? (body.match(/^\s{0,3}#{1,6}\s/gm) || []).length : undefined,
    };
}

// Counts for a stored file, or null (not a text file, too big, unreadable)
function forFile(file, name) {
    if (!isTextFile(name || file)) return null;
    try {
        const st = fs.statSync(file);
        if (!st.isFile() || st.size > MAX_BYTES) return null;
        return { ...stats(fs.readFileSync(file), name || file), size: st.size };
    } catch { return null; }
}

// " · 1,234 words · 56 lines · 7,890 characters" for a styled link, or ''
function linkSuffix(s) {
    if (!s) return '';
    const n = v => Number(v).toLocaleString('en-US');
    return ` · ${n(s.words)} words · ${n(s.lines)} lines · ${n(s.characters)} characters`;
}

module.exports = { isTextFile, stats, forFile, linkSuffix, MAX_BYTES };
