// TVFS upload page - views
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // THEME TOGGLE
        // ============================================================
        if (localStorage.getItem('theme') === 'light') {
            document.body.classList.add('light-mode');
            els.themeToggle.textContent = '☀️';
        }

        els.themeToggle.addEventListener('click', function() {
            document.body.classList.toggle('light-mode');
            var isLight = document.body.classList.contains('light-mode');
            localStorage.setItem('theme', isLight ? 'light' : 'dark');
            els.themeToggle.textContent = isLight ? '☀️' : '🌙';
            syncAppearanceSwitches();
        });

        // ============================================================
        // VIEWS — #settings and #check replace the main cards (like the
        // naTiVeFS app pages). The hash keeps Back/Forward and links working.
        // ============================================================
        var currentView = '';
        var mainScrollTop = 0;
        var mqDesktop = window.matchMedia('(min-width: 900px)');
        var mqThreeCol = window.matchMedia('(min-width: 1200px)');
        // wide windows show Settings (1200+) and File Check (900+) all the time: their links only point at them
        function alwaysShown(v) { return (v === 'settings' && mqThreeCol.matches) || (v === 'check' && mqDesktop.matches); }
        // quiet = the page just loaded with this hash: no focus grab
        function pulseCard(v, quiet) {
            var p = document.getElementById(v + 'View');
            if (p.scrollIntoView) p.scrollIntoView({ block: 'nearest' });
            if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                p.classList.remove('pulse'); void p.offsetWidth; p.classList.add('pulse');
            }
            if (v === 'check' && !quiet) chk.input.focus();
        }
        var viewReady = false;
        var scrollWrap = document.querySelector('.scroll-wrap');

        function applyView() {
            var v = location.hash.replace('#', '');
            if (v !== 'settings' && v !== 'check') v = '';
            if (alwaysShown(v)) {
                history.replaceState(null, '', location.pathname + location.search);
                pulseCard(v, !viewReady);
                v = '';
            }
            if (v === currentView) return;
            if (currentView === '') mainScrollTop = scrollWrap.scrollTop;
            document.body.classList.remove('view-settings', 'view-check');
            if (v) document.body.classList.add('view-' + v);
            if (v === 'check') checkOpened();
            scrollWrap.scrollTop = v ? 0 : mainScrollTop;
            currentView = v;
        }
        window.addEventListener('hashchange', applyView);

        // Back: return to the main view without adding a history entry when we came from it
        document.querySelectorAll('[data-view-back]').forEach(function(a) {
            a.addEventListener('click', function(e) {
                e.preventDefault();
                if (history.state && history.state.tvfsView) history.back();
                else { history.replaceState(null, '', location.pathname + location.search); applyView(); }
            });
        });
        document.querySelectorAll('a[href="#settings"], a[href="#check"]').forEach(function(a) {
            a.addEventListener('click', function(e) {
                e.preventDefault();
                var target = a.getAttribute('href').slice(1);
                if (alwaysShown(target)) { pulseCard(target); return; }
                history.pushState({ tvfsView: true }, '', a.getAttribute('href'));
                applyView();
            });
        });
        window.addEventListener('popstate', applyView);

        // ============================================================
        // DESKTOP LAYOUT - the columns themselves are pure CSS (see "Desktop
        // layout"). Here: the cards glide to their new place when the layout
        // switches (FLIP: remember where each card was, let CSS move it, then
        // animate from the old place). Work happens only while the window is
        // resized; nothing runs at rest.
        // ============================================================
        try { (function() {
            var cards = ['mainCard', 'settingsCard', 'recentCard', 'settingsView', 'checkView', 'linksCard']
                .map(function(id) { return document.getElementById(id); });
            var mqs = [mqDesktop, mqThreeCol, window.matchMedia('(min-width: 1800px)')];
            var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
            var easing = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
            var last = null, pending = false;
            function rects() { return cards.map(function(c) { return c.getBoundingClientRect(); }); }
            function snapshot() {
                // a running glide would be measured mid-flight
                cards.forEach(function(c) { if (c.getAnimations) c.getAnimations().forEach(function(a) { a.cancel(); }); });
                last = rects(); pending = false;
            }
            // keep the layout of the previous frame: a media query change is reported after the new layout applies.
            // Height-only resizes (phone address bar showing/hiding) change no layout column: skipped, no measuring.
            var lastW = window.innerWidth;
            window.addEventListener('resize', function() {
                if (window.innerWidth === lastW) return;
                lastW = window.innerWidth;
                if (!pending) { pending = true; requestAnimationFrame(snapshot); }
            });
            function glide() {
                if (!last || reduce.matches) { snapshot(); return; }
                var before = last, after = rects();
                cards.forEach(function(c, i) {
                    var a = before[i], b = after[i];
                    if (!b.width) return;
                    if (!a.width) {
                        c.animate([{ opacity: 0, transform: 'translateY(12px) scale(0.98)' }, { opacity: 1, transform: 'none' }],
                                  { duration: 380, easing: easing });
                        return;
                    }
                    var dx = a.left - b.left, dy = a.top - b.top;
                    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
                    c.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }],
                              { duration: 460, easing: easing });
                });
                snapshot();
            }
            mqs.forEach(function(mq) {
                var onChange = function() {
                    if (alwaysShown(currentView)) {
                        history.replaceState(null, '', location.pathname + location.search);
                        applyView();
                    }
                    glide();
                };
                if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange); // Safari < 14
            });
            // first paint on a wide window: the side panels slide in once per browser session, not on every reload
            var introSeen = false;
            try { introSeen = sessionStorage.getItem('tvfs_intro') === '1'; sessionStorage.setItem('tvfs_intro', '1'); } catch (e) {}
            if (mqs[0].matches && !reduce.matches && !introSeen) {
                var from = { recentCard: 18, checkView: 18, linksCard: 18, settingsView: -18 };
                Object.keys(from).forEach(function(id, i) {
                    var el = document.getElementById(id);
                    if (!el.getBoundingClientRect().width) return;
                    el.animate([{ opacity: 0, transform: 'translateX(' + from[id] + 'px)' }, { opacity: 1, transform: 'none' }],
                               { duration: 520, delay: 120 + i * 70, easing: easing, fill: 'backwards' });
                });
            }
            snapshot();
        })(); } catch (e) { /* cosmetic only: the uploader must start even if this fails */ }
        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape' && currentView && document.activeElement !== chk.input) {
                document.querySelector('#' + currentView + 'View [data-view-back]').click();
            }
        });

        // ============================================================
        // APPEARANCE SETTINGS — theme, glass, background motion
        // ============================================================
        function setSwitch(id, val) {
            document.querySelectorAll('#' + id + ' .tri-btn').forEach(function(b) {
                b.classList.toggle('active', b.getAttribute('data-val') === val);
            });
        }
        function onSwitch(id, fn) {
            document.querySelectorAll('#' + id + ' .tri-btn').forEach(function(b) {
                b.addEventListener('click', function() { fn(b.getAttribute('data-val')); });
            });
        }
        function bgMotionPref() {
            var v = localStorage.getItem('tvfs_bg_motion');
            return (v === '0' || v === '30' || v === '60') ? v : 'full';
        }
        function syncAppearanceSwitches() {
            setSwitch('layoutSwitch', document.body.classList.contains('compact') ? 'compact' : 'normal');
            setSwitch('themeSwitch', document.body.classList.contains('light-mode') ? 'light' : 'dark');
            setSwitch('glassSwitch', document.body.classList.contains('no-glass') ? 'off' : 'on');
            setSwitch('bgMotionSwitch', bgMotionPref());
            setSwitch('textSideSwitch', localStorage.getItem('tvfs_text_side') === 'off' ? 'off' : 'on');
        }
        if (localStorage.getItem('tvfs_glass') === 'off') document.body.classList.add('no-glass');
        try { if (localStorage.getItem('tvfs_layout') === 'compact') document.body.classList.add('compact'); } catch (e) {}
        syncAppearanceSwitches();

        onSwitch('themeSwitch', function(val) {
            if ((val === 'light') !== document.body.classList.contains('light-mode')) els.themeToggle.click();
        });
        onSwitch('layoutSwitch', function(val) {
            document.body.classList.toggle('compact', val === 'compact');
            try { localStorage.setItem('tvfs_layout', val); } catch (e) {}
            syncAppearanceSwitches();
        });
        // back to the default layout (later also card positions)
        document.getElementById('layoutResetBtn').addEventListener('click', function() {
            document.body.classList.remove('compact');
            try { localStorage.removeItem('tvfs_layout'); } catch (e) {}
            syncAppearanceSwitches();
        });
        onSwitch('glassSwitch', function(val) {
            document.body.classList.toggle('no-glass', val === 'off');
            localStorage.setItem('tvfs_glass', val);
            syncAppearanceSwitches();
        });
        // Called by the background loop when frames stay slow with Glass on: offer (never force) turning it off.
        // Asked once per browser; the answer is kept.
        window.TVFS_suggestGlassOff = function(fps) {
            var asked = null;
            try { asked = localStorage.getItem('tvfs_glass_hint'); } catch (e) {}
            if (asked || document.body.classList.contains('no-glass') || document.getElementById('glassHint')) return;
            var box = document.createElement('div');
            box.id = 'glassHint';
            box.className = 'glass-hint';
            box.setAttribute('role', 'status');
            var text = document.createElement('span');
            text.textContent = 'This page runs slowly here (about ' + Math.round(fps) + ' frames per second). Turning Glass off usually makes it smooth again.';
            var off = document.createElement('button');
            off.type = 'button';
            off.className = 'glass-hint-btn primary';
            off.textContent = 'Turn Glass off';
            var keep = document.createElement('button');
            keep.type = 'button';
            keep.className = 'glass-hint-btn';
            keep.textContent = 'Keep Glass';
            function answer(val) {
                try { localStorage.setItem('tvfs_glass_hint', val); } catch (e) {}
                box.remove();
            }
            off.addEventListener('click', function() {
                document.body.classList.add('no-glass');
                try { localStorage.setItem('tvfs_glass', 'off'); } catch (e) {}
                syncAppearanceSwitches();
                answer('off');
            });
            keep.addEventListener('click', function() { answer('kept'); });
            box.appendChild(text);
            box.appendChild(off);
            box.appendChild(keep);
            document.body.appendChild(box);
        };
        onSwitch('textSideSwitch', function(val) {
            try { localStorage.setItem('tvfs_text_side', val); } catch (e) {}
            if (typeof placeTextEditor === 'function') placeTextEditor();
            syncAppearanceSwitches();
        });
        onSwitch('bgMotionSwitch', function(val) {
            localStorage.setItem('tvfs_bg_motion', val);
            if (window.TVFS_setBgMotion) window.TVFS_setBgMotion(val);
            syncAppearanceSwitches();
        });

