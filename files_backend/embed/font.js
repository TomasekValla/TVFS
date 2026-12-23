'use strict';
// Text widths from the bundled Inter fonts, so names can be cut and wrapped before the picture is drawn.
const fs = require('fs');
const path = require('path');

const FILES = { 400: 'Inter-Regular.ttf', 600: 'Inter-SemiBold.ttf', 800: 'Inter-ExtraBold.ttf' };
const cache = {};

function load(weight) {
    if (cache[weight]) return cache[weight];
    const b = fs.readFileSync(path.join(__dirname, FILES[weight]));
    const table = {};
    for (let i = 0, n = b.readUInt16BE(4); i < n; i++) table[b.toString('latin1', 12 + i * 16, 16 + i * 16)] = b.readUInt32BE(20 + i * 16);
    const units = b.readUInt16BE(table.head + 18), metrics = b.readUInt16BE(table.hhea + 34);
    let sub = 0;
    for (let i = 0, n = b.readUInt16BE(table.cmap + 2); i < n; i++) {
        const o = table.cmap + b.readUInt32BE(table.cmap + 8 + i * 8);
        if (b.readUInt16BE(o) === 4) sub = o;
    }
    const seg = b.readUInt16BE(sub + 6) / 2, end = sub + 14, start = end + seg * 2 + 2, delta = start + seg * 2, range = delta + seg * 2;
    const glyph = cp => {
        for (let i = 0; i < seg; i++) {
            if (cp > b.readUInt16BE(end + i * 2)) continue;
            const s = b.readUInt16BE(start + i * 2);
            if (cp < s) return 0;
            const r = b.readUInt16BE(range + i * 2), d = b.readUInt16BE(delta + i * 2);
            if (!r) return (cp + d) & 0xffff;
            const g = b.readUInt16BE(range + i * 2 + r + (cp - s) * 2);
            return g ? (g + d) & 0xffff : 0;
        }
        return 0;
    };
    const widths = new Map();
    return (cache[weight] = cp => {
        if (!widths.has(cp)) {
            const g = cp < 0x10000 ? glyph(cp) : 0;
            // not in Inter (Japanese, emoji, ...): drawn with a system font, about one em wide
            widths.set(cp, g ? b.readUInt16BE(table.hmtx + Math.min(g, metrics - 1) * 4) / units : 1);
        }
        return widths.get(cp);
    });
}

function width(text, size, weight = 400, spacing = 0) {
    const w = load(weight);
    let sum = 0;
    for (const ch of String(text)) sum += w(ch.codePointAt(0)) * size + spacing;
    return sum;
}

// Cuts in the middle, so the end of a file name (number, extension) stays readable
function cut(text, max, size, weight = 400, spacing = 0) {
    text = String(text);
    if (width(text, size, weight, spacing) <= max) return text;
    const chars = [...text];
    for (let keep = chars.length - 1; keep > 1; keep--) {
        const tail = Math.min(8, Math.floor(keep / 3));
        const s = chars.slice(0, keep - tail).join('').trimEnd() + '…' + (tail ? chars.slice(-tail).join('') : '');
        if (width(s, size, weight, spacing) <= max) return s;
    }
    return '…';
}

// Wraps at spaces, and inside file names after _ - . ; a longer word is split
function wrap(text, max, size, weight = 400, spacing = 0) {
    const lines = [];
    let line = '';
    for (let part of String(text).split(/(?<=[\s_\-.])/)) {
        if (width((line + part).trimEnd(), size, weight, spacing) <= max) { line += part; continue; }
        if (line.trim()) lines.push(line.trimEnd());
        while (width(part.trimEnd(), size, weight, spacing) > max) {
            let n = [...part].length - 1;
            while (n > 1 && width([...part].slice(0, n).join(''), size, weight, spacing) > max) n--;
            lines.push([...part].slice(0, n).join(''));
            part = [...part].slice(n).join('');
        }
        line = part;
    }
    if (line.trim()) lines.push(line.trimEnd());
    return lines;
}

module.exports = { width, cut, wrap };
