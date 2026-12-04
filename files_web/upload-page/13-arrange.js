// TVFS upload page - arranging the cards (Settings > Layout > Arrange cards)
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
// The arrangement itself (data, CSS variables, saving) lives in 02-views.js; this is only the editor.
// Wide windows: the columns move left / right and the cards in the right column up / down. Phones: the cards
// move up / down. Mouse: drag a card anywhere; touch: drag it by its label (the rest of the card still scrolls
// the page); everywhere: the arrow buttons on the label.
(function() {
    var openBtn = document.getElementById('arrangeCardsBtn');
    var container = document.querySelector('.container');
    if (!openBtn || !container) return;

    var layout = readCardLayout();
    var active = false, bar = null, units = new Map(), drag = null;
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    var EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
    var NAMES = { settings: 'Settings', upload: 'Upload', side: 'Right column', recent: 'Recently uploaded', check: 'File Check', links: 'Links' };
    var IDS = {
        cols: { settings: ['settingsView'], upload: ['mainCard', 'settingsCard'], side: ['sideStack'] },
        side: { recent: ['recentCard'], check: ['checkView'], links: ['linksCard'] },
        mobile: { upload: ['mainCard'], recent: ['recentCard'], settings: ['settingsCard'] }
    };

    // The groups the current window width shows: [{ key, axis, keys: visible order }]
    function groups() {
        if (!mqDesktop.matches) return [{ key: 'mobile', axis: 'y', keys: layout.mobile.slice() }];
        return [
            { key: 'cols', axis: 'x', keys: layout.cols.filter(function(k) { return mqThreeCol.matches || k !== 'settings'; }) },
            { key: 'side', axis: 'y', keys: layout.side.slice() }
        ];
    }
    function elsOf(group, key) { return IDS[group][key].map(function(id) { return document.getElementById(id); }); }
    function allEls() {
        var out = [];
        groups().forEach(function(g) { g.keys.forEach(function(k) { out = out.concat(elsOf(g.key, k)); }); });
        return out;
    }

    // Move one item of a group to a new place among the visible ones (Settings keeps its place when it is a page)
    function move(groupKey, key, to) {
        var full = layout[groupKey];
        var hidden = groupKey === 'cols' && !mqThreeCol.matches ? full.indexOf('settings') : -1;
        var vis = full.filter(function(k, i) { return i !== hidden; });
        vis.splice(vis.indexOf(key), 1);
        vis.splice(Math.max(0, Math.min(vis.length, to)), 0, key);
        if (hidden >= 0) vis.splice(hidden, 0, 'settings');
        if (vis.join() === full.join()) return false;
        layout[groupKey] = vis;
        return true;
    }

    // FLIP: the other cards glide to their new places instead of jumping
    function flip(change, skip) {
        var els = allEls();
        var before = els.map(function(el) { return el.getBoundingClientRect(); });
        els.forEach(function(el) { if (skip.indexOf(el) < 0 && el.getAnimations) el.getAnimations().forEach(function(a) { a.cancel(); }); });
        change();
        if (reduce.matches) return;
        els.forEach(function(el, i) {
            if (skip.indexOf(el) >= 0) return;
            var a = before[i], b = el.getBoundingClientRect();
            if (!b.width || !a.width) return;
            var dx = a.left - b.left, dy = a.top - b.top;
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
            el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 300, easing: EASE });
        });
    }
    function commit() { applyCardLayout(layout); saveCardLayout(layout); }

    // ---- labels with arrows on every movable item
    function setup() {
        units = new Map();
        groups().forEach(function(g) {
            g.keys.forEach(function(k, i) {
                var els = elsOf(g.key, k);
                els.forEach(function(el) {
                    el.classList.add('arrange-item');
                    el.classList.toggle('arrange-col', g.axis === 'x');
                    units.set(el, { group: g.key, key: k, axis: g.axis });
                });
                var h = document.createElement('div');
                h.className = 'arrange-handle';
                var grip = document.createElement('span');
                grip.className = 'arrange-grip';
                grip.textContent = '⁙';
                grip.setAttribute('aria-hidden', 'true');
                h.appendChild(grip);
                var name = document.createElement('span');
                name.textContent = g.key === 'mobile' && k === 'settings' ? 'Links & settings' : NAMES[k];
                name.style.marginRight = '6px';
                h.appendChild(name);
                [-1, 1].forEach(function(step) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.textContent = g.axis === 'x' ? (step < 0 ? '◀' : '▶') : (step < 0 ? '▲' : '▼');
                    b.setAttribute('aria-label', 'Move ' + name.textContent + ' ' + (g.axis === 'x' ? (step < 0 ? 'left' : 'right') : (step < 0 ? 'up' : 'down')));
                    b.disabled = step < 0 ? i === 0 : i === g.keys.length - 1;
                    b.addEventListener('click', function() {
                        flip(function() { if (move(g.key, k, i + step)) commit(); }, []);
                        teardown(); setup();
                        var again = els[0].querySelector('.arrange-handle button:' + (step < 0 ? 'first-of-type' : 'last-of-type'));
                        if (again && !again.disabled) again.focus();
                    });
                    h.appendChild(b);
                });
                els[0].appendChild(h);
            });
        });
    }
    function teardown() {
        container.querySelectorAll('.arrange-handle').forEach(function(h) { h.remove(); });
        container.querySelectorAll('.arrange-item').forEach(function(el) { el.classList.remove('arrange-item', 'arrange-col', 'dragging'); el.style.transform = ''; });
        units = new Map();
    }

    // ---- dragging
    function unitFor(target) {
        for (var el = target; el && el !== container; el = el.parentElement) if (units.has(el)) return { el: el, info: units.get(el) };
        return null;
    }
    function pos(el) { return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }; }
    function setShift(els, dx, dy) { els.forEach(function(el) { el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; }); }

    container.addEventListener('pointerdown', function(e) {
        if (!active || e.button > 0) return;
        if (e.target.closest('.arrange-handle button')) return;
        var hit = unitFor(e.target);
        // touch: only the label drags, so the page can still be scrolled by the cards themselves
        if (!hit || (e.pointerType === 'touch' && !e.target.closest('.arrange-handle'))) { if (e.pointerType !== 'touch') e.preventDefault(); return; }
        e.preventDefault();
        var els = elsOf(hit.info.group, hit.info.key);
        drag = { id: e.pointerId, info: hit.info, els: els, x0: e.clientX, y0: e.clientY, start: pos(els[0]), moved: false };
        try { container.setPointerCapture(e.pointerId); } catch (err) {}
    }, true);

    container.addEventListener('pointermove', function(e) {
        if (!drag || e.pointerId !== drag.id) return;
        var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
        if (!drag.moved) {
            if (Math.abs(dx) + Math.abs(dy) < 6) return;
            drag.moved = true;
            drag.els.forEach(function(el) { if (el.getAnimations) el.getAnimations().forEach(function(a) { a.cancel(); }); el.classList.add('dragging'); });
        }
        var x = drag.info.axis === 'x';
        // where the dragged item would be now, in its parent's coordinates (offsets ignore transforms)
        var center = x ? drag.start.x + dx + drag.start.w / 2 : drag.start.y + dy + drag.start.h / 2;
        var g = groups().filter(function(gr) { return gr.key === drag.info.group; })[0];
        var others = g.keys.filter(function(k) { return k !== drag.info.key; });
        var to = 0;
        others.forEach(function(k) {
            var p = pos(elsOf(g.key, k)[0]);
            if ((x ? p.x + p.w / 2 : p.y + p.h / 2) < center) to++;
        });
        if (to !== g.keys.indexOf(drag.info.key)) flip(function() { if (move(g.key, drag.info.key, to)) commit(); }, drag.els);
        var now = pos(drag.els[0]);
        setShift(drag.els, drag.start.x + dx - now.x, drag.start.y + dy - now.y);
    });

    function endDrag(e) {
        if (!drag || (e && e.pointerId !== drag.id)) return;
        var d = drag;
        drag = null;
        if (!d.moved) return;
        d.els.forEach(function(el) {
            var from = el.style.transform;
            el.style.transform = '';
            el.classList.remove('dragging');
            if (from && !reduce.matches) el.animate([{ transform: from }, { transform: 'none' }], { duration: 240, easing: EASE });
        });
        teardown(); setup();
    }
    container.addEventListener('pointerup', endDrag);
    container.addEventListener('pointercancel', endDrag);
    // while arranging, the cards are pictures: no clicks, links or inputs inside them
    container.addEventListener('click', function(e) {
        if (active && !e.target.closest('.arrange-handle')) { e.preventDefault(); e.stopPropagation(); }
    }, true);

    // ---- on / off
    function start() {
        if (active) return;
        // Settings / File Check as a page (narrow windows): back to the cards first
        if (currentView) {
            if (history.state && history.state.tvfsView) history.back();
            else { history.replaceState(null, '', location.pathname + location.search); applyView(); }
        }
        active = true;
        layout = readCardLayout();
        document.body.classList.add('arranging');
        setup();
        bar = document.createElement('div');
        bar.className = 'arrange-bar';
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Arrange cards');
        var text = document.createElement('span');
        text.textContent = window.matchMedia('(hover: none)').matches ? 'Drag a card by its label, or use the arrows' : 'Drag the cards, or use the arrows';
        var reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = 'Reset';
        reset.addEventListener('click', resetLayout);
        var done = document.createElement('button');
        done.type = 'button';
        done.className = 'primary';
        done.textContent = 'Done';
        done.addEventListener('click', stop);
        bar.appendChild(text); bar.appendChild(reset); bar.appendChild(done);
        document.body.appendChild(bar);
        done.focus();
    }
    function stop() {
        if (!active) return;
        active = false;
        drag = null;
        teardown();
        document.body.classList.remove('arranging');
        if (bar) { bar.remove(); bar = null; }
        openBtn.focus();
    }
    function resetLayout() {
        flip(function() {
            layout = JSON.parse(JSON.stringify(CARD_LAYOUT_DEFAULT));
            commit();
        }, []);
        if (active) { teardown(); setup(); }
    }
    window.TVFS_resetCardLayout = function() { layout = readCardLayout(); resetLayout(); };

    openBtn.addEventListener('click', start);
    document.addEventListener('keydown', function(e) { if (active && e.key === 'Escape') { e.stopPropagation(); stop(); } }, true);
    [mqDesktop, mqThreeCol].forEach(function(mq) {
        var onChange = function() { if (active) { teardown(); setup(); } };
        if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    });
})();
