const path = require('path');
const dotenvResult = require('dotenv').config({ path: path.join(__dirname, '.env'), override: true });
if (dotenvResult.error && dotenvResult.error.code === 'ENOENT') {
    console.log('[ENV] no .env file next to the backend; using the environment (Docker env_file)');
} else if (dotenvResult.error) {
    console.warn('⚠️  [ENV] Failed to load .env from', path.join(__dirname, '.env'), dotenvResult.error.message);
} else {
    console.log('🔐 [ENV] Loaded .env from', path.join(__dirname, '.env'), `(TIER1: ${Boolean(process.env.TIER1_USERS)}, TIER2: ${Boolean(process.env.TIER2_USERS)})`);
}

// ─── Global crash safety net ────────────────────────────────────────────
// Registered FIRST, before any other require() below — a synchronous
// throw or an early unhandled rejection while loading one of those modules
// needs a listener that already exists to be caught at all. Logs the full
// error either way; only exits (for a clean PM2 restart) on a genuine
// uncaughtException, not on a rejected promise from a background task.
process.on('unhandledRejection', (reason) => {
    console.error('🔥 Unhandled promise rejection (kept process alive):', reason && reason.stack ? reason.stack : reason);
});
process.on('uncaughtException', (err) => {
    console.error('💥 Uncaught exception:', err && err.stack ? err.stack : err);
    process.exit(1);
});

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const uploadRoutes = require('./upload');
const probeRoutes = require('./probe');
const { router: protectedShareRoutes, INIT_BODY_PATH } = require('./protectedShare');
const instance = require('./instance');
const http = require('http');

// Your own additions to this backend (more routes, sockets) go into extensions.js; TVFS runs without it.
const extensions = require('fs').existsSync(path.join(__dirname, 'extensions.js')) ? require('./extensions') : null;

const app = express();
app.set('trust proxy', 1); // nginx in front; the visitor's address comes from its headers

// Only the pages of TVFS itself may call it from a browser; extensions may name other origins for their own paths
const { PAGE_ORIGINS } = require('./publicUrls');
app.use(cors((req, cb) => cb(null, {
    origin: extensions && extensions.corsPaths.test(req.path) ? [...PAGE_ORIGINS, ...extensions.corsOrigins] : PAGE_ORIGINS,
    credentials: true,
})));
app.use(cookieParser());

// TVFS routes that change something accept browser requests only from the TVFS page itself
// (a foreign site could otherwise log a visitor into another account). The app and the CLI
// send no Origin header.
const TVFS_WRITE_PATHS = /^\/api\/(auth|verify-password|logout(-everywhere|-all)?|upload|file|batch|protected|user|settings|expired|admin)(\/|$)/;
app.use((req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !TVFS_WRITE_PATHS.test(req.path)) return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    let host = null;
    try { host = new URL(origin).host; } catch (e) {}
    if (PAGE_ORIGINS.includes(origin) || (host && host === req.headers.host)) return next();
    return res.status(403).json({ error: 'Cross-site request refused' });
});
// The Users Only upload init has its own, larger body parsers (see protectedShare.js); all other routes keep the defaults
const OWN_PARSERS = new Set([INIT_BODY_PATH, ...(extensions ? extensions.ownParsers : [])]);
const skipFor = (mw) => (req, res, next) => (OWN_PARSERS.has(req.path) ? next() : mw(req, res, next));
app.use(skipFor(express.json()));
app.use(skipFor(express.urlencoded({ extended: true })));

app.post('/share-target', (req, res) => res.redirect(303, '/upload.html?share=1'));
app.get('/share-target', (req, res) => res.redirect(302, '/upload.html'));

app.use('/fonts', express.static(path.join(require('./paths').FILES_WEB_DIR, 'fonts')));

app.use('/api', uploadRoutes);
// only the site nginx reaches these (open counts, 410 pages); the public proxy forwards /api/ only
app.use('/internal', uploadRoutes.internal);
app.use('/api', instance.router);
app.use('/api', probeRoutes);
app.use('/api/protected', protectedShareRoutes);
if (extensions) extensions.mount(app);

// Last error handler: log it, answer with a short JSON error (never a stack trace)
app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : (Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500);
    if (status >= 500) console.error(`[ERROR] ${req.method} ${req.path}:`, err && err.stack ? err.stack : err);
    res.status(status).json({ error: status === 413 ? 'Upload too large' : status >= 500 ? 'Server error' : 'Bad request' });
});

const server = http.createServer(app);
if (extensions) extensions.attach(app, server);

// Expiry cleanup runs in this process on the live registry (the cron copy stays idle meanwhile)
require('./cleanup').startInProcess(uploadRoutes.registryAccess);

const PORT = Number(process.env.TVFS_PORT) || 14150;
server.listen(PORT, '0.0.0.0', () => console.log(`TVFS backend listening on http://0.0.0.0:${PORT}`));