// TVFS upload page - auth
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // AUTH FLOW
        // ============================================================
        function checkAuth() {
            var tier = getCookie('tvfs_tier');
            if (tier) {
                state.authenticated = true;
                state.tier = parseInt(tier);
                showAuthenticatedUI();
            } else {
                showPasswordUI();
            }
        }

        function showAuthenticatedUI() {
            applyTierVisibility();
            els.authSection.innerHTML = '';
            var statusDiv = document.createElement('div');
            statusDiv.className = 'auth-status';
            var statusText = document.createElement('span');
            statusText.className = 'auth-status-text';
            statusText.textContent = state.tier === 0 ? '✅ Host (until midnight)'
                : '✅ Authenticated (Tier ' + state.tier + (state.tier === 3 ? ', admin' : '') + ')';
            loadServerConfig();
            loadServerSettings();
            if (typeof updateAccessHint === 'function') updateAccessHint();
            var logoutBtn = document.createElement('button');
            logoutBtn.className = 'auth-logout-btn';
            logoutBtn.id = 'logoutBtn';
            logoutBtn.innerHTML = 'Logout';
            logoutBtn.addEventListener('click', function() {
                fetch('/api/logout', { method: 'POST', credentials: 'include' }).finally(function() {
                    deleteCookie('tvfs_tier');
                    deleteCookie('tvfs_token');
                    state.authenticated = false;
                    state.tier = 0;
                    showPasswordUI();
                });
            });
            statusDiv.appendChild(statusText);
            if (state.tier === 3) { // admin page link (the page checks the tier on the server too)
                var adminLink = document.createElement('a');
                adminLink.href = '/admin.html';
                adminLink.className = 'auth-logout-btn';
                adminLink.textContent = 'Admin';
                adminLink.style.textDecoration = 'none';
                statusDiv.appendChild(adminLink);
            }
            statusDiv.appendChild(logoutBtn);
            els.authSection.appendChild(statusDiv);

            els.uploadBtn.textContent = 'Upload Files';
            els.uploadBtn.disabled = false;

            updateTitleStatic();
        }

        function showPasswordUI() {
            applyTierVisibility();
            els.authSection.innerHTML = '';

            var userInput = document.createElement('input');
            userInput.type = 'text';
            userInput.id = 'username';
            userInput.placeholder = 'Username';
            userInput.autocomplete = 'off';
            userInput.autocapitalize = 'off';
            userInput.autocorrect = 'off';
            userInput.spellcheck = false;
            userInput.value = localStorage.getItem('tvfs_username') || '';
            els.authSection.appendChild(userInput);
            els.userInput = userInput;

            var pwInput = document.createElement('input');
            pwInput.type = 'password';
            pwInput.id = 'password';
            pwInput.placeholder = 'Access password';
            pwInput.autocomplete = 'off';
            els.authSection.appendChild(pwInput);
            els.pwInput = pwInput;

            // No separate "Log in" button — the main action button doubles
            // as the login button while logged out, and only becomes
            // "Upload Files" once authenticated.
            function syncLoginButtonState() {
                if (state.authenticated) return;
                var hasUser = userInput.value.trim().length > 0;
                var hasPw = pwInput.value.trim().length > 0;
                els.uploadBtn.textContent = 'Log In';
                els.uploadBtn.disabled = !(hasUser && hasPw);
            }
            userInput.addEventListener('input', syncLoginButtonState);
            pwInput.addEventListener('input', syncLoginButtonState);
            syncLoginButtonState();

            // No more checking on every keystroke — Enter or the button are
            // the only two ways to fire a login attempt.
            function maybeSubmit(e) { if (e.key === 'Enter') checkPassword(); }
            userInput.addEventListener('keydown', maybeSubmit);
            pwInput.addEventListener('keydown', maybeSubmit);
        }

        function checkPassword() {
            var user = els.userInput ? els.userInput.value.trim() : '';
            var pw = els.pwInput.value.trim();
            if (!user || !pw) {
                state.tier = 0;
                return;
            }

            if (els.uploadBtn) {
                els.uploadBtn.disabled = true;
                els.uploadBtn.textContent = 'Logging in…';
            }

            fetch('/api/verify-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: user, password: pw })
            })
            .then(function(r) { return r.json(); })
            .then(function(d) {
                state.tier = d.tier || 0;
                if (d.valid && typeof d.tier === "number" && d.tier >= 0) { // tier 0 = the host login
                    // Username itself isn't sensitive on its own (the password
                    // and session token still gate everything) — keep it around
                    // in localStorage, including after logout, so returning
                    // devices don't have to retype it every time.
                    localStorage.setItem('tvfs_username', user);

                    // Set verified cookie so welcome card hides on next load
                    if (!document.cookie.split(';').some(function(c) { return c.trim().startsWith('tvfs_verified='); })) {
                        var exp = new Date();
                        exp.setFullYear(exp.getFullYear() + 20);
                        document.cookie = 'tvfs_verified=1;expires=' + exp.toUTCString() + ';path=/';
                        var card = document.getElementById('welcomeCard');
                        if (card) {
                            card.style.animation = 'none';
                            card.style.transition = 'opacity 0.4s';
                            card.style.opacity = '0';
                            setTimeout(function() { card.style.display = 'none'; }, 400);
                        }
                    }
                    // Show cookie duration picker
                    showCookiePicker(pw, d.tier);
                } else if (els.uploadBtn) {
                    els.uploadBtn.disabled = false;
                    els.uploadBtn.textContent = 'Log In';
                    showError('Invalid username or password');
                }
            })
            .catch(function() {
                state.tier = 0;
                if (els.uploadBtn) {
                    els.uploadBtn.disabled = false;
                    els.uploadBtn.textContent = 'Log In';
                }
                showError('Login request failed — check your connection');
            });
        }

        function showCookiePicker(password, tier) {
            state.pendingPassword = password;
            state.pendingTier = tier;
            els.cookiePickerOverlay.classList.add('visible');
        }

        els.cookiePickerBtns.addEventListener('click', function(e) {
            var btn = e.target.closest('.cookie-duration-btn');
            if (!btn) return;
            setCookieAuth(state.pendingPassword, true);
        });

        els.cookieSkipBtn.addEventListener('click', function() {
            setCookieAuth(state.pendingPassword, false);
        });

        function setCookieAuth(password, remember) {
            var user = (els.userInput && els.userInput.value.trim()) || localStorage.getItem('tvfs_username') || '';
            fetch('/api/auth', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: user, password: password, remember: remember }),
                credentials: 'include'
            })
            .then(function(r) { return r.json().then(function(d) { return { ok: r.ok, d: d }; }); })
            .then(function(res) {
                if (!res.ok || !res.d || res.d.valid === false) {
                    els.cookiePickerOverlay.classList.remove('visible');
                    if (els.uploadBtn) {
                        els.uploadBtn.disabled = false;
                        els.uploadBtn.textContent = 'Log In';
                    }
                    showError('Invalid username or password');
                    return;
                }
                state.authenticated = true;
                state.tier = state.pendingTier;
                // tvfs_tier itself is still set server-side (JS-readable,
                // not httpOnly) — no need to also set it here client-side.
                els.cookiePickerOverlay.classList.remove('visible');
                showAuthenticatedUI();
                state.pendingPassword = null;
                // Cookie picker done — now offer install if eligible
                setTimeout(maybeShowInstallNudge, 300);
            })
            .catch(function() {
                els.cookiePickerOverlay.classList.remove('visible');
                if (els.uploadBtn) {
                    els.uploadBtn.disabled = false;
                    els.uploadBtn.textContent = 'Log In';
                }
            });
        }

        function getPassword() {
            if (state.authenticated) return null; // cookie auth, no password needed in body
            if (els.pwInput && els.pwInput.value) return els.pwInput.value.trim();
            return null;
        }

        // ============================================================
        // GENERIC DELETE-CONFIRMATION MODAL
        // Shift+click on any delete trigger skips this and runs immediately.
        // ============================================================
        var confirmDeleteOverlayEl = document.getElementById('confirmDeleteOverlay');
        var confirmDeleteTitleEl = document.getElementById('confirmDeleteTitle');
        var confirmDeleteTextEl = document.getElementById('confirmDeleteText');
        var confirmDeleteYesBtnEl = document.getElementById('confirmDeleteYesBtn');
        var confirmDeleteNoBtnEl = document.getElementById('confirmDeleteNoBtn');
        var confirmDeleteShiftNoteEl = document.getElementById('confirmDeleteShiftNote');
        var _pendingConfirmAction = null;

        function askToDelete(opts, onConfirm) {
            // opts: { title, text, shiftKey, shiftNote }
            if (opts.shiftKey) { onConfirm(); return; }
            confirmDeleteTitleEl.textContent = opts.title || '🗑️ Delete this?';
            confirmDeleteTextEl.textContent = opts.text || "This will permanently delete it from the server right now. This can't be undone.";
            if (confirmDeleteShiftNoteEl) {
                confirmDeleteShiftNoteEl.innerHTML = opts.shiftNote || 'Tip: hold <strong>Shift</strong> while clicking delete next time to skip this prompt.';
            }
            _pendingConfirmAction = onConfirm;
            confirmDeleteOverlayEl.classList.add('visible');
        }

        function closeConfirmDelete() {
            confirmDeleteOverlayEl.classList.remove('visible');
            _pendingConfirmAction = null;
        }

        if (confirmDeleteYesBtnEl) {
            confirmDeleteYesBtnEl.addEventListener('click', function() {
                var action = _pendingConfirmAction;
                closeConfirmDelete();
                if (action) action();
            });
        }
        if (confirmDeleteNoBtnEl) {
            confirmDeleteNoBtnEl.addEventListener('click', closeConfirmDelete);
        }
        if (confirmDeleteOverlayEl) {
            confirmDeleteOverlayEl.addEventListener('click', function(e) {
                if (e.target === confirmDeleteOverlayEl) closeConfirmDelete();
            });
        }

        // Small helper for auth on plain fetch DELETE calls (mirrors getPassword()
        // but shaped for a JSON body rather than form state).
        function authedFetch(url, opts) {
            opts = opts || {};
            opts.credentials = 'include';
            var pw = getPassword();
            if (pw) {
                opts.headers = Object.assign({ 'Content-Type': 'application/json' }, opts.headers || {});
                opts.body = JSON.stringify(Object.assign({ password: pw }, opts.body ? JSON.parse(opts.body) : {}));
            }
            return fetch(url, opts);
        }

        // "Delete" on a FINISHED upload — asks the server to delete it from
        // disk right now instead of waiting for its expiresAt.
