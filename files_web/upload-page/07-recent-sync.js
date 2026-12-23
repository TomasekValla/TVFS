// TVFS upload page - recent sync
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // RECENTLY UPLOADED  (local-first: tracked purely via localStorage,
        // no server-side history/auth binding needed)
        // ============================================================
        var RECENT_STORAGE_KEY = 'tvfs_recent_uploads';
        var RECENT_MAX_AGE_MS = 31 * 24 * 60 * 60 * 1000; // tier 3 keeps files up to 30 days
        var RECENT_COLLAPSED_COUNT = 3;
        var recentExpanded = false;
        var recentTickTimer = null;

        // ============================================================
        // MULTI-DEVICE SYNC
        // ============================================================
        // /api/status (already polled every 10s by updateStats) piggybacks a
        // cheap "userVersion" integer. When it changes from what we last saw,
        // we ask the server for what changed since our version — a full list
        // ONLY the first time this device ever syncs (no stored version yet),
        // otherwise just the diff. See userSync.js on the backend.
        var SYNC_VERSION_KEY = 'tvfs_user_sync_version';
        window.remotePendingUploads = [];
        var syncInFlight = false;

        function getSyncVersion() {
            var v = parseInt(localStorage.getItem(SYNC_VERSION_KEY), 10);
            return Number.isFinite(v) ? v : 0;
        }
        function setSyncVersion(v) {
            try { localStorage.setItem(SYNC_VERSION_KEY, String(v)); } catch (e) {}
        }

        function applySyncOps(list, ops) {
            ops.forEach(function(op) {
                if (op.type === 'remove') {
                    list = list.filter(function(e) { return e.id !== op.fileId; });
                } else if (op.type === 'add' && op.entry) {
                    // 'add' also covers upserts (e.g. a thumbnail arriving late)
                    list = list.filter(function(e) { return e.id !== op.entry.id; });
                    list.unshift(op.entry);
                }
            });
            return list;
        }

        function syncUserRecentUploads(serverVersion) {
            if (syncInFlight) return;
            var localVersion = getSyncVersion();
            if (localVersion === serverVersion) return; // nothing to do
            syncInFlight = true;

            fetch('/api/user/sync?since=' + localVersion, { credentials: 'include' })
                .then(function(r) { if (!r.ok) throw new Error('sync failed'); return r.json(); })
                .then(function(d) {
                    if (d.mode === 'full') {
                        saveRecentUploads(d.files || []);
                    } else if (d.mode === 'diff' && d.ops && d.ops.length) {
                        saveRecentUploads(applySyncOps(loadRecentUploads(), d.ops));
                    }
                    setSyncVersion(d.version);
                    renderRecentSection();
                })
                .catch(function() { /* try again on the next status poll */ })
                .finally(function() { syncInFlight = false; });
        }

        function loadRecentUploads() {
            try {
                var raw = localStorage.getItem(RECENT_STORAGE_KEY);
                var list = raw ? JSON.parse(raw) : [];
                if (!Array.isArray(list)) return [];
                var cutoff = Date.now() - RECENT_MAX_AGE_MS;
                return list.filter(function(e) { return e && e.uploadedAt && e.uploadedAt > cutoff; });
            } catch (e) { return []; }
        }

        function saveRecentUploads(list) {
            try { localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, 200))); } catch (e) {}
        }

        // Called right after a file finishes uploading — prepends it, so it
        // instantly appears at the top of the list and the oldest visible
        // card quietly slides down into "Show more".
        function addRecentUpload(entry) {
            var list = loadRecentUploads();
            list.unshift(entry);
            saveRecentUploads(list);
            renderRecentSection();
        }

        function recentIconSvg(category) {
            if (category === 'audio') {
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
            }
            if (category === 'video') {
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="14" height="14" rx="2"/><path d="M16 10l6-4v12l-6-4z"/></svg>';
            }
            if (category === 'text' || category === 'file' && false) {
                return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
            }
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
        }

        function fmtCountdown(ms) {
            if (ms <= 0) return null;
            var totalSec = Math.floor(ms / 1000);
            var d = Math.floor(totalSec / 86400);
            var h = Math.floor((totalSec % 86400) / 3600);
            var m = Math.floor((totalSec % 3600) / 60);
            var s = totalSec % 60;
            function pad(n) { return String(n).padStart(2, '0'); }
            return pad(d) + ':' + pad(h) + ':' + pad(m) + ':' + pad(s);
        }

        function recentCopy(text, btnEl) {
            var orig = btnEl.textContent;
            tryClipboardApiCopy(text).catch(function() { return tryExecCommandCopy(text); })
                .then(function() {
                    btnEl.textContent = '✅';
                    setTimeout(function() { btnEl.textContent = orig; }, 1200);
                })
                .catch(function() {});
        }

        // Video thumbnails: grabbing a frame requires actually loading/seeking
        // the <video>, which visibly "jumps" every time the element is
        // recreated. Recently uploaded re-renders fairly often (new upload,
        // error, tab hidden...), so instead of re-mounting <video> each time
        // we extract ONE static frame per link, cache it as a data URL, and
        // reuse a plain <img> after that — no more re-seeking, no flicker.
        var videoThumbCache = {};

        function ensureVideoThumb(link, thumbEl) {
            if (videoThumbCache[link]) {
                thumbEl.innerHTML = '<img src="' + escapeHtmlClient(videoThumbCache[link]) + '" style="width:100%;height:100%;object-fit:cover;" alt="">';
                return;
            }
            if (videoThumbCache[link] === null) return; // extraction already in flight or failed

            videoThumbCache[link] = null; // mark in-flight so concurrent renders don't double-extract

            var v = document.createElement('video');
            v.src = link;
            v.crossOrigin = 'anonymous';
            v.muted = true;
            v.preload = 'metadata';

            var settled = false;
            function cleanup() { v.removeAttribute('src'); v.load(); }

            v.addEventListener('loadedmetadata', function() {
                try { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); }
                catch (e) { v.currentTime = 0; }
            });

            v.addEventListener('seeked', function() {
                if (settled) return;
                settled = true;
                try {
                    var canvas = document.createElement('canvas');
                    canvas.width = v.videoWidth || 160;
                    canvas.height = v.videoHeight || 90;
                    canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
                    var dataUrl = canvas.toDataURL('image/jpeg', 0.7);
                    videoThumbCache[link] = dataUrl;
                    // Update just this thumb in place — no full list re-render needed.
                    var live = document.querySelector('.recent-thumb[data-video-link="' + CSS.escape(link) + '"]');
                    if (live) live.innerHTML = '<img src="' + dataUrl + '" style="width:100%;height:100%;object-fit:cover;" alt="">';
                } catch (e) {
                    delete videoThumbCache[link]; // extraction failed (e.g. CORS) — fall back to icon next time
                } finally {
                    cleanup();
                }
            });

            v.addEventListener('error', function() {
                delete videoThumbCache[link];
                cleanup();
            });
        }

        // The files of one batch are one card: copy, keep or delete all of them, or open it for the single files.
        var openBatches = {};
        function groupBatches(list) {
            var groups = {}, out = [];
            list.forEach(function(e) {
                if (!e.batchId || !e.batchLink) { out.push(e); return; }
                var g = groups[e.batchId];
                if (!g) {
                    g = groups[e.batchId] = { kind: 'batch', id: e.batchId, name: e.batchName, link: e.batchLink, items: [], sortAt: 0 };
                    out.push(g);
                }
                g.items.push(e);
                g.sortAt = Math.max(g.sortAt, e.uploadedAt);
            });
            return out;
        }

        function recentButton(className, title, text, onClick) {
            var b = document.createElement('button');
            b.className = 'recent-copy-btn' + (className ? ' ' + className : '');
            b.title = title;
            b.setAttribute('aria-label', title);
            b.textContent = text;
            b.addEventListener('click', function(e) { onClick(b, e); });
            return b;
        }

        function buildBatchCard(g) {
            var now = Date.now();
            var alive = g.items.filter(function(e) { return !e.expired && !(e.expiresAt && e.expiresAt <= now); });
            var open = !!openBatches[g.id];
            var count = g.items.length + (g.items.length === 1 ? ' file' : ' files');
            var size = g.items.reduce(function(s, e) { return s + (e.size || 0); }, 0);
            var name = g.name || count;
            var wrap = document.createElement('div');
            wrap.className = 'recent-batch' + (open ? ' open' : '');
            var row = document.createElement('div');
            row.className = 'recent-item' + (alive.length ? '' : ' expired');

            var toggle = document.createElement('button');
            toggle.className = 'recent-batch-toggle';
            toggle.setAttribute('aria-expanded', String(open));
            toggle.title = open ? 'Hide the files' : 'Show the files';
            var pic = alive.filter(function(e) { return e.thumbnail; })[0];
            var soonest = alive.length ? Math.min.apply(null, alive.map(function(e) { return e.expiresAt || Infinity; })) : 0;
            toggle.innerHTML = '<span class="recent-thumb">' + (pic
                ? '<img src="' + escapeHtmlClient(pic.thumbnail) + '" loading="lazy" style="width:100%;height:100%;object-fit:cover;" alt="">'
                : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>') + '</span>' +
                '<span class="recent-info"><span class="recent-name" title="' + escapeHtmlClient(name) + '"><span class="recent-chevron">\u25B8</span> ' + escapeHtmlClient(truncateFilename(name)) + '</span>' +
                '<span class="recent-sub">' + (g.name ? count + ' \u00B7 ' : '') + fmtBytes(size) + '</span>' +
                '<span class="recent-sub" data-expires-at="' + (isFinite(soonest) ? soonest : 0) + '">' +
                (alive.length ? 'Will expire in <span class="cd-val">' + (fmtCountdown(soonest - now) || '') + '</span>' : 'Expired') + '</span></span>';
            toggle.addEventListener('click', function() {
                if (open) delete openBatches[g.id]; else openBatches[g.id] = true;
                renderRecentSection();
            });
            row.appendChild(toggle);

            var actions = document.createElement('div');
            actions.className = 'recent-actions';
            var copy = recentButton('', 'Copy the link of the batch', '\uD83D\uDCC4', function(b) { recentCopy(g.link, b); });
            var styled = recentButton('', 'Copy styled link of the batch', '\u2728', function(b) {
                recentCopy('[' + (g.name ? g.name.replace(/[\[\]]/g, '') + ' | ' : '') + count + ' (' + fmtBytes(size) + ')](' + g.link + ')', b);
            });
            copy.disabled = styled.disabled = !alive.length;
            actions.appendChild(copy);
            actions.appendChild(styled);
            var longer = state.tier > 0 && alive.some(function(e) {
                var max = allowedMinutesFor(e.size || 0);
                return isFinite(max) && e.uploadedAt + max * 60000 > e.expiresAt + 60000;
            });
            if (longer) actions.appendChild(recentButton('', 'Keep the whole batch for the maximum length', '\u23F3', function(b) { keepBatchForMax(g, b); }));
            row.appendChild(actions);
            row.appendChild(recentButton('recent-delete-btn', alive.length ? 'Delete the whole batch' : 'Remove the expired batch', '\uD83D\uDDD1\uFE0F', function(b, e) { deleteBatch(g, e.shiftKey); }));
            wrap.appendChild(row);
            if (open) {
                var files = document.createElement('div');
                files.className = 'recent-batch-files';
                g.items.forEach(function(e) { files.appendChild(buildRecentCard(e)); });
                wrap.appendChild(files);
            }
            return wrap;
        }

        function buildRecentCard(item) {
            if (item.kind === 'batch') return buildBatchCard(item);
            var row = document.createElement('div');
            var now = Date.now();

            if (item.kind === 'unfinished') {
                row.className = 'recent-item unfinished';

                var thumb1 = document.createElement('div');
                thumb1.className = 'recent-thumb';
                thumb1.innerHTML = recentIconSvg(null);
                row.appendChild(thumb1);

                var info1 = document.createElement('div');
                info1.className = 'recent-info';
                var pct = (typeof item.bytePct === 'number') ? item.bytePct : (item.totalChunks > 0 ? Math.round((item.completedChunks / item.totalChunks) * 100) : 0);
                var resumeExpiry = item.expiresAt ? fmtCountdown(item.expiresAt - now) : null;
                var resumeSub = pct + '% uploaded — select the file again to resume' +
                    (resumeExpiry ? ' (chunks expire in <span class="cd-val">' + resumeExpiry + '</span>)' : '');
                info1.innerHTML = '<span class="recent-name" title="' + escapeHtmlClient(item.name || 'Unfinished upload') + '">' +
                    escapeHtmlClient(truncateFilename(item.name || 'Unfinished upload')) + '</span>' +
                    '<span class="recent-sub"' + (item.expiresAt ? ' data-expires-at="' + item.expiresAt + '"' : '') + '>' + resumeSub + '</span>';
                row.appendChild(info1);

                var badge1 = document.createElement('span');
                badge1.className = 'recent-badge unfinished-badge';
                badge1.textContent = 'NOT FINISHED';
                row.appendChild(badge1);

                var actions1 = document.createElement('div');
                actions1.className = 'recent-actions';

                var forgetBtn = document.createElement('button');
                forgetBtn.className = 'recent-copy-btn';
                forgetBtn.title = 'Forget locally (chunks stay on server until they expire)';
                forgetBtn.textContent = '✕';
                forgetBtn.addEventListener('click', function() { forgetUnfinishedLocally(item); });
                actions1.appendChild(forgetBtn);

                var deleteBtn1 = document.createElement('button');
                deleteBtn1.className = 'recent-copy-btn recent-delete-btn';
                deleteBtn1.title = 'Delete from server now';
                deleteBtn1.textContent = '🗑️';
                deleteBtn1.addEventListener('click', function(e) { deleteUnfinishedUpload(item, e.shiftKey); });
                actions1.appendChild(deleteBtn1);

                row.appendChild(actions1);
                return row;
            }

            // Same file, but the chunked upload was started on a DIFFERENT
            // device under the same account — no chunks live here to resume
            // from, this is purely "heads up, you left something hanging".
            // It disappears on its own once the server sweeps the manifest
            // (24h after it was started — see upload.js chunk cleanup).
            if (item.kind === 'unfinished-remote') {
                row.className = 'recent-item unfinished';

                var thumbR = document.createElement('div');
                thumbR.className = 'recent-thumb';
                thumbR.innerHTML = recentIconSvg(null);
                row.appendChild(thumbR);

                var pctR = item.totalChunks > 0 ? Math.round((item.receivedChunks / item.totalChunks) * 100) : 0;
                var infoR = document.createElement('div');
                infoR.className = 'recent-info';
                infoR.innerHTML = '<span class="recent-name" title="' + escapeHtmlClient(item.name || 'Unfinished upload') + '">' +
                    escapeHtmlClient(truncateFilename(item.name || 'Unfinished upload')) + '</span>' +
                    '<span class="recent-sub"' + (item.expiresAt ? ' data-expires-at="' + item.expiresAt + '"' : '') + '>' + pctR + '% uploaded from another device — will clear itself in <span class="cd-val">' + (fmtCountdown(item.expiresAt - now) || 'a moment') + '</span></span>';
                row.appendChild(infoR);

                var badgeR = document.createElement('span');
                badgeR.className = 'recent-badge unfinished-badge';
                badgeR.textContent = 'OTHER DEVICE';
                row.appendChild(badgeR);

                var actionsR = document.createElement('div');
                actionsR.className = 'recent-actions';
                var deleteBtnR = document.createElement('button');
                deleteBtnR.className = 'recent-copy-btn recent-delete-btn';
                deleteBtnR.title = 'Delete from server now';
                deleteBtnR.textContent = '🗑️';
                deleteBtnR.disabled = !item.uploadId;
                deleteBtnR.addEventListener('click', function(e) { deleteUnfinishedUpload(item, e.shiftKey); });
                actionsR.appendChild(deleteBtnR);
                row.appendChild(actionsR);
                return row;
            }

            var expired = item.expired || (item.expiresAt && item.expiresAt <= now);
            row.className = 'recent-item' + (expired ? ' expired' : '');

            var thumb = document.createElement('div');
            thumb.className = 'recent-thumb';
            if (!expired && item.thumbnail) {
                // Server-generated AVIF/WebP still — same for every device,
                // no client-side <video> seeking/canvas hack needed anymore.
                thumb.innerHTML = '<img src="' + escapeHtmlClient(item.thumbnail) + '" loading="lazy" style="width:100%;height:100%;object-fit:cover;" alt="">';
            } else if (!expired && item.category === 'image' && item.link) {
                thumb.innerHTML = '<img src="' + escapeHtmlClient(item.link) + '" loading="lazy" style="width:100%;height:100%;object-fit:cover;" alt="">';
            } else if (!expired && item.category === 'video' && item.link) {
                // Fallback for the brief window before the server-side thumbnail
                // is ready (ffmpeg runs async right after upload completes).
                thumb.setAttribute('data-video-link', item.link);
                if (videoThumbCache[item.link]) {
                    thumb.innerHTML = '<img src="' + escapeHtmlClient(videoThumbCache[item.link]) + '" style="width:100%;height:100%;object-fit:cover;" alt="">';
                } else {
                    thumb.innerHTML = recentIconSvg('video');
                    ensureVideoThumb(item.link, thumb);
                }
            } else {
                thumb.innerHTML = recentIconSvg(item.category);
            }
            row.appendChild(thumb);


            var info = document.createElement('div');
            info.className = 'recent-info';
            var nameSpan = '<span class="recent-name" title="' + escapeHtmlClient(item.name || '') + '">' +
                escapeHtmlClient(truncateFilename(item.name || '')) + '</span>';
            var subSpan = '<span class="recent-sub" data-expires-at="' + (item.expiresAt || 0) + '">' +
                (expired ? 'Expired' : (fmtCountdown(item.expiresAt - now) ? 'Will expire in <span class="cd-val">' + fmtCountdown(item.expiresAt - now) + '</span>' : 'Expired')) + '</span>';
            var st = fileStats[item.id];
            var statSpan = st && (st.opens || st.plays)
                ? '<span class="recent-stats" title="Opened / played (each address once per hour)' + (st.bytes ? ', about ' + fmtBytes(st.bytes) + ' sent' : '') + '">👁 ' + (st.opens || 0) + (st.plays ? ' · ▶ ' + st.plays : '') + '</span>' : '';
            info.innerHTML = nameSpan + subSpan + statSpan;
            row.appendChild(info);

            if (expired) {
                var badge = document.createElement('span');
                badge.className = 'recent-badge expired-badge';
                badge.textContent = item.removedEarly ? 'REMOVED EARLY' : 'EXPIRED';
                if (item.removedEarly) badge.title = 'The server ran out of space, so this file was removed before its time';
                row.appendChild(badge);
            }

            var actions = document.createElement('div');
            actions.className = 'recent-actions';

            var copyLinkBtn = document.createElement('button');
            copyLinkBtn.className = 'recent-copy-btn';
            copyLinkBtn.title = 'Copy link';
            copyLinkBtn.textContent = '📄';
            copyLinkBtn.disabled = !!expired;
            copyLinkBtn.addEventListener('click', function() { recentCopy(item.link, copyLinkBtn); });
            actions.appendChild(copyLinkBtn);

            var copyStyledBtn = document.createElement('button');
            copyStyledBtn.className = 'recent-copy-btn';
            copyStyledBtn.title = 'Copy styled link';
            copyStyledBtn.textContent = '✨';
            copyStyledBtn.disabled = !!expired;
            copyStyledBtn.addEventListener('click', function() {
                recentCopy('[' + (item.name || 'file') + '](' + item.link + ')', copyStyledBtn);
            });
            actions.appendChild(copyStyledBtn);

            // Keep max: only when the rules allow more than the file has now
            if (!expired && state.tier > 0 && item.uploadedAt && item.size !== undefined) {
                var maxMin = allowedMinutesFor(item.size || 0);
                if (isFinite(maxMin) && item.uploadedAt + maxMin * 60000 > item.expiresAt + 60000) {
                    var keepBtn = document.createElement('button');
                    keepBtn.className = 'recent-copy-btn';
                    keepBtn.title = 'Keep for the maximum length (' + fmtMinutes(maxMin) + ' from the upload)';
                    keepBtn.textContent = '⏳';
                    keepBtn.addEventListener('click', function() { keepForMax(item, keepBtn); });
                    actions.appendChild(keepBtn);
                }
            }

            row.appendChild(actions);

            var deleteBtn = document.createElement('button');
            deleteBtn.className = 'recent-copy-btn recent-delete-btn';
            deleteBtn.title = expired ? 'Remove the expired page' : 'Delete now';
            deleteBtn.textContent = '🗑️';
            deleteBtn.addEventListener('click', function(e) { deleteFinishedUpload(item, e.shiftKey); });
            actions.appendChild(deleteBtn);

            return row;
        }

        // A NOT FINISHED card must not outlive its upload. The local record is only cleared when the
        // browser hears "complete" back, and a phone that sleeps or switches network right then
        // kept it although the server finished the file ("100% uploaded" next to the done file).
        // So: a record whose upload the server no longer lists as pending (finished, deleted or
        // swept) is dropped, and a record without an upload id (small files) is dropped once a
        // file of the same size finished after it. Returns true when something was dropped.
        function pruneSettledResumes(pending) {
            var pendingIds = {};
            pending.forEach(function(p) { if (p && p.uploadId) pendingIds[p.uploadId] = true; });
            var finished = loadRecentUploads();
            var dropped = false;
            getAllPendingResumes().forEach(function(p) {
                var d = p.data;
                // the server caches its pending list for a few seconds: a just started upload may be missing
                if (Date.now() - d.savedAt < 60 * 1000) return;
                var gone = d.uploadId ? !pendingIds[d.uploadId] && !ownUploadIds[d.uploadId] : finished.some(function(e) {
                    return e.size && e.size === d.size && e.uploadedAt >= d.savedAt;
                });
                if (gone) {
                    try { localStorage.removeItem(p.key); dropped = true; } catch (e) {}
                }
            });
            return dropped;
        }

        function renderRecentSection() {
            refreshFileStats();
            var listEl = document.getElementById('recentList');
            var emptyEl = document.getElementById('recentEmpty');
            var moreBtn = document.getElementById('recentShowMoreBtn');
            if (!listEl) return;

            var finished = loadRecentUploads().map(function(e) {
                e.kind = 'file';
                return e;
            });
            var localResumes = getAllPendingResumes();
            var localUploadIds = {};
            localResumes.forEach(function(p) { if (p.data.uploadId) localUploadIds[p.data.uploadId] = true; });

            var unfinished = localResumes.map(function(p) {
                var item = {
                    kind: 'unfinished',
                    name: p.data.name,
                    uploadId: p.data.uploadId,
                    resumeStorageKey: p.key,
                    completedChunks: (typeof p.data.completedCount === 'number') ? p.data.completedCount : (p.data.completedChunks || []).length,
                    totalChunks: p.data.totalChunks,
                    sortAt: p.data.savedAt,
                    // Chunks live 24h from when this resume was first saved — same
                    // window the server enforces (see chunk cleanup in upload.js).
                    // Surfacing it here mirrors what the "OTHER DEVICE" card already
                    // shows, so the device that actually owns the upload isn't the
                    // only one left guessing when it'll disappear.
                    expiresAt: p.data.savedAt + 24 * 60 * 60 * 1000
                };
                // Auto-managed (dynamic) uploads don't have a totalChunks
                // count until the very last chunk actually lands, so the
                // chunk-ratio math below would show a flat 0% the whole way
                // through. We recorded every chunk's exact byte range locally
                // as it was claimed though, so fall back to a real byte-based
                // percentage instead.
                if (p.data.dynamic && p.data.size) {
                    var doneBytes = 0;
                    if (typeof p.data.doneBytes === 'number') {
                        doneBytes = p.data.doneBytes;
                    } else if (p.data.chunkPlanLog) { // record written by the older client
                        (p.data.completedChunks || []).forEach(function(idx) {
                            var r = p.data.chunkPlanLog[idx];
                            if (r) doneBytes += (r[1] - r[0]);
                        });
                    }
                    item.bytePct = Math.min(100, Math.round((doneBytes / p.data.size) * 100));
                }
                return item;
            });

            // Uploads started on ANOTHER device under the same account —
            // surfaced via /api/status (see syncUserRecentUploads / updateStats).
            // Skip any uploadId we already know locally so we don't show the
            // same paused upload twice from the device that actually owns it.
            var remoteUnfinished = (window.remotePendingUploads || [])
                .filter(function(p) { return !localUploadIds[p.uploadId] && !ownUploadIds[p.uploadId]; })
                .map(function(p) {
                    return {
                        kind: 'unfinished-remote',
                        name: p.filename,
                        uploadId: p.uploadId,
                        receivedChunks: p.receivedChunks,
                        totalChunks: p.totalChunks,
                        expiresAt: p.expiresAt,
                        sortAt: p.createdAt
                    };
                });

            finished.forEach(function(e) { e.sortAt = e.uploadedAt; });

            var all = groupBatches(finished).concat(unfinished).concat(remoteUnfinished).sort(function(a, b) { return b.sortAt - a.sortAt; });

            listEl.innerHTML = '';

            if (all.length === 0) {
                emptyEl.style.display = 'block';
                moreBtn.style.display = 'none';
                return;
            }
            emptyEl.style.display = 'none';

            var visible = recentExpanded ? all : all.slice(0, RECENT_COLLAPSED_COUNT);
            visible.forEach(function(item) { listEl.appendChild(buildRecentCard(item)); });

            if (all.length > RECENT_COLLAPSED_COUNT) {
                moreBtn.style.display = 'block';
                moreBtn.textContent = recentExpanded ? 'Show less' : 'Show more (' + (all.length - RECENT_COLLAPSED_COUNT) + ')';
            } else {
                moreBtn.style.display = 'none';
            }

            // Live countdown ticker for visible, non-expired entries
            clearInterval(recentTickTimer);
            recentTickTimer = setInterval(function() {
                if (document.hidden) return; // nobody sees it; the next tick after showing the tab catches up
                var subs = listEl.querySelectorAll('.recent-sub[data-expires-at]');
                var changed = false;
                subs.forEach(function(sub) {
                    var exp = parseInt(sub.getAttribute('data-expires-at'), 10);
                    if (!exp) return;
                    var left = fmtCountdown(exp - Date.now());
                    if (!left) { changed = true; return; }
                    var valEl = sub.querySelector('.cd-val');
                    if (valEl) { valEl.textContent = left; }
                    else { sub.textContent = 'Will expire in ' + left; }
                });
                if (changed) renderRecentSection();
            }, 1000);
        }

        var recentShowMoreBtnEl = document.getElementById('recentShowMoreBtn');
        if (recentShowMoreBtnEl) {
            recentShowMoreBtnEl.addEventListener('click', function() {
                recentExpanded = !recentExpanded;
                renderRecentSection();
            });
        }

        // Refresh the unfinished-uploads part only when the user actually
        // leaves/backgrounds the page — not on every chunk — so it doesn't
        // spam re-renders during an upload that's progressing just fine.
        document.addEventListener('visibilitychange', function() {
            if (document.hidden) renderRecentSection();
        });

        checkAuth();
        renderRecentSection();

        // Mobile browsers frequently satisfy "reload" (and app-switch-and-back)
        // via the back/forward cache instead of a real re-execution of this
        // script — meaning activeResumeKeys never actually got reset to {},
        // so an upload that was genuinely abandoned stayed marked "active"
        // forever and could never show up as NOT FINISHED. pageshow with
        // event.persisted === true is exactly that bfcache-restore case, so
        // we force a clean slate and re-render whenever it fires.
        window.addEventListener('pageshow', function(e) {
            activeResumeKeys = {};
            renderRecentSection();
        });
        checkShareTarget(); // handle ?share=1 from PWA share target

