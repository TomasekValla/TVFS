'use strict';
// Public addresses of TVFS, in one place. PAGE is where the upload page, the generated pages (players, readers, batch
// pages) and the API live; CONTENT is where the uploaded files themselves are served: the same host unless
// TVFS_CONTENT_URL names another.
const fs = require('fs');
const path = require('path');
// Defaults of one particular instance (addresses, name); a normal installation has no site.js and uses .env only
const site = fs.existsSync(path.join(__dirname, 'site.js')) ? require('./site') : null;
const trim = s => String(s).replace(/\/+$/, '');
const PAGE = trim(process.env.TVFS_PUBLIC_URL || (site ? site.page : 'http://localhost:8080'));
const CONTENT = trim(process.env.TVFS_CONTENT_URL || PAGE);

// Every host that is (or was) TVFS: links to them are TVFS links, browser requests from them are TVFS's own.
// An instance that has moved lists its former hosts in TVFS_OLD_HOSTS.
const ORIGINAL = !!site && ('.' + new URL(PAGE).hostname).endsWith('.' + site.domain);
const OLD_HOSTS = (process.env.TVFS_OLD_HOSTS || (ORIGINAL ? site.oldHosts.join(',') : ''))
    .split(',').map(h => h.trim().toLowerCase()).filter(Boolean);
const OLD_PAGE_HOSTS = ORIGINAL && !process.env.TVFS_OLD_HOSTS ? site.oldPageHosts : [];
const HOSTS = [...new Set([...OLD_HOSTS, new URL(PAGE).host, new URL(CONTENT).host])];
// Origins whose pages may use the API with the login cookie (never the user-content host)
const PAGE_ORIGINS = [...new Set([...OLD_PAGE_HOSTS.map(h => 'https://' + h), new URL(PAGE).origin])];

const pageUrl = p => PAGE + (p.startsWith('/') ? p : '/' + p);
const contentUrl = p => CONTENT + (p.startsWith('/') ? p : '/' + p);
// The same file on the page host. Players and readers load their file from their own origin: Web Audio stays silent
// and fetch() fails for a file from another origin without CORS, and the content host sends none on purpose.
const toPage = u => { try { const x = new URL(u); return PAGE + x.pathname + x.search; } catch (e) { return u; } };

module.exports = { site, ORIGINAL, PAGE, CONTENT, HOSTS, PAGE_ORIGINS, pageUrl, contentUrl, toPage };
