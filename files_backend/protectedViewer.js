// The viewers of TVFS Users Only shares. The page behind the link is only a login gate: it says nothing about
// the file (link previews and strangers see the same empty page). The viewer itself is built per request and
// sent by protectedShare.js to a logged-in user.
const fs = require('fs');
const path = require('path');
const publicUrls = require('./publicUrls');
const audioPlayer = require('./audioPlayer');
const videoPlayer = require('./videoPlayer');
const songInfo = require('./songInfo');

const FONTS = publicUrls.pageUrl('/fonts/fonts.css');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
const fill = (html, values) => html.replace(/__([A-Z_]+?)__/g, (all, key) => key in values ? values[key] : all);
const size = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';

// Everything a chat app may show about a Users Only link
const PREVIEW_TAGS = `<meta name="description" content="Log in to TVFS to open this.">
<meta property="og:site_name" content="TVFS">
<meta property="og:title" content="TVFS Users Only">
<meta property="og:description" content="Log in to TVFS to open this.">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#00e6bd">`;

const gatePage = (shareId, index) => fill(read('protected-viewer.html'), {
    PREVIEW_TAGS, FONTS, SHARE_ID: JSON.stringify(shareId), INDEX: String(Number(index)),
});

const songs = new Map(); // tags and cover per file, the last 50
function song(file) {
    if (!songs.has(file)) {
        if (songs.size >= 50) songs.delete(songs.keys().next().value);
        songs.set(file, songInfo.read(file));
    }
    return songs.get(file);
}

// readers: { text, md } page generators of upload.js
async function viewerPage({ file, url, backUrl, readers }) {
    const name = path.basename(file.relativePath);
    if (file.category === 'text' || file.category === 'md') return readers[file.category](url, name, false, true);
    if (file.category === 'audio') return audioPlayer.generateAudioPlayerHtml(url, name, { ...file.audio, song: await song(file.path) }, backUrl, true);
    if (file.category === 'video') return videoPlayer.buildHtml({ videoUrl: url, originalName: name, meta: {}, size: file.size, backUrl, usersOnly: true });
    if (file.category === 'image') return fill(read('protected-image.html'), { FONTS, NAME: esc(name), URL: esc(url), BACK: esc(backUrl), SIZE: size(file.size) });
    return null;
}

module.exports = { PREVIEW_TAGS, gatePage, viewerPage };
