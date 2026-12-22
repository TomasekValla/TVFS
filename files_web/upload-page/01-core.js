// TVFS upload page - core
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // SERVICE WORKER REGISTRATION
        // ============================================================
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('/sw.js')
                .then(function(reg) { console.log('[TVFS] SW registered, scope:', reg.scope); })
                .catch(function(err) { console.warn('[TVFS] SW registration failed:', err); });
        }

        // ============================================================
        // PWA INSTALL PROMPT
        // Separate modal shown after the cookie picker is dismissed.
        // ============================================================
        var _deferredInstallPrompt = null;
        var _pwaInstalled = (
            window.matchMedia('(display-mode: standalone)').matches ||
            window.navigator.standalone === true
        );

        window.addEventListener('beforeinstallprompt', function(e) {
            e.preventDefault();
            _deferredInstallPrompt = e;
        });

        window.addEventListener('appinstalled', function() {
            _pwaInstalled = true;
            _deferredInstallPrompt = null;
            var overlay = document.getElementById('pwaInstallOverlay');
            if (overlay) overlay.classList.remove('visible');
        });

        function maybeShowInstallNudge() {
            if (_pwaInstalled) return;
            if (!_deferredInstallPrompt) return;
            if (localStorage.getItem('tvfs_install_dismissed') === '1') return;
            var overlay = document.getElementById('pwaInstallOverlay');
            if (overlay) overlay.classList.add('visible');
        }

        document.getElementById('pwaInstallBtn').addEventListener('click', function() {
            if (!_deferredInstallPrompt) return;
            var overlay = document.getElementById('pwaInstallOverlay');
            _deferredInstallPrompt.prompt();
            _deferredInstallPrompt.userChoice.then(function(result) {
                _deferredInstallPrompt = null;
                if (overlay) overlay.classList.remove('visible');
            });
        });

        document.getElementById('pwaInstallDismissBtn').addEventListener('click', function() {
            localStorage.setItem('tvfs_install_dismissed', '1');
            var overlay = document.getElementById('pwaInstallOverlay');
            if (overlay) overlay.classList.remove('visible');
        });

        // ============================================================
        // SHARE TARGET HANDLER
        // When launched via Web Share Target, Android passes files to
        // /share-target which the SW catches, stores in IDB, then
        // redirects here with ?share=1 so we can auto-load them.
        // ============================================================
        var IDB_NAME  = 'tvfs-share';
        var IDB_STORE = 'pending-files';

        function openShareIDB() {
            return new Promise(function(resolve, reject) {
                var req = indexedDB.open(IDB_NAME, 1);
                req.onupgradeneeded = function(e) {
                    var db = e.target.result;
                    if (!db.objectStoreNames.contains(IDB_STORE)) {
                        db.createObjectStore(IDB_STORE, { autoIncrement: true });
                    }
                };
                req.onsuccess = function(e) { resolve(e.target.result); };
                req.onerror   = function()  { reject(req.error); };
            });
        }

        function readAndClearShareIDB() {
            return openShareIDB().then(function(db) {
                return new Promise(function(resolve, reject) {
                    var tx    = db.transaction(IDB_STORE, 'readwrite');
                    var store = tx.objectStore(IDB_STORE);
                    var req   = store.getAll();

                    req.onsuccess = function() {
                        var files = req.result || [];
                        store.clear();
                        tx.oncomplete = function() { db.close(); resolve(files); };
                    };
                    req.onerror = function() { db.close(); reject(req.error); };
                });
            });
        }

        function checkShareTarget() {
            var params = new URLSearchParams(window.location.search);
            if (!params.has('share')) return;

            // Strip the ?share=1 from the URL so reloading doesn't re-trigger
            history.replaceState(null, '', window.location.pathname);

            readAndClearShareIDB().then(function(files) {
                if (!files || files.length === 0) return;
                // Small delay so the rest of the page JS finishes init
                setTimeout(function() {
                    addFiles(files);
                    // Scroll to the file list so the user sees what landed
                    var fl = document.getElementById('fileListSection');
                    if (fl && !document.getElementById('sharedNotice')) {
                        var note = document.createElement('div');
                        note.id = 'sharedNotice';
                        note.setAttribute('role', 'status');
                        note.style.cssText = 'margin:0 0 12px;padding:10px 14px;border-radius:12px;border:1px solid var(--glass-border);background:var(--glass-bg);color:var(--text-secondary);font-size:0.85rem;';
                        note.textContent = (files.length === 1 ? '1 file was' : files.length + ' files were') + ' shared to TVFS from another app. Check the list before you upload.';
                        fl.parentNode.insertBefore(note, fl);
                        var clearBtn = document.getElementById('clearAllBtn');
                        if (clearBtn) clearBtn.addEventListener('click', function () { note.remove(); }, { once: true });
                    }
                    if (fl) fl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }, 200);
            }).catch(function(err) {
                console.warn('[TVFS] Share target IDB read failed:', err);
            });
        }

        // ============================================================
        // CONSTANTS
        // ============================================================
        function clampInt(raw, min, max, fallback) {
            var n = parseInt(raw, 10);
            if (!Number.isFinite(n)) return fallback;
            if (n < min) return min;
            if (n > max) return max;
            return n;
        }

        const DEFAULT_CHUNK_COUNT = 3;               // default parallel streams
        const DEFAULT_CHUNK_SIZE_MB = 30;            // default chunk size (MB)
        const MIN_CHUNK_COUNT = 1;
        const MAX_CHUNK_COUNT = 20;
        const MIN_CHUNK_SIZE_MB = 1;
        const MAX_TOTAL_MB = 100;                    // infra hard limit — total in flight can't reach this
        const CAUTION_TOTAL_MB = 98;                 // total in flight above this (but under 100) gets a caution
        const CHUNK_THRESHOLD = 25 * 1024 * 1024;    // chunk everything above 25MB, regardless of settings
        const MAX_RETRIES = 12;
        const MAX_FILE_SIZE = 10 * 1024 * 1024 * 1024; // 10 GB

        // ── Automatic chunk management ──────────────────────────────────
        // When state.chunkAutoManage is on (the default), chunk size and
        // parallel connection count aren't a fixed number the user picked —
        // they're derived from REAL measured throughput, never a synthetic
        // speed test (that would waste time and data before the actual
        // upload even starts, for no good reason).
        //   size:        96 KB (floor — purely a "don't lose much progress on
        //                a drop" safety net) .. 32 MB (ceiling, ~200 Mbps+)
        //   connections: inverse of size — more (up to the device's own CPU
        //                thread count) when chunks are small and ping hurts
        //                more, fewer (as low as 2) when chunks are large and
        //                already stable enough that the overhead amortizes.
        // The estimate behind a given plan comes from, in order:
        //   1. Real samples from earlier files already sent THIS batch/session
        //      (see UploadStatsEngine.getRecentAvgSpeedMB) — the freshest
        //      real data there is.
        //   2. This device's historical average across every real upload
        //      it's ever completed (UploadStatsEngine.getDeviceAvgSpeedMB).
        //   3. The classic 3×30MB defaults, only when neither exists yet
        //      (the very first chunked upload ever attempted here) — and
        //      that first real transfer becomes the seed for every plan
        //      after it, this session and beyond.
        const AUTO_MIN_CHUNK_BYTES = 96 * 1024;
        const AUTO_MAX_CHUNK_BYTES = 32 * 1024 * 1024;
        const AUTO_SPEED_FLOOR_MBPS = 2;             // at/below this -> smallest chunk
        const AUTO_SPEED_CEIL_MBPS = 200;            // at/above this -> largest chunk
        const AUTO_MIN_CONNECTIONS = 2;

        function autoMaxConnections() {
            var hc = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4;
            return Math.max(AUTO_MIN_CONNECTIONS, Math.min(hc, MAX_CHUNK_COUNT));
        }

        // Logarithmic 0..1 factor — connection speed rarely maps linearly to
        // "how much better is this", so this mirrors the same curve already
        // used for the speed-reactive visuals (see speedToFactor() below).
        function autoSpeedFactor(mbps) {
            if (!mbps || mbps <= AUTO_SPEED_FLOOR_MBPS) return 0;
            if (mbps >= AUTO_SPEED_CEIL_MBPS) return 1;
            return Math.log(mbps / AUTO_SPEED_FLOOR_MBPS) / Math.log(AUTO_SPEED_CEIL_MBPS / AUTO_SPEED_FLOOR_MBPS);
        }

        function computeAutoChunkPlan(mbps, source) {
            var factor = autoSpeedFactor(mbps);
            var maxConn = autoMaxConnections();
            var sizeBytes = Math.round(AUTO_MIN_CHUNK_BYTES + (AUTO_MAX_CHUNK_BYTES - AUTO_MIN_CHUNK_BYTES) * factor);
            var connections = Math.round(maxConn - (maxConn - AUTO_MIN_CONNECTIONS) * factor);
            connections = Math.max(AUTO_MIN_CONNECTIONS, Math.min(maxConn, connections));
            return { sizeBytes: sizeBytes, connections: connections, mbps: mbps, factor: factor, source: source };
        }

        // Called synchronously, once, right at the top of every file that's
        // about to be chunk-uploaded (see uploadChunkedFile()) — no network
        // call involved, so there's nothing to await and no bandwidth spent
        // finding out. Because it's cheap and reads whatever the most recent
        // real data is, later files in a multi-file batch naturally pick up
        // a better estimate than the first one did.
        function establishAutoChunkPlan() {
            var mbps = null, source = null;
            var recentMBs = (typeof UploadStatsEngine !== 'undefined' && UploadStatsEngine.getRecentAvgSpeedMB) ? UploadStatsEngine.getRecentAvgSpeedMB() : null;
            if (recentMBs) {
                mbps = recentMBs * 8; // MB/s -> Mbps
                source = 'session';
            } else {
                var histMBs = (typeof UploadStatsEngine !== 'undefined' && UploadStatsEngine.getDeviceAvgSpeedMB) ? UploadStatsEngine.getDeviceAvgSpeedMB() : null;
                if (histMBs) { mbps = histMBs * 8; source = 'history'; }
            }
            state.autoChunkPlan = (mbps === null)
                ? { sizeBytes: DEFAULT_CHUNK_SIZE_MB * 1024 * 1024, connections: DEFAULT_CHUNK_COUNT, mbps: null, factor: null, source: 'default' }
                : computeAutoChunkPlan(mbps, source);
            renderAutoChunkStatus();
            return state.autoChunkPlan;
        }

        function fmtChunkBytes(bytes) {
            if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(bytes % (1024 * 1024) === 0 ? 0 : 1) + ' MB';
            return Math.round(bytes / 1024) + ' KB';
        }

        function renderAutoChunkStatus(overridePlan) {
            if (!els.chunkAutoStatusText || !state.chunkAutoManage) return;
            // overridePlan lets an in-progress upload push its LIVE per-chunk
            // plan here too (see updateChunkedProgress() in
            // uploadChunkedFile()) — otherwise this shows the file-start
            // estimate from state.autoChunkPlan, which is all that exists
            // before/between uploads.
            var plan = overridePlan || state.autoChunkPlan;
            if (!plan) {
                els.chunkAutoStatusText.textContent = 'No real data yet on this device — the first chunked upload uses the 30 MB × 3 default, then every upload after it (this session and future ones) adapts from there.';
                return;
            }
            var sourceLabel = overridePlan
                ? 'live, this upload'
                : ({ session: 'this session so far', history: "this device's past uploads", default: 'no data yet — using the default' }[plan.source] || 'measured data');
            var speedPart = (typeof plan.mbps === 'number') ? plan.mbps.toFixed(1) + ' Mbps, from ' + sourceLabel : sourceLabel;
            els.chunkAutoStatusText.textContent = 'Currently targeting ' + fmtChunkBytes(plan.sizeBytes) + ' × ' + plan.connections + ' connections (' + speedPart + ').';
        }

        // Chunk size / parallelism come from the live auto plan when
        // "Manage automatically" is on, otherwise from the fixed values the
        // user configured (validated/clamped by the settings-card UI before
        // being saved).
        function getChunkSize() {
            if (state.chunkAutoManage && state.autoChunkPlan) return state.autoChunkPlan.sizeBytes;
            return (state.chunkSizeMB || DEFAULT_CHUNK_SIZE_MB) * 1024 * 1024;
        }
        function getMaxParallelStreams() {
            if (state.chunkAutoManage && state.autoChunkPlan) return state.autoChunkPlan.connections;
            return state.chunkCount || DEFAULT_CHUNK_COUNT;
        }
        function getMaxRetries() {
            return MAX_RETRIES;
        }
        function getChunkTimeout() {
            // Smaller chunk sizes (custom or auto-picked for a weak
            // connection) still deserve some slack; scale gently rather than
            // assuming one universal "weak connection" mode.
            var sizeMB = getChunkSize() / (1024 * 1024);
            return sizeMB <= 5 ? 45000 : 120000;
        }
        function timeoutForChunkBytes(sizeBytes) {
            var sizeMB = sizeBytes / (1024 * 1024);
            return sizeMB <= 5 ? 45000 : 120000;
        }

        // ============================================================
        // COOKIE HELPERS
        // ============================================================
        function setCookie(name, value, days) {
            const d = new Date();
            d.setTime(d.getTime() + (days * 24 * 60 * 60 * 1000));
            document.cookie = name + '=' + value + ';expires=' + d.toUTCString() + ';path=/';
        }

        function getCookie(name) {
            const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
            return match ? match[2] : null;
        }

        function deleteCookie(name) {
            document.cookie = name + '=;expires=Thu, 01 Jan 1970 00:00:00 UTC;path=/';
        }

        // ============================================================
        // WELCOME CARD — hide if already verified
        // ============================================================
        (function() {
            if (document.cookie.split(';').some(function(c) { return c.trim().startsWith('tvfs_verified='); })) {
                var card = document.getElementById('welcomeCard');
                if (card) card.style.display = 'none';
            }
        })();

        // ============================================================
        // STATE
        // ============================================================
        // Each entry: { file: File, customName: string (base without ext), ext: string (with dot, e.g. ".mp4") }
        var selectedFiles = [];
        // Files recorded with the voice recorder, keyed by size + lastModified: the key survives the File re-wrapping done by rename / anonymize
        var voiceNoteKeys = new Set();
        function voiceKey(f) { return f.size + ':' + f.lastModified; }
        var AUDIO_EXT_RE = /\.(mp3|ogg|oga|opus|flac|wav|m4a|aac|wma|aiff?|weba|mka|amr)$/i;
        function isAudioFile(f) { return (f.type || '').indexOf('audio/') === 0 || AUDIO_EXT_RE.test(f.name || ''); }
        // Audio files the user switched to "Voice note" in their row (same key as above, so it survives rename / anonymize)
        var voiceChoiceKeys = new Set();
        // recorder files are always voice notes; other audio files when switched to "Voice note" in their own row
        function isVoiceNote(f) {
            var k = voiceKey(f);
            return voiceNoteKeys.has(k) || (voiceChoiceKeys.has(k) && isAudioFile(f));
        }
        // "Written with AI" of each .md / .txt in the list: 'partly' / 'fully' (absent = no); same key as above
        var aiLevels = new Map();

        // Try to sniff extension from MIME type (basic)
        function extFromMime(mime) {
            if (!mime) return '';
            var map = {
                'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp',
                'image/svg+xml': '.svg', 'image/bmp': '.bmp', 'image/tiff': '.tiff',
                'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov',
                'video/x-msvideo': '.avi', 'video/x-matroska': '.mkv',
                'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/wav': '.wav',
                'audio/flac': '.flac', 'audio/aac': '.aac', 'audio/x-m4a': '.m4a',
                'application/pdf': '.pdf', 'application/zip': '.zip',
                'application/x-tar': '.tar', 'application/gzip': '.gz',
                'application/x-7z-compressed': '.7z', 'application/x-rar-compressed': '.rar',
                'application/json': '.json', 'application/xml': '.xml',
                'text/plain': '.txt', 'text/html': '.html', 'text/css': '.css',
                'text/javascript': '.js', 'text/csv': '.csv',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
                'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx',
            };
            return map[mime] || '';
        }

        function splitNameExt(filename) {
            var dot = filename.lastIndexOf('.');
            if (dot > 0 && dot < filename.length - 1) {
                return { base: filename.slice(0, dot), ext: filename.slice(dot) };
            }
            return { base: filename, ext: '' };
        }

        // the instance name from /api/instance.js (a self-hosted TVFS has its own)
        function tvfsName() {
            return (window.TVFS_INSTANCE && window.TVFS_INSTANCE.name) || 'TomasekValla Filestream System';
        }

        var state = {
            authenticated: false,
            tier: 0,
            pendingPassword: null,
            pendingTier: 0,
            expirationMinutes: 10080, // 7 days
            styledLink: null,
            originalTitle: tvfsName(),
            pwTimeout: null,
            serverRecommended: null,
            manualThreads: null,
            chunkCount: clampInt(localStorage.getItem('tvfs_chunk_count'), MIN_CHUNK_COUNT, MAX_CHUNK_COUNT, DEFAULT_CHUNK_COUNT),
            chunkSizeMB: clampInt(localStorage.getItem('tvfs_chunk_size_mb'), MIN_CHUNK_SIZE_MB, 999, DEFAULT_CHUNK_SIZE_MB),
            chunkAutoManage: localStorage.getItem('tvfs_chunk_auto') !== '0', // default ON — managed automatically unless explicitly turned off
            autoChunkPlan: null, // { sizeBytes, connections, mbps, factor } — (re)computed once per upload batch by establishAutoChunkPlan()
            autoCopyMode: (function() {
                var v = localStorage.getItem('tvfs_autocopy_mode');
                return (v === 'normal' || v === 'off') ? v : 'styled';
            })(), // 'off' | 'normal' | 'styled' — which link (if any) gets auto-copied after upload
            autoCopyPreferTool: localStorage.getItem('tvfs_autocopy_prefer_tool') !== '0', // when a tool link (reader, player, ...) exists too, prefer it over the plain file link — defaults to true (Tool)
            autoCopyImageMode: localStorage.getItem('tvfs_autocopy_image_mode') === 'styled' ? 'styled' : 'normal', // 'normal' | 'styled' — overrides autoCopyMode specifically for images, default normal
            pendingAutoCopyStyled: false,
            uploadMode: 'files',
            uploadStartTime: null,
            lastPing: null,
            lastUsedGB: null,
        };

        function buildTitle(opts) {
            // opts: { uploading, pct, uploadedMB, totalMB, te, eta }
            var base = tvfsName();
            var status = '';
            if (state.authenticated) {
                var ping = state.lastPing !== null ? state.lastPing + ' ms' : '--';
                var gb   = state.lastUsedGB !== null ? state.lastUsedGB + ' GB' : '--';
                var tier = 'tier ' + (typeof state.tier === 'number' && state.tier >= 0 ? state.tier : '?'); // 0 = host
                status = 'Online | ' + ping + ' | ' + gb + ' | ' + tier;
            }
            if (opts && opts.uploading) {
                var uploadPart = opts.pct + '% | ' + opts.uploadedMB + '/' + opts.totalMB + ' MB | ' + opts.te + ' / ' + opts.eta;
                if (status) return '(' + uploadPart + ' | ' + status + ') ' + base;
                return '(' + uploadPart + ') ' + base;
            }
            if (status) return '(' + status + ') ' + base;
            return base;
        }

        function updateTitleStatic() {
            document.title = buildTitle(null);
        }

        // ============================================================
        // ELEMENT REFS
        // ============================================================
        var els = {
            dropZone:      document.getElementById('uploadArea'),
            uploadBtn:     document.getElementById('uploadBtn'),
            uploadLiveControls: document.getElementById('uploadLiveControls'),
            cancelUploadBtn: document.getElementById('cancelUploadBtn'),
            pwInput:       document.getElementById('password'),
            authSection:   document.getElementById('authSection'),
            errorDisplay:  document.getElementById('errorDisplay'),
            progSection:   document.getElementById('progressSection'),
            progFill:      document.getElementById('progressFill'),
            progPct:       document.getElementById('progressPercent'),
            progSize:      document.getElementById('progressSize'),
            progEta:       document.getElementById('progressEta'),
            progElapsed:   document.getElementById('progressElapsed'),
            progStatus:    document.getElementById('progressStatus'),
            perFileProgress: document.getElementById('perFileProgress'),
            resultCard:    document.getElementById('resultCard'),
            resultTitle:   document.getElementById('resultTitle'),
            resultLink:    document.getElementById('resultLink'),
            resultButtons: document.getElementById('resultButtons'),
            batchResults:  document.getElementById('batchResults'),
            copyLinkBtn:   document.getElementById('copyLinkBtn'),
            copyStyledBtn: document.getElementById('copyStyledBtn'),

            themeToggle:   document.getElementById('themeToggle'),
            backendStatus: document.getElementById('backendStatus'),
            pingStatus:    document.getElementById('pingStatus'),
            storageStatus: document.getElementById('storageStatus'),
            fileListSection: document.getElementById('fileListSection'),
            fileList:      document.getElementById('fileList'),
            fileListTitle: document.getElementById('fileListTitle'),
            fileListFooter: document.getElementById('fileListFooter'),
            clearAllBtn:   document.getElementById('clearAllBtn'),
            modeToggle:    document.getElementById('modeToggle'),
            modeFilesBtn:  document.getElementById('modeFilesBtn'),
            modeFoldersBtn: document.getElementById('modeFoldersBtn'),
            modeCreateBtn: document.getElementById('modeCreateBtn'),
            modeTextBtn:   document.getElementById('modeTextBtn'),
            uploadText:    document.getElementById('uploadText'),
            uploadAreaInner: document.getElementById('uploadAreaInner'),
            expiryPills:   document.getElementById('expiryPills'),
            expiryDate:    document.getElementById('expiryDate'),
            chunkCountInput: document.getElementById('chunkCountInput'),
            chunkSizeInput: document.getElementById('chunkSizeInput'),
            chunkMsgBox: document.getElementById('chunkMsgBox'),
            chunkMsgText: document.getElementById('chunkMsgText'),
            chunkExplainText: document.getElementById('chunkExplainText'),
            chunkReadMoreBtn: document.getElementById('chunkReadMoreBtn'),
            chunkManualRow: document.getElementById('chunkManualRow'),
            chunkAutoExplainWrap: document.getElementById('chunkAutoExplainWrap'),
            chunkFixedExplainWrap: document.getElementById('chunkFixedExplainWrap'),
            chunkAutoStatusText: document.getElementById('chunkAutoStatusText'),
            autoCopyTriSwitch: document.getElementById('autoCopyTriSwitch'),
            autoCopyPreferTriSwitch: document.getElementById('autoCopyPreferTriSwitch'),
            autoCopyImageTriSwitch: document.getElementById('autoCopyImageTriSwitch'),
            progSpeedMbps: document.getElementById('progressSpeedMbps'),
            progSpeedAvg: document.getElementById('progressSpeedAvg'),
            cookiePickerOverlay: document.getElementById('cookiePickerOverlay'),
            cookiePickerBtns: document.getElementById('cookiePickerBtns'),
            cookieSkipBtn: document.getElementById('cookieSkipBtn'),
            uploadStatsCard:     document.getElementById('uploadStatsCard'),
            uploadStatsCloseBtn: document.getElementById('uploadStatsCloseBtn'),
        };

        // ============================================================
        // HIDDEN FILE INPUTS
        // ============================================================
        var fileInput = document.createElement('input');
        fileInput.type = 'file';
        fileInput.multiple = true;
        fileInput.style.display = 'none';
        document.body.appendChild(fileInput);

        var folderInput = document.createElement('input');
        folderInput.type = 'file';
        folderInput.webkitdirectory = true;
        folderInput.style.display = 'none';
        document.body.appendChild(folderInput);

        // Two separate capture inputs: photo (rear camera directly) and video
        var cameraPhotoInput = document.createElement('input');
        cameraPhotoInput.type = 'file';
        cameraPhotoInput.accept = 'image/*';
        cameraPhotoInput.capture = 'environment';  // opens rear camera directly
        cameraPhotoInput.style.display = 'none';
        document.body.appendChild(cameraPhotoInput);

        var cameraVideoInput = document.createElement('input');
        cameraVideoInput.type = 'file';
        cameraVideoInput.accept = 'video/*';
        cameraVideoInput.capture = 'environment';  // opens video camera directly
        cameraVideoInput.style.display = 'none';
        document.body.appendChild(cameraVideoInput);

