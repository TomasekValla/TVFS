// TVFS upload page - arranging the cards (Settings > Layout > Arrange cards)
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
// The arrangement itself (data, placing the cards, saving) lives in 02-views.js; this is only the editor.
// Every card goes into any column at any place: wide windows have three or two columns (by the width), each
// arranged on its own; phones have one feed, where Settings and File Check can be added as cards and any card
// but Upload removed. Mouse: drag a card anywhere; touch: drag it by its label (the rest of the card still
// scrolls the page); everywhere: the arrow buttons on the label.
(function() {
    var openBtn = document.getElementById('arrangeCardsBtn');
    var container = document.querySelector('.container');
    if (!openBtn || !container) return;

    var layout = readCardLayout();
    var active = false, bar = null, drag = null;
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    var EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
    var NAMES = { upload: 'Upload', notices: 'Notices', settings: 'Settings', recent: 'Recently uploaded', check: 'File Check', links: 'Links' };
    function nameOf(k) { return k === 'notices' && cardMode() === 'feed' ? 'Links & notices' : NAMES[k]; }
    function cardEl(k) { return document.getElementById(CARD_IDS[k]); }

    // The columns being arranged, with every column of this width (empty ones too)
    function working() {
        var mode = cardMode(), cols = cardColumns(layout, mode);
        while (cols.length < cardMaxColumns(mode)) cols.push([]);
        return cols;
    }
    function store(cols) {
        var mode = cardMode();
        if (mode === 'three') layout.three = cols;
        else if (mode === 'two') layout.two = cols; // two columns keep their own arrangement from the first change on
        else layout.feed = cols[0];
    }
    function locate(cols, key) {
        for (var c = 0; c < cols.length; c++) { var i = cols[c].indexOf(key); if (i >= 0) return { c: c, i: i }; }
        return null;
    }
    // Put a card into column `col` at place `to` (counted without the card itself)
    function place(key, col, to) {
        var cols = working(), from = locate(cols, key);
        if (!from) return false;
        var before = JSON.stringify(cols);
        cols[from.c].splice(from.i, 1);
        cols[col].splice(Math.max(0, Math.min(cols[col].length, to)), 0, key);
        if (JSON.stringify(cols) === before) return false;
        store(cols);
        return true;
    }
    function setInFeed(key, on) {
        var feed = layout.feed.filter(function(k) { return k !== key; });
        if (on) feed.push(key);
        layout.feed = feed;
    }

    // FLIP: the other cards glide to their new places instead of jumping; a card that appears fades in
    function flip(change, skip) {
        var els = Object.keys(CARD_IDS).map(cardEl);
        var before = els.map(function(el) { return el.getBoundingClientRect(); });
        els.forEach(function(el) { if (skip.indexOf(el) < 0 && el.getAnimations) el.getAnimations().forEach(function(a) { a.cancel(); }); });
        change();
        if (reduce.matches) return;
        els.forEach(function(el, i) {
            if (skip.indexOf(el) >= 0) return;
            var a = before[i], b = el.getBoundingClientRect();
            if (!b.width) return;
            if (!a.width) { el.animate([{ opacity: 0, transform: 'scale(0.97)' }, { opacity: 1, transform: 'none' }], { duration: 300, easing: EASE }); return; }
            var dx = a.left - b.left, dy = a.top - b.top;
            if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
            el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 300, easing: EASE });
        });
    }
    function commit() { applyCardLayout(layout); saveCardLayout(layout); }
    // a change from the editor: glide, save, new labels; `focus` = the button to focus again afterwards
    function change(fn, skip, focus) {
        flip(function() { if (fn()) commit(); }, skip || []);
        refresh();
        if (focus) {
            var b = cardEl(focus.key).querySelector('.arrange-handle button[data-act="' + focus.act + '"]');
            if (b && !b.disabled) b.focus();
        }
    }

    // ---- labels with arrows on every card
    function button(text, act, label, disabled, onClick) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.setAttribute('data-act', act);
        b.setAttribute('aria-label', label);
        b.disabled = disabled;
        b.addEventListener('click', onClick);
        return b;
    }
    function setup() {
        var cols = working(), feed = cardMode() === 'feed';
        cols.forEach(function(col, c) {
            col.forEach(function(k, i) {
                var el = cardEl(k), name = nameOf(k);
                el.classList.add('arrange-item');
                var h = document.createElement('div');
                h.className = 'arrange-handle';
                var grip = document.createElement('span');
                grip.className = 'arrange-grip';
                grip.textContent = '⁙';
                grip.setAttribute('aria-hidden', 'true');
                h.appendChild(grip);
                var label = document.createElement('span');
                label.textContent = name;
                label.style.marginRight = '6px';
                h.appendChild(label);
                var go = function(act, col2, to) {
                    return function() { change(function() { return place(k, col2, to); }, [], { key: k, act: act }); };
                };
                if (!feed) h.appendChild(button('◀', 'left', 'Move ' + name + ' to the column on the left', c === 0, go('left', c - 1, i)));
                h.appendChild(button('▲', 'up', 'Move ' + name + ' up', i === 0, go('up', c, i - 1)));
                h.appendChild(button('▼', 'down', 'Move ' + name + ' down', i === col.length - 1, go('down', c, i + 1)));
                if (!feed) h.appendChild(button('▶', 'right', 'Move ' + name + ' to the column on the right', c === cols.length - 1, go('right', c + 1, i)));
                if (feed && k !== 'upload') h.appendChild(button('✕', 'remove', 'Remove ' + name + ' from the page', false, function() {
                    change(function() { setInFeed(k, false); return true; });
                    var first = bar && bar.querySelector('button');
                    if (first) first.focus();
                }));
                el.appendChild(h);
            });
        });
        container.querySelectorAll(':scope > .card-col').forEach(function(colEl) {
            colEl.classList.toggle('card-col-empty', !colEl.querySelector('.card-on'));
        });
        renderBar();
    }
    function teardown() {
        container.querySelectorAll('.arrange-handle').forEach(function(h) { h.remove(); });
        container.querySelectorAll('.arrange-item').forEach(function(el) { el.classList.remove('arrange-item', 'dragging'); el.style.transform = ''; });
        container.querySelectorAll('.card-col-empty, .drop-target').forEach(function(el) { el.classList.remove('card-col-empty', 'drop-target'); });
    }
    function refresh() { if (active) { teardown(); setup(); } }

    // ---- the bar: hint, cards to add back to the phone feed, Reset, Done
    function renderBar() {
        if (!bar) return;
        var keep = bar.contains(document.activeElement) ? document.activeElement.getAttribute('data-act') : null;
        bar.textContent = '';
        var feed = cardMode() === 'feed';
        var missing = feed ? CARD_SETS.feed.filter(function(k) { return layout.feed.indexOf(k) < 0; }) : [];
        if (!missing.length) {
            var text = document.createElement('span');
            text.textContent = window.matchMedia('(hover: none)').matches ? 'Drag a card by its label, or use the arrows' : 'Drag the cards, or use the arrows';
            bar.appendChild(text);
        }
        missing.forEach(function(k) {
            var add = document.createElement('button');
            add.type = 'button';
            add.className = 'add';
            add.textContent = '+ ' + nameOf(k);
            add.setAttribute('data-act', 'add-' + k);
            add.setAttribute('aria-label', 'Add ' + nameOf(k) + ' to the page');
            add.addEventListener('click', function() {
                change(function() { setInFeed(k, true); return true; });
                if (cardEl(k).scrollIntoView) cardEl(k).scrollIntoView({ block: 'nearest', behavior: reduce.matches ? 'auto' : 'smooth' });
            });
            bar.appendChild(add);
        });
        var reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = 'Reset';
        reset.setAttribute('data-act', 'reset');
        reset.addEventListener('click', resetLayout);
        var done = document.createElement('button');
        done.type = 'button';
        done.className = 'primary';
        done.textContent = 'Done';
        done.setAttribute('data-act', 'done');
        done.addEventListener('click', stop);
        bar.appendChild(reset); bar.appendChild(done);
        var again = keep && bar.querySelector('[data-act="' + keep + '"]');
        if (again) again.focus(); else if (keep) done.focus();
    }

    // ---- dragging
    function keyOf(el) {
        for (var k in CARD_IDS) if (CARD_IDS[k] === el.id) return k;
        return null;
    }
    container.addEventListener('pointerdown', function(e) {
        if (!active || e.button > 0) return;
        if (e.target.closest('.arrange-handle button')) return;
        var el = e.target.closest('.arrange-item');
        // touch: only the label drags, so the page can still be scrolled by the cards themselves
        if (!el || (e.pointerType === 'touch' && !e.target.closest('.arrange-handle'))) { if (e.pointerType !== 'touch') e.preventDefault(); return; }
        e.preventDefault();
        var r = el.getBoundingClientRect();
        drag = { id: e.pointerId, el: el, key: keyOf(el), x0: e.clientX, y0: e.clientY, gx: e.clientX - r.left, gy: e.clientY - r.top, h: r.height, moved: false };
        try { container.setPointerCapture(e.pointerId); } catch (err) {}
    }, true);

    container.addEventListener('pointermove', function(e) {
        if (!drag || e.pointerId !== drag.id) return;
        if (!drag.moved) {
            if (Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) < 6) return;
            drag.moved = true;
            if (drag.el.getAnimations) drag.el.getAnimations().forEach(function(a) { a.cancel(); });
            drag.el.classList.add('dragging');
        }
        // the column under the pointer (or the nearest one), and the place in it by the dragged card's centre
        var colEls = Array.prototype.slice.call(container.querySelectorAll(':scope > .card-col'));
        var best = 0, bestD = Infinity;
        colEls.forEach(function(c, i) {
            var r = c.getBoundingClientRect();
            var d = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0;
            if (d < bestD) { bestD = d; best = i; }
        });
        colEls.forEach(function(c, i) { c.classList.toggle('drop-target', i === best && colEls.length > 1); });
        var cy = e.clientY - drag.gy + drag.h / 2;
        var cols = working(), now = locate(cols, drag.key);
        var to = 0;
        cols[best].forEach(function(k) {
            if (k === drag.key) return;
            var r = cardEl(k).getBoundingClientRect();
            if (r.top + r.height / 2 < cy) to++;
        });
        if (now && (now.c !== best || now.i !== to)) {
            flip(function() { if (place(drag.key, best, to)) commit(); }, [drag.el]);
            container.querySelectorAll(':scope > .card-col').forEach(function(c) { c.classList.toggle('card-col-empty', !c.querySelector('.card-on')); });
        }
        // keep the card under the pointer wherever the layout put it
        drag.el.style.transform = '';
        var at = drag.el.getBoundingClientRect();
        drag.el.style.transform = 'translate(' + (e.clientX - drag.gx - at.left) + 'px,' + (e.clientY - drag.gy - at.top) + 'px)';
    });

    function endDrag(e) {
        if (!drag || (e && e.pointerId !== drag.id)) return;
        var d = drag;
        drag = null;
        if (!d.moved) return;
        var from = d.el.style.transform;
        d.el.style.transform = '';
        d.el.classList.remove('dragging');
        if (from && !reduce.matches) d.el.animate([{ transform: from }, { transform: 'none' }], { duration: 240, easing: EASE });
        refresh();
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
        bar = document.createElement('div');
        bar.className = 'arrange-bar';
        bar.setAttribute('role', 'toolbar');
        bar.setAttribute('aria-label', 'Arrange cards');
        document.body.appendChild(bar);
        // empty columns show up as places to drop a card
        flip(function() { document.body.classList.add('arranging'); applyCardLayout(layout); }, []);
        setup();
        bar.querySelector('[data-act="done"]').focus();
    }
    function stop() {
        if (!active) return;
        active = false;
        drag = null;
        teardown();
        flip(function() { document.body.classList.remove('arranging'); applyCardLayout(layout); }, []);
        if (bar) { bar.remove(); bar = null; }
        openBtn.focus();
    }
    function resetLayout() {
        change(function() { layout = JSON.parse(JSON.stringify(CARD_LAYOUT_DEFAULT)); return true; });
    }
    window.TVFS_resetCardLayout = function() { layout = readCardLayout(); resetLayout(); };

    openBtn.addEventListener('click', start);
    document.addEventListener('keydown', function(e) { if (active && e.key === 'Escape') { e.stopPropagation(); stop(); } }, true);
    // another column count: its own arrangement (02-views.js has already placed the cards)
    [mqDesktop, mqThreeCol].forEach(function(mq) {
        var onChange = function() { if (active) { teardown(); applyCardLayout(layout); setup(); } };
        if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
    });
})();
