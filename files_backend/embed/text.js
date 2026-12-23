'use strict';
// The text part of a link preview: the folder tree of a batch with sizes. Chat apps cut long descriptions, so big
// batches stop at `max` characters and say how many files are left.
const NB = '\u00a0'; // normal spaces at the start of a line get dropped

function bytes(b) {
    if (!b) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB', 'TB'], i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
    return (b / Math.pow(1024, i)).toFixed(i ? 1 : 0).replace(/\.0$/, '') + ' ' + u[i];
}

// files: [{ path: 'folder/sub/name.jpg', size }] -> { name, size, dirs, files } with the sizes of folders summed up
function build(files) {
    const node = name => ({ name, size: 0, dirs: new Map(), files: [] });
    const root = node('');
    for (const f of files) {
        const parts = String(f.path).split('/').filter(Boolean);
        let at = root;
        root.size += f.size;
        for (const p of parts.slice(0, -1)) {
            if (!at.dirs.has(p)) at.dirs.set(p, node(p));
            at = at.dirs.get(p);
            at.size += f.size;
        }
        at.files.push({ ...f, name: parts[parts.length - 1] || 'file' });
    }
    return root;
}

// Folders first, in reading order: [{ folder, depth, last: [bool per level], name, size, file? }]
function rows(node, depth = 0, last = []) {
    const kids = [...node.dirs.values(), ...node.files];
    return kids.flatMap((k, i) => {
        const l = [...last, i === kids.length - 1], folder = !!k.dirs;
        return [{ folder, depth, last: l, name: k.name, size: k.size, file: folder ? null : k }, ...(folder ? rows(k, depth + 1, l) : [])];
    });
}

function treeText(files, max = 1500) {
    const all = rows(build(files));
    let out = '', shown = 0;
    for (const r of all) {
        const lead = r.depth ? r.last.slice(1, -1).map(end => (end ? NB.repeat(4) : '│' + NB.repeat(3))).join('') + (r.last[r.depth] ? '└ ' : '├ ') : '';
        const line = lead + (r.folder ? '📁 ' : '') + r.name + ' · ' + bytes(r.size) + '\n';
        if (out.length + line.length > max - 24) break;
        out += line;
        if (!r.folder) shown++;
    }
    return out + (shown < files.length ? `… and ${files.length - shown} more` : '').trimEnd();
}

module.exports = { build, rows, treeText, bytes };
