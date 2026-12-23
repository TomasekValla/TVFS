// TVFS video player: our controls over a native <video>, statistics overlay, speeds with the pitch kept.
// Config comes from window.TVFS_VIDEO = { videoUrl, meta, icons }.
(function () {
    'use strict';
    const CFG = window.TVFS_VIDEO || {};
    // a local file (opened from disk, never uploaded) brings its own size
    if (!CFG.size && window.TVFS_LOCAL && window.TVFS_LOCAL.size) CFG.size = window.TVFS_LOCAL.size;
    const I = CFG.icons || {};
    const $ = id => document.getElementById(id);
    const stage = $('stage'), v = $('video'), seek = $('seek'), menu = $('menu'), stats = $('stats');
    const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 3];
    const store = {
        get(k) { try { return localStorage.getItem('tvfs_video_' + k); } catch (e) { return null; } },
        set(k, val) { try { localStorage.setItem('tvfs_video_' + k, val); } catch (e) { /* private mode */ } },
    };

    function fmt(t) {
        if (!isFinite(t) || t < 0) t = 0;
        t = Math.floor(t);
        const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
        return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
    }
    function mb(bytes) { return (bytes / 1048576).toFixed(1) + ' MB'; }

    // ─── Source ───
    // preload=auto plus an early play-through: the browser keeps fetching ahead as far as it allows
    v.preload = 'auto';
    v.preservesPitch = true; v.mozPreservesPitch = true; v.webkitPreservesPitch = true;
    if (CFG.meta && CFG.meta.width && CFG.meta.height) stage.style.setProperty('--ar', CFG.meta.width + '/' + CFG.meta.height);
    v.src = CFG.videoUrl;

    const vol = parseFloat(store.get('volume'));
    if (isFinite(vol)) v.volume = Math.min(1, Math.max(0, vol));
    v.muted = store.get('muted') === '1';
    $('vol').value = v.muted ? 0 : v.volume;

    // ─── Play state ───
    function setPlayIcon() {
        const playing = !v.paused && !v.ended;
        $('btnPlay').innerHTML = playing ? I.pause : I.play;
        stage.classList.toggle('playing', playing);
        if (!playing) wake();
    }
    function toggle() {
        if (v.paused || v.ended) v.play().catch(() => {}); else v.pause();
    }
    v.addEventListener('play', setPlayIcon);
    v.addEventListener('pause', setPlayIcon);
    v.addEventListener('ended', setPlayIcon);
    v.addEventListener('waiting', () => stage.classList.add('waiting'));
    ['playing', 'canplay', 'seeked', 'pause'].forEach(e => v.addEventListener(e, () => stage.classList.remove('waiting')));
    v.addEventListener('loadedmetadata', () => {
        if (v.videoWidth && v.videoHeight) stage.style.setProperty('--ar', v.videoWidth + '/' + v.videoHeight);
        const pos = parseFloat(store.get('pos:' + CFG.videoUrl));
        // resume where the viewer left off (not in the last 10 s)
        if (pos > 5 && pos < v.duration - 10) { v.currentTime = pos; flash('Resumed at ' + fmt(pos), 'center'); }
        render();
    });
    v.addEventListener('error', () => {
        const e = $('err');
        e.textContent = 'This video could not be played here (' + (v.error && v.error.message || 'unsupported format') + '). You can still download it.';
        e.classList.add('show');
        stage.classList.remove('waiting');
    });
    let lastSaved = 0;
    v.addEventListener('timeupdate', () => {
        render();
        if (Date.now() - lastSaved > 3000) { lastSaved = Date.now(); store.set('pos:' + CFG.videoUrl, String(v.currentTime)); }
    });
    v.addEventListener('progress', render);
    v.addEventListener('ended', () => store.set('pos:' + CFG.videoUrl, '0'));

    $('bigPlay').addEventListener('click', toggle);
    $('btnPlay').addEventListener('click', toggle);

    // ─── Seek bar ───
    function bufferedAhead() {
        const t = v.currentTime;
        for (let i = 0; i < v.buffered.length; i++) {
            if (v.buffered.start(i) <= t + 0.5 && v.buffered.end(i) >= t) return v.buffered.end(i) - t;
        }
        return 0;
    }
    function render() {
        const d = v.duration || 0;
        const p = d ? v.currentTime / d : 0;
        seek.querySelector('.done').style.width = (p * 100) + '%';
        seek.querySelector('.knob').style.left = (p * 100) + '%';
        const buf = seek.querySelector('.buf');
        if (d) {
            const end = v.currentTime + bufferedAhead();
            buf.style.left = (p * 100) + '%';
            buf.style.width = Math.max(0, (end - v.currentTime) / d * 100) + '%';
        }
        $('time').textContent = fmt(v.currentTime) + ' / ' + fmt(d);
    }
    function seekRatio(ev) {
        const r = seek.getBoundingClientRect();
        return Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
    }
    let dragging = false;
    seek.addEventListener('pointerdown', ev => {
        dragging = true; seek.classList.add('drag'); seek.setPointerCapture(ev.pointerId);
        if (v.duration) v.currentTime = seekRatio(ev) * v.duration;
    });
    seek.addEventListener('pointermove', ev => {
        const x = seekRatio(ev);
        const tip = seek.querySelector('.tip');
        tip.style.left = (x * 100) + '%';
        tip.textContent = fmt(x * (v.duration || 0));
        if (dragging && v.duration) { v.currentTime = x * v.duration; render(); }
    });
    const endDrag = () => { dragging = false; seek.classList.remove('drag'); };
    seek.addEventListener('pointerup', endDrag);
    seek.addEventListener('pointercancel', endDrag);

    // ─── Volume ───
    function setVolIcon() { $('btnMute').innerHTML = v.muted || v.volume === 0 ? I.mute : I.volume; }
    $('btnMute').addEventListener('click', () => { v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 0.5; });
    $('vol').addEventListener('input', e => { v.volume = parseFloat(e.target.value); v.muted = v.volume === 0; });
    v.addEventListener('volumechange', () => {
        setVolIcon();
        $('vol').value = v.muted ? 0 : v.volume;
        store.set('volume', String(v.volume)); store.set('muted', v.muted ? '1' : '0');
    });
    setVolIcon();

    // ─── Speed menu ───
    function speedLabel(s) { return (s === 1 ? '1' : String(s)) + '×'; }
    function buildMenu() {
        menu.innerHTML = '<div class="mh">Speed (pitch kept)</div>';
        for (const s of SPEEDS) {
            const b = document.createElement('button');
            b.textContent = s === 1 ? 'Normal' : speedLabel(s);
            if (s === v.playbackRate) b.className = 'sel';
            b.addEventListener('click', () => { v.playbackRate = s; menu.classList.remove('open'); });
            menu.appendChild(b);
        }
    }
    $('btnSpeed').addEventListener('click', ev => { ev.stopPropagation(); buildMenu(); menu.classList.toggle('open'); });
    document.addEventListener('click', ev => { if (!menu.contains(ev.target)) menu.classList.remove('open'); });
    v.addEventListener('ratechange', () => {
        $('btnSpeed').textContent = speedLabel(v.playbackRate);
        $('btnSpeed').classList.toggle('on', v.playbackRate !== 1);
    });
    function stepSpeed(dir) {
        const i = SPEEDS.indexOf(v.playbackRate);
        const n = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (i < 0 ? 3 : i) + dir))];
        v.playbackRate = n; flash(speedLabel(n), 'center');
    }

    // ─── Loop, PiP, fullscreen ───
    $('btnLoop').addEventListener('click', () => { v.loop = !v.loop; $('btnLoop').classList.toggle('on', v.loop); flash(v.loop ? 'Loop on' : 'Loop off', 'center'); });
    if (document.pictureInPictureEnabled && !v.disablePictureInPicture) {
        $('btnPip').addEventListener('click', () => {
            (document.pictureInPictureElement ? document.exitPictureInPicture() : v.requestPictureInPicture()).catch(() => {});
        });
    } else {
        $('btnPip').style.display = 'none';
    }
    function toggleFs() {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else if (stage.requestFullscreen) stage.requestFullscreen().catch(() => {});
        else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); // iPhone: only the video element can go fullscreen
    }
    $('btnFs').addEventListener('click', toggleFs);
    document.addEventListener('fullscreenchange', () => { $('btnFs').innerHTML = document.fullscreenElement ? I.fsExit : I.fs; });

    // ─── Auto-hide controls ───
    let idleTimer = 0;
    function wake() {
        stage.classList.remove('idle');
        clearTimeout(idleTimer);
        idleTimer = setTimeout(() => { if (!v.paused && !menu.classList.contains('open') && !dragging) stage.classList.add('idle'); }, 2600);
    }
    stage.addEventListener('pointermove', wake);
    // only a mouse really leaves: a finger "leaves" after every tap, and hiding the bar then
    // (pointer-events: none) made the tap's click miss the button it was meant for
    stage.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse' && !v.paused) stage.classList.add('idle'); });
    stage.addEventListener('pointerdown', ev => { if (ev.target.closest('.bar, .menu')) wake(); });

    // ─── Tap / click on the picture ───
    // mouse: click = play/pause, double click = fullscreen. Touch: tap shows the controls, double tap left/right = -/+10 s.
    let lastTap = 0, tapTimer = 0;
    v.addEventListener('pointerup', ev => {
        if (ev.pointerType === 'mouse') {
            if (ev.button !== 0) return;
            clearTimeout(tapTimer);
            const now = Date.now();
            if (now - lastTap < 280) { lastTap = 0; toggleFs(); return; }
            lastTap = now;
            tapTimer = setTimeout(toggle, 220);
            return;
        }
        const now = Date.now();
        const r = stage.getBoundingClientRect();
        const x = (ev.clientX - r.left) / r.width;
        if (now - lastTap < 300 && (x < 0.35 || x > 0.65)) {
            clearTimeout(tapTimer); lastTap = 0;
            jump(x < 0.5 ? -10 : 10);
            return;
        }
        lastTap = now;
        clearTimeout(tapTimer);
        tapTimer = setTimeout(() => { if (stage.classList.contains('idle') || v.paused) wake(); else stage.classList.add('idle'); }, 300);
    });

    let flashTimer = 0;
    function flash(text, where) {
        const f = $('flash');
        f.textContent = text; f.className = 'flash show ' + where;
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => f.classList.remove('show'), 650);
    }
    function jump(sec) {
        if (!v.duration) return;
        v.currentTime = Math.min(v.duration, Math.max(0, v.currentTime + sec));
        flash((sec > 0 ? '+' : '−') + Math.abs(sec) + ' s', sec > 0 ? 'right' : 'left');
        wake();
    }

    // ─── Keyboard ───
    document.addEventListener('keydown', ev => {
        if (ev.ctrlKey || ev.metaKey || ev.altKey || /input|textarea|select/i.test(ev.target.tagName) && ev.target.type !== 'range') return;
        const fps = (CFG.meta && CFG.meta.fps) || 30;
        switch (ev.key) {
            case ' ': case 'k': case 'K': toggle(); break;
            case 'ArrowLeft': jump(-5); break;
            case 'ArrowRight': jump(5); break;
            case 'j': case 'J': jump(-10); break;
            case 'l': case 'L': jump(10); break;
            case 'ArrowUp': v.muted = false; v.volume = Math.min(1, v.volume + 0.05); flash(Math.round(v.volume * 100) + ' %', 'center'); break;
            case 'ArrowDown': v.volume = Math.max(0, v.volume - 0.05); flash(Math.round(v.volume * 100) + ' %', 'center'); break;
            case 'm': case 'M': v.muted = !v.muted; flash(v.muted ? 'Muted' : 'Sound on', 'center'); break;
            case 'f': case 'F': toggleFs(); break;
            case 'i': case 'I': toggleStats(); break;
            case '>': stepSpeed(1); break;
            case '<': stepSpeed(-1); break;
            case '.': if (v.paused) v.currentTime = Math.min(v.duration || 0, v.currentTime + 1 / fps); break;
            case ',': if (v.paused) v.currentTime = Math.max(0, v.currentTime - 1 / fps); break;
            case 'Home': v.currentTime = 0; break;
            case 'End': if (v.duration) v.currentTime = v.duration - 0.1; break;
            default:
                if (/^[0-9]$/.test(ev.key) && v.duration) { v.currentTime = v.duration * parseInt(ev.key, 10) / 10; break; }
                return;
        }
        ev.preventDefault();
        wake();
    });

    // ─── Statistics ───
    // download speed: growth of the buffered range ahead, converted with the file's average bitrate
    let statsTimer = 0, prevBuf = null;
    const rate = { samples: [] };
    function toggleStats() {
        const open = !stats.classList.contains('open');
        stats.classList.toggle('open', open);
        $('btnStats').classList.toggle('on', open);
        clearInterval(statsTimer);
        if (open) { updateStats(); statsTimer = setInterval(updateStats, 500); }
    }
    function bufferedTotal() {
        let s = 0;
        for (let i = 0; i < v.buffered.length; i++) s += v.buffered.end(i) - v.buffered.start(i);
        return s;
    }
    function updateStats() {
        const m = CFG.meta || {};
        const q = v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality() : null;
        const ahead = bufferedAhead();
        const total = bufferedTotal();
        const bps = m.bitrate || (CFG.size && v.duration ? CFG.size * 8 / v.duration : 0);
        const now = performance.now();
        if (prevBuf) {
            const grown = total - prevBuf.total;
            if (grown > 0 && bps) rate.samples.push({ t: now, bits: grown * bps });
        }
        prevBuf = { total, t: now };
        rate.samples = rate.samples.filter(s => now - s.t < 3000);
        const dl = rate.samples.reduce((a, s) => a + s.bits, 0) / 3; // bits per second over the last 3 s
        const rows = [
            ['Resolution', (v.videoWidth && v.videoHeight ? v.videoWidth + '×' + v.videoHeight : '–') + (m.fps ? ' @ ' + Math.round(m.fps) + ' fps' : '')],
            ['Video', [m.codec, m.bitrate ? (m.bitrate / 1e6).toFixed(1) + ' Mbps' : null].filter(Boolean).join(' · ') || '–'],
            ['Audio', [m.audioCodec, m.audioBitrate ? Math.round(m.audioBitrate / 1000) + ' Kbps' : null, m.channels ? m.channels + ' ch' : null].filter(Boolean).join(' · ') || '–'],
            ['File', CFG.size ? mb(CFG.size) : '–'],
            ['Buffered ahead', ahead.toFixed(1) + ' s (' + (v.duration ? Math.round(total / v.duration * 100) : 0) + ' % of the video)'],
            ['Download', dl > 0 ? (dl / 8 / 1048576).toFixed(2) + ' MB/s · ' + (dl / 1e6).toFixed(1) + ' Mbps' : (total >= (v.duration || Infinity) - 0.5 ? 'complete' : 'idle')],
            ['Frames', q ? q.totalVideoFrames + ' shown · ' + q.droppedVideoFrames + ' dropped' : '–'],
            ['Speed', v.playbackRate + '×' + (v.playbackRate !== 1 ? ' (pitch kept)' : '')],
            ['Viewport', Math.round(v.clientWidth * devicePixelRatio) + '×' + Math.round(v.clientHeight * devicePixelRatio) + ' px'],
        ];
        $('statsBody').innerHTML = rows.map(r => '<div><b>' + r[0] + '</b>' + r[1].replace(/</g, '&lt;') + '</div>').join('')
            + '<div class="bufbar"><i style="width:' + Math.min(100, ahead / 30 * 100) + '%"></i></div>';
    }
    $('btnStats').addEventListener('click', toggleStats);
    $('statsClose').addEventListener('click', toggleStats);

    render();
    setPlayIcon();
})();
