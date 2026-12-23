'use strict';
// The link preview picture (1920x1080) as SVG: what was shared on the left, a laptop and a phone showing it on the
// right. Chat apps show it about 400-550 px wide, so nothing that matters is smaller than ~34 px.
const font = require('./font');

const W = 1920, H = 1080;
const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DIM = '#9aa6bd', MINT = '#2fffc4';

function text(x, y, s, size, { weight = 400, fill = '#fff', anchor, spacing = 0, mono } = {}) {
    return `<text x="${x}" y="${y}" font-family="${mono ? 'JetBrains Mono, DejaVu Sans Mono, monospace' : 'Inter'}" font-size="${size}" font-weight="${weight}" fill="${fill}"${anchor ? ` text-anchor="${anchor}"` : ''}${spacing ? ` letter-spacing="${spacing}"` : ''} xml:space="preserve">${esc(s)}</text>`;
}
const rect = (x, y, w, h, r, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"${extra}/>`;
const image = (x, y, w, h, uri, fit = 'slice') => `<image x="${x}" y="${y}" width="${w}" height="${h}" href="${uri}" preserveAspectRatio="xMidYMid ${fit}"/>`;

// 24x24 icons in the line style of the players
const ICON = {
    folder: '<path d="M3 7.5C3 6.1 4.1 5 5.5 5h3.3c.7 0 1.3.3 1.8.8L12 7.2h6.5c1.400 0 2.500 1.100 2.500 2.500v7.300c0 1.400-1.100 2.500-2.500 2.500h-13A2.500 2.500 0 0 1 3 17Z" fill="currentColor"/>',
    image: '<rect x="3" y="4.500" width="18" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8.500" cy="9.500" r="1.700" fill="currentColor"/><path d="m4.500 17.500 5-4.800 3.300 3 3-2.800 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    video: '<rect x="3" y="4.500" width="18" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 8.800v6.400l5.400-3.200Z" fill="currentColor"/>',
    audio: '<path d="M9 17.500V6.300l10-2v11" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="6.800" cy="17.500" r="2.600" fill="currentColor"/><circle cx="16.800" cy="15.300" r="2.600" fill="currentColor"/>',
    text: '<path d="M6 3.500h8l4.500 4.500v12.500H6Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 11h6.500M9 14.200h6.500M9 17.300h4" stroke="currentColor" stroke-width="1.800"/>',
    file: '<path d="M6 3.500h8l4.500 4.500v12.500H6Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M13.500 4v4.500H18" fill="none" stroke="currentColor" stroke-width="1.800"/>',
    play: '<path d="M7 5.500c0-1.200 1.300-1.900 2.300-1.300l10 6.500c1 .6 1 2 0 2.600l-10 6.500c-1 .6-2.300-.1-2.300-1.300Z" fill="currentColor"/>',
    clock: '<circle cx="12" cy="12" r="8.500" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7.300V12l3.200 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
};
const COLOR = { folder: '#5cc8ff', image: '#2fffc4', video: '#b083ff', audio: '#ff9ad5', text: '#ffd866', file: '#9aa6bd' };
const icon = (name, x, y, size, color = '#fff') => `<g transform="translate(${x} ${y}) scale(${size / 24})" color="${color}">${ICON[name]}</g>`;

// ── the devices: `screen(w, h)` draws the content in its own coordinates ──
let ids = 0;
function clip(x, y, w, h, r, inner) {
    const id = 'c' + (++ids);
    return `<clipPath id="${id}">${rect(x, y, w, h, r, '#000')}</clipPath><g clip-path="url(#${id})">${rect(x, y, w, h, 0, '#070b12')}<g transform="translate(${x} ${y})">${inner}</g></g>`;
}
function laptop(x, y, w, screen) {
    const h = Math.round(w * 0.625), b = 14;
    return `<ellipse cx="${x + w / 2}" cy="${y + h + 62}" rx="${w * 0.6}" ry="34" fill="url(#shadow)"/>
${rect(x, y, w, h + 10, 26, '#07090c', ' stroke="#39404b" stroke-width="2.500"')}
${clip(x + b, y + b, w - 2 * b, h - 2 * b, 14, screen(w - 2 * b, h - 2 * b))}
<path d="M${x + w / 2 - 62} ${y + b - 1}h124v8a12 12 0 0 1-12 12h-100a12 12 0 0 1-12-12Z" fill="#07090c"/>
<path d="M${x - 58} ${y + h + 6}h${w + 116}v8a22 22 0 0 1-22 22h-${w + 72}a22 22 0 0 1-22-22Z" fill="url(#deck)"/>
<path d="M${x + w / 2 - 84} ${y + h + 6}h168a13 13 0 0 1-13 12h-142a13 13 0 0 1-13-12Z" fill="#8a8793"/>`;
}
function phone(x, y, w, screen) {
    const h = Math.round(w * 2.06), b = 11;
    return `<rect x="${x - 26}" y="${y - 8}" width="${w + 52}" height="${h + 44}" rx="70" fill="#000" opacity=".5" filter="url(#blur)"/>
${rect(x, y, w, h, 48, '#07090c', ' stroke="#4a5260" stroke-width="3"')}
${clip(x + b, y + b, w - 2 * b, h - 2 * b, 38, screen(w - 2 * b, h - 2 * b))}
${rect(x + w / 2 - 38, y + b + 11, 76, 21, 10.5, '#000')}`;
}

// ── left side ──
function title(s, max, y) {
    for (const size of [112, 100, 88, 78, 68]) {
        const sp = -size * 0.032, lines = font.wrap(s, max, size, 800, sp);
        if (lines.length <= 2 || size === 68) {
            if (lines.length > 2) lines.splice(1, lines.length, font.cut(s.slice(lines[0].length).trim(), max, size, 800, sp));
            return { svg: lines.map((l, i) => text(86, y + size * (0.86 + i * 1.06), l, size, { weight: 800, spacing: sp })).join(''), end: y + size * (0.86 + (lines.length - 1) * 1.06 + 0.24) };
        }
    }
}
function pill(x, y, label) {
    const w = font.width(label, 32, 800, 2.5) + 60;
    return rect(x, y, w, 66, 33, 'url(#grad)') + text(x + 30, y + 44.5, label, 32, { weight: 800, fill: '#04101c', spacing: 2.5 });
}
// up to four facts, two in a row
function cards(list, y) {
    const w = 396, h = 146, gap = 22;
    return list.slice(0, 4).map(([label, value, kind], i) => {
        const x = 90 + (i % 2) * (w + gap), cy = y + Math.floor(i / 2) * (h + gap);
        const left = kind ? 100 : 30;
        let size = 56;
        while (size > 34 && font.width(value, size, 800, -1) > w - left - 24) size -= 2;
        return rect(x, cy, w, h, 28, '#ffffff', ' fill-opacity=".065" stroke="#fff" stroke-opacity=".17" stroke-width="2"')
            + (kind ? icon(kind, x + 26, cy + 46, 54, COLOR[kind]) : '')
            + text(x + left, cy + 54, font.cut(label, w - left - 20, 33, 600), 33, { weight: 600, fill: '#aeb9cd' })
            + text(x + left, cy + 114, font.cut(value, w - left - 20, size, 800, -1), size, { weight: 800, spacing: -1 });
    }).join('');
}

function picture({ label, name, sub, facts, foot, host, logo, onLaptop, onPhone }) {
    ids = 0;
    const t = title(name, 820, 190);
    const subline = sub ? text(90, t.end + 44, font.cut(sub, 810, 40, 600), 40, { weight: 600, fill: '#c4cede' }) : '';
    const rows = Math.ceil(Math.min(facts.length, 4) / 2), cardsY = 940 - rows * 168 + 0;
    const lines = [];
    for (let x = -1080; x < W; x += 37) lines.push(`M${x + 1080} 0L${x} 1080`);
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
<linearGradient id="grad"><stop offset="0" stop-color="#00e6bd"/><stop offset=".5" stop-color="#3aa8e8"/><stop offset="1" stop-color="#8455ff"/></linearGradient>
<linearGradient id="deck" x2="0" y2="1"><stop offset="0" stop-color="#dad8df"/><stop offset=".55" stop-color="#b7b4be"/><stop offset="1" stop-color="#8f8c97"/></linearGradient>
<linearGradient id="base" x2=".4" y2="1"><stop offset="0" stop-color="#0a1420"/><stop offset=".5" stop-color="#060a12"/><stop offset="1" stop-color="#05040c"/></linearGradient>
<linearGradient id="fade" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></linearGradient>
<radialGradient id="g1" cx="110" cy="0" r="860" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#00e6bd" stop-opacity=".3"/><stop offset="1" stop-color="#00e6bd" stop-opacity="0"/></radialGradient>
<radialGradient id="g2" cx="1900" cy="1060" r="1050" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#8455ff" stop-opacity=".46"/><stop offset="1" stop-color="#8455ff" stop-opacity="0"/></radialGradient>
<radialGradient id="g3" cx="1250" cy="380" r="800" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#3aa8e8" stop-opacity=".24"/><stop offset="1" stop-color="#3aa8e8" stop-opacity="0"/></radialGradient>
<radialGradient id="shadow"><stop offset="0" stop-color="#000" stop-opacity=".75"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
<filter id="blur" x="-20%" y="-10%" width="140%" height="120%"><feGaussianBlur stdDeviation="20"/></filter>
</defs>
${rect(0, 0, W, H, 0, 'url(#base)')}${rect(0, 0, W, H, 0, 'url(#g1)')}${rect(0, 0, W, H, 0, 'url(#g2)')}${rect(0, 0, W, H, 0, 'url(#g3)')}
<path d="${lines.join('')}" stroke="#fff" stroke-opacity=".03" stroke-width="1.500"/>
${logo ? image(84, 74, 84, 84, logo, 'meet') : ''}${pill(logo ? 190 : 90, 83, label)}
${t.svg}${subline}
${cards(facts, cardsY)}
${icon('clock', 90, 969, 42, MINT)}${text(146, 1003, foot, 36, { weight: 600, fill: '#dfe6f2' })}
${laptop(1010, 150, 800, onLaptop)}
${phone(1560, 392, 292, onPhone)}
${text(1000, 962, host, 34, { weight: 600, fill: '#dfe6f2' })}
${text(1000, 1008, 'naTiVeFS', 36, { weight: 800, fill: '#dfe6f2', spacing: -0.5 })}
</svg>`;
}

// ── what the screens show ──
const bar = (w, name) => rect(0, 0, w, 62, 0, '#0d131d') + `<path d="M0 62H${w}" stroke="#fff" stroke-opacity=".1"/>` + text(24, 42, name, 27, { weight: 800 });

// rows: [{ depth, kind, name, size }]
function treeScreen(rows, more) {
    return (w, h) => {
        const row = 47, fit = Math.floor((h - 76) / row), cutAt = rows.length > fit || more ? fit - 1 : fit;
        const shown = rows.slice(0, cutAt), left = rows.slice(cutAt).filter(r => r.kind !== 'folder').length + more;
        return bar(w, 'Shared files') + shown.map((r, i) => {
            const x = 24 + Math.min(r.depth, 4) * 34, y = 74 + i * row;
            const sw = font.width(r.size, 24, 600), edge = w - 250; // the phone covers the right side
            return (i % 2 ? '' : rect(12, y, w - 24, row, 10, '#ffffff', ' fill-opacity=".04"')) + icon(r.kind, x, y + 8, 31, COLOR[r.kind])
                + text(x + 43, y + 33, font.cut(r.name, edge - x - 43 - sw - 20, 26, r.kind === 'folder' ? 800 : 400), 26, { weight: r.kind === 'folder' ? 800 : 400 })
                + text(edge, y + 32, r.size, 24, { weight: 600, fill: DIM, anchor: 'end' });
        }).join('') + (left > 0 ? text(24, 74 + shown.length * row + 33, `+ ${left} more`, 26, { weight: 600, fill: MINT }) : '');
    };
}
// tiles: [{ kind, uri?, name }]
function tilesScreen(tiles) {
    return (w, h) => {
        const g = 9, s = (w - 3 * g) / 2;
        let out = '';
        for (let i = 0; i < 8; i++) {
            const t = tiles[i], x = g + (i % 2) * (s + g), y = 52 + Math.floor(i / 2) * (s + g);
            if (!t || y > h) break;
            out += clip(x, y, s, s, 16, t.uri
                ? image(0, 0, s, s, t.uri) + (t.kind === 'video' ? `<circle cx="${s / 2}" cy="${s / 2}" r="25" fill="#000" opacity=".55"/>` + icon('play', s / 2 - 14, s / 2 - 15, 30) : '')
                : rect(0, 0, s, s, 0, COLOR[t.kind], ' opacity=".14"') + icon(t.kind, s / 2 - 27, s / 2 - 39, 54, COLOR[t.kind]) + text(s / 2, s - 18, font.cut(t.name, s - 14, 19, 600), 19, { weight: 600, anchor: 'middle', fill: '#dfe6f2' }));
        }
        return out;
    };
}
const controls = (w, y, time) => rect(28, y, w - 56, 8, 4, '#ffffff', ' fill-opacity=".28"') + rect(28, y, (w - 56) * 0.34, 8, 4, 'url(#grad)') + `<circle cx="${28 + (w - 56) * 0.34}" cy="${y + 4}" r="11" fill="#fff"/>`
    + icon('play', 26, y + 22, 34) + (time ? text(76, y + 48, time, 26, { weight: 600 }) : '');
const bigPlay = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#grad)"/>` + icon('play', x - r * 0.52, y - r * 0.56, r * 1.12, '#04101c');

function videoScreen(frame, time) {
    return (w, h) => rect(0, 0, w, h, 0, '#000') + (frame ? image(0, 0, w, h, frame, 'meet') : icon('video', w / 2 - 90, h / 2 - 90, 180, '#2a3344'))
        + rect(0, h - 150, w, 150, 0, 'url(#fade)') + bigPlay(w / 2, h / 2, 62) + controls(w, h - 76, time);
}
function videoPhone(frame, name, meta) {
    return (w) => rect(0, 60, w, 172, 0, '#000') + (frame ? image(0, 60, w, 172, frame, 'slice') : '') + bigPlay(w / 2, 146, 32)
        + font.wrap(name, w - 36, 25, 800).slice(0, 3).map((l, i) => text(18, 276 + i * 31, l, 25, { weight: 800 })).join('')
        + meta.slice(0, 3).map((m, i) => rect(18, 372 + i * 58, w - 36, 48, 14, '#ffffff', ' fill-opacity=".08"') + text(w / 2, 404 + i * 58, font.cut(m, w - 56, 23, 600), 23, { weight: 600, anchor: 'middle', fill: '#dfe6f2' })).join('');
}
const cover = (x, y, s, uri) => clip(x, y, s, s, s * 0.08, uri ? image(0, 0, s, s, uri) : rect(0, 0, s, s, 0, 'url(#grad)') + icon('audio', s * 0.24, s * 0.22, s * 0.52, '#04101c'));
function wave(x, y, w, h, peaks) {
    const step = w / peaks.length;
    return peaks.map((p, i) => { const b = Math.max(6, p * h); return rect((x + i * step).toFixed(1), (y + (h - b) / 2).toFixed(1), (step * 0.58).toFixed(1), b.toFixed(1), (step * 0.29).toFixed(1), i / peaks.length < 0.34 ? 'url(#grad)' : '#ffffff', i / peaks.length < 0.34 ? '' : ' fill-opacity=".3"'); }).join('');
}
function audioScreen({ uri, name, artist, peaks, time }) {
    return (w, h) => {
        const tw = w - 330;
        return (uri ? `<g opacity=".28">${image(-60, -150, w + 120, w + 120, uri)}</g>` : '') + cover(38, 76, 220, uri)
            + font.wrap(name, tw, 40, 800).slice(0, 3).map((l, i) => text(290, 126 + i * 46, l, 40, { weight: 800 })).join('')
            + (artist ? text(290, 282, font.cut(artist, tw, 28, 600), 28, { weight: 600, fill: '#c4cede' }) : '')
            + wave(38, 318, w - 76, 74, peaks) + icon('play', 34, h - 54, 36) + text(86, h - 26, time, 26, { weight: 600 });
    };
}
function audioPhone({ uri, name, artist, time }) {
    return (w) => (uri ? `<g opacity=".3">${image(-160, 0, 600, 600, uri)}</g>` : '') + cover(24, 62, w - 48, uri)
        + font.wrap(name, w - 48, 27, 800).slice(0, 2).map((l, i) => text(24, 334 + i * 33, l, 27, { weight: 800 })).join('')
        + (artist ? text(24, 402, font.cut(artist, w - 48, 22, 600), 22, { weight: 600, fill: '#c4cede' }) : '')
        + rect(24, 430, w - 48, 7, 3.5, '#ffffff', ' fill-opacity=".28"') + rect(24, 430, (w - 48) * 0.34, 7, 3.5, 'url(#grad)') + text(w - 24, 466, time, 20, { weight: 600, fill: DIM, anchor: 'end' })
        + bigPlay(w / 2, 510, 34);
}

// Markdown / text -> the first blocks, wrapped; formatting marks removed, no links or pictures followed
function docScreen(source, markdown, small) {
    return (w, h) => {
        const pad = small ? 20 : 48, base = small ? 20 : 26, max = w - 2 * pad;
        let y = small ? 60 : 44, code = false, out = '';
        for (const raw of source.replace(/^---\n[\s\S]*?\n---\n/, '').split(/\r?\n/)) {
            if (y > h) break;
            if (markdown && /^\s*(```|~~~)/.test(raw)) { code = !code; y += 6; continue; }
            const plain = markdown && !code ? raw.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|~~|`|==/g, '').replace(/\|/g, '  ').trim() : raw.trimEnd();
            if (!plain.trim()) { y += base * 0.55; continue; }
            if (/^\s*[-:|\s]{3,}$/.test(raw)) continue;
            const head = markdown && !code && plain.match(/^(#{1,6})\s+(.*)/), item = markdown && !code && plain.match(/^([-*+]|\d+[.)])\s+(?:\[.\]\s+)?(.*)/), quote = markdown && !code && plain.match(/^>\s*(.*)/);
            const size = head ? base * [1.75, 1.42, 1.2][Math.min(head[1].length, 3) - 1] : base, weight = head ? 800 : 400;
            const x = pad + (item ? base * 1.15 : quote ? base * 0.9 : code ? base * 0.6 : 0);
            const ls = font.wrap((head && head[2]) || (item && item[2]) || (quote && quote[1]) || plain, max - (x - pad), size, weight);
            if (head) y += base * 0.45;
            if (item) out += `<circle cx="${pad + base * 0.4}" cy="${y + size * 0.72}" r="${base * 0.17}" fill="${MINT}"/>`;
            if (quote) out += rect(pad, y, 5, ls.length * size * 1.42, 2.5, 'url(#grad)');
            if (code) out += rect(pad, y - 2, max, ls.length * size * 1.42 + 2, 4, '#ffffff', ' fill-opacity=".07"');
            for (const l of ls) { out += text(x, (y + size).toFixed(1), l, size.toFixed(1), { weight, fill: head ? (head[1].length < 3 ? '#fff' : MINT) : quote || code ? '#aeb9cd' : '#dfe6f2' }); y += size * 1.42; }
            y += base * 0.2;
        }
        return rect(0, 0, w, h, 0, '#0a0f17') + out + rect(0, h - 120, w, 120, 0, 'url(#fade)');
    };
}

module.exports = { picture, treeScreen, tilesScreen, videoScreen, videoPhone, audioScreen, audioPhone, docScreen, COLOR };
