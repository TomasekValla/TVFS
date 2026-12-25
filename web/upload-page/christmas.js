// TVFS upload page - Christmas theme: red and violet (christmas.css, background.js) and snow in three depths that
// settles on the cards. On by itself from 24 December 00:00 to 1 January 23:59 in the time of this device; on 1 January
// the wordmark is the new year (TVFS_isChristmas and TVFS_wordmark in upload.html).
(function() {
    var OUTER = '.glass-card';
    var INNER = '.brand-card, .status-item, .mode-toggle, .upload-area, .recent-list > .recent-item, .recent-batch > .recent-item, .setting-card, .info-card';
    var STEP = 3;            // px per column of a snow pile
    var ROOM = 26;           // px of canvas above an edge
    var CATCH = 0.3;         // chance that an inner element on the way catches a flake

    var on = false, raf = 0, idle = 0, light = false, lastTs = 0, lastMeasure = 0, W = 0, H = 0, dpr = 1;
    var back, front, bctx, fctx, holder, container;
    var piles = {}, ledges = [], flakes = [];
    var reduced = matchMedia('(prefers-reduced-motion: reduce)');

    function rand(a, b) { return a + Math.random() * (b - a); }
    function motion() { return reduced.matches ? '0' : (localStorage.getItem('tvfs_bg_motion') || 'full'); }

    function build() {
        container = document.querySelector('.container');
        back = document.createElement('canvas'); back.className = 'xmas-sky xmas-back';
        front = document.createElement('canvas'); front.className = 'xmas-sky xmas-front';
        holder = document.createElement('div'); holder.className = 'xmas-piles';
        document.getElementById('screensaver-canvas').after(back);
        document.body.appendChild(front);
        container.appendChild(holder);
        bctx = back.getContext('2d'); fctx = front.getContext('2d');
        resize();
    }
    function resize() {
        if (!on) return;
        W = innerWidth; H = innerHeight; dpr = Math.min(devicePixelRatio || 1, 2);
        [back, front].forEach(function(c) { c.width = W * dpr; c.height = H * dpr; c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0); });
        var want = Math.round(Math.max(70, Math.min(260, W * H / 7500)));
        while (flakes.length < want) flakes.push(spawn({}, true));
        flakes.length = want;
        lastMeasure = 0;
    }

    // depth 0 = behind the cards, 1 = lands on the big cards, 2 = in front, lands on the elements inside them
    function spawn(f, anywhere) {
        var r = Math.random();
        f.depth = r < 0.36 ? 0 : (r < 0.62 ? 1 : 2);
        f.size = f.depth === 0 ? rand(0.8, 1.8) : f.depth === 1 ? rand(1.5, 2.7) : rand(1.9, 3.5);
        f.speed = f.depth === 0 ? rand(16, 30) : f.depth === 1 ? rand(32, 52) : rand(46, 76);
        f.alpha = f.depth === 0 ? rand(0.3, 0.6) : rand(0.7, 0.95);
        f.sway = rand(6, 20); f.swaySpeed = rand(0.4, 1.1); f.phase = rand(0, 6.28);
        f.x = rand(-20, W + 20); f.y = anywhere ? rand(-20, H) : rand(-40, -5); f.age = rand(0, 10);
        return f;
    }

    // Edges the snow can lie on, in the coordinates of .container (they scroll with the page)
    function measure() {
        var base = container.getBoundingClientRect(), seen = {}, count = {};
        ledges = [];
        function add(el, level) {
            if (!el.offsetParent) return;
            var r = el.getBoundingClientRect();
            if (r.width < 60 || r.height < 20) return;
            // lists are rebuilt often: a pile belongs to the place in the page, not to the DOM node
            var name = el.id || el.classList[0];
            count[name] = (count[name] || 0) + 1;
            var key = name + '#' + count[name], w = Math.round(r.width);
            var p = piles[key];
            if (!p || p.w !== w) { if (p) p.canvas.remove(); p = piles[key] = newPile(w, level, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0); }
            p.x = r.left - base.left; p.y = r.top - base.top;
            p.canvas.style.left = p.x + 'px'; p.canvas.style.top = (p.y - ROOM) + 'px';
            seen[key] = true;
            ledges.push(p);
        }
        document.querySelectorAll(OUTER).forEach(function(el) { add(el, 1); });
        document.querySelectorAll(INNER).forEach(function(el) { add(el, 2); });
        Object.keys(piles).forEach(function(k) { if (!seen[k]) { piles[k].canvas.remove(); delete piles[k]; } });
        ledges.sort(function(a, b) { return a.y - b.y; });
    }

    function newPile(w, level, radius) {
        var r = Math.min(radius, w / 2), n = Math.ceil(w / STEP) + 1, max = level === 1 ? 17 : 9;
        var p = { w: w, r: r, level: level, n: n, h: new Float32Array(n), cap: new Float32Array(n), base: new Float32Array(n), dirty: true };
        var a = rand(0, 9), b = rand(0, 9), c = rand(0, 9), from = r * 0.2;
        for (var i = 0; i < n; i++) {
            var x = Math.min(i * STEP, w), e = Math.min(x, w - x);
            p.base[i] = e < r ? r - Math.sqrt(r * r - (r - e) * (r - e)) : 0;
            var taper = Math.max(0, Math.min(1, (e - from) / (level === 1 ? 46 : 24)));
            var wave = 0.66 + 0.2 * Math.sin(x / 47 + a) + 0.1 * Math.sin(x / 19 + b) + 0.06 * Math.sin(x / 8 + c);
            p.cap[i] = max * wave * Math.sqrt(taper);
            p.h[i] = p.cap[i] * 0.3; // a thin layer from the start, falling flakes add the rest
        }
        p.canvas = document.createElement('canvas');
        p.H = ROOM + Math.ceil(r * 0.7) + 6;
        p.canvas.width = w * dpr; p.canvas.height = p.H * dpr;
        p.canvas.style.width = w + 'px'; p.canvas.style.height = p.H + 'px';
        holder.appendChild(p.canvas);
        return p;
    }

    function drawPile(p) {
        var g = p.canvas.getContext('2d'), i;
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, p.w, p.H);
        g.beginPath();
        var first = true;
        for (i = 0; i < p.n; i++) {
            if (p.cap[i] <= 0) continue;
            var x = Math.min(i * STEP, p.w), y = ROOM + p.base[i] - p.h[i];
            if (first) { g.moveTo(x, y); first = false; } else g.lineTo(x, y);
        }
        for (i = p.n - 1; i >= 0; i--) {
            if (p.cap[i] <= 0) continue;
            g.lineTo(Math.min(i * STEP, p.w), ROOM + p.base[i] + Math.min(3, p.h[i] * 0.35)); // hangs a little over the edge
        }
        g.closePath();
        var c = g.createLinearGradient(0, ROOM - 16, 0, ROOM + 5);
        c.addColorStop(0, '#ffffff');
        c.addColorStop(1, light ? '#d3caf4' : '#cfc4f5');
        g.fillStyle = c;
        g.shadowColor = light ? 'rgba(80, 50, 140, 0.45)' : 'rgba(0, 0, 0, 0.35)';
        g.shadowBlur = 4 * dpr; g.shadowOffsetY = dpr;
        g.fill();
        g.shadowColor = 'transparent';
        p.dirty = false;
    }

    function settle(p, x, amount) {
        var c = Math.round(x / STEP), spread = 5;
        for (var k = -spread; k <= spread; k++) {
            var i = c + k;
            if (i < 0 || i >= p.n) continue;
            var h = Math.min(p.cap[i], p.h[i] + amount * (1 - Math.abs(k) / (spread + 1)));
            if (h > p.h[i]) { p.h[i] = h; p.dirty = true; } // a full pile is not drawn again
        }
    }

    // Moves a flake; true when it came to rest
    function land(f, x, y0, y1, ox, oy) {
        var hit = null, below = false;
        for (var i = 0; i < ledges.length; i++) {
            var p = ledges[i];
            if (p.level !== f.depth) continue;
            var lx = x - ox - p.x;
            if (lx < 0 || lx > p.w) continue;
            var c = Math.min(p.n - 1, Math.round(lx / STEP));
            if (p.cap[c] <= 0) continue;
            var top = oy + p.y + p.base[c] - p.h[c];
            if (top > y1) { below = true; break; }
            if (top > y0) hit = { p: p, x: lx };
        }
        if (!hit) return false;
        // the big cards and the last element of a column always catch; the ones above it only some flakes
        if (f.depth === 2 && below && Math.random() > CATCH) return false;
        settle(hit.p, hit.x, f.size * 0.2);
        return true;
    }

    function frame(ts) {
        var m = motion();
        if (m === '0') idle = setTimeout(function() { raf = requestAnimationFrame(frame); }, 500); // still: only keeps the snow on the cards
        else raf = requestAnimationFrame(frame);
        var minGap = m === '30' ? 32 : m === '60' ? 15.5 : 0;
        if (lastTs && ts - lastTs < minGap) return;
        var dt = Math.min(0.05, (ts - (lastTs || ts)) / 1000);
        lastTs = ts;
        if (ts - lastMeasure > 300) { measure(); lastMeasure = ts; }
        bctx.clearRect(0, 0, W, H); fctx.clearRect(0, 0, W, H);
        if (m !== '0') {
            var o = container.getBoundingClientRect();
            for (var i = 0; i < flakes.length; i++) {
                var f = flakes[i];
                f.age += dt;
                var y0 = f.y;
                f.y += f.speed * dt;
                var x = f.x + Math.sin(f.age * f.swaySpeed + f.phase) * f.sway;
                if (f.y > H + 6 || (f.depth && land(f, x, y0, f.y, o.left, o.top))) { spawn(f); continue; }
                var g = f.depth ? fctx : bctx;
                g.globalAlpha = f.alpha;
                if (light) { g.fillStyle = '#a99be0'; g.beginPath(); g.arc(x, f.y + 0.6, f.size + 0.7, 0, 6.283); g.fill(); }
                g.fillStyle = '#fff';
                g.beginPath(); g.arc(x, f.y, f.size, 0, 6.283); g.fill();
            }
        }
        ledges.forEach(function(p) { if (p.dirty) drawPile(p); });
    }

    function stop() { cancelAnimationFrame(raf); clearTimeout(idle); lastTs = 0; }
    function start() { stop(); if (on && !document.hidden) raf = requestAnimationFrame(frame); }

    function set(want) {
        if (want === on) return;
        on = want;
        document.documentElement.classList.toggle('xmas', on);
        dispatchEvent(new Event('tvfs-christmas'));
        if (on) { build(); start(); }
        else { stop(); [back, front, holder].forEach(function(e) { e.remove(); }); piles = {}; ledges = []; flakes = []; }
    }

    // Now, at the next midnight, and when the tab comes back (timers sleep in hidden tabs)
    var timer = 0;
    function check() {
        clearTimeout(timer);
        var now = new Date(), midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        timer = setTimeout(check, Math.min(midnight - now + 50, 60000));
        set(TVFS_isChristmas());
        var logo = document.querySelector('.brand-logo'), word = TVFS_wordmark();
        if (logo.textContent !== word) logo.textContent = word;
    }

    addEventListener('resize', resize);
    document.addEventListener('visibilitychange', function() { check(); start(); });
    new MutationObserver(function() { // the snow has its own shade on light cards
        var now = document.body.classList.contains('light-mode');
        if (now === light) return;
        light = now;
        ledges.forEach(function(p) { p.dirty = true; });
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    light = document.body.classList.contains('light-mode');
    check();
})();
