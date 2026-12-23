// TVFS upload page - result
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // RESULT DISPLAY
        // ============================================================
        // ============================================================
        // AUTO COPY (respects state.autoCopyMode, saved in localStorage)
        // ============================================================
        function autoCopyMarkSuccess(btnEl) {
            if (!btnEl) return;
            var s = btnEl.querySelector('span');
            if (!s) return;
            var o = s.getAttribute('data-orig-label') || s.textContent;
            s.textContent = '✅ Auto-copied';
            setTimeout(function() { s.textContent = o; }, 1500);
        }

        // When auto-copy genuinely can't complete (no permission granted,
        // clipboard API missing, execCommand blocked) we don't fail silently
        // anymore — we visibly nudge the user to tap the button themselves,
        // since that's the one interaction that's guaranteed to work.
        function autoCopyMarkManual(btnEl) {
            if (!btnEl) return;
            var s = btnEl.querySelector('span');
            if (!s) return;
            if (!s.getAttribute('data-orig-label')) s.setAttribute('data-orig-label', s.textContent);
            var o = s.getAttribute('data-orig-label');
            s.textContent = '👆 Tap to copy';
            btnEl.classList.add('copy-pill-nudge');
            setTimeout(function() {
                s.textContent = o;
                btnEl.classList.remove('copy-pill-nudge');
            }, 6000);
        }

        function tryExecCommandCopy(text) {
            try {
                var ta = document.createElement('textarea');
                ta.value = text;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.top = '-9999px';
                ta.style.left = '-9999px';
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                ta.setSelectionRange(0, text.length);
                var ok = false;
                try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
                document.body.removeChild(ta);
                return ok ? Promise.resolve() : Promise.reject(new Error('execCommand copy failed'));
            } catch (e) { return Promise.reject(e); }
        }

        function tryClipboardApiCopy(text) {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                return navigator.clipboard.writeText(text);
            }
            return Promise.reject(new Error('clipboard API unavailable'));
        }

        // Robust auto-copy: tries the modern Clipboard API first (this is what
        // triggers the permission prompt), falls back to the legacy
        // execCommand('copy') trick for browsers/webviews that don't support
        // or allow the former. If it fails specifically because the document
        // lost focus — very common on mobile right after a long video upload
        // finishes while the user switched app/screen — it waits for focus to
        // return and retries automatically, instead of just giving up.
        // If everything fails, it falls back to a visible "tap to copy" nudge
        // rather than failing silently.
        function doAutoCopy(text, btnEl, retriesLeft) {
            if (!text) return;
            if (typeof retriesLeft !== 'number') retriesLeft = 4;

            tryClipboardApiCopy(text)
                .catch(function() { return tryExecCommandCopy(text); })
                .then(function() { autoCopyMarkSuccess(btnEl); })
                .catch(function(err) {
                    var lostFocus = (typeof document.hasFocus === 'function') && !document.hasFocus();
                    if (retriesLeft > 0 && lostFocus) {
                        var retried = false;
                        var onRegainFocus = function() {
                            if (retried) return;
                            retried = true;
                            document.removeEventListener('visibilitychange', onVis);
                            window.removeEventListener('focus', onRegainFocus);
                            // small delay lets the webview actually settle after resume
                            setTimeout(function() { doAutoCopy(text, btnEl, retriesLeft - 1); }, 150);
                        };
                        var onVis = function() { if (document.visibilityState === 'visible') onRegainFocus(); };
                        window.addEventListener('focus', onRegainFocus);
                        document.addEventListener('visibilitychange', onVis);
                        // Safety net: if focus never comes back within 30s, stop waiting and nudge instead.
                        setTimeout(function() {
                            if (retried) return;
                            retried = true;
                            window.removeEventListener('focus', onRegainFocus);
                            document.removeEventListener('visibilitychange', onVis);
                            autoCopyMarkManual(btnEl);
                        }, 30000);
                        return;
                    }
                    autoCopyMarkManual(btnEl);
                });
        }

        // Called right after a single-file result is shown. If the styled
        // link isn't ready yet, pollStyledLink's success/give-up handlers
        // pick up state.pendingAutoCopyStyled and finish the job.
        function runAutoCopySingle(data) {
            if (state.autoCopyMode === 'off') return;

            // Tool pages (text/markdown reader, audio player, and whatever
            // gets added later) are ready synchronously in `data` — unlike
            // the file's styled link, which can still be processing
            // server-side — so no polling is needed for this branch.
            var toolPlain  = (data && (data.mdReaderLink || data.textReaderLink || data.audioPlayerLink || data.videoPlayerLink)) || null;
            var toolStyled = (data && (data.mdReaderStyledLink || data.textReaderStyledLink || data.audioPlayerStyledLink)) || null;

            if (state.autoCopyPreferTool && toolPlain) {
                doAutoCopy(state.autoCopyMode === 'normal' ? toolPlain : (toolStyled || toolPlain), null);
                return;
            }

            // Images use their own Normal/Styled choice instead of the
            // general one above — they embed fine as plain links almost
            // everywhere, so Styled is rarely needed here.
            var isImage = data && data.type === 'image';
            var effectiveMode = isImage ? state.autoCopyImageMode : state.autoCopyMode;

            if (effectiveMode === 'normal') {
                doAutoCopy(els.resultLink.textContent, els.copyLinkBtn);
                return;
            }
            // styled mode
            if (data && data.styledLinkPending && data.fileId) {
                state.pendingAutoCopyStyled = true;
            } else if (state.styledLink) {
                doAutoCopy(state.styledLink, els.copyStyledBtn);
            } else {
                doAutoCopy(els.resultLink.textContent, els.copyLinkBtn); // no styled link exists — fall back
            }
        }

        function setStyledBtnProcessing(isProcessing) {
            var span = els.copyStyledBtn.querySelector('span');
            els.copyStyledBtn.style.display = 'inline-flex';
            els.copyStyledBtn.disabled = !!isProcessing;
            if (isProcessing && span) span.textContent = '⏳ Processing…';
        }

        function pollStyledLink(fileId, finalLabel, attempt) {
            attempt = attempt || 0;
            if (attempt > 40) { // ~40s ceiling, then give up quietly
                els.copyStyledBtn.style.display = 'none';
                els.copyStyledBtn.disabled = false;
                if (state.pendingAutoCopyStyled) {
                    state.pendingAutoCopyStyled = false;
                    doAutoCopy(els.resultLink.textContent, els.copyLinkBtn); // styled never arrived — fall back
                }
                return;
            }
            setTimeout(function() {
                fetch('/api/upload/styled-link/' + fileId)
                    .then(function(r) { return r.json(); })
                    .then(function(d) {
                        if (d.ready && d.styledLink) {
                            state.styledLink = d.styledLink;
                            els.copyStyledBtn.disabled = false;
                            var span = els.copyStyledBtn.querySelector('span');
                            if (span) span.textContent = finalLabel;
                            if (state.pendingAutoCopyStyled) {
                                state.pendingAutoCopyStyled = false;
                                doAutoCopy(d.styledLink, els.copyStyledBtn);
                            }
                            if (d.videoPlayerStyledLink) setVideoBlock(d.videoPlayerStyledLink);
                            if (d.thumbnail) {
                                var list = loadRecentUploads();
                                var entry = list.find(function(e) { return e.id === fileId; });
                                if (entry) {
                                    entry.thumbnail = d.thumbnail;
                                    saveRecentUploads(list);
                                    renderRecentSection();
                                }
                            }
                        } else {
                            pollStyledLink(fileId, finalLabel, attempt + 1);
                        }
                    })
                    .catch(function() { pollStyledLink(fileId, finalLabel, attempt + 1); });
            }, 1000);
        }

        // Video: the player page link, and one "Discord block" (named player link + the raw file on its own line,
        // so chat apps embed the video). The block carries the ffprobe details, so it arrives with the styled link.
        function showVideoPlayerBox(data) {
            var box = document.createElement('div');
            box.id = 'videoPlayerBox';
            box.className = 'video-player-box';

            var head = document.createElement('div');
            head.className = 'vpb-head';
            head.textContent = 'Video player';
            box.appendChild(head);

            var linkEl = document.createElement('a');
            linkEl.className = 'link-container';
            linkEl.href = data.videoPlayerLink;
            linkEl.target = '_blank';
            linkEl.rel = 'noopener';
            linkEl.textContent = '🎬 ' + data.videoPlayerLink;
            box.appendChild(linkEl);

            var preview = document.createElement('pre');
            preview.className = 'vpb-block';
            preview.id = 'videoBlockPreview';
            preview.textContent = '⏳ Reading the video details…';
            box.appendChild(preview);

            var row = document.createElement('div');
            function pill(label, get) {
                var b = document.createElement('button');
                b.className = 'copy-pill';
                b.innerHTML = '<span>' + label + '</span>';
                b.addEventListener('click', function() {
                    var text = get();
                    if (!text) return;
                    navigator.clipboard.writeText(text).then(function() {
                        var s = b.querySelector('span');
                        s.textContent = '\u2705 Copied';
                        setTimeout(function() { s.textContent = label; }, 1500);
                    });
                });
                row.appendChild(b);
                return b;
            }
            pill('🎬 Copy Player Link', function() { return data.videoPlayerLink; });
            var blockBtn = pill('✨ Copy Discord Block', function() { return state.videoBlock; });
            blockBtn.id = 'videoBlockBtn';
            blockBtn.disabled = true;
            blockBtn.title = 'The player as a named link, plus a short TVFS Direct link to the video, so Discord embeds it';
            box.appendChild(row);
            els.resultButtons.after(box);
        }

        function setVideoBlock(text) {
            state.videoBlock = text;
            var p = document.getElementById('videoBlockPreview');
            if (p) p.textContent = text;
            var b = document.getElementById('videoBlockBtn');
            if (b) b.disabled = false;
        }

        function showSingleResult(data) {
            addRecentUpload({
                id: data.fileId || null,
                name: data.filename || (els.resultLink ? els.resultLink.textContent : 'file'),
                link: data.link,
                category: data.type || 'file',
                size: data.size || null,
                uploadedAt: Date.now(),
                expiresAt: Date.now() + (state.expirationMinutes || 0) * 60 * 1000
            });

            els.resultCard.style.display = 'block';
            els.resultTitle.textContent = 'Upload Successful';
            els.resultLink.textContent = data.link;
            els.resultLink.href = data.link;
            els.batchResults.style.display = 'none';
            state.pendingAutoCopyStyled = false; // clear any stale flag from a previous upload

            // Clean up any previous reader UI before re-rendering
            var oldReaderBtns = document.getElementById('textReaderBtns');
            if (oldReaderBtns) oldReaderBtns.remove();
            var oldTxtReaderBox = document.getElementById('txtReaderBox');
            if (oldTxtReaderBox) oldTxtReaderBox.remove();
            var oldAudioPlayerBox = document.getElementById('audioPlayerBox');
            if (oldAudioPlayerBox) oldAudioPlayerBox.remove();
            var oldVideoPlayerBox = document.getElementById('videoPlayerBox');
            if (oldVideoPlayerBox) oldVideoPlayerBox.remove();
            state.videoBlock = null;

            var linkBtnSpan = els.copyLinkBtn.querySelector('span');
            var styledBtnSpan = els.copyStyledBtn.querySelector('span');

            var readerLink      = data.mdReaderLink || data.textReaderLink || null;
            var readerStyled    = data.mdReaderStyledLink || data.textReaderStyledLink || null;
            var isMdResult      = !!data.mdReaderLink;
            var rawLabel        = isMdResult ? '📄 Copy MD Link'  : '📄 Copy TXT Link';
            var rawStyleLabel   = isMdResult ? '✨ Copy MD Styled' : '✨ Copy TXT Styled';
            var readLabel       = isMdResult ? '📖 Copy MD Reader' : '📖 Copy Reader Link';
            var readStyleLabel  = isMdResult ? '✨ Copy MD Styled'  : '✨ Copy Reader Styled';
            var finalStyledLabel = readerLink ? rawStyleLabel : '\u2728 Copy Styled';

            // Styled link (with ffprobe metadata) is computed async server-side —
            // show a "Processing" state on the button until it's ready.
            if (data.styledLinkPending && data.fileId) {
                state.styledLink = null;
                setStyledBtnProcessing(true);
                pollStyledLink(data.fileId, finalStyledLabel);
            } else {
                state.styledLink = data.styledLink || null;
                els.copyStyledBtn.style.display = state.styledLink ? 'inline-flex' : 'none';
                els.copyStyledBtn.disabled = false;
            }

            if (readerLink) {
                if (linkBtnSpan)  linkBtnSpan.textContent  = rawLabel;
                if (styledBtnSpan && !data.styledLinkPending) styledBtnSpan.textContent = rawStyleLabel;

                var box = document.createElement('div');
                box.id = 'txtReaderBox';
                box.style.marginTop = '14px';

                var readerLinkEl = document.createElement('a');
                readerLinkEl.className = 'link-container';
                readerLinkEl.href = readerLink;
                readerLinkEl.target = '_blank';
                readerLinkEl.textContent = readerLink;
                box.appendChild(readerLinkEl);

                var readerBtnRow = document.createElement('div');

                var readerCopyBtn = document.createElement('button');
                readerCopyBtn.className = 'copy-pill';
                readerCopyBtn.innerHTML = '<span>' + readLabel + '</span>';
                readerCopyBtn.addEventListener('click', function() {
                    navigator.clipboard.writeText(readerLink).then(function() {
                        var s = readerCopyBtn.querySelector('span');
                        s.textContent = '\u2705 Copied';
                        setTimeout(function() { s.textContent = readLabel; }, 1500);
                    });
                });
                readerBtnRow.appendChild(readerCopyBtn);

                if (readerStyled) {
                    var readerStyledBtn = document.createElement('button');
                    readerStyledBtn.className = 'copy-pill';
                    readerStyledBtn.innerHTML = '<span>' + readStyleLabel + '</span>';
                    readerStyledBtn.addEventListener('click', function() {
                        navigator.clipboard.writeText(readerStyled).then(function() {
                            var s = readerStyledBtn.querySelector('span');
                            s.textContent = '\u2705 Copied';
                            setTimeout(function() { s.textContent = readStyleLabel; }, 1500);
                        });
                    });
                    readerBtnRow.appendChild(readerStyledBtn);
                }

                box.appendChild(readerBtnRow);
                els.resultButtons.after(box);
            } else if (linkBtnSpan && styledBtnSpan) {
                linkBtnSpan.textContent  = '📄 Copy Link';
                if (!data.styledLinkPending) styledBtnSpan.textContent = '\u2728 Copy Styled';
            }

            if (data.audioPlayerLink) {
                var apLabel = '🎵 Copy Player Link';
                var apStyleLabel = '✨ Copy Player Styled';

                var apBox = document.createElement('div');
                apBox.id = 'audioPlayerBox';
                apBox.style.marginTop = '14px';

                var apLinkEl = document.createElement('a');
                apLinkEl.className = 'link-container';
                apLinkEl.href = data.audioPlayerLink;
                apLinkEl.target = '_blank';
                apLinkEl.textContent = '🎧 ' + data.audioPlayerLink;
                apBox.appendChild(apLinkEl);

                var apBtnRow = document.createElement('div');

                var apCopyBtn = document.createElement('button');
                apCopyBtn.className = 'copy-pill';
                apCopyBtn.innerHTML = '<span>' + apLabel + '</span>';
                apCopyBtn.addEventListener('click', function() {
                    navigator.clipboard.writeText(data.audioPlayerLink).then(function() {
                        var s = apCopyBtn.querySelector('span');
                        s.textContent = '\u2705 Copied';
                        setTimeout(function() { s.textContent = apLabel; }, 1500);
                    });
                });
                apBtnRow.appendChild(apCopyBtn);

                if (data.audioPlayerStyledLink) {
                    var apStyledBtn = document.createElement('button');
                    apStyledBtn.className = 'copy-pill';
                    apStyledBtn.innerHTML = '<span>' + apStyleLabel + '</span>';
                    apStyledBtn.addEventListener('click', function() {
                        navigator.clipboard.writeText(data.audioPlayerStyledLink).then(function() {
                            var s = apStyledBtn.querySelector('span');
                            s.textContent = '\u2705 Copied';
                            setTimeout(function() { s.textContent = apStyleLabel; }, 1500);
                        });
                    });
                    apBtnRow.appendChild(apStyledBtn);
                }

                apBox.appendChild(apBtnRow);
                els.resultButtons.after(apBox);
            }

            if (data.videoPlayerLink) showVideoPlayerBox(data);

            runAutoCopySingle(data);
        }

        function showBatchResult(batchData, fileResults) {
            var expiresAt = Date.now() + (state.expirationMinutes || 0) * 60 * 1000;
            fileResults.forEach(function(fr) {
                if (fr.error || !fr.link) return;
                addRecentUpload({
                    id: fr.fileId || null,
                    name: fr.originalName || 'file',
                    link: fr.link,
                    category: fr.type || 'file',
                    size: fr.size || null,
                    uploadedAt: Date.now(),
                    expiresAt: expiresAt,
                    batchId: batchData.batchId,
                    batchName: batchData.name,
                    batchLink: batchData.link || batchData.landingPage
                });
            });

            els.resultCard.style.display = 'block';
            els.resultTitle.textContent = batchData.name ? batchData.name + ' uploaded' : 'Batch Upload Successful';

            var landingLink = batchData.link || batchData.landingPage || '';
            els.resultLink.textContent = landingLink;
            els.resultLink.href = landingLink;
            state.styledLink = batchData.styledLink || null;

            // For batch: hide the per-file copy buttons row, show only batch link
            els.resultButtons.style.display = 'none';

            // Clean up any stale single-file txt reader box
            var oldTxtReaderBox = document.getElementById('txtReaderBox');
            if (oldTxtReaderBox) oldTxtReaderBox.remove();
            var oldAudioPlayerBox = document.getElementById('audioPlayerBox');
            if (oldAudioPlayerBox) oldAudioPlayerBox.remove();
            var oldVideoPlayerBox = document.getElementById('videoPlayerBox');
            if (oldVideoPlayerBox) oldVideoPlayerBox.remove();
            state.videoBlock = null;

            // Add batch-specific copy buttons right after the link
            var oldBatchBtns = document.getElementById('batchCopyBtns');
            if (oldBatchBtns) oldBatchBtns.remove();
            var batchCopyBtns = document.createElement('div');
            batchCopyBtns.id = 'batchCopyBtns';

            var batchCopyLink = document.createElement('button');
            batchCopyLink.className = 'copy-pill';
            batchCopyLink.innerHTML = '<span>📄 Copy Batch Link</span>';
            batchCopyLink.addEventListener('click', function() {
                navigator.clipboard.writeText(landingLink).then(function() {
                    var s = batchCopyLink.querySelector('span');
                    s.textContent = '✅ Copied';
                    setTimeout(function() { s.textContent = '📄 Copy Batch Link'; }, 1500);
                });
            });
            batchCopyBtns.appendChild(batchCopyLink);

            if (state.styledLink) {
                var batchCopyStyled = document.createElement('button');
                batchCopyStyled.className = 'copy-pill';
                batchCopyStyled.innerHTML = '<span>✨ Copy Styled</span>';
                batchCopyStyled.addEventListener('click', function() {
                    navigator.clipboard.writeText(state.styledLink).then(function() {
                        var s = batchCopyStyled.querySelector('span');
                        s.textContent = '✅ Copied';
                        setTimeout(function() { s.textContent = '✨ Copy Styled'; }, 1500);
                    });
                });
                batchCopyBtns.appendChild(batchCopyStyled);
            }

            els.resultButtons.after(batchCopyBtns);

            // Individual file links
            els.batchResults.style.display = 'flex';
            els.batchResults.innerHTML = '';

            fileResults.forEach(function(fr, i) {
                if (fr.error || !fr.link) return;

                var displayName = fr.originalName || ('File ' + (i + 1));

                var row = document.createElement('div');
                row.className = 'batch-file-link';

                var nameEl = document.createElement('span');
                nameEl.className = 'batch-file-name';
                nameEl.title = displayName;
                var nameInner = document.createElement('span');
                nameInner.className = 'batch-file-name-inner';
                nameInner.textContent = displayName;
                nameEl.appendChild(nameInner);

                var linkBtn = document.createElement('button');
                linkBtn.className = 'batch-file-copy';
                linkBtn.textContent = '📄';
                linkBtn.title = 'Copy link';
                linkBtn.addEventListener('click', function(e) {
                    e.stopPropagation();
                    navigator.clipboard.writeText(fr.link).then(function() {
                        linkBtn.textContent = '✅';
                        setTimeout(function() { linkBtn.textContent = '📄'; }, 1500);
                    });
                });

                var styledBtn = document.createElement('button');
                styledBtn.className = 'batch-file-copy';
                styledBtn.textContent = '✨';
                styledBtn.title = 'Copy styled';
                styledBtn.style.display = fr.styledLink ? '' : 'none';
                styledBtn.addEventListener('click', function(e) {
                    e.stopPropagation();
                    if (!fr.styledLink) return;
                    navigator.clipboard.writeText(fr.styledLink).then(function() {
                        styledBtn.textContent = '✅';
                        setTimeout(function() { styledBtn.textContent = '✨'; }, 1500);
                    });
                });

                var readerBtn = document.createElement('button');
                readerBtn.className = 'batch-file-copy';
                readerBtn.textContent = '📖';
                // .md files get the Markdown reader (mdReaderLink), .txt the text reader
                var frReader = fr.mdReaderLink || fr.textReaderLink || null;
                readerBtn.title = fr.mdReaderLink ? 'Open Markdown reader' : 'Open text reader';
                readerBtn.style.display = frReader ? '' : 'none';
                readerBtn.addEventListener('click', function(e) {
                    e.stopPropagation();
                    if (frReader) window.open(frReader, '_blank');
                });

                var playerBtn = document.createElement('button');
                playerBtn.className = 'batch-file-copy';
                var frPlayer = fr.audioPlayerLink || fr.videoPlayerLink || null;
                playerBtn.textContent = fr.videoPlayerLink ? '🎬' : '🎵';
                playerBtn.title = fr.videoPlayerLink ? 'Open video player' : (fr.trackBpm ? ('Open audio player (' + fr.trackBpm + ' BPM)') : 'Open audio player');
                playerBtn.style.display = frPlayer ? '' : 'none';
                playerBtn.addEventListener('click', function(e) {
                    e.stopPropagation();
                    if (frPlayer) window.open(frPlayer, '_blank');
                });

                row.appendChild(nameEl);
                row.appendChild(linkBtn);
                row.appendChild(styledBtn);
                row.appendChild(readerBtn);
                row.appendChild(playerBtn);
                row.addEventListener('click', function() {
                    window.open(fr.link, '_blank');
                });
                els.batchResults.appendChild(row);
            });

            requestAnimationFrame(function() {
                setupMarqueeForList(els.batchResults.querySelectorAll('.batch-file-name'));
            });

            // Batch links are available immediately, no async styled-link wait needed.
            if (state.autoCopyMode === 'off') {
                // no-op
            } else if (state.autoCopyMode === 'styled' && state.styledLink) {
                doAutoCopy(state.styledLink, null);
            } else {
                doAutoCopy(landingLink, null);
            }
        }

        // ============================================================
        // COPY BUTTONS
        // ============================================================
        els.copyLinkBtn.addEventListener('click', function() {
            navigator.clipboard.writeText(els.resultLink.textContent).then(function() {
                var s = els.copyLinkBtn.querySelector('span');
                var o = s.textContent;
                s.textContent = '✅ Copied';
                setTimeout(function() { s.textContent = o; }, 1500);
            });
        });

        els.copyStyledBtn.addEventListener('click', function() {
            if (!state.styledLink) return;
            navigator.clipboard.writeText(state.styledLink).then(function() {
                var s = els.copyStyledBtn.querySelector('span');
                var o = s.textContent;
                s.textContent = '✅ Copied';
                setTimeout(function() { s.textContent = o; }, 1500);
            });
        });

        // ============================================================
        // ERROR DISPLAY
        // ============================================================
        function showError(msg) {
            els.errorDisplay.textContent = msg;
            els.errorDisplay.style.display = 'block';
            renderRecentSection(); // a failed/stalled upload may have just become a NOT FINISHED card
        }

        // ============================================================
        // STATUS BAR POLLING
        // ============================================================
        async function updateStats() {
            var t0 = Date.now();
            try {
                var res = await fetch('/api/status', { credentials: 'include' });
                var ping = Date.now() - t0;
                if (res.ok) {
                    var data = await res.json();
                    els.backendStatus.innerHTML = '<span class="dot good"></span> Online';

                    var pingClass = ping < 150 ? 'good' : (ping < 400 ? 'warn' : 'bad');
                    els.pingStatus.innerHTML = '<span class="dot ' + pingClass + '"></span> ' + ping + 'ms';

                    var used = parseFloat(data.usedGB) || 0;
                    var storClass = used < 24 ? 'good' : (used < 28.8 ? 'warn' : 'bad');
                    var usedStr = used.toFixed(2) + ' GB';
                    els.storageStatus.innerHTML = '<span class="dot ' + storClass + '"></span> ' + usedStr;
                    state.lastPing = ping;
                    state.lastUsedGB = used.toFixed(2);
                    // a running batch keeps its own title (percent and time left)
                    if (!BatchProgress.active()) updateTitleStatic();

                    // Multi-device "recently uploaded" sync — cheap version
                    // check every poll, real fetch only when it changed.
                    if (typeof data.userVersion === 'number') {
                        syncUserRecentUploads(data.userVersion);
                    }
                    // re-render only when the unfinished uploads really changed: rebuilding the list every
                    // poll replaced the buttons under the pointer (hover flickered off every 10 s)
                    if (Array.isArray(data.pendingUploads)) {
                        var pendingJson = JSON.stringify(data.pendingUploads);
                        if (pruneSettledResumes(data.pendingUploads)) {
                            window.remotePendingUploads = data.pendingUploads;
                            renderRecentSection();
                        }
                        if (pendingJson !== window.remotePendingUploadsJson) {
                            window.remotePendingUploadsJson = pendingJson;
                            window.remotePendingUploads = data.pendingUploads;
                            renderRecentSection();
                        }
                    }
} else if (res.status === 403) {
    // BUGFIX: this used to unconditionally call showPasswordUI(), which
    // rebuilds the username/password inputs from scratch — wiping
    // whatever the person had just typed. A 403 here is completely
    // normal and expected while someone is simply not logged in yet
    // (e.g. mid-typing on the login form, which polls this same
    // endpoint every 10s); it's only a real "you got logged out" event
    // if they WERE authenticated a moment ago and now aren't. Only that
    // transition should touch the DOM.
    if (state.authenticated) {
        deleteCookie('tvfs_tier');
        deleteCookie('tvfs_token');
        state.authenticated = false;
        state.tier = 0;
        showPasswordUI();
    }
    els.backendStatus.innerHTML = '<span class="dot warn"></span> Online';
    els.pingStatus.innerHTML = '<span class="dot good"></span> ' + ping + 'ms';
    els.storageStatus.textContent = '-';
} else {
                    throw new Error();
                }
            } catch(e) {
                els.backendStatus.innerHTML = '<span class="dot bad"></span> Offline';
                els.pingStatus.textContent = '-';
                els.storageStatus.textContent = '-';
            }
        }

        // a hidden tab does not poll; it catches up as soon as it is shown again
        setInterval(function() { if (!document.hidden) updateStats(); }, 10000);
        document.addEventListener('visibilitychange', function() { if (!document.hidden) updateStats(); });
        updateStats();

        (function() {
            var subtitleEl = document.getElementById('brandSubtitle');
            var marqueeEl = document.getElementById('brandMarquee');
            var trackEl = document.getElementById('brandMarqueeTrack');
            if (!subtitleEl || !marqueeEl || !trackEl) return;

            var SPEED_PX_PER_SEC = 55; // scroll speed — lower is slower/more readable
            var REST_PAUSE = 6000; // ms the static subtitle stays visible between sweeps
            var runningAnim = null;

            function runMarqueePasses() {
                var containerWidth = marqueeEl.offsetWidth;
                var trackWidth = trackEl.scrollWidth;
                var startX = containerWidth;
                var endX = -trackWidth;
                var distance = startX - endX; // total px the track must travel to fully clear
                var passDuration = (distance / SPEED_PX_PER_SEC) * 1000;

                trackEl.style.transform = 'translateX(' + startX + 'px)';

                if (typeof trackEl.animate !== 'function') {
                    // Fallback for browsers without WAAPI: just show/hide without the scroll.
                    setTimeout(finishMarquee, passDuration);
                    return;
                }

                runningAnim = trackEl.animate(
                    [
                        { transform: 'translateX(' + startX + 'px)' },
                        { transform: 'translateX(' + endX + 'px)' }
                    ],
                    { duration: passDuration, iterations: 1, easing: 'linear', fill: 'forwards' }
                );
                runningAnim.onfinish = finishMarquee;
            }

            function finishMarquee() {
                // Sweep fully finished (text scrolled all the way off) — now fade
                // back to the static subtitle and rest before the next cycle.
                marqueeEl.classList.remove('brand-marquee--active');
                subtitleEl.classList.remove('brand-subtitle--hidden');
                setTimeout(cycleBrandHeader, REST_PAUSE);
            }

            function cycleBrandHeader() {
                if (document.hidden) {
                    // Tab not visible — check back later instead of running unseen.
                    setTimeout(cycleBrandHeader, REST_PAUSE);
                    return;
                }
                subtitleEl.classList.add('brand-subtitle--hidden');
                marqueeEl.classList.add('brand-marquee--active');
                // Let the fade-in kick off, then measure widths (layout is already
                // stable since the wrapper height never changes) and start the sweep.
                requestAnimationFrame(runMarqueePasses);
            }

            setTimeout(cycleBrandHeader, REST_PAUSE);
        })();

