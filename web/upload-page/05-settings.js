// TVFS upload page - settings
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // EXPIRATION PILLS
        // ============================================================
        function updateExpiryDate() {
            var d = new Date(Date.now() + state.expirationMinutes * 60 * 1000);
            // Under 1 day: show weekday + exact time (a bare date isn't precise
            // enough to be useful for a 5-minute or 1-hour window).
            var opts = state.expirationMinutes < 1440
                ? { weekday: 'short', hour: '2-digit', minute: '2-digit' }
                : { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' };
            els.expiryDate.textContent = 'Files expire on: ' + d.toLocaleDateString('en-US', opts);
        }
        updateExpiryDate();

        els.expiryPills.addEventListener('click', function(e) {
            var btn = e.target.closest('.expiry-pill');
            if (!btn || btn.classList.contains('off')) return;
            var minutes = parseInt(btn.getAttribute('data-minutes'));
            state.expirationMinutes = minutes;
            els.expiryPills.querySelectorAll('.expiry-pill').forEach(function(p) { p.classList.remove('selected'); });
            btn.classList.add('selected');
            updateExpiryDate();
        });

        // Upload rules of this account from the server (/api/config): the longest expiry depends on
        // the tier, the file size and the free space; what the server would not allow is greyed out.
        state.limits = null;
        function loadServerConfig() {
            fetch('/api/config', { credentials: 'include', cache: 'no-store' })
                .then(function(r) { return r.ok ? r.json() : null; })
                .then(function(cfg) { state.limits = cfg; applyExpiryLimits(); })
                .catch(function() {});
        }
        // Same rule as the server (limits.js); 0 = this file cannot be uploaded now
        function allowedMinutesFor(size) {
            var c = state.limits;
            if (!c) return Infinity;
            if (size > c.maxFileBytes) return 0;
            if (c.availableBytes !== null && size > c.availableBytes) return 0;
            if (c.tier === 0) return Math.max(1, Math.floor((c.untilMidnight - Date.now()) / 60000));
            var max = c.tierMaxMinutes || 0;
            if (c.sizeSteps && c.sizeSteps.length) {
                var step = c.sizeSteps.find(function(s) { return size <= s.upTo; });
                max = step ? step.maxMinutes : 0;
                if (c.availableBytes) {
                    var share = (size + (c.storedBytes || 0)) / c.availableBytes; // what you already keep counts too
                    var sp = c.spaceSteps.find(function(s) { return share <= s.upTo; });
                    var byShare = sp ? Math.max(1440, Math.floor(c.tierMaxMinutes * sp.factor)) : 1440;
                    max = Math.min(max, byShare);
                }
            }
            return max;
        }
        function fmtMinutes(m) {
            if (m >= 1440) { var d = Math.round(m / 144) / 10; return d + (d === 1 ? ' day' : ' days'); }
            if (m >= 60) return Math.round(m / 6) / 10 + ' h';
            return m + ' min';
        }
        function applyExpiryLimits() {
            if (!state.limits) return;
            var biggest = 0;
            selectedFiles.forEach(function(e) { if (e.file && e.file.size > biggest) biggest = e.file.size; });
            var allowed = allowedMinutesFor(biggest);
            var why = state.limits.tier === 0 ? 'Host uploads are deleted at midnight'
                : biggest > 0 ? 'At most ' + fmtMinutes(allowed) + ' for a file this big right now'
                : 'At most ' + fmtMinutes(allowed) + ' for your account';
            var pills = els.expiryPills.querySelectorAll('.expiry-pill');
            var best = null;
            // Options above what this tier can EVER get are not shown at all (host: under a day, tier 1: 7 days,
            // tier 2: 14 days); options blocked only for now (file size, free space) stay visible but greyed.
            var ceiling = state.limits.tier === 0 ? 1439 : (state.limits.tierMaxMinutes || Infinity);
            pills.forEach(function(p) {
                var m = parseInt(p.getAttribute('data-minutes'));
                var never = m > ceiling;
                p.style.display = never ? 'none' : '';
                var off = never || m > allowed;
                p.classList.toggle('off', off);
                p.title = off ? why : '';
                p.setAttribute('aria-disabled', off ? 'true' : 'false');
                if (!off) best = p;
            });
            var sel = els.expiryPills.querySelector('.expiry-pill.selected');
            if (sel && sel.classList.contains('off') && best) {
                sel.classList.remove('selected');
                best.classList.add('selected');
                state.expirationMinutes = parseInt(best.getAttribute('data-minutes'));
            }
            updateExpiryDate();
        }

        // Hides what the current login can never use (instead of showing it greyed out):
        // account-only features for logged-out visitors and the host, styled links for the host.
        function applyTierVisibility() {
            var tier = state.authenticated ? state.tier : -1;
            var account = tier >= 1, host = tier === 0;
            var show = function(el, on) { if (el) el.style.display = on ? '' : 'none'; };
            document.querySelectorAll('a.info-card[href="#check"]').forEach(function(a) { show(a, account); });
            if (!account && typeof currentView !== 'undefined' && currentView === 'check') location.hash = '';
            ['globalStatsCard', 'expiredPagesCard', 'settingsSyncCard'].forEach(function(id) { show(document.getElementById(id), account); });
            // the host gets plain links only, so "Styled" would do the same as "Normal"
            var styledBtn = els.autoCopyTriSwitch && els.autoCopyTriSwitch.querySelector('[data-mode="styled"]');
            show(styledBtn, !host);
            show(document.getElementById('autoCopyImageRow'), !host);
            var imgExplain = document.getElementById('autoCopyImageExplainText');
            if (imgExplain && imgExplain.parentNode) show(imgExplain.parentNode, !host);
            applyAutoCopyTriSwitch();
            if (host && state.autoCopyMode === 'styled') {
                var normalBtn = els.autoCopyTriSwitch.querySelector('[data-mode="normal"]');
                if (normalBtn) normalBtn.classList.add('active'); // shown only; the saved choice stays for real accounts
            }
            if (state.limits) applyExpiryLimits();
        }

        // ============================================================
        // CHUNK CONFIGURATION CARD
        // ============================================================
        // Small standalone "typing" message helper for the chunk-config warning/caution/
        // prevented messages, which need their own independent box + timing.
        var chunkMsgTypeTimer = null;
        function chunkMsgSet(kind, text) {
            // kind: null (hide), 'warn', 'caution', 'prevented'
            if (chunkMsgTypeTimer) { clearInterval(chunkMsgTypeTimer); chunkMsgTypeTimer = null; }
            els.chunkMsgBox.classList.remove('warn', 'caution', 'prevented');
            if (!kind) {
                els.chunkMsgBox.classList.remove('show');
                els.chunkMsgText.textContent = '';
                els.chunkMsgText.classList.remove('typing');
                return;
            }
            els.chunkMsgBox.classList.add(kind, 'show');
            els.chunkMsgText.classList.add('typing');
            var i = 0;
            chunkMsgTypeTimer = setInterval(function() {
                i++;
                els.chunkMsgText.textContent = text.slice(0, i);
                if (i >= text.length) {
                    clearInterval(chunkMsgTypeTimer);
                    chunkMsgTypeTimer = null;
                    els.chunkMsgText.classList.remove('typing');
                }
            }, 14);
        }

        function evaluateChunkConfig() {
            var count = parseInt(els.chunkCountInput.value, 10);
            var sizeMB = parseInt(els.chunkSizeInput.value, 10);

            els.chunkSizeInput.classList.remove('invalid');
            els.chunkCountInput.classList.remove('invalid');

            if (!Number.isFinite(sizeMB) || sizeMB < 1) {
                chunkMsgSet(null);
                return;
            }

            // The single chunk-size field alone hitting the infra ceiling is
            // the strictest case — flag it in red and force the user to
            // re-enter a smaller number, regardless of the stream count.
            if (sizeMB >= MAX_TOTAL_MB) {
                els.chunkSizeInput.classList.add('invalid');
                els.chunkSizeInput.value = '';
                chunkMsgSet('prevented', "Prevented: Our infrastructure doesn't allow simultaneous uploading of more than 100 MB. Try putting in a lower chunk size for uploads to work.");
                return;
            }

            if (!Number.isFinite(count) || count < 1) {
                chunkMsgSet(null);
                return;
            }

            var total = count * sizeMB;

            if (total >= MAX_TOTAL_MB) {
                chunkMsgSet('warn', 'Warning: Errors may occur when the intermediate total exceeds 100 MB. Try lowering the numbers for more optimal results.');
                return;
            }

            if (total >= CAUTION_TOTAL_MB) {
                chunkMsgSet('caution', "Caution: The size of chunk in MB is not the final size of request. Overhead containing some additional info is sent with the chunk too and you're risking transfering more than 100 MB at once, which could result in bugs. We strongly advise you to lower the number slightly just in case.");
                return;
            }

            chunkMsgSet(null);
        }

        function commitChunkConfig() {
            var count = clampInt(els.chunkCountInput.value, MIN_CHUNK_COUNT, MAX_CHUNK_COUNT, state.chunkCount || DEFAULT_CHUNK_COUNT);
            var sizeMB = clampInt(els.chunkSizeInput.value, MIN_CHUNK_SIZE_MB, MAX_TOTAL_MB - 1, state.chunkSizeMB || DEFAULT_CHUNK_SIZE_MB);
            state.chunkCount = count;
            state.chunkSizeMB = sizeMB;
            els.chunkCountInput.value = count;
            els.chunkSizeInput.value = sizeMB;
            localStorage.setItem('tvfs_chunk_count', String(count));
            localStorage.setItem('tvfs_chunk_size_mb', String(sizeMB));
            evaluateChunkConfig();
        }

        // Reject decimals/non-digits as the user types — whole numbers only.
        function blockNonIntegerKeys(e) {
            if (['.', ',', 'e', 'E', '+', '-'].indexOf(e.key) !== -1) e.preventDefault();
        }
        els.chunkCountInput.addEventListener('keydown', blockNonIntegerKeys);
        els.chunkSizeInput.addEventListener('keydown', blockNonIntegerKeys);

        els.chunkCountInput.addEventListener('input', evaluateChunkConfig);
        els.chunkSizeInput.addEventListener('input', evaluateChunkConfig);
        els.chunkCountInput.addEventListener('change', commitChunkConfig);
        els.chunkSizeInput.addEventListener('change', commitChunkConfig);
        els.chunkCountInput.addEventListener('blur', commitChunkConfig);
        els.chunkSizeInput.addEventListener('blur', commitChunkConfig);

        // Reflect whatever was restored from localStorage on load.
        els.chunkCountInput.value = state.chunkCount;
        els.chunkSizeInput.value = state.chunkSizeMB;

        if (els.chunkReadMoreBtn) {
            els.chunkReadMoreBtn.addEventListener('click', function() {
                var expanded = els.chunkExplainText.classList.toggle('expanded');
                els.chunkExplainText.classList.toggle('clamped', !expanded);
                els.chunkReadMoreBtn.textContent = expanded ? 'Read less' : 'Read more';
            });
        }

        // "Manage automatically" (default) vs "Fixed" — toggles which set of
        // inputs/explainer is visible and which getChunkSize()/
        // getMaxParallelStreams() read from. wireTriSwitch/setChunkAutoManage
        // are safe to use here even though wireTriSwitch is declared further
        // down — it's a hoisted function declaration in the same script.
        function setChunkAutoManage(enabled) {
            state.chunkAutoManage = enabled;
            localStorage.setItem('tvfs_chunk_auto', enabled ? '1' : '0');
            if (els.chunkManualRow) els.chunkManualRow.style.display = enabled ? 'none' : '';
            if (els.chunkFixedExplainWrap) els.chunkFixedExplainWrap.style.display = enabled ? 'none' : '';
            if (els.chunkAutoExplainWrap) els.chunkAutoExplainWrap.style.display = enabled ? '' : 'none';
            if (enabled) {
                if (state.autoChunkPlan) {
                    renderAutoChunkStatus();
                } else if (els.chunkAutoStatusText) {
                    els.chunkAutoStatusText.textContent = 'No real data yet — this device\'s first chunked upload uses the 30 MB × 3 default, then adapts from there.';
                }
            } else {
                chunkMsgSet(null);
                evaluateChunkConfig();
            }
        }
        var chunkAutoSwitchCtl = wireTriSwitch('chunkAutoSwitch', function(val) {
            setChunkAutoManage(val === 'on');
        });
        if (chunkAutoSwitchCtl && chunkAutoSwitchCtl.set) chunkAutoSwitchCtl.set(state.chunkAutoManage ? 'on' : 'off');
        setChunkAutoManage(state.chunkAutoManage);

        var autoCopyReadMoreBtn = document.getElementById('autoCopyReadMoreBtn');
        var autoCopyExplainText = document.getElementById('autoCopyExplainText');
        if (autoCopyReadMoreBtn && autoCopyExplainText) {
            autoCopyReadMoreBtn.addEventListener('click', function() {
                var expanded = autoCopyExplainText.classList.toggle('expanded');
                autoCopyExplainText.classList.toggle('clamped', !expanded);
                autoCopyReadMoreBtn.textContent = expanded ? 'Read less' : 'Read more';
            });
        }

        // ============================================================
        // AUTO COPY TRI-SWITCH (off / normal / styled)
        // ============================================================
        function applyAutoCopyTriSwitch() {
            els.autoCopyTriSwitch.querySelectorAll('.tri-btn').forEach(function(btn) {
                btn.classList.toggle('active', btn.getAttribute('data-mode') === state.autoCopyMode);
            });
        }
        applyAutoCopyTriSwitch(); // reflect value restored from localStorage on load
        applyTierVisibility(); // logged out until the login check says otherwise

        // Time moves on while the page stays open: the "Files expire on" date and the options that are greyed
        // only for now (the host's time to midnight) are recomputed every 20 s and when the tab comes back.
        // The server computes the real expiry itself at upload time, so this only keeps the page honest.
        function refreshExpiryClock() {
            if (document.hidden) return;
            if (state.limits && state.limits.tier === 0 && state.limits.untilMidnight && Date.now() >= state.limits.untilMidnight) {
                loadServerConfig(); // a new day for the host: fresh limits (or the login has ended)
                return;
            }
            if (state.limits) applyExpiryLimits(); else updateExpiryDate();
        }
        setInterval(refreshExpiryClock, 20000);
        document.addEventListener('visibilitychange', refreshExpiryClock);

        els.autoCopyTriSwitch.addEventListener('click', function(e) {
            var btn = e.target.closest('.tri-btn');
            if (!btn) return;
            state.autoCopyMode = btn.getAttribute('data-mode');
            localStorage.setItem('tvfs_autocopy_mode', state.autoCopyMode);
            applyAutoCopyTriSwitch();
        });

        var autoCopyPreferReadMoreBtn = document.getElementById('autoCopyPreferReadMoreBtn');
        var autoCopyPreferExplainText = document.getElementById('autoCopyPreferExplainText');
        if (autoCopyPreferReadMoreBtn && autoCopyPreferExplainText) {
            autoCopyPreferReadMoreBtn.addEventListener('click', function() {
                var expanded = autoCopyPreferExplainText.classList.toggle('expanded');
                autoCopyPreferExplainText.classList.toggle('clamped', !expanded);
                autoCopyPreferReadMoreBtn.textContent = expanded ? 'Read less' : 'Read more';
            });
        }

        // ============================================================
        // AUTO COPY — File vs Tool preference. Only two states: whichever
        // one is NOT active gets its 'active' class removed, so this can
        // never land in a mixed/ambiguous state. The Off/Normal/Styled
        // switch above still decides plain vs styled once this decides
        // *which* link (file or tool) that applies to.
        // ============================================================
        function applyAutoCopyPreferTriSwitch() {
            if (!els.autoCopyPreferTriSwitch) return;
            els.autoCopyPreferTriSwitch.querySelectorAll('.tri-btn').forEach(function(btn) {
                var isTool = btn.getAttribute('data-prefer') === 'tool';
                btn.classList.toggle('active', isTool === state.autoCopyPreferTool);
            });
        }
        applyAutoCopyPreferTriSwitch();

        if (els.autoCopyPreferTriSwitch) {
            els.autoCopyPreferTriSwitch.addEventListener('click', function(e) {
                var btn = e.target.closest('.tri-btn');
                if (!btn) return;
                state.autoCopyPreferTool = btn.getAttribute('data-prefer') === 'tool';
                localStorage.setItem('tvfs_autocopy_prefer_tool', state.autoCopyPreferTool ? '1' : '0');
                applyAutoCopyPreferTriSwitch();
            });
        }

        // ============================================================
        // AUTO COPY — Image override. Normal/Styled, independent of the
        // general Off/Normal/Styled switch above. Only relevant once that
        // switch has already decided auto copy is on at all — this just
        // decides which flavor of link gets grabbed when the upload was
        // an image. Defaults to Normal since images embed fine as-is.
        // ============================================================
        function applyAutoCopyImageTriSwitch() {
            if (!els.autoCopyImageTriSwitch) return;
            els.autoCopyImageTriSwitch.querySelectorAll('.tri-btn').forEach(function(btn) {
                btn.classList.toggle('active', btn.getAttribute('data-mode') === state.autoCopyImageMode);
            });
        }
        applyAutoCopyImageTriSwitch();

        if (els.autoCopyImageTriSwitch) {
            els.autoCopyImageTriSwitch.addEventListener('click', function(e) {
                var btn = e.target.closest('.tri-btn');
                if (!btn) return;
                state.autoCopyImageMode = btn.getAttribute('data-mode');
                localStorage.setItem('tvfs_autocopy_image_mode', state.autoCopyImageMode);
                applyAutoCopyImageTriSwitch();
            });
        }

        var autoCopyImageReadMoreBtn = document.getElementById('autoCopyImageReadMoreBtn');
        var autoCopyImageExplainText = document.getElementById('autoCopyImageExplainText');
        if (autoCopyImageReadMoreBtn && autoCopyImageExplainText) {
            autoCopyImageReadMoreBtn.addEventListener('click', function() {
                var expanded = autoCopyImageExplainText.classList.toggle('expanded');
                autoCopyImageExplainText.classList.toggle('clamped', !expanded);
                autoCopyImageReadMoreBtn.textContent = expanded ? 'Read less' : 'Read more';
            });
        }

