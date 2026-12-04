// TVFS upload page - upload
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // UPLOAD FLOW
        // ============================================================
        els.uploadBtn.addEventListener('click', function() {
            if (!state.authenticated) { checkPassword(); return; }
            if (selectedFiles.length === 0) return showError('Select files first');

            if (typeof isTvfsOnlyModeActive === 'function' && isTvfsOnlyModeActive()) {
                var protFiles = selectedFiles.map(function (sf) { return sf.file; });
                return uploadProtectedShare(protFiles, false);
            }

            var pw = getPassword();
            if (!state.authenticated && !pw) return showError('Password required');
            uploadAll();
        });

        // Per-file list of a long batch: it scrolls on its own and keeps the file being uploaded in view.
        // After the user scrolls it, following pauses for a few seconds so it does not fight them.
        var perFileUserScrollT = 0;
        var perFileAutoScrolling = false;
        function perFileEdges() {
            var l = els.perFileProgress;
            var scrolls = l.scrollHeight > l.clientHeight + 2;
            l.classList.toggle('scrolls', scrolls);
            l.classList.toggle('more-above', scrolls && l.scrollTop > 2);
            l.classList.toggle('more-below', scrolls && l.scrollTop + l.clientHeight < l.scrollHeight - 2);
        }
        function perFileScrollInit() {
            var l = els.perFileProgress;
            l.scrollTop = 0;
            if (!l.dataset.scrollHooked) {
                l.dataset.scrollHooked = '1';
                l.addEventListener('scroll', function() {
                    perFileEdges();
                    if (!perFileAutoScrolling) perFileUserScrollT = Date.now();
                }, { passive: true });
                l.addEventListener('scrollend', function() { perFileAutoScrolling = false; });
                ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(function(ev) {
                    l.addEventListener(ev, function() { perFileAutoScrolling = false; perFileUserScrollT = Date.now(); }, { passive: true });
                });
            }
            perFileUserScrollT = 0;
            perFileEdges();
        }
        function perFileFollow(i) {
            var l = els.perFileProgress;
            var row = document.getElementById('pf-row-' + i);
            if (!row || l.scrollHeight <= l.clientHeight + 2) return;
            if (Date.now() - perFileUserScrollT < 4000) return;
            // the active row sits in the third line: the faded top edge only covers rows that are done
            var anchor = row;
            for (var k = 0; k < 2 && anchor.previousElementSibling; k++) anchor = anchor.previousElementSibling;
            var top = anchor.getBoundingClientRect().top - l.getBoundingClientRect().top + l.scrollTop;
            var target = Math.max(0, Math.min(top, l.scrollHeight - l.clientHeight));
            if (Math.abs(target - l.scrollTop) < 1) return;
            var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            perFileAutoScrolling = true;
            l.scrollTo({ top: target, behavior: reduce ? 'auto' : 'smooth' });
            // browsers without scrollend: stop treating scroll events as ours after the animation
            setTimeout(function() { perFileAutoScrolling = false; }, 700);
        }

        async function uploadAll() {
            var files = selectedFiles.map(function(e) { return e.file; });
            var password = getPassword();
            var expirationMinutes = state.expirationMinutes;
            var isMulti = files.length > 1;

            resetUploadUI();
            resetUploadControl();
            els.uploadBtn.disabled = true;
            showUploadLiveControls();
            els.progSection.style.display = 'flex';
            var uploadSessionStartT = Date.now();
            UploadStatsEngine.start();

            // Per-file progress bars (for multi-file)
            if (isMulti) {
                els.perFileProgress.innerHTML = '';
                els.perFileProgress.classList.add('visible');
                for (var p = 0; p < files.length; p++) {
                    var pfRow = document.createElement('div');
                    pfRow.className = 'per-file-row';
                    pfRow.id = 'pf-row-' + p;

                    var pfName = document.createElement('span');
                    pfName.className = 'per-file-name';
                    pfName.textContent = files[p].name;
                    pfName.title = files[p].name;

                    var pfTrack = document.createElement('div');
                    pfTrack.className = 'per-file-track';
                    var pfFill = document.createElement('div');
                    pfFill.className = 'per-file-fill pending';
                    pfFill.id = 'pf-fill-' + p;
                    pfTrack.appendChild(pfFill);

                    var pfStatus = document.createElement('span');
                    pfStatus.className = 'per-file-status';
                    pfStatus.id = 'pf-status-' + p;
                    pfStatus.textContent = 'wait';

                    pfRow.appendChild(pfName);
                    pfRow.appendChild(pfTrack);
                    pfRow.appendChild(pfStatus);
                    els.perFileProgress.appendChild(pfRow);
                }
                perFileScrollInit();
            }

            var batchId = null;
            if (isMulti) {
                try {
                    var initBody = { expirationMinutes: expirationMinutes };
                    if (password) initBody.password = password;
                    var r = await fetch('/api/upload/batch/init', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(initBody),
                        credentials: 'include'
                    });
                    if (!r.ok) {
                        var errData = await r.json();
                        throw new Error(errData.error || 'Batch init failed');
                    }
                    var d = await r.json();
                    batchId = d.batchId;
                } catch (e) {
                    els.uploadBtn.disabled = false;
                    hideUploadLiveControls();
                    els.progSection.style.display = 'none';
                    resetSpeedVisuals();
                    UploadStatsEngine.hide();
                    return showError(e.message);
                }
            }

            var results = [];
            var totalBytesAll = 0;
            for (var t = 0; t < files.length; t++) totalBytesAll += files[t].size;
            var bytesUploadedSoFar = 0;

            for (var i = 0; i < files.length; i++) {
                await waitWhilePaused();
                if (uploadControl.killed) break;

                // Update overall progress header
                var overallPct = totalBytesAll > 0 ? Math.round((bytesUploadedSoFar / totalBytesAll) * 100) : 0;
                els.progStatus.textContent = isMulti
                    ? 'Uploading file ' + (i + 1) + '/' + files.length + ' — overall ' + overallPct + '%'
                    : 'Uploading...';

                // Mark per-file active
                var pfFillEl = document.getElementById('pf-fill-' + i);
                var pfStatusEl = document.getElementById('pf-status-' + i);
                if (pfFillEl) { pfFillEl.className = 'per-file-fill active'; }
                if (pfStatusEl) pfStatusEl.textContent = '0%';
                perFileFollow(i);

                try {
                    var result = await uploadSingleFile(files[i], password, expirationMinutes, batchId, i, files.length, function(filePct, fileBytes) {
                        // Per-file progress callback
                        if (pfFillEl) pfFillEl.style.width = filePct + '%';
                        if (pfStatusEl) pfStatusEl.textContent = Math.round(filePct) + '%';

                        // Overall progress
                        var overallBytes = bytesUploadedSoFar + fileBytes;
                        var overall = totalBytesAll > 0 ? (overallBytes / totalBytesAll) * 100 : 0;
                        els.progFill.style.width = overall + '%';
                        els.progPct.textContent = Math.round(overall) + '%';
                        if (isMulti) els.progStatus.textContent = 'Uploading file ' + (i + 1) + '/' + files.length + ' — overall ' + Math.round(overall) + '%';
                    });
                    results.push(Object.assign({ originalName: files[i].name }, result));
                    bytesUploadedSoFar += files[i].size;

                    // Mark per-file done
                    if (pfFillEl) { pfFillEl.className = 'per-file-fill done'; pfFillEl.style.width = '100%'; }
                    if (pfStatusEl) pfStatusEl.textContent = '✓';
                } catch (e) {
                    // Mark per-file failed
                    if (pfFillEl) { pfFillEl.className = 'per-file-fill failed'; }
                    if (pfStatusEl) pfStatusEl.textContent = '✗';
                    results.push({ error: e.message, fileName: files[i].name, originalName: files[i].name });
                }

                // Once killed, don't bother starting any remaining files in this
                // batch — each would just round-trip to the server and fail.
                if (uploadControl.killed) break;
            }

            if (isMulti) {
                // Complete batch
                try {
                    var completeBody = { batchId: batchId };
                    if (password) completeBody.password = password;
                    var cr = await fetch('/api/upload/batch/complete', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(completeBody),
                        credentials: 'include'
                    });
                    var cd = await cr.json();
                    if (!cr.ok) throw new Error(cd.error || 'Batch complete failed');
                    showBatchResult(cd, results);
                } catch (e) {
                    showError('Batch complete failed: ' + e.message);
                }
            } else {
                var single = results[0];
                if (single.error) {
                    showError(single.error);
                } else {
                    try {
                        showSingleResult(single);
                    } catch (e) {
                        console.error('showSingleResult failed:', e);
                        showError('Upload finished, but the result view failed to render. Your file is safe — link: ' + (single.link || 'unknown'));
                    }
                }
            }

            notifyUploadsDone(results);

            els.uploadBtn.disabled = false;
            hideUploadLiveControls();
            els.progSection.style.display = 'none';
            resetSpeedVisuals();
            updateTitleStatic();
            var hadSuccess = results.some(function(r) { return !r.error; });
            if (hadSuccess) {
                UploadStatsEngine.finish(totalBytesAll, (Date.now() - uploadSessionStartT) / 1000);
            } else {
                UploadStatsEngine.hide();
            }
            if (uploadControl.killed) renderRecentSection();
            selectedFiles = [];
            renderFileList();
        }

        // ============================================================
        // SINGLE FILE UPLOAD (standard or chunked)
        // ============================================================
        async function uploadSingleFile(file, password, expirationMinutes, batchId, fileIndex, totalFiles, onProgress) {
            if (file.size > CHUNK_THRESHOLD) {
                return await uploadChunkedFile(file, password, expirationMinutes, batchId, fileIndex, totalFiles, onProgress);
            } else {
                return await uploadStandardFile(file, password, expirationMinutes, batchId, fileIndex, totalFiles, onProgress);
            }
        }

        // ============================================================
        // STANDARD UPLOAD (< 25MB)
        // ============================================================
        function uploadStandardFile(file, password, expirationMinutes, batchId, fileIndex, totalFiles, onProgress) {
            return new Promise(function(resolve, reject) {

                // Standard (non-chunked) uploads aren't literally resumable —
                // but we still want a reload/crash mid-upload to show up as a
                // NOT FINISHED card instead of silently vanishing. So we save
                // a lightweight "started, 0% persisted" marker and clear it
                // on success/failure, same as the chunked path does.
                var thisResumeKey = resumeKey(file);
                activeResumeKeys[thisResumeKey] = true;
                saveResume(file, null, new Set(), 1, batchId, expirationMinutes);

                var formData = new FormData();
                formData.append('file', file);
                if (password) formData.append('password', password);
                formData.append('anonymize', 'false'); // handled client-side via File rename
                formData.append('removeTimestamp', state.tier >= 2 ? 'true' : 'false');
                formData.append('expirationMinutes', expirationMinutes);
                if (batchId) formData.append('batchId', batchId);
                if (isVoiceNote(file)) formData.append('voiceNote', '1');
                if (wantsAiFlag(file)) formData.append('aiGenerated', wantsAiFlag(file));

                var xhr = new XMLHttpRequest();
                // This single request is left alone by Pause (it always finishes
                // what's already sending); Kill can still abort it.
                var untrackXhr = trackXhr(xhr);
                var startT = Date.now();
                var peakSpeed = 0;
                var speedSamples = [];
                var avgBaselineTime = null, avgBaselineBytes = null;
                var lastRenderT = 0;
                var lastKnownSpeedMB = 0;

                xhr.upload.addEventListener('progress', function(e) {
                    if (!e.lengthComputable) return;
                    var isFinal = e.loaded >= e.total;
                    var nowT = Date.now();
                    if (!isFinal && nowT - lastRenderT < statsRenderIntervalMs(lastKnownSpeedMB)) return;
                    lastRenderT = nowT;
                    var pct = (e.loaded / e.total) * 100;
                    if (onProgress) onProgress(pct, e.loaded);

                    els.progSize.textContent = fmtBytes(e.loaded) + ' / ' + fmtBytes(e.total);

                    var elapsed = (Date.now() - startT) / 1000;
                    var teStr = fmtTime(elapsed);
                    if (els.progElapsed) els.progElapsed.textContent = 'TE: ' + teStr;
                    // Same guard as the chunked path: don't show a speed/ETA
                    // estimate from a near-instant first tick — wait for a
                    // bit of elapsed time and a meaningful amount of data.
                    if (elapsed > 0.5 && e.loaded > 256 * 1024) {
                        var speedB = e.loaded / elapsed;
                        var speedMB = speedB / (1024 * 1024);
                        lastKnownSpeedMB = speedMB;
                        speedSamples.push(speedMB);
                        peakSpeed = Math.max(peakSpeed, speedMB);
                        var remaining = (e.total - e.loaded) / speedB;
                        var eta = isFinite(remaining) ? fmtTime(remaining) : '--';
                        var etaStr = 'ETA: ' + eta;
                        els.progEta.textContent = fmtSpeedMBs(speedMB) + ' • ' + etaStr;
                        updateSpeedVisuals(speedMB);
                        UploadStatsEngine.feedSpeed(speedMB);

                        // AVG starts sampling 2s into the upload so the first,
                        // noisy instant-speed readings don't skew it.
                        if (avgBaselineTime === null && elapsed >= 2) {
                            avgBaselineTime = elapsed;
                            avgBaselineBytes = e.loaded;
                        }
                        if (els.progSpeedMbps) els.progSpeedMbps.textContent = fmtSpeedMbps(speedMB);
                        if (els.progSpeedAvg) {
                            if (avgBaselineTime !== null && (elapsed - avgBaselineTime) > 0) {
                                var avgMB = ((e.loaded - avgBaselineBytes) / (elapsed - avgBaselineTime)) / (1024 * 1024);
                                els.progSpeedAvg.textContent = 'AVG: ' + fmtSpeedMBs(avgMB);
                            } else {
                                els.progSpeedAvg.textContent = 'AVG: -- MB/s';
                            }
                        }
                        document.title = buildTitle({
                            uploading: true,
                            pct: Math.round(pct),
                            uploadedMB: (e.loaded/(1024*1024)).toFixed(1),
                            totalMB: (e.total/(1024*1024)).toFixed(1),
                            te: teStr,
                            eta: eta
                        });
                    } else {
                        els.progEta.textContent = 'Calculating…';
                        document.title = buildTitle({
                            uploading: true,
                            pct: Math.round(pct),
                            uploadedMB: (e.loaded/(1024*1024)).toFixed(1),
                            totalMB: (e.total/(1024*1024)).toFixed(1),
                            te: teStr,
                            eta: 'Calculating…'
                        });
                    }
                });

                xhr.onload = function() {
                    untrackXhr();
                    if (xhr.status === 200) {
                        try {
                            var d = JSON.parse(xhr.responseText);
                            clearResume(file);
                            delete activeResumeKeys[thisResumeKey];
                            resolve(d);
                        } catch(e) { reject(new Error('Bad server response')); }
                    } else {
                        delete activeResumeKeys[thisResumeKey];
                        try {
                            var e = JSON.parse(xhr.responseText);
                            reject(new Error(e.error || e.message || 'Upload failed'));
                        } catch(e2) { reject(new Error('Error ' + xhr.status)); }
                    }
                };

                xhr.onerror = function() {
                    untrackXhr();
                    delete activeResumeKeys[thisResumeKey];
                    reject(new Error('Network error'));
                };

                xhr.onabort = function() {
                    untrackXhr();
                    delete activeResumeKeys[thisResumeKey];
                    reject(new Error('Upload killed'));
                };

                xhr.open('POST', '/api/upload');
                xhr.withCredentials = true;
                xhr.send(formData);
            });
        }

        // ============================================================
        // CHUNKED UPLOAD (>= 25MB)
        // ============================================================
        async function uploadChunkedFile(file, password, expirationMinutes, batchId, fileIndex, totalFiles, onProgress) {
            // Auto plan is (re)established here, per FILE, from whatever real
            // data exists at this exact moment (this session's own samples so
            // far, else this device's history, else the safe default) — no
            // synthetic test, so later files in a batch naturally benefit from
            // real numbers earlier files just produced.
            //
            // In auto mode this ISN'T just a one-time-per-file decision either:
            // chunk size AND parallel connection count both keep adapting for
            // the rest of this upload too, from this file's own live measured
            // speed the moment a real sample exists (see currentAutoPlan() /
            // claimNext() / maybeGrowWorkers() below). Only retry/timeout
            // policy stays fixed for the lifetime of THIS upload once it
            // starts.
            var isDynamic = state.chunkAutoManage;
            if (isDynamic) establishAutoChunkPlan();
            var chunkSize = getChunkSize();       // fixed mode: the actual size used. auto mode: just the file-start estimate.
            var maxParallel = getMaxParallelStreams();
            var maxRetries = getMaxRetries();
            var totalChunks = isDynamic ? null : Math.ceil(file.size / chunkSize);

            function currentAutoPlan() {
                // Prefer THIS file's own live measured speed the moment we
                // have a real sample from it — the freshest signal there is.
                // Falls back to the plan established at file start (this
                // session so far / device history / default) until that
                // first real sample lands. Size AND connections both come
                // from this one call, together, so they always move as a
                // matched pair the way the physical reasoning behind them
                // intends (smaller chunks <-> more connections, and vice
                // versa) rather than drifting independently.
                if (lastKnownSpeedMB > 0) {
                    return computeAutoChunkPlan(lastKnownSpeedMB * 8, 'live'); // MB/s -> Mbps
                }
                return state.autoChunkPlan || { sizeBytes: DEFAULT_CHUNK_SIZE_MB * 1024 * 1024, connections: DEFAULT_CHUNK_COUNT, mbps: null, factor: null };
            }
            function currentAutoSizeBytes() {
                return currentAutoPlan().sizeBytes;
            }
            function currentParallelTarget() {
                // Fixed mode: never changes once the upload starts. Auto
                // mode: the worker pool actually grows/shrinks toward this
                // live value as the upload goes (see spawnWorker() /
                // maybeGrowWorkers() below).
                if (!isDynamic) return parallelCount;
                var plan = currentAutoPlan();
                return state.manualThreads !== null ? Math.min(state.manualThreads, plan.connections) : plan.connections;
            }

            // Mark this file's resume slot as "active in this tab" so it never
            // shows up as a NOT FINISHED card in Recently uploaded while it's
            // genuinely still uploading right now.
            var thisResumeKey = resumeKey(file);
            activeResumeKeys[thisResumeKey] = true;

            // claimedRanges is authoritative for "what byte range does index N
            // cover" regardless of mode — fixed mode fills it upfront (every
            // chunk is chunkSize anyway), auto mode fills it lazily as each
            // chunk is actually claimed (live-sized, so only knowable then).
            var claimedRanges = new Map(); // index -> {start, end}
            var pendingRedoClaims = [];    // auto mode only: exact ranges from a previous session that never got confirmed
            var nextOffset = 0, nextIndex = 0; // auto mode cursor for brand-new chunks
            var planRuns = [];                 // auto mode: run-length encoded plan [[sizeBytes, count], ...] (what gets persisted)

            if (!isDynamic) {
                for (var fi = 0; fi < totalChunks; fi++) {
                    var fStart = fi * chunkSize;
                    var fEnd = Math.min(fStart + chunkSize, file.size);
                    claimedRanges.set(fi, { start: fStart, end: fEnd });
                }
            }

            // ── Resume check ───────────────────────────────────────────
            // A resume record only applies if it matches the CURRENT mode —
            // switching Fixed<->Auto between sessions isn't something we try
            // to reconcile, we just start that file over cleanly instead
            // (same as any other mismatch, e.g. a changed fixed chunk size).
            var resumeData = loadResume(file);
            var uploadId;
            var skippedChunks = new Set();
            var resumeModeMatches = !!resumeData && (!!resumeData.dynamic === isDynamic);
            var resumeUsable = resumeModeMatches && (isDynamic || resumeData.totalChunks === totalChunks);

            if (resumeUsable) {
                // Ask server if this uploadId is still alive
                try {
                    var statusR = await fetch('/api/upload/status/' + resumeData.uploadId, {
                        credentials: 'include'
                    });
                    if (statusR.ok) {
                        var statusData = await statusR.json();
                        if (statusData.active) {
                            var serverReceived = new Set(statusData.receivedChunks || resumeData.completedChunks || []);
                            var resumeOk = true;

                            if (isDynamic) {
                                // Replay the exact byte ranges the earlier attempt had
                                // planned - confirmed ones are skipped, unconfirmed ones
                                // are redone with their ORIGINAL boundaries so reassembly
                                // still lines up byte-for-byte.
                                var logRanges = decodePlan(resumeData, file.size);
                                if (!logRanges) {
                                    resumeOk = false;
                                } else {
                                    // SAFETY: every chunk the server holds must map to a byte
                                    // range we know. If it doesn't (local record is older than
                                    // the server's state), continuing would re-use an index
                                    // with different bytes - the server would keep the old data
                                    // and the file would come out corrupt. Start clean instead.
                                    serverReceived.forEach(function(idx) { if (!logRanges.has(idx)) resumeOk = false; });
                                }
                                if (resumeOk) {
                                    var maxIdx = -1, maxEnd = 0;
                                    logRanges.forEach(function(range, idx) {
                                        claimedRanges.set(idx, range);
                                        if (idx > maxIdx) maxIdx = idx;
                                        if (range.end > maxEnd) maxEnd = range.end;
                                        if (serverReceived.has(idx)) {
                                            skippedChunks.add(idx);
                                        } else {
                                            pendingRedoClaims.push({ index: idx, start: range.start, end: range.end, isLast: range.end >= file.size });
                                        }
                                    });
                                    nextIndex = maxIdx + 1;
                                    nextOffset = maxEnd;
                                    planRuns = rangesToRuns(logRanges);
                                }
                            } else {
                                skippedChunks = serverReceived;
                            }

                            if (resumeOk) {
                                uploadId = resumeData.uploadId;
                                setResumed();
                                var statusEl = document.getElementById('progressStatus');
                                if (statusEl) statusEl.textContent = 'Resuming — ' + skippedChunks.size + (isDynamic ? '' : ('/' + totalChunks)) + ' chunks already uploaded';
                            } else {
                                console.warn('[resume] saved plan does not match the server state - starting this file over cleanly');
                                claimedRanges.clear(); skippedChunks = new Set(); pendingRedoClaims.length = 0;
                                nextIndex = 0; nextOffset = 0; planRuns = [];
                                // best effort: free the unusable server-side remains
                                try { fetch('/api/upload/chunks/' + resumeData.uploadId, { method: 'DELETE', credentials: 'include' }).catch(function() {}); } catch (e) {}
                            }
                        }
                    }
                } catch(e) {}
            }

            if (!uploadId) {
                // Fresh init
                var initBody = {
                    filename: file.name,
                    fileSize: file.size,
                    mimeType: file.type || 'application/octet-stream',
                    expirationMinutes: expirationMinutes,
                    uploadMode: chunkSize / (1024 * 1024) <= 5 ? 'weak' : 'safe'
                };
                // Fixed mode knows its exact chunk count upfront. Auto mode
                // doesn't (sizes are picked live) — the server figures the
                // total out on its own once it sees the chunk we flag as last.
                if (!isDynamic) initBody.totalChunks = totalChunks;
                if (password) initBody.password = password;
                if (batchId) initBody.batchId = batchId;
                if (isVoiceNote(file)) initBody.voiceNote = true;
                if (wantsAiFlag(file)) initBody.aiGenerated = wantsAiFlag(file);

                var initR = await fetch('/api/upload/init', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(initBody),
                    credentials: 'include'
                });
                if (!initR.ok) {
                    var initErr = await initR.json();
                    throw new Error(initErr.error || 'Init failed');
                }
                var initData = await initR.json();
                uploadId = initData.uploadId;
            }

            uploadControl.uploadId = uploadId;
            ownUploadIds[uploadId] = true;
            if (uploadControl.killed) throw new Error('Upload killed');

            var hadExistingResumeRecord = !!resumeData;

            // state.manualThreads is a currently-unused override hook (always
            // null today, nothing sets it) — when it's unset, parallelCount is
            // simply maxParallel: the configured count in fixed mode, or auto
            // mode's FILE-START estimate, used only as the worker pool's
            // STARTING size (see currentParallelTarget() below for how it
            // evolves live from here in auto mode). There used to be a
            // hardcoded "serverRecommended = 3" floor here that silently
            // capped every upload at 3 parallel streams regardless of what
            // maxParallel actually said — including auto mode's higher
            // connection counts on slow links, exactly the case that cap was
            // most wrong for. Removed.
            var parallelCount = state.manualThreads !== null ? Math.min(state.manualThreads, maxParallel) : maxParallel;

            function persistResumeState() {
                saveResume(file, uploadId, completedChunks, totalChunks, batchId, expirationMinutes, isDynamic, isDynamic ? planRuns : null, (typeof uploadedBytes === 'number') ? uploadedBytes : 0);
            }

            // Persist a resume marker RIGHT NOW — don't wait for the first
            // chunk to land. Normal mode uses (by default) 30MB chunks, which
            // can easily take longer than someone's patience on a slow mobile
            // connection; without this, reloading before chunk #1 finishes
            // left nothing in localStorage at all, so the upload silently
            // vanished instead of showing up as NOT FINISHED.
            //
            // EXCEPTION: if a resume record already existed for this file but
            // the resume attempt failed (server no longer recognizes the old
            // uploadId, so we fell back to a fresh init), don't overwrite it
            // here. Doing so would immediately stomp real prior progress
            // (e.g. "45% uploaded") with a blank 0%-and-freshly-timestamped
            // record before a single new chunk has actually landed. Leave the
            // old record alone — it'll either get replaced by the very next
            // successful chunk save below, or age out naturally on its own
            // original schedule if nothing more ever uploads.
            var resumeAttemptFailed = hadExistingResumeRecord && uploadId !== resumeData.uploadId;
            var startTime = Date.now();
            var uploadActualStartTime = Date.now(); // tracks real upload wall time (excludes offline gaps)
            var completedChunks = new Set(skippedChunks); // track ALL done chunks for resume saves
            var completedCount = skippedChunks.size;
            var failedCount = 0;
            var totalRetries = 0;
            var peakSpeed = 0;
            var speedSamples = [];
            var avgBaselineTime = null, avgBaselineBytes = null;
            var lastRenderT = 0;
            var lastKnownSpeedMB = 0;
            // Pre-credit skipped bytes so progress starts correctly
            var uploadedBytes = Array.from(skippedChunks).reduce(function(acc, idx) {
                var r = claimedRanges.get(idx);
                return acc + (r ? (r.end - r.start) : 0);
            }, 0);
            // Baseline bytes NOT counted towards this session's throughput —
            // resumed/skipped bytes were transferred in a previous session
            // (or aren't real network activity at all), so including them
            // would make the speed estimate meaningless.
            var sessionBaselineBytes = uploadedBytes;
            if (!resumeAttemptFailed) {
                persistResumeState();
            }
            var chunkQueue = isDynamic ? null : Array.from({ length: totalChunks }, function(_, i) { return i; })
                .filter(function(i) { return !skippedChunks.has(i); });
            var hasError = false;
            var firstError = null;
            var failedChunks = new Map();
            var bytesInFlight = new Map();

            // Unified "get the next piece of work" for both modes — fixed
            // mode just drains the precomputed index queue, auto mode drains
            // any resumed-but-unconfirmed ranges first, then generates fresh
            // ranges live, sized from whatever's the freshest real speed
            // signal at THIS exact moment (see currentAutoSizeBytes above).
            function claimNext() {
                if (!isDynamic) {
                    if (chunkQueue.length === 0) return null;
                    var idx = chunkQueue.shift();
                    var r = claimedRanges.get(idx);
                    return { index: idx, start: r.start, end: r.end, isLast: idx === totalChunks - 1 };
                }
                if (pendingRedoClaims.length > 0) return pendingRedoClaims.shift();
                if (nextOffset >= file.size) return null;
                var size = currentAutoSizeBytes();
                var start = nextOffset;
                var end = Math.min(start + size, file.size);
                var index = nextIndex;
                nextOffset = end;
                nextIndex++;
                claimedRanges.set(index, { start: start, end: end });
                var runSz = end - start, lastRun = planRuns[planRuns.length - 1];
                if (lastRun && lastRun[0] === runSz) lastRun[1]++; else planRuns.push([runSz, 1]);
                persistResumeState(); // record the plan the moment it's decided, not just on completion (tiny now: runs, not per-chunk maps)
                return { index: index, start: start, end: end, isLast: end >= file.size };
            }

            function getSmoothedBytes() {
                var inFlight = 0;
                bytesInFlight.forEach(function(v) { inFlight += v; });
                return uploadedBytes + inFlight;
            }

            function updateChunkedProgress(force) {
                var nowT = Date.now();
                var isDone = getSmoothedBytes() >= file.size;
                if (!force && !isDone && nowT - lastRenderT < statsRenderIntervalMs(lastKnownSpeedMB)) return;
                lastRenderT = nowT;
                var smoothBytes = getSmoothedBytes();
                var filePct = Math.min((smoothBytes / file.size) * 100, 100);
                if (onProgress) onProgress(filePct, smoothBytes);

                els.progSize.textContent = fmtBytes(smoothBytes) + ' / ' + fmtBytes(file.size);

                var elapsed = (Date.now() - startTime) / 1000;
                var teStr = fmtTime(elapsed);
                if (els.progElapsed) els.progElapsed.textContent = 'TE: ' + teStr;

                // Real throughput for THIS session: completed + in-flight bytes,
                // excluding whatever was already credited from a resumed upload.
                // (Using only fully-completed chunks here — like the old code did —
                // meant speed stayed at exactly 0 until the first ~30MB chunk
                // finished, and the ETA was computed against a 1-byte/sec floor
                // in the meantime, which is what produced the absurd initial ETA.)
                var transferredThisSession = smoothBytes - sessionBaselineBytes;
                var effectiveElapsed = (Date.now() - uploadActualStartTime) / 1000;
                var remainingBytes = file.size - smoothBytes;
                var etaStr;

                // Don't trust the estimate until we have a real sample to work
                // with — wait for a bit of elapsed time AND a meaningful amount
                // of actual data moved, otherwise show "Calculating…" instead
                // of a wildly noisy (or near-infinite) number.
                if (effectiveElapsed > 0.5 && transferredThisSession > 256 * 1024) {
                    var speedB = transferredThisSession / effectiveElapsed;
                    var speedMB = speedB / (1024 * 1024);
                    lastKnownSpeedMB = speedMB;
                    speedSamples.push(speedMB);
                    peakSpeed = Math.max(peakSpeed, speedMB);
                    var remaining = remainingBytes / speedB;
                    etaStr = isFinite(remaining) && remaining > 0 ? fmtTime(remaining) : '--';
                    els.progEta.textContent = fmtSpeedMBs(speedMB) + ' • ETA: ' + etaStr;
                    updateSpeedVisuals(speedMB);
                    UploadStatsEngine.feedSpeed(speedMB);
                    // Settings-card "Currently targeting…" line was easy to
                    // misread as a one-time file-start estimate even though
                    // the actual size/connections were already moving live —
                    // push the real live plan there too so it visibly tracks.
                    if (isDynamic) renderAutoChunkStatus(currentAutoPlan());

                    // AVG starts sampling 2s into this upload session so the
                    // first, noisy instant-speed readings don't skew it.
                    if (avgBaselineTime === null && effectiveElapsed >= 2) {
                        avgBaselineTime = effectiveElapsed;
                        avgBaselineBytes = transferredThisSession;
                    }
                    if (els.progSpeedMbps) els.progSpeedMbps.textContent = fmtSpeedMbps(speedMB);
                    if (els.progSpeedAvg) {
                        if (avgBaselineTime !== null && (effectiveElapsed - avgBaselineTime) > 0) {
                            var avgMB = ((transferredThisSession - avgBaselineBytes) / (effectiveElapsed - avgBaselineTime)) / (1024 * 1024);
                            els.progSpeedAvg.textContent = 'AVG: ' + fmtSpeedMBs(avgMB);
                        } else {
                            els.progSpeedAvg.textContent = 'AVG: -- MB/s';
                        }
                    }
                } else {
                    etaStr = 'Calculating…';
                    els.progEta.textContent = etaStr;
                }

                document.title = buildTitle({
                    uploading: true,
                    pct: Math.round(filePct),
                    uploadedMB: (smoothBytes/(1024*1024)).toFixed(1),
                    totalMB: (file.size/(1024*1024)).toFixed(1),
                    te: teStr,
                    eta: etaStr
                });
            }

            // ── Adaptive back-pressure (shared by every worker of THIS upload) ──────
            // A flaky link used to make all N workers retry in lock-step: network
            // errors were retried with no delay at all (navigator.onLine can stay
            // true on a dead wifi), HTTP 429/5xx burned the retry budget, and
            // once the budget was gone the whole upload was aborted. Now:
            //   - transient problems (network, timeout, 429, 408, 502-504, CF 52x) are
            //     NOT failures: they open a shared, jittered, exponentially growing
            //     "everybody wait" window (honouring Retry-After) ...
            //   - ... and halve the connection count (AIMD); it creeps back up by one
            //     after every 6 clean chunks, so we stop hammering a link that is
            //     already struggling.
            var backoffUntil = 0, transientStreak = 0, connCap = Infinity, capRecovery = 0;
            var TRANSIENT_GIVE_UP_MS = 45 * 60 * 1000; // a single chunk may fight a bad link this long before we give up

            function sleepMs(ms) { return new Promise(function(r) { setTimeout(r, ms); }); }

            function effectiveTarget() {
                var t = isDynamic ? currentParallelTarget() : parallelCount;
                return Math.max(1, Math.min(t, connCap));
            }

            function noteTransientProblem(suggestedMs) {
                var now = Date.now();
                if (now >= backoffUntil) { // first failure of a new episode escalates; the other workers failing at the same moment don't
                    transientStreak = Math.min(transientStreak + 1, 8);
                    var base = Math.min(500 * Math.pow(2, transientStreak - 1), 15000);
                    backoffUntil = now + Math.max(suggestedMs || 0, base * (0.75 + Math.random() * 0.5));
                    connCap = Math.max(1, Math.floor(Math.max(activeWorkerCount, 2) / 2));
                    capRecovery = 0;
                } else if (suggestedMs) {
                    backoffUntil = Math.max(backoffUntil, now + suggestedMs);
                }
            }

            function noteChunkSuccess() {
                transientStreak = 0;
                if (connCap !== Infinity && ++capRecovery >= 6) {
                    capRecovery = 0;
                    connCap++;
                    if (connCap >= (isDynamic ? currentParallelTarget() : parallelCount)) connCap = Infinity;
                }
            }

            async function waitOutBackoff() {
                var waited = false;
                while (!uploadControl.killed) {
                    var left = backoffUntil - Date.now();
                    if (left <= 0) break;
                    waited = true;
                    await sleepMs(Math.min(left, 250));
                }
                if (waited && !uploadControl.killed) await sleepMs(Math.random() * 400); // de-synchronise the workers
            }

            async function uploadOneChunk(claim) {
                var chunkIdx = claim.index;
                var blob = file.slice(claim.start, claim.end);
                var timeout = timeoutForChunkBytes(claim.end - claim.start);

                bytesInFlight.set(chunkIdx, 0);

                var retries = 0;
                var transientSince = 0;
                while (retries <= maxRetries) {
                    await waitWhilePaused();
                    if (uploadControl.killed) throw new Error('KILLED');
                    await waitOutBackoff();
                    if (uploadControl.killed) throw new Error('KILLED');

                    try {
                        await new Promise(function(resolve, reject) {
                            var fd = new FormData();
                            fd.append('uploadId', uploadId);
                            fd.append('chunkIndex', chunkIdx);
                            fd.append('chunkSize', blob.size); // server rejects a truncated body instead of storing it as "received"
                            if (isDynamic) fd.append('isLastChunk', claim.isLast ? 'true' : 'false');
                            fd.append('chunk', blob, 'chunk');

                            var xhr = new XMLHttpRequest();
                            var untrackXhr = trackXhr(xhr);
                            xhr.withCredentials = true;

                            xhr.upload.onprogress = function(e) {
                                if (!e.lengthComputable) return;
                                bytesInFlight.set(chunkIdx, e.loaded);
                                updateChunkedProgress();
                            };

                            xhr.onload = function() {
                                untrackXhr();
                                if (xhr.status === 200) {
                                    try {
                                        var result = JSON.parse(xhr.responseText);
                                        if (!result.success) { reject(new Error('Chunk returned success=false')); return; }
                                        resolve(result);
                                    } catch(e) { reject(new Error('Bad response')); }
                                } else {
                                    var httpErr;
                                    try {
                                        var errBody = JSON.parse(xhr.responseText);
                                        httpErr = new Error(errBody.error || 'Chunk ' + chunkIdx + ' failed (' + xhr.status + ')');
                                    } catch(e) { httpErr = new Error('Chunk ' + chunkIdx + ' failed (' + xhr.status + ')'); }
                                    httpErr.status = xhr.status;
                                    var ra = parseInt(xhr.getResponseHeader('Retry-After'), 10);
                                    if (!isNaN(ra)) httpErr.retryAfterMs = Math.min(ra * 1000, 60000);
                                    reject(httpErr);
                                }
                            };

                            xhr.onerror = function() { untrackXhr(); reject(new Error('Network error on chunk ' + chunkIdx)); };
                            xhr.ontimeout = function() { untrackXhr(); reject(new Error('Timeout on chunk ' + chunkIdx)); };
                            xhr.onabort = function() {
                                untrackXhr();
                                reject(new Error('KILLED'));
                            };
                            xhr.timeout = timeout;

                            xhr.open('POST', '/api/upload/chunk');
                            xhr.send(fd);
                        });

                        bytesInFlight.delete(chunkIdx);
                        uploadedBytes += blob.size;
                        completedCount++;
                        completedChunks.add(chunkIdx);
                        noteChunkSuccess();

                        // Clear "X chunks already uploaded" resume message on first real chunk done
                        (function() {
                            var statusEl = document.getElementById('progressStatus');
                            if (statusEl && statusEl.textContent.indexOf('chunks already uploaded') !== -1) {
                                statusEl.textContent = 'Uploading...';
                            }
                        })();

                        // Persist resume state after each successful chunk
                        persistResumeState();

                        setNormalProgress();
                        updateChunkedProgress(true);
                        return;

                    } catch (err) {
                        bytesInFlight.set(chunkIdx, 0);

                        // Aborted because the user killed the upload — stop immediately,
                        // don't retry, don't count towards failedChunks bookkeeping below.
                        if (err.message === 'KILLED') {
                            throw err;
                        }

                        var st = err.status || 0;
                        var transientHttp = st === 429 || st === 408 || st === 425 || st === 502 || st === 503 || st === 504 || (st >= 520 && st <= 524);
                        var isNetworkError = !navigator.onLine || err.message.indexOf('Network error') !== -1 || err.message.indexOf('Timeout') !== -1;

                        if (isNetworkError || transientHttp) {
                            // Not a real failure: never burns the retry budget, but it DOES
                            // slow everybody down (shared backoff + fewer connections).
                            if (!transientSince) transientSince = Date.now();
                            if (Date.now() - transientSince > TRANSIENT_GIVE_UP_MS) {
                                failedCount++;
                                failedChunks.set(chunkIdx, retries);
                                bytesInFlight.delete(chunkIdx);
                                throw new Error('Chunk ' + chunkIdx + ' kept failing for ' + Math.round(TRANSIENT_GIVE_UP_MS / 60000) + ' min: ' + err.message);
                            }
                            noteTransientProblem(err.retryAfterMs);
                            setReconnecting(isNetworkError ? 'Reconnecting' : 'Server busy, slowing down');
                            console.warn('⚠ ' + (isNetworkError ? 'Network lost' : 'HTTP ' + st) + ' on chunk ' + chunkIdx + ' — backing off, connections capped at ' + (connCap === Infinity ? 'n/a' : connCap));
                            if (isNetworkError) await waitForConnection();
                            await waitOutBackoff();
                            // Reset speed timer so MB/s doesn't show misleadingly low after gap
                            uploadActualStartTime = Date.now();
                            avgBaselineTime = null; avgBaselineBytes = null;
                            uploadedBytes = Array.from(completedChunks).reduce(function(acc, idx2) {
                                var r2 = claimedRanges.get(idx2);
                                return acc + (r2 ? (r2.end - r2.start) : 0);
                            }, 0);
                            sessionBaselineBytes = uploadedBytes;
                            setResumed();
                            setTimeout(setNormalProgress, 1500);
                            continue;
                        }

                        transientSince = 0;
                        retries++;
                        totalRetries++;

                        if (retries > maxRetries) {
                            failedCount++;
                            failedChunks.set(chunkIdx, retries);
                            bytesInFlight.delete(chunkIdx);
                            throw new Error('Chunk ' + chunkIdx + ' failed after ' + maxRetries + ' attempts: ' + err.message);
                        }

                        console.warn('⚠ Chunk ' + chunkIdx + ' retry ' + retries + '/' + maxRetries + ':', err.message);
                        await sleepMs(Math.min(1000 * Math.pow(2, retries - 1), 16000));
                    }
                }
            }

            // Worker pool that actually grows/shrinks DURING the upload in
            // auto mode, tracking currentParallelTarget() as it moves (fixed
            // mode just spawns parallelCount once and that's the whole pool,
            // same as before). A worker checks whether it's still "needed"
            // right before claiming its NEXT chunk — never mid-chunk — so
            // shrinking never aborts an in-flight request; growing spins up
            // a fresh worker as soon as a completed chunk reveals there's
            // headroom for one.
            var activeWorkerCount = 0;
            var allWorkerPromises = [];

            function spawnWorker() {
                activeWorkerCount++;
                var p = (async function() {
                    try {
                        while (!hasError) {
                            if (activeWorkerCount > effectiveTarget()) break; // shrink (auto-plan change OR back-pressure cap): this worker retires; a fresh one spawns later if capacity opens back up
                            var claim = claimNext();
                            if (!claim) break;
                            await uploadOneChunk(claim);
                            maybeGrowWorkers();
                        }
                    } catch (err) {
                        hasError = true;
                        firstError = err.message;
                        throw err;
                    } finally {
                        activeWorkerCount--;
                    }
                })();
                allWorkerPromises.push(p);
                return p;
            }

            function hasUnclaimedWork() {
                if (!isDynamic) return chunkQueue.length > 0;
                return pendingRedoClaims.length > 0 || nextOffset < file.size;
            }

            function maybeGrowWorkers() {
                if (hasError) return;
                var target = effectiveTarget();
                while (activeWorkerCount < target && hasUnclaimedWork()) {
                    spawnWorker();
                }
            }

            maybeGrowWorkers(); // kick off the initial batch

            // Drain every worker, including ones spawned by growth that
            // happened WHILE we were waiting on an earlier batch — keep
            // looping until a wait produces no newly-spawned promises.
            var drainedCount = 0;
            while (drainedCount < allWorkerPromises.length) {
                var toWait = allWorkerPromises.slice(drainedCount);
                drainedCount = allWorkerPromises.length;
                await Promise.allSettled(toWait);
            }

            if (hasError || failedChunks.size > 0) {
                delete activeResumeKeys[thisResumeKey];
                // Leftover chunks may now be resumable — let them show again
                delete ownUploadIds[uploadId];
                if (firstError === 'KILLED') {
                    clearResume(file); // remains were (or are being) wiped server-side too
                    throw new Error('Upload killed');
                }
                throw new Error('Upload failed. Problem chunks: ' + Array.from(failedChunks.keys()).join(', ') + '.\n' + (firstError || ''));
            }

            // All chunks done — complete
            var completeBody = {
                uploadId: uploadId,
                anonymize: false,
                removeTimestamp: state.tier >= 2,
                expirationMinutes: expirationMinutes
            };
            if (password) completeBody.password = password;
            if (batchId) completeBody.batchId = batchId;

            var completeR = await fetch('/api/upload/complete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(completeBody),
                credentials: 'include'
            });
            if (!completeR.ok) {
                var completeErr = await completeR.json();
                throw new Error(completeErr.error || 'Assembly failed');
            }

            // Clear resume data — upload complete
            clearResume(file);
            delete activeResumeKeys[thisResumeKey];

            return await completeR.json();
        }

