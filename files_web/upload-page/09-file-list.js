// TVFS upload page - file list
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // FILE LIST RENDERING
        // ============================================================
        // The name of a batch: only for several files behind a public link
        function updateBatchName() {
            var box = document.getElementById('batchName');
            box.hidden = selectedFiles.length < 2 || isTvfsOnlyModeActive();
            if (!selectedFiles.length) box.value = '';
        }

        function renderFileList() {
            setTimeout(applyExpiryLimits, 0);
            if (typeof updateAiSection === 'function') updateAiSection();
            els.errorDisplay.style.display = 'none';
            updateBatchName();
            if (selectedFiles.length === 0) {
                // the "shared from another app" note belongs to the files it announced: gone with them
                var sharedNote = document.getElementById('sharedNotice');
                if (sharedNote) sharedNote.remove();
                els.fileListSection.classList.remove('visible');
                voiceChoiceKeys.clear();
                aiLevels.clear();
                return;
            }
            els.fileListSection.classList.add('visible');

            var totalSize = 0;
            els.fileList.innerHTML = '';
            for (var i = 0; i < selectedFiles.length; i++) {
                (function(idx) {
                    var entry = selectedFiles[idx];
                    var f = entry.file;
                    totalSize += f.size;

                    var row = document.createElement('div');
                    row.className = 'file-row' + (entry.anon ? ' anonymized' : '');

                    // --- Extension badge (left) ---
                    var extLabel = entry.ext.replace(/^\./, '').toUpperCase();
                    if (extLabel.length > 6) extLabel = extLabel.slice(0, 5) + '…';
                    var badge = document.createElement('span');
                    badge.className = 'ext-badge';
                    badge.textContent = extLabel || '?';
                    badge.title = entry.ext || 'unknown';

                    // --- Scrolling name area (no extension shown) ---
                    var nameSpan = document.createElement('span');
                    nameSpan.className = 'file-row-name';
                    nameSpan.title = (entry.anon ? entry.anonName : entry.customName + entry.ext);
                    var nameInner = document.createElement('span');
                    nameInner.className = 'file-row-name-inner';
                    // Show anonName WITHOUT extension (ext is already shown in the badge on the left)
                    var anonBase = entry.anon && entry.anonName
                        ? entry.anonName.slice(0, entry.anonName.length - entry.ext.length)
                        : null;
                    nameInner.textContent = entry.anon ? (anonBase || entry.anonName) : entry.customName;
                    nameSpan.appendChild(nameInner);

                    // --- Rename button ---
                    var renameBtn = document.createElement('button');
                    renameBtn.className = 'file-row-rename';
                    renameBtn.textContent = '✏️';
                    renameBtn.title = 'Rename';

                    renameBtn.addEventListener('click', function() {
                        // If already in cooldown (just committed), ignore
                        if (renameBtn._cooldown) return;

                        // If already editing, confirm & close
                        var existingInput = row.querySelector('.file-row-name-edit');
                        if (existingInput) {
                            commitRename(existingInput, idx, nameSpan, nameInner, renameBtn);
                            return;
                        }

                        // Start editing
                        nameSpan.classList.remove('marquee');
                        renameBtn.classList.add('active');
                        renameBtn.textContent = '\u2714\uFE0F';
                        renameBtn.title = 'Confirm rename';

                        nameInner.style.display = 'none';
                        var input = document.createElement('input');
                        input.type = 'text';
                        input.className = 'file-row-name-edit';
                        input.value = entry.customName;
                        input.spellcheck = false;
                        nameSpan.appendChild(input);
                        nameSpan.style.maskImage = 'none';
                        nameSpan.style.webkitMaskImage = 'none';
                        input.focus();
                        input.select();

                        input.addEventListener('keydown', function(e) {
                            if (e.key === 'Enter') commitRename(input, idx, nameSpan, nameInner, renameBtn);
                            if (e.key === 'Escape') cancelRename(input, idx, nameSpan, nameInner, renameBtn);
                        });
                        // Use mousedown on renameBtn to set a flag BEFORE blur fires,
                        // so blur doesn't double-commit when user clicks the confirm button.
                        renameBtn.addEventListener('mousedown', function confirmMouseDown(ev) {
                            if (row.querySelector('.file-row-name-edit')) {
                                ev.preventDefault(); // prevent blur entirely on this path
                            }
                            renameBtn.removeEventListener('mousedown', confirmMouseDown);
                        }, { once: false });
                        input.addEventListener('blur', function() {
                            // Small delay — if commitRename was already called via mousedown/Enter, input is gone
                            setTimeout(function() {
                                if (input.parentNode) commitRename(input, idx, nameSpan, nameInner, renameBtn);
                            }, 80);
                        });
                    });

                    // --- Anon button ---
                    var anonBtn = document.createElement('button');
                    anonBtn.className = 'file-row-anon' + (entry.anon ? ' active' : '');
                    anonBtn.textContent = '\uD83D\uDD76\uFE0F'; // 🕶️
                    anonBtn.title = entry.anon ? 'De-anonymize' : 'Anonymize filename';

                    anonBtn.addEventListener('click', function() {
                        var e2 = selectedFiles[idx];
                        e2.anon = !e2.anon;
                        if (e2.anon) {
                            // Generate stable random name on first toggle
                            e2.anonName = generateAnonName(e2.ext);
                            // Update the real File so upload gets anon name
                            e2.file = new File([e2.file], e2.anonName, { type: e2.file.type, lastModified: e2.file.lastModified });
                        } else {
                            // Restore original name
                            e2.file = new File([e2.file], e2.customName + e2.ext, { type: e2.file.type, lastModified: e2.file.lastModified });
                        }
                        renderFileList();
                        // Trigger reveal animation on re-rendered row
                        requestAnimationFrame(function() {
                            var rows = els.fileList.querySelectorAll('.file-row');
                            if (rows[idx]) {
                                var inner = rows[idx].querySelector('.file-row-name-inner');
                                if (inner) { inner.classList.remove('anon-anim'); void inner.offsetWidth; inner.classList.add('anon-anim'); }
                            }
                        });
                    });

                    // Disable rename while anonymized
                    if (entry.anon) { renameBtn.disabled = true; renameBtn.style.opacity = '0.3'; }

                    // --- Size ---
                    var sizeSpan = document.createElement('span');
                    sizeSpan.className = 'file-row-size';
                    sizeSpan.textContent = fmtBytes(f.size);

                    // --- Remove ---
                    var removeBtn = document.createElement('button');
                    removeBtn.className = 'file-row-remove';
                    removeBtn.textContent = '\u274C'; // ❌
                    removeBtn.addEventListener('click', function() {
                        selectedFiles.splice(idx, 1);
                        renderFileList();
                    });

                    row.appendChild(badge);
                    row.appendChild(nameSpan);
                    row.appendChild(renameBtn);
                    row.appendChild(anonBtn);
                    row.appendChild(sizeSpan);
                    row.appendChild(removeBtn);

                    // audio: a second line to choose how this file is uploaded
                    var item = document.createElement('div');
                    item.className = 'file-entry';
                    item.appendChild(row);
                    if (isAudioFile(f)) {
                        item.classList.add('two-line');
                        var sub = document.createElement('div');
                        sub.className = 'file-row-sub';
                        var lbl = document.createElement('span');
                        lbl.className = 'file-row-sub-label';
                        lbl.textContent = 'Upload as';
                        sub.appendChild(lbl);
                        var key = voiceKey(f);
                        if (voiceNoteKeys.has(key)) {
                            var fixed = document.createElement('span');
                            fixed.className = 'file-kind-fixed';
                            fixed.textContent = 'Voice note (recorded here)';
                            sub.appendChild(fixed);
                        } else {
                            var kind = document.createElement('div');
                            kind.className = 'file-kind';
                            kind.setAttribute('role', 'group');
                            kind.setAttribute('aria-label', 'Upload ' + (entry.customName + entry.ext) + ' as');
                            [['audio', 'Audio'], ['voice', 'Voice note']].forEach(function(opt) {
                                var b = document.createElement('button');
                                b.type = 'button';
                                b.textContent = opt[1];
                                var on = (opt[0] === 'voice') === voiceChoiceKeys.has(key);
                                b.className = on ? 'active' : '';
                                b.setAttribute('aria-pressed', on ? 'true' : 'false');
                                b.addEventListener('click', function() {
                                    if (opt[0] === 'voice') voiceChoiceKeys.add(key); else voiceChoiceKeys.delete(key);
                                    renderFileList();
                                });
                                kind.appendChild(b);
                            });
                            sub.appendChild(kind);
                        }
                        item.appendChild(sub);
                    }
                    // .md / .txt: a second line with this file's own "Written with AI" level
                    if (isTextName(f.name)) {
                        item.classList.add('two-line');
                        var aiSub = document.createElement('div');
                        aiSub.className = 'file-row-sub';
                        var aiLbl = document.createElement('span');
                        aiLbl.className = 'file-row-sub-label';
                        aiLbl.textContent = 'Written with AI';
                        aiSub.appendChild(aiLbl);
                        var aiKey = voiceKey(f), level = aiLevels.get(aiKey) || 'no';
                        var aiKind = document.createElement('div');
                        aiKind.className = 'file-kind';
                        aiKind.setAttribute('role', 'group');
                        aiKind.setAttribute('aria-label', (entry.customName + entry.ext) + ' written with AI');
                        [['no', 'No'], ['partly', 'Partly'], ['fully', 'Fully']].forEach(function(opt) {
                            var b = document.createElement('button');
                            b.type = 'button';
                            b.textContent = opt[1];
                            var on = opt[0] === level;
                            b.className = on ? 'active' : '';
                            b.setAttribute('aria-pressed', on ? 'true' : 'false');
                            b.addEventListener('click', function() {
                                if (opt[0] === 'no') aiLevels.delete(aiKey); else aiLevels.set(aiKey, opt[0]);
                                renderFileList();
                            });
                            aiKind.appendChild(b);
                        });
                        aiSub.appendChild(aiKind);
                        item.appendChild(aiSub);
                    }
                    els.fileList.appendChild(item);
                })(i);
            }

            els.fileListTitle.textContent = selectedFiles.length + ' file' + (selectedFiles.length !== 1 ? 's' : '');
            els.fileListFooter.textContent = 'Total: ' + fmtBytes(totalSize);

            requestAnimationFrame(function() {
                setupMarqueeForList(els.fileList.querySelectorAll('.file-row-name'));
                updateFileListScroll();
            });
        }
        function updateFileListScroll() {
            var l = els.fileList;
            l.classList.toggle('scrolls', l.scrollHeight > l.clientHeight + 2);
        }
        window.addEventListener('resize', function() { if (selectedFiles.length) updateFileListScroll(); });

        function commitRename(input, idx, nameSpan, nameInner, renameBtn) {
            // Guard: if input is already detached (blur fired after click committed), bail
            if (!input.parentNode) return;
            // Guard: prevent double-commit
            if (renameBtn._committing) return;
            renameBtn._committing = true;

            var raw = input.value.trim();
            var parts = splitNameExt(raw);
            if (parts.ext && parts.ext.toLowerCase() === selectedFiles[idx].ext.toLowerCase()) {
                raw = parts.base;
            }
            if (raw) selectedFiles[idx].customName = raw;
            var entry = selectedFiles[idx];
            entry.file = new File([entry.file], entry.customName + entry.ext, { type: entry.file.type, lastModified: entry.file.lastModified });
            input.remove();
            nameInner.textContent = entry.customName;
            nameInner.style.display = '';
            nameSpan.style.maskImage = '';
            nameSpan.style.webkitMaskImage = '';
            renameBtn.classList.remove('active');
            renameBtn.textContent = '✏️';
            renameBtn.title = 'Rename';
            nameSpan.title = entry.customName + entry.ext;
            // 1s cooldown so clicking confirm button can't immediately re-open rename
            renameBtn._cooldown = true;
            setTimeout(function() { renameBtn._cooldown = false; renameBtn._committing = false; }, 1000);
            // Re-evaluate marquee for this row
            requestAnimationFrame(function() {
                setupMarqueeForList([nameSpan]);
            });
        }

        function cancelRename(input, idx, nameSpan, nameInner, renameBtn) {
            input.remove();
            nameInner.style.display = '';
            nameSpan.style.maskImage = '';
            nameSpan.style.webkitMaskImage = '';
            renameBtn.classList.remove('active');
            renameBtn.textContent = '✏️';
            renameBtn.title = 'Rename';
            requestAnimationFrame(function() {
                setupMarqueeForList([nameSpan]);
            });
        }

        // Measures each marquee container vs its inner text; if the text overflows,
        // enables the scrolling animation with a distance/duration tuned to length.
        function setupMarqueeForList(nodes) {
            nodes.forEach(function(container) {
                var inner = container.querySelector('span');
                if (!inner) return;
                var overflow = inner.scrollWidth - container.clientWidth;
                if (overflow > 4) {
                    container.classList.add('marquee');
                    container.style.setProperty('--marquee-distance', (overflow + 14) + 'px');
                    var duration = Math.max(6, Math.min(16, overflow / 22));
                    container.style.setProperty('--marquee-duration', duration + 's');
                } else {
                    container.classList.remove('marquee');
                }
            });
        }

        els.clearAllBtn.addEventListener('click', function() {
            selectedFiles = [];
            renderFileList();
        });

        // ============================================================
        // PAUSE / KILL — controls the currently-running upload
        //
        // Pause NEVER aborts a request that's already sending. Aborting
        // mid-transfer throws away whatever was already sent — for a chunk
        // that's already most of the way through, "pausing" would mean
        // re-sending bytes that made it to the server just fine, i.e. not
        // actually resuming from where you paused. Instead, pause just stops
        // new chunks (or, for small unchunked files, new files in a batch)
        // from starting. Whatever's already in flight finishes normally, so
        // the upload always halts at an exact chunk/file boundary and
        // Continue picks up from precisely that point — nothing re-sent,
        // nothing lost.
        //
        // Kill is the opposite: it aborts everything immediately, on purpose.
        // ============================================================
        var uploadControl = {
            uploadId: null,   // chunked-upload id of the file currently in flight, if any
            xhrs: new Set(),  // in-flight XHRs — only Kill ever touches these
            paused: false,
            killed: false,
            pauseResolvers: []
        };

        function resetUploadControl() {
            uploadControl.uploadId = null;
            uploadControl.xhrs = new Set();
            uploadControl.paused = false;
            uploadControl.killed = false;
            uploadControl.pauseResolvers = [];
        }

        function trackXhr(xhr) {
            uploadControl.xhrs.add(xhr);
            return function untrack() { uploadControl.xhrs.delete(xhr); };
        }

        function abortAllTrackedXhrs() {
            uploadControl.xhrs.forEach(function(x) { try { x.abort(); } catch (e) {} });
        }

        // Unblocks every worker currently parked in waitWhilePaused() — used
        // by kill so nothing is left waiting on a "continue" that never comes.
        function releasePauseWaiters() {
            var resolvers = uploadControl.pauseResolvers;
            uploadControl.pauseResolvers = [];
            resolvers.forEach(function(r) { r(); });
        }

        // Awaited right before starting a new chunk/file. Whatever is already
        // in flight when pause is hit keeps going — this only gates the *next*
        // thing from starting, which is what makes the stop point exact.
        function waitWhilePaused() {
            if (!uploadControl.paused) return Promise.resolve();
            return new Promise(function(resolve) { uploadControl.pauseResolvers.push(resolve); });
        }

        var _pauseIdleWatcher = null;

        function setUploadPaused(p) {
            uploadControl.paused = p;
            if (_pauseIdleWatcher) { clearInterval(_pauseIdleWatcher); _pauseIdleWatcher = null; }
            if (p) {
                if (uploadControl.xhrs.size > 0) {
                    if (els.progStatus) els.progStatus.textContent = 'Finishing current chunk…';
                    _pauseIdleWatcher = setInterval(function() {
                        if (!uploadControl.paused) { clearInterval(_pauseIdleWatcher); _pauseIdleWatcher = null; return; }
                        if (uploadControl.xhrs.size === 0) {
                            if (els.progStatus) els.progStatus.textContent = 'Paused';
                            clearInterval(_pauseIdleWatcher); _pauseIdleWatcher = null;
                        }
                    }, 200);
                } else if (els.progStatus) {
                    els.progStatus.textContent = 'Paused';
                }
            } else {
                releasePauseWaiters();
                if (els.progStatus) els.progStatus.textContent = 'Uploading...';
            }
        }

        function showUploadLiveControls() {
            if (!els.uploadLiveControls) return;
            els.uploadBtn.style.display = 'none';
            els.uploadLiveControls.classList.add('visible');
            if (els.cancelUploadBtn) { els.cancelUploadBtn.textContent = 'Cancel upload'; els.cancelUploadBtn.disabled = false; }
        }

        function hideUploadLiveControls() {
            if (!els.uploadLiveControls) return;
            els.uploadBtn.style.display = '';
            els.uploadLiveControls.classList.remove('visible');
        }

        // ── Cancel upload button ────────────────────────────────────
        // Clicking it pauses immediately (so nothing new starts sliding in
        // while the confirm prompt is up), then asks for confirmation via
        // the same askToDelete() modal + shift-skip pattern used elsewhere.
        // Declining un-pauses and resumes normally.
        if (els.cancelUploadBtn) {
            els.cancelUploadBtn.addEventListener('click', function(e) {
                if (uploadControl.killed) return;
                var wasPaused = uploadControl.paused;
                setUploadPaused(true);
                // a batch is all or nothing: cancelling it also deletes the files already uploaded, and no batch link is made
                var up = BatchProgress.active() ? BatchProgress.uploaded() : null;
                askToDelete({
                    title: '❌ Cancel upload?',
                    text: up && up.count > 0
                        ? 'This will stop the upload and delete the ' + (up.count === 1 ? 'file' : up.count + ' files') +
                          ' already uploaded (' + up.size + '). No batch link will be made.'
                        : "This will stop the upload. Chunks already sent will be automatically deleted from the server shortly.",
                    shiftKey: e.shiftKey,
                    shiftNote: 'Tip: hold <strong>Shift</strong> next time to cancel immediately, no prompt.'
                }, function() {
                    killCurrentUpload();
                });
                // If the modal was skipped via shift, killCurrentUpload() has
                // already run by the time we get here — this branch only
                // matters when the user later hits Cancel/dismiss on the modal.
                if (!e.shiftKey) {
                    var noBtn = document.getElementById('confirmDeleteNoBtn');
                    var overlay = document.getElementById('confirmDeleteOverlay');
                    var onCancelDismiss = function() {
                        if (!uploadControl.killed) setUploadPaused(wasPaused);
                        if (noBtn) noBtn.removeEventListener('click', onCancelDismiss);
                        if (overlay) overlay.removeEventListener('click', onOverlayDismiss);
                    };
                    var onOverlayDismiss = function(ev) {
                        if (ev.target === overlay) onCancelDismiss();
                    };
                    if (noBtn) noBtn.addEventListener('click', onCancelDismiss);
                    if (overlay) overlay.addEventListener('click', onOverlayDismiss);
                }
            });
        }

        // Kill needs to FEEL instant even though the actual server-side wipe
        // and the upload loop unwinding both take a moment. So: flip every
        // flag and repaint the UI synchronously first, then let the network
        // call and the async cleanup finish quietly in the background.
        function killCurrentUpload() {
            uploadControl.killed = true;
            uploadControl.paused = false;   // don't leave anything re-waiting on "continue"
            releasePauseWaiters();          // unblock any worker parked between chunks —
                                             // otherwise those just hang forever, which is
                                             // what made "kill" feel like it took forever.
            abortAllTrackedXhrs();          // everything, including the small-file path

            if (els.progStatus) els.progStatus.textContent = 'Cancelled';
            if (els.cancelUploadBtn) { els.cancelUploadBtn.textContent = 'Cancelled'; els.cancelUploadBtn.disabled = true; }

            var idToWipe = uploadControl.uploadId;
            if (idToWipe) {
                authedFetch('/api/upload/chunks/' + encodeURIComponent(idToWipe), { method: 'DELETE' }).catch(function() {});
            }
        }

        // ============================================================
        // THREAD PICKER (advanced mode)
        // ============================================================

        // ============================================================
        // RESET UPLOAD UI
        // ============================================================
        function resetUploadUI() {
            els.progSection.style.display = 'none';
            els.progFill.style.width = '0%';
            els.progPct.textContent = '0%';
            els.progSize.textContent = '0 B / 0 B';
            els.progEta.textContent = 'ETA: --';
            if (els.progElapsed) els.progElapsed.textContent = 'TE: 0s';
            if (els.progSpeedMbps) els.progSpeedMbps.textContent = '-- Mbps';
            if (els.progSpeedAvg) els.progSpeedAvg.textContent = 'AVG: -- MB/s';
            els.progStatus.textContent = 'Uploading...';
            resetSpeedVisuals();
            els.resultCard.style.display = 'none';
            els.resultButtons.style.display = '';  // restore after possible batch hide
            var oldProtDashBlock = document.getElementById('protDashboardLinkBlock');
            if (oldProtDashBlock) oldProtDashBlock.style.display = 'none';
            var oldBatchBtns = document.getElementById('batchCopyBtns');
            if (oldBatchBtns) oldBatchBtns.remove();
            var oldTxtReaderBox = document.getElementById('txtReaderBox');
            if (oldTxtReaderBox) oldTxtReaderBox.remove();
            els.batchResults.style.display = 'none';
            els.batchResults.innerHTML = '';
            els.errorDisplay.style.display = 'none';
            els.perFileProgress.classList.remove('visible');
            els.perFileProgress.innerHTML = '';
            state.uploadStartTime = null;
            updateTitleStatic();
            UploadStatsEngine.hide();
        }