// Opens/plays of own files (GET /api/stats), refreshed at most once a minute while the page is visible
        var fileStats = {}, fileStatsAt = 0;
        function refreshFileStats() {
            if (!state.authenticated || state.tier === 0 || document.hidden || Date.now() - fileStatsAt < 60000) return;
            fileStatsAt = Date.now();
            fetch('/api/stats', { credentials: 'include', cache: 'no-store' })
                .then(function(r) { return r.ok ? r.json() : null; })
                .then(function(d) {
                    if (!d) return;
                    var changed = JSON.stringify(d.files) !== JSON.stringify(fileStats);
                    fileStats = d.files || {};
                    state.globalStats = d.global || null;
                    if (changed) renderRecentSection();
                    if (typeof renderGlobalStats === 'function') renderGlobalStats();
                }).catch(function() {});
        }

// Settings stored on the server (only for real accounts, not the host login)
        function loadServerSettings() {
            var card = document.getElementById('expiredPagesCard');
            if (!card) return;
            card.style.display = state.tier > 0 ? '' : 'none';
            var syncCard = document.getElementById('settingsSyncCard');
            if (syncCard) syncCard.style.display = state.tier > 0 ? '' : 'none';
            if (state.tier <= 0) return;
            fetch('/api/settings', { credentials: 'include', cache: 'no-store' })
                .then(function(r) { return r.ok ? r.json() : null; })
                .then(function(d) { if (d) { markExpiredPagesChoice(d.expiredPageMonths); pullSettings(d.client); } })
                .catch(function() {});
        }
        function markExpiredPagesChoice(months) {
            document.querySelectorAll('#expiredPagesSwitch .tri-btn').forEach(function(b) {
                b.classList.toggle('active', parseInt(b.getAttribute('data-val')) === months);
            });
        }
        (function() {
            var sw = document.getElementById('expiredPagesSwitch');
            if (!sw) return;
            sw.addEventListener('click', function(e) {
                var b = e.target.closest('.tri-btn');
                if (!b) return;
                var months = parseInt(b.getAttribute('data-val'));
                markExpiredPagesChoice(months);
                fetch('/api/settings', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expiredPageMonths: months }) })
                    .catch(function() {});
            });
        })();
        function renderGlobalStats() {
            var el = document.getElementById('globalStatsText');
            var card = document.getElementById('globalStatsCard');
            if (card) card.style.display = state.tier > 0 ? '' : 'none';
            var g = state.globalStats;
            if (!el || !g) return;
            var since = new Date(g.since).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
            el.textContent = g.uploads.toLocaleString('en-US') + ' uploads, ' + fmtBytes(g.uploadedBytes) + ' uploaded and about ' +
                fmtBytes(g.downloadedBytes || 0) + ' downloaded or played, ' + g.opens.toLocaleString('en-US') + ' opens and ' +
                g.plays.toLocaleString('en-US') + ' plays since ' + since + '.';
        }

        // ─── Notifications when uploads finish (only while the tab is in the background) ───
        var NOTIFY_KEY = 'tvfs_notify';
        function notifyEnabled() { try { return localStorage.getItem(NOTIFY_KEY) === '1'; } catch (e) { return false; } }
        function notifyUploadsDone(results) {
            if (!notifyEnabled() || !document.hidden || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
            var ok = results.filter(function(r) { return !r.error; }).length, bad = results.length - ok;
            var title = bad === 0 ? (ok === 1 ? 'Upload finished' : ok + ' uploads finished') : (ok === 0 ? 'Upload failed' : ok + ' finished, ' + bad + ' failed');
            var body = results.length === 1 ? (results[0].originalName || '') : 'TVFS';
            try { var n = new Notification(title, { body: body, icon: '/icon-192.png', tag: 'tvfs-upload' }); n.onclick = function() { window.focus(); n.close(); }; } catch (e) {}
        }
        (function() {
            var sw = document.getElementById('notifySwitch');
            if (!sw) return;
            var explain = document.getElementById('notifyExplain');
            function mark(on) { sw.querySelectorAll('.tri-btn').forEach(function(b) { b.classList.toggle('active', (b.getAttribute('data-val') === 'on') === on); }); }
            mark(notifyEnabled());
            if (typeof Notification === 'undefined') { sw.style.opacity = '0.4'; if (explain) explain.textContent = 'This browser cannot show notifications.'; return; }
            sw.addEventListener('click', function(e) {
                var b = e.target.closest('.tri-btn'); if (!b) return;
                var on = b.getAttribute('data-val') === 'on';
                if (!on) { try { localStorage.setItem(NOTIFY_KEY, '0'); } catch (err) {} mark(false); return; }
                Notification.requestPermission().then(function(p) {
                    var granted = p === 'granted';
                    try { localStorage.setItem(NOTIFY_KEY, granted ? '1' : '0'); } catch (err) {}
                    mark(granted);
                    if (!granted && explain) explain.textContent = 'Notifications are blocked for this site in the browser settings.';
                });
            });
        })();

        // ─── Settings sync across devices (opt-in; stored on the server as the "client" setting) ───
        var SYNC_KEYS = ['theme', 'tvfs_glass', 'tvfs_layout', 'tvfs_bg_motion', 'tvfs_autocopy_mode', 'tvfs_autocopy_image_mode',
            'tvfs_autocopy_prefer_tool', 'tvfs_voice_format', 'tvfs_voice_cleanup', 'tvfs_voice_auto', 'tvfs_voice_gain',
            'tvfs_tvfs_users_only_mode_enabled', 'tvfs_notify', 'tvfs_text_side', 'tvfs_card_layout'];
        var SYNC_ON_KEY = 'tvfs_settings_sync';
        function syncOn() { try { return localStorage.getItem(SYNC_ON_KEY) === '1'; } catch (e) { return false; } }
        function settingsSnapshot() {
            var out = {};
            SYNC_KEYS.forEach(function(k) { try { var v = localStorage.getItem(k); if (v !== null) out[k] = v; } catch (e) {} });
            return out;
        }
        var lastPushed = null;
        function pushSettings() {
            if (!syncOn() || !state.authenticated || state.tier <= 0) return;
            var snap = JSON.stringify(settingsSnapshot());
            if (snap === lastPushed) return;
            lastPushed = snap;
            fetch('/api/settings', { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client: JSON.parse(snap) }) }).catch(function() {});
        }
        // After login the copy on the server wins; the page reloads once when that changed something here
        function pullSettings(serverClient) {
            if (!syncOn()) return;
            if (!serverClient) { pushSettings(); return; }
            var changed = false;
            SYNC_KEYS.forEach(function(k) {
                if (!Object.prototype.hasOwnProperty.call(serverClient, k)) return;
                try { if (localStorage.getItem(k) !== String(serverClient[k])) { localStorage.setItem(k, String(serverClient[k])); changed = true; } } catch (e) {}
            });
            lastPushed = JSON.stringify(settingsSnapshot());
            var guard = 'tvfs_sync_reloaded';
            if (changed && !sessionStorage.getItem(guard)) { sessionStorage.setItem(guard, '1'); location.reload(); }
        }
        setInterval(function() { if (!document.hidden) pushSettings(); }, 4000);
        window.addEventListener('pagehide', pushSettings);
        (function() {
            var sw = document.getElementById('settingsSyncSwitch');
            if (!sw) return;
            function mark(on) { sw.querySelectorAll('.tri-btn').forEach(function(b) { b.classList.toggle('active', (b.getAttribute('data-val') === 'on') === on); }); }
            mark(syncOn());
            sw.addEventListener('click', function(e) {
                var b = e.target.closest('.tri-btn'); if (!b) return;
                var on = b.getAttribute('data-val') === 'on';
                try { localStorage.setItem(SYNC_ON_KEY, on ? '1' : '0'); } catch (err) {}
                mark(on);
                if (on) { lastPushed = null; pushSettings(); } // this device becomes the copy the others get
            });
        })();

        // "Keep for the maximum length": the server extends the file as far as the rules allow
        function keepForMax(item, btn) {
            btn.disabled = true;
            fetch('/api/file/' + encodeURIComponent(item.id) + '/keep-max', { method: 'POST', credentials: 'include' })
                .then(function(r) { return r.ok ? r.json() : null; })
                .then(function(d) {
                    if (!d || !d.expiresAt) { btn.disabled = false; return; }
                    saveRecentUploads(loadRecentUploads().map(function(e) { if (e.id === item.id) e.expiresAt = d.expiresAt; return e; }));
                    renderRecentSection();
                }).catch(function() { btn.disabled = false; });
        }

        function keepBatchForMax(g, btn) {
            btn.disabled = true;
            fetch('/api/batch/' + encodeURIComponent(g.id) + '/keep-max', { method: 'POST', credentials: 'include' })
                .then(function(r) { return r.ok ? r.json() : null; })
                .then(function(d) {
                    if (!d || !d.files) { btn.disabled = false; return; }
                    var until = {};
                    d.files.forEach(function(f) { until[f.id] = f.expiresAt; });
                    saveRecentUploads(loadRecentUploads().map(function(e) { if (until[e.id]) e.expiresAt = until[e.id]; return e; }));
                    renderRecentSection();
                }).catch(function() { btn.disabled = false; });
        }

        function deleteBatch(g, shiftKey) {
            var n = g.items.length + (g.items.length === 1 ? ' file' : ' files');
            askToDelete({
                title: '\uD83D\uDDD1\uFE0F Delete the whole batch?',
                text: (g.name ? '"' + g.name + '" with ' : 'The batch with ') + n + ' and its page will be permanently deleted from the server right now.',
                shiftKey: shiftKey
            }, function() {
                authedFetch('/api/batch/' + encodeURIComponent(g.id), { method: 'DELETE' })
                    .then(function(r) {
                        if (!r.ok) throw new Error();
                        saveRecentUploads(loadRecentUploads().filter(function(e) { return e.batchId !== g.id; }));
                        renderRecentSection();
                    })
                    .catch(function() { showError('The batch could not be deleted, try again.'); });
            });
        }

        function deleteFinishedUpload(item, shiftKey) {
            var gone = item.expired || (item.expiresAt && item.expiresAt <= Date.now());
            if (gone) {
                // the file itself is already gone: this removes its "expired" (410) page and the list item
                askToDelete({
                    title: '🗑️ Remove the expired page?',
                    text: 'The link will no longer say the file expired; it will simply not exist.',
                    shiftKey: shiftKey
                }, function() {
                    fetch('/api/expired/' + encodeURIComponent(item.id), { method: 'DELETE', credentials: 'include' })
                        .catch(function() {})
                        .finally(function() {
                            saveRecentUploads(loadRecentUploads().filter(function(e) { return e.id !== item.id; }));
                            renderRecentSection();
                        });
                });
                return;
            }
            askToDelete({
                title: '🗑️ Delete this file?',
                text: '"' + (item.name || 'this file') + '" will be permanently deleted from the server right now.',
                shiftKey: shiftKey
            }, function() {
                authedFetch('/api/file/' + encodeURIComponent(item.id), { method: 'DELETE' })
                    .catch(function() {})
                    .finally(function() {
                        saveRecentUploads(loadRecentUploads().filter(function(e) { return e.id !== item.id; }));
                        renderRecentSection();
                    });
            });
        }

        // "X" on a NOT FINISHED upload — forgets it locally only. Chunks stay
        // on the server and clear themselves after the normal 24h window.
        function forgetUnfinishedLocally(item) {
            if (item.resumeStorageKey) {
                try { localStorage.removeItem(item.resumeStorageKey); } catch (e) {}
            }
            renderRecentSection();
        }

        // "Delete" on a NOT FINISHED upload — actively wipes the chunks +
        // manifest on the server right now, then forgets it locally too.
        function deleteUnfinishedUpload(item, shiftKey) {
            askToDelete({
                title: '🗑️ Delete unfinished upload?',
                text: 'This will delete everything already uploaded for "' + (item.name || 'this upload') + '" from the server right now.',
                shiftKey: shiftKey
            }, function() {
                if (!item.uploadId) { forgetUnfinishedLocally(item); return; }
                authedFetch('/api/upload/chunks/' + encodeURIComponent(item.uploadId), { method: 'DELETE' })
                    .catch(function() {})
                    .finally(function() {
                        forgetUnfinishedLocally(item);
                    });
            });
        }

