'use strict';
// Public addresses of TVFS, in one place. PAGE is where the upload page, the generated pages (players, readers, batch
// pages) and the API live; CONTENT is where the uploaded files themselves are served. Both default to the old
// files.tomasekvalla.cz; the move to tvfs. / tvfs-usercontent. is a change of TVFS_PUBLIC_URL and TVFS_CONTENT_URL.
const trim = s => String(s).replace(/\/+$/, '');
const PAGE = trim(process.env.TVFS_PUBLIC_URL || 'https://files.tomasekvalla.cz');
const CONTENT = trim(process.env.TVFS_CONTENT_URL || PAGE);

// Every host that is (or was) TVFS: links to them are TVFS links, browser requests from them are TVFS's own.
const HOSTS = [...new Set(['files.tomasekvalla.cz', 'tvfs.tomasekvalla.cz', 'tvfs-usercontent.tomasekvalla.cz',
    new URL(PAGE).host, new URL(CONTENT).host])];
// Origins whose pages may use the API with the login cookie (never the user-content host)
const PAGE_ORIGINS = [...new Set(['https://files.tomasekvalla.cz', 'https://tvfs.tomasekvalla.cz', new URL(PAGE).origin])];

const pageUrl = p => PAGE + (p.startsWith('/') ? p : '/' + p);
const contentUrl = p => CONTENT + (p.startsWith('/') ? p : '/' + p);
// The same file on the page host. Players and readers load their file from their own origin: Web Audio stays silent
// and fetch() fails for a file from another origin without CORS, and the content host sends none on purpose.
const toPage = u => { try { const x = new URL(u); return PAGE + x.pathname + x.search; } catch (e) { return u; } };

module.exports = { PAGE, CONTENT, HOSTS, PAGE_ORIGINS, pageUrl, contentUrl, toPage };
