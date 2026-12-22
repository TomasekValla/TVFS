// TVFS upload page - sharing
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // SHARING OPTIONS — tri-state switches, the per-upload "Who can open"
        // choice and its default in Settings. (Encrypted Sharing and Pairing
        // were removed in 2026-08; their old localStorage keys are dropped.)
        // ============================================================
        // $enc() and wireTriSwitch() live in 04-helpers.js (05-settings.js needs them at load time)

        var ENC_TVFS_ONLY_KEY = 'tvfs_tvfs_users_only_mode_enabled';
        var tvfsOnlyModeEnabled = false;
        try {
            tvfsOnlyModeEnabled = localStorage.getItem(ENC_TVFS_ONLY_KEY) === '1';
            localStorage.removeItem('tvfs_encrypted_sharing_enabled');
            localStorage.removeItem('tvfs_pairing_mode_enabled');
        } catch (e) {}
        function isTvfsOnlyModeActive() { return state.tier > 0 && !!accessSwitch && accessSwitch.get() === 'users'; }
        // "Who can open" next to the expiry: per upload, starting with the default from Settings
        var accessSwitch = wireTriSwitch('accessSwitch', function (val) { updateAccessHint(); });
        function updateAccessHint() {
            if (!accessSwitch) return; // the login can run before this part of the page is set up
            var hint = document.getElementById('accessHint');
            var users = accessSwitch.get() === 'users';
            if (hint) hint.textContent = users
                ? 'Only people logged in to TVFS can open it (they can log in on the link\u2019s page).'
                : 'Anyone who has the link can open it.';
            var sec = document.getElementById('accessSection');
            if (sec) sec.style.display = state.tier > 0 ? '' : 'none'; // not for the host login
        }
        // Settings: what "Who can open" starts with
        var tvfsOnlyDefaultSwitch = wireTriSwitch('tvfsUsersOnlyFeatureSwitch', function (val) {
            tvfsOnlyModeEnabled = val === 'on';
            try { localStorage.setItem(ENC_TVFS_ONLY_KEY, tvfsOnlyModeEnabled ? '1' : '0'); } catch (e) {}
            accessSwitch.set(tvfsOnlyModeEnabled ? 'users' : 'anyone');
            updateAccessHint();
        });
        tvfsOnlyDefaultSwitch.set(tvfsOnlyModeEnabled ? 'on' : 'off');
        accessSwitch.set(tvfsOnlyModeEnabled ? 'users' : 'anyone');
        updateAccessHint();

        // "Written with AI" (1.3): for .md / .txt uploads; the server shows a note on their reader page (never in the file).
        // Each text file in the list has its own No / Partly / Fully (09-file-list.js, kept in aiLevels); this switch is
        // only for the text being written in the Text mode and goes with it to the list on "Add as a file".
        var aiSwitch = wireTriSwitch('aiSwitch', function () {});
        function isTextName(name) { return /\.(md|markdown|txt)$/i.test(name || ''); }
        // 'partly' / 'fully' for a text file set so in its row, else null
        function wantsAiFlag(file) {
            var v = file && isTextName(file.name) ? aiLevels.get(voiceKey(file)) : null;
            return v === 'partly' || v === 'fully' ? v : null;
        }
        // "Location in photos and videos": shown when a photo or video is selected; Remove is the default every time
        var locationSwitch = wireTriSwitch('locationSwitch', function (val) {
            var hint = document.getElementById('locationHint');
            if (hint) hint.textContent = val === 'keep'
                ? 'The files keep their GPS position: whoever opens them can see where they were taken.'
                : 'The GPS position is removed on the server; the camera, time and the rest stay. Videos up to 1 GB.';
        });
        function keepLocation() { return !!locationSwitch && locationSwitch.get() === 'keep'; }
        function updateLocationSection() {
            var sec = document.getElementById('locationSection');
            if (!sec) return;
            var media = state.uploadMode !== 'text' && selectedFiles.some(function (e) { return /^(image|video)\//.test(e.file.type || '') || /\.(jpe?g|heic|heif|avif|webp|png|tiff?|dng|mp4|mov|m4v|3gp)$/i.test(e.file.name || ''); });
            sec.style.display = media ? '' : 'none';
        }

        function updateAiSection() {
            updateLocationSection();
            var sec = document.getElementById('aiSection');
            if (!sec) return;
            var text = state.uploadMode === 'text';
            var show = text;
            // Text mode: right under the TXT / MD switch; otherwise with the other upload options
            var slot = document.getElementById(text ? 'aiTextSlot' : 'aiOptionsSlot');
            if (slot && sec.parentNode !== slot.parentNode && slot.nextSibling !== sec) slot.parentNode.insertBefore(sec, slot.nextSibling);
            sec.classList.toggle('in-text', text);
            var label = sec.querySelector('.expiry-label');
            if (label) label.textContent = text ? 'written with AI' : 'Written with AI:';
            sec.style.display = show ? '' : 'none';
        }
        updateAiSection();

        // Text mode: pasting a lot of Markdown at once looks like generated text. Into an empty field it sets Fully,
        // into existing text Partly (an earlier Fully stays Fully). The switch blinks red to show it was set for you.
        var AI_PASTE_MIN = 300;
        function flashAiSwitch() {
            var sw = document.getElementById('aiSwitch');
            if (!sw) return;
            sw.classList.remove('auto-flash'); void sw.offsetWidth; sw.classList.add('auto-flash');
            setTimeout(function () { sw.classList.remove('auto-flash'); }, 1300);
        }
        var aiTextArea = document.getElementById('textContentInput');
        if (aiTextArea && aiSwitch) aiTextArea.addEventListener('paste', function (e) {
            var pasted = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
            if (pasted.length < AI_PASTE_MIN || magixDetect(pasted) !== 'md') return;
            var v = aiTextArea.value, s = aiTextArea.selectionStart, en = aiTextArea.selectionEnd;
            var kept = (v.slice(0, s) + v.slice(en)).trim(); // what stays besides the paste
            var level = kept && aiSwitch.get() !== 'fully' ? 'partly' : 'fully';
            aiSwitch.set(level);
            flashAiSwitch();
        });

        // Shared by both standalone TVFS Users Only and (once built) Pairing —
        // no encryption at all, just plain files + folder structure behind
        // an auth gate. pairingEnabled=false here (TVFS Users Only); the
        // Pairing mode will call this same function with pairingEnabled=true
        // once its own UI is wired in.
        // Total size above this uses the chunked upload path
        // (/upload/init → /upload/chunk → /upload/complete) instead of one
        // big multipart request — same CHUNK_SIZE boundary the backend
        // uses, so "will this chunk" and "how big are the chunks" agree.
        var PROTECTED_CHUNK_SIZE = 25 * 1024 * 1024;
        var PROTECTED_CHUNK_THRESHOLD = 25 * 1024 * 1024;

        // Styled label for TVFS Users Only shares — same markdown-link idea
        // the main (non-protected) uploader uses for its "styled" auto-copy
        // mode ([Label](url), unfurls nicely wherever it's pasted), just
        // built client-side instead of server-side: protected shares don't
        // need media probing (no thumbnails/duration for this mode), we
        // already have every filename and size sitting right here in `files`.
        function buildProtectedStyledLink(link, files) {
            var totalSize = files.reduce(function (sum, f) { return sum + f.size; }, 0);
            var namePart = files.length === 1 ? files[0].name : (files.length + ' files');
            var label = namePart + ' | ' + fmtBytes(totalSize) + ' | ' + ((window.TVFS_INSTANCE && window.TVFS_INSTANCE.name) || 'TomasekValla Filestream System') + ' Users Exclusive Sharing';
            return '[' + label + '](' + link + ')';
        }

        function renderProtectedShareResult(data, files, pairingEnabled) {
            els.progSection.style.display = 'none';
            els.resultCard.style.display = 'block';
            els.resultTitle.textContent = pairingEnabled ? 'Shared (Pairing)' : 'Shared (TVFS Users Only)';

            // Single tool-capable file (text/md/audio) + "Default tool"
            // preference set to Tool -> skip the landing page entirely and
            // hand back the direct (gated) reader/player link instead, so
            // the result box and auto-copy don't force a click-through just
            // to reach the one thing the share actually contains. Multi-
            // file shares always keep the landing page — there's no single
            // tool link that could stand in for the whole file list there.
            var soloFile = (data.files && data.files.length === 1) ? data.files[0] : null;
            var effectiveLink = (soloFile && soloFile.toolLink && state.autoCopyPreferTool) ? soloFile.toolLink : data.link;

            els.resultLink.textContent = effectiveLink;
            els.resultLink.href = effectiveLink;

            if (pairingEnabled && data.dashboardLink) {
                $enc('protDashboardLink').textContent = data.dashboardLink;
                $enc('protDashboardLink').href = data.dashboardLink;
                $enc('copyProtDashboardBtn').onclick = function () { navigator.clipboard.writeText(data.dashboardLink); };
                $enc('protDashboardLinkBlock').style.display = '';
            }

            // Styled link is always ready instantly here (no server-side
            // probing needed for a protected share — just names/sizes we
            // already have), so unlike the main uploader's async styled-link
            // poll, both copy buttons can just be shown right away, exactly
            // like the regular flow's copyLinkBtn + copyStyledBtn pair. Which
            // one (if any) gets auto-copied still depends on state.autoCopyMode.
            state.styledLink = buildProtectedStyledLink(effectiveLink, files);
            els.copyStyledBtn.style.display = 'inline-flex';
            els.copyStyledBtn.disabled = false;

            if (state.autoCopyMode === 'styled') {
                doAutoCopy(state.styledLink, els.copyStyledBtn);
            } else if (state.autoCopyMode === 'normal') {
                doAutoCopy(effectiveLink, els.copyLinkBtn);
            }

            addRecentUpload({
                id: data.shareId || null,
                name: files.length === 1 ? files[0].name : (files.length + ' files (protected share)'),
                link: effectiveLink,
                category: 'protected',
                size: files.reduce(function (sum, f) { return sum + f.size; }, 0),
                uploadedAt: Date.now(),
                expiresAt: data.expiresAt || (Date.now() + (state.expirationMinutes || 0) * 60 * 1000)
            });

            selectedFiles = [];
            renderFileList();
        }

        // Shared progress-text updater for both protected-share upload
        // paths (direct + chunked) — mirrors uploadAll()'s size/speed/ETA
        // logic (fmtBytes/fmtTime/fmtSpeedMBs).
        //
        // BUGFIX (2026-08): uploadProtectedShareDirect/Chunked previously
        // only updated els.progFill/els.progPct (the percentage) and never
        // touched els.progSize/els.progEta — which meant those two fields
        // stayed frozen at resetUploadUI()'s placeholder text ("0 B / 0 B",
        // "ETA: --") for the ENTIRE upload, making a perfectly normal
        // in-progress upload look stuck/hung.
        var protProgressStartT = 0;
        var protAvgBaselineTime = null, protAvgBaselineBytes = null;
        var protLastRenderT = 0, protLastKnownSpeedMB = 0;
        function updateProtectedProgressUI(loaded, total) {
            if (!protProgressStartT) protProgressStartT = Date.now();

            // BUGFIX: this used to render on every single onprogress tick —
            // those can fire many times per second, which made the numbers
            // visibly flicker/update far faster than the main uploader
            // (which throttles its render rate via statsRenderIntervalMs,
            // same helper reused here). Always render the final 100% tick
            // regardless of throttle, so it doesn't visibly stall just
            // short of done.
            var isFinal = total > 0 && loaded >= total;
            var nowT = Date.now();
            if (!isFinal && nowT - protLastRenderT < statsRenderIntervalMs(protLastKnownSpeedMB)) return;
            protLastRenderT = nowT;

            var pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
            els.progFill.style.width = pct + '%';
            els.progPct.textContent = pct + '%';
            els.progSize.textContent = fmtBytes(loaded) + ' / ' + fmtBytes(total);

            var elapsed = (Date.now() - protProgressStartT) / 1000;
            if (els.progElapsed) els.progElapsed.textContent = 'TE: ' + fmtTime(elapsed);

            if (elapsed > 0.5 && loaded > 256 * 1024) {
                var speedB = loaded / elapsed;
                var speedMB = speedB / (1024 * 1024);
                protLastKnownSpeedMB = speedMB;
                UploadStatsEngine.feedSpeed(speedMB);
                var remaining = (total - loaded) / speedB;
                var etaStr = 'ETA: ' + (isFinite(remaining) ? fmtTime(remaining) : '--');
                els.progEta.textContent = fmtSpeedMBs(speedMB) + ' • ' + etaStr;
                if (els.progSpeedMbps) els.progSpeedMbps.textContent = fmtSpeedMbps(speedMB);
                if (typeof updateSpeedVisuals === 'function') updateSpeedVisuals(speedMB);

                // Same 2s-baseline AVG as the main uploader — first couple
                // seconds of instant-speed readings are noisy, so AVG only
                // starts once elapsed >= 2s and measures from there.
                if (protAvgBaselineTime === null && elapsed >= 2) {
                    protAvgBaselineTime = elapsed;
                    protAvgBaselineBytes = loaded;
                }
                if (els.progSpeedAvg) {
                    if (protAvgBaselineTime !== null && (elapsed - protAvgBaselineTime) > 0) {
                        var avgMB = ((loaded - protAvgBaselineBytes) / (elapsed - protAvgBaselineTime)) / (1024 * 1024);
                        els.progSpeedAvg.textContent = 'AVG: ' + fmtSpeedMBs(avgMB);
                    } else {
                        els.progSpeedAvg.textContent = 'AVG: -- MB/s';
                    }
                }
            } else {
                els.progEta.textContent = 'Calculating…';
            }
        }

        async function uploadProtectedShare(files, pairingEnabled) {
            resetUploadUI();
            els.copyStyledBtn.style.display = 'none';
            protProgressStartT = 0;
            protAvgBaselineTime = null;
            protAvgBaselineBytes = null;
            protLastRenderT = 0;
            protLastKnownSpeedMB = 0;
            els.uploadBtn.disabled = true;
            els.uploadBtn.textContent = 'Uploading…';
            els.progSection.style.display = 'flex';
            els.progStatus.textContent = 'Uploading ' + files.length + ' file' + (files.length === 1 ? '' : 's') + '…';
            UploadStatsEngine.start();

            var totalBytes = files.reduce(function (sum, f) { return sum + f.size; }, 0);

            try {
                var data = (totalBytes > PROTECTED_CHUNK_THRESHOLD)
                    ? await uploadProtectedShareChunked(files)
                    : await uploadProtectedShareDirect(files, pairingEnabled);

                renderProtectedShareResult(data, files, pairingEnabled);
                UploadStatsEngine.finish(totalBytes);
            } catch (e) {
                els.progSection.style.display = 'none';
                UploadStatsEngine.hide();
                showError(e.message || 'Upload failed');
            } finally {
                els.uploadBtn.disabled = false;
                els.uploadBtn.textContent = 'Upload Files';
            }
        }

        async function uploadProtectedShareDirect(files, pairingEnabled) {
            var form = new FormData();
            var relativePaths = files.map(function (f) { return f.webkitRelativePath || f.name; });
            files.forEach(function (f) { form.append('files', f); });
            form.append('relativePaths', JSON.stringify(relativePaths));
            form.append('pairingEnabled', String(!!pairingEnabled));
            form.append('expirationMinutes', String(state.expirationMinutes));

            return new Promise(function (resolve, reject) {
                var xhr = new XMLHttpRequest();
                xhr.open('POST', '/api/protected/upload');
                xhr.upload.onprogress = function (e) {
                    if (e.lengthComputable) updateProtectedProgressUI(e.loaded, e.total);
                };
                xhr.onload = function () {
                    var d;
                    try { d = JSON.parse(xhr.responseText); } catch (e) { return reject(new Error('Bad server response')); }
                    if (xhr.status >= 200 && xhr.status < 300) resolve(d);
                    else reject(new Error(d.error || 'Upload failed'));
                };
                xhr.onerror = function () { reject(new Error('Network error')); };
                xhr.send(form);
            });
        }

        // Chunked path for large TVFS Users Only shares — mirrors the main
        // uploader's init/chunk/complete flow. Chunks upload with limited
        // parallelism (not all at once — a folder of 40 files would
        // otherwise open 40+ simultaneous requests) and progress is
        // tracked in aggregate bytes across the whole batch, not per file,
        // so the progress bar moves smoothly through a mixed set of small
        // and large files instead of jumping file-to-file.
        async function uploadProtectedShareChunked(files) {
            var relativePaths = files.map(function (f) { return f.webkitRelativePath || f.name; });
            var initBody = new URLSearchParams();
            initBody.append('files', JSON.stringify(files.map(function (f, i) { return { relativePath: relativePaths[i], size: f.size, mimeType: f.type || null }; })));
            initBody.append('expirationMinutes', String(state.expirationMinutes));

            var initRes = await fetch('/api/protected/upload/init', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: initBody, credentials: 'include' });
            var initData = await initRes.json();
            if (!initRes.ok) throw new Error(initData.error || 'Failed to start upload');

            var uploadId = initData.uploadId;
            var chunkSize = initData.chunkSize || PROTECTED_CHUNK_SIZE;
            var totalBytes = files.reduce(function (sum, f) { return sum + f.size; }, 0);
            var uploadedBytes = 0;

            function reportProgress(bytesJustSent) {
                uploadedBytes += bytesJustSent;
                updateProtectedProgressUI(uploadedBytes, totalBytes);
            }

            function uploadOneChunk(fileIndex, chunkIndex, blob) {
                var form = new FormData();
                form.append('chunk', blob);
                form.append('uploadId', uploadId);
                form.append('fileIndex', String(fileIndex));
                form.append('chunkIndex', String(chunkIndex));
                return new Promise(function (resolve, reject) {
                    var xhr = new XMLHttpRequest();
                    xhr.open('POST', '/api/protected/upload/chunk');
                    var lastLoaded = 0;
                    xhr.upload.onprogress = function (e) {
                        reportProgress(e.loaded - lastLoaded);
                        lastLoaded = e.loaded;
                    };
                    xhr.onload = function () {
                        var d;
                        try { d = JSON.parse(xhr.responseText); } catch (e) { return reject(new Error('Bad server response')); }
                        if (xhr.status >= 200 && xhr.status < 300) resolve(d);
                        else reject(new Error(d.error || 'Chunk upload failed'));
                    };
                    xhr.onerror = function () { reject(new Error('Network error')); };
                    xhr.send(form);
                });
            }

            // Flatten every (fileIndex, chunkIndex) pair across the whole
            // batch into one queue, then run it with limited parallelism —
            // simpler than juggling per-file concurrency and still keeps
            // several requests in flight at once for speed.
            var queue = [];
            files.forEach(function (f, fileIndex) {
                var totalChunks = Math.max(1, Math.ceil(f.size / chunkSize));
                for (var c = 0; c < totalChunks; c++) {
                    queue.push({ fileIndex: fileIndex, chunkIndex: c, start: c * chunkSize, end: Math.min(f.size, (c + 1) * chunkSize) });
                }
            });

            var PARALLEL = initData.recommendedParallel || 4;
            var nextIndex = 0;
            async function worker() {
                while (nextIndex < queue.length) {
                    var item = queue[nextIndex++];
                    var blob = files[item.fileIndex].slice(item.start, item.end);
                    await uploadOneChunk(item.fileIndex, item.chunkIndex, blob);
                }
            }
            await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));

            var completeRes = await fetch('/api/protected/upload/complete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({ uploadId: uploadId }),
                credentials: 'include'
            });
            var completeData = await completeRes.json();
            if (!completeRes.ok) throw new Error(completeData.error || 'Failed to finalize upload');
            return completeData;
        }
