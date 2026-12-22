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
        // a card the arrangement shows (wide windows, or added to the phone feed): its links only point at it
        function alwaysShown(v) { var el = v && document.getElementById(v + 'View'); return !!el && el.classList.contains('card-on'); }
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
                    try { applyCardLayout(readCardLayout()); } catch (e) {}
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

        // ============================================================
        // CARD ARRANGEMENT - every card can go into any column, at any place. The window width decides how many
        // columns there are (three from 1200 px, two from 900 px, one below); each count keeps its own arrangement
        // (two columns follow the three-column one until they are arranged themselves). One column is the phone
        // feed: the cards in the user's order, and Settings and File Check can be added to it as cards.
        // The cards really move between column elements (a CSS grid cannot stack cards of different heights in
        // free columns). Applied here before the page shows and whenever the column count changes;
        // 13-arrange.js is the editor (drag / arrows).
        // ============================================================
        var CARD_LAYOUT_KEY = 'tvfs_card_layout';
        var CARD_IDS = { upload: 'mainCard', notices: 'settingsCard', settings: 'settingsView', recent: 'recentCard', check: 'checkView', links: 'linksCard' };
        // what each column count can show (phones have the links in the notices card; Settings is a page at two columns)
        var CARD_SETS = {
            three: ['upload', 'notices', 'settings', 'recent', 'check', 'links'],
            two: ['upload', 'notices', 'recent', 'check', 'links'],
            feed: ['upload', 'notices', 'settings', 'recent', 'check']
        };
        var CARD_LAYOUT_DEFAULT = { v: 2, three: [['settings'], ['upload', 'notices'], ['recent', 'check', 'links']], two: null, feed: ['upload', 'recent', 'notices'] };
        function cardColumnsValid(cols, set, max) {
            if (!Array.isArray(cols) || cols.length < 1 || cols.length > max) return false;
            var seen = [];
            for (var i = 0; i < cols.length; i++) {
                if (!Array.isArray(cols[i])) return false;
                for (var j = 0; j < cols[i].length; j++) {
                    var k = cols[i][j];
                    if (set.indexOf(k) < 0 || seen.indexOf(k) >= 0) return false;
                    seen.push(k);
                }
            }
            return seen.length === set.length;
        }
        function readCardLayout() {
            var out = JSON.parse(JSON.stringify(CARD_LAYOUT_DEFAULT));
            var saved = null;
            try { saved = JSON.parse(localStorage.getItem(CARD_LAYOUT_KEY) || 'null'); } catch (e) {}
            if (!saved || typeof saved !== 'object') return out;
            if (saved.v === 2) {
                if (cardColumnsValid(saved.three, CARD_SETS.three, 3)) out.three = saved.three;
                if (saved.two && cardColumnsValid(saved.two, CARD_SETS.two, 2)) out.two = saved.two;
                var f = saved.feed;
                if (Array.isArray(f) && f.indexOf('upload') >= 0 &&
                    f.every(function(k, i) { return CARD_SETS.feed.indexOf(k) >= 0 && f.indexOf(k) === i; })) out.feed = f;
                return out;
            }
            // the first version only ordered whole columns, the right column's cards and three phone cards
            var same = function(a, b) { return Array.isArray(a) && a.length === b.length && b.every(function(x) { return a.indexOf(x) >= 0; }); };
            if (same(saved.cols, ['settings', 'upload', 'side']) && same(saved.side, ['recent', 'check', 'links']))
                out.three = saved.cols.map(function(k) { return k === 'settings' ? ['settings'] : k === 'upload' ? ['upload', 'notices'] : saved.side.slice(); });
            if (same(saved.mobile, ['upload', 'recent', 'settings']))
                out.feed = saved.mobile.map(function(k) { return k === 'settings' ? 'notices' : k; });
            return out;
        }
        // Two columns that were not arranged at that width: the three-column arrangement without Settings, with the
        // two columns beside the upload card's one put together
        function twoColumnsFrom(three) {
            var cols = three.map(function(c) { return c.filter(function(k) { return k !== 'settings'; }); })
                            .filter(function(c) { return c.length; });
            if (cols.length < 3) return cols;
            var u = cols.findIndex(function(c) { return c.indexOf('upload') >= 0; });
            if (u === 0) return [cols[0], cols[1].concat(cols[2])];
            if (u === 2) return [cols[0].concat(cols[1]), cols[2]];
            return [cols[1], cols[0].concat(cols[2])];
        }
        function cardMode() { return mqThreeCol.matches ? 'three' : mqDesktop.matches ? 'two' : 'feed'; }
        function cardMaxColumns(mode) { return mode === 'three' ? 3 : mode === 'two' ? 2 : 1; }
        // The columns of this width (arrays of card keys), copies
        function cardColumns(layout, mode) {
            mode = mode || cardMode();
            var cols = mode === 'three' ? layout.three : mode === 'two' ? (layout.two || twoColumnsFrom(layout.three)) : [layout.feed];
            return cols.map(function(c) { return c.slice(); });
        }
        function applyCardLayout(layout) {
            var c = document.querySelector('.container');
            var mode = cardMode();
            var cols = cardColumns(layout, mode);
            // while arranging every column of this width is there (an empty one is a place to drop a card)
            if (document.body.classList.contains('arranging')) { while (cols.length < cardMaxColumns(mode)) cols.push([]); }
            else cols = cols.filter(function(col) { return col.length; });
            var colEls = Array.prototype.slice.call(c.querySelectorAll(':scope > .card-col'));
            while (colEls.length < cols.length) { var d = document.createElement('div'); d.className = 'card-col'; c.appendChild(d); colEls.push(d); }
            var park = c.querySelector(':scope > .card-park'); // cards this width does not show (pages, the links on phones)
            if (!park) { park = document.createElement('div'); park.className = 'card-park'; }
            var placed = {};
            cols.forEach(function(col, i) {
                col.forEach(function(k) { colEls[i].appendChild(document.getElementById(CARD_IDS[k])); placed[k] = true; });
            });
            // "Your text" (text mode on wide windows) goes on top of the column beside the upload card
            var u = cols.findIndex(function(col) { return col.indexOf('upload') >= 0; });
            var w = mode === 'feed' ? -1 : u + 1 < cols.length ? u + 1 : u > 0 ? u - 1 : u;
            var write = document.getElementById('writeCard');
            if (w < 0) park.appendChild(write); else colEls[w].insertBefore(write, colEls[w].firstChild);
            Object.keys(CARD_IDS).forEach(function(k) {
                var el = document.getElementById(CARD_IDS[k]);
                el.classList.toggle('card-on', !!placed[k]);
                if (!placed[k]) park.appendChild(el);
            });
            colEls.forEach(function(el, i) {
                if (i < cols.length) return;
                while (el.firstChild) park.appendChild(el.firstChild);
                el.remove();
            });
            c.appendChild(park);
            // a column is as wide as what it holds: the upload card's width, Settings' or the side width
            c.style.setProperty('--cols', cols.map(function(col, i) {
                if (col.indexOf('upload') >= 0) return 'var(--w-main)';
                if (i === w) return 'var(--w-write)';
                return col.indexOf('settings') >= 0 ? 'var(--w-left)' : 'var(--w-side)';
            }).join(' '));
        }
        function saveCardLayout(layout) {
            var isDefault = JSON.stringify(layout) === JSON.stringify(CARD_LAYOUT_DEFAULT);
            try { if (isDefault) localStorage.removeItem(CARD_LAYOUT_KEY); else localStorage.setItem(CARD_LAYOUT_KEY, JSON.stringify(layout)); } catch (e) {}
        }
        try { applyCardLayout(readCardLayout()); } catch (e) { /* cosmetic: the default arrangement stays */ }

        onSwitch('themeSwitch', function(val) {
            if ((val === 'light') !== document.body.classList.contains('light-mode')) els.themeToggle.click();
        });
        onSwitch('layoutSwitch', function(val) {
            document.body.classList.toggle('compact', val === 'compact');
            try { localStorage.setItem('tvfs_layout', val); } catch (e) {}
            syncAppearanceSwitches();
        });
        // back to the default layout: normal spacing and the default card arrangement
        document.getElementById('layoutResetBtn').addEventListener('click', function() {
            document.body.classList.remove('compact');
            try { localStorage.removeItem('tvfs_layout'); } catch (e) {}
            if (window.TVFS_resetCardLayout) window.TVFS_resetCardLayout();
            else { saveCardLayout(CARD_LAYOUT_DEFAULT); applyCardLayout(readCardLayout()); }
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

        // "Open your own files": the card opens a picker of our viewers (each opens /local.html in a new tab)
        (function() {
            // two copies of the card: the wide layout's side column and the settings card on narrow screens
            var cards = document.querySelectorAll('#openLocalCard, .open-local-card');
            var overlay = document.getElementById('localOpenOverlay');
            if (!cards.length || !overlay) return;
            function close() { overlay.classList.remove('visible'); }
            cards.forEach(function(card) {
                card.addEventListener('click', function(e) { e.preventDefault(); overlay.classList.add('visible'); });
            });
            document.getElementById('localOpenClose').addEventListener('click', close);
            overlay.addEventListener('click', function(e) { if (e.target === overlay) close(); });
            overlay.querySelectorAll('a').forEach(function(a) { a.addEventListener('click', close); });
            document.addEventListener('keydown', function(e) { if (e.key === 'Escape' && overlay.classList.contains('visible')) close(); });
        })();
