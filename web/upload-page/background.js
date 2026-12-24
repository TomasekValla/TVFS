// TVFS upload page - animated background (screensaver canvas)
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
    // ============================================================
    // SCREENSAVER CANVAS — HW ACCELERATED, FULL SATURATION
    // ============================================================
    (function() {
        var canvas = document.getElementById('screensaver-canvas');
        var ctx = canvas.getContext('2d');
        var isLight = false;

        function rand(a, b) { return a + Math.random() * (b - a); }

        // Large background orbs — massive, cover the whole screen, heavily overlapping
        // baseR is fraction of the DIAGONAL so they're always big enough
        var DARK_BG = [
            { r: 0.04, g: 0.54, b: 0.47, baseR: 0.72, baseOpacity: 0.66 },  // deep teal
            { r: 0.38, g: 0.10, b: 0.78, baseR: 0.68, baseOpacity: 0.62 },  // rich purple
            { r: 0.02, g: 0.40, b: 0.58, baseR: 0.60, baseOpacity: 0.54 },  // blue
            { r: 0.55, g: 0.08, b: 0.55, baseR: 0.55, baseOpacity: 0.49 },  // magenta-violet
            { r: 0.00, g: 0.62, b: 0.50, baseR: 0.58, baseOpacity: 0.45 },  // green-teal
            { r: 0.22, g: 0.05, b: 0.44, baseR: 0.65, baseOpacity: 0.58 },  // indigo dark
        ];

        // Mid orbs — medium sized, more vivid, create the bright patches
        var DARK_MID = [
            { r: 0.00, g: 0.90, b: 0.76, baseR: 0.38, baseOpacity: 0.56 },  // bright cyan
            { r: 0.68, g: 0.20, b: 1.00, baseR: 0.34, baseOpacity: 0.53 },  // vivid violet
            { r: 0.00, g: 0.72, b: 0.60, baseR: 0.32, baseOpacity: 0.48 },  // teal
            { r: 1.00, g: 0.30, b: 0.72, baseR: 0.28, baseOpacity: 0.37 },  // hot pink
            { r: 0.30, g: 0.80, b: 1.00, baseR: 0.30, baseOpacity: 0.40 },  // sky blue
        ];

        // Dark spot orbs — near-black, for the "tmavší bod" effect
        var DARK_SPOTS = [
            { r: 0.00, g: 0.02, b: 0.04, baseR: 0.28, baseOpacity: 0.90 },
            { r: 0.01, g: 0.00, b: 0.06, baseR: 0.22, baseOpacity: 0.85 },
        ];

        var LIGHT_BG = [
            { r: 0.49, g: 0.91, b: 0.83, baseR: 0.70, baseOpacity: 0.55 },
            { r: 0.76, g: 0.61, b: 1.00, baseR: 0.65, baseOpacity: 0.50 },
            { r: 0.49, g: 0.82, b: 1.00, baseR: 0.60, baseOpacity: 0.45 },
            { r: 0.90, g: 0.70, b: 1.00, baseR: 0.55, baseOpacity: 0.40 },
        ];

        // Christmas (christmas.js): red and violet, each colour on its own side of the page (at: start position)
        var XMAS_BG = [
            { r: 0.62, g: 0.02, b: 0.07, baseR: 0.62, baseOpacity: 0.80, at: [0.00, 0.10] },
            { r: 0.27, g: 0.09, b: 0.70, baseR: 0.64, baseOpacity: 0.80, at: [1.00, 0.75] },
            { r: 0.46, g: 0.01, b: 0.07, baseR: 0.50, baseOpacity: 0.62, at: [0.45, 1.00] },
            { r: 0.17, g: 0.05, b: 0.46, baseR: 0.50, baseOpacity: 0.66, at: [0.55, 0.05] },
        ];
        var XMAS_MID = [
            { r: 0.86, g: 0.06, b: 0.13, baseR: 0.32, baseOpacity: 0.60, at: [0.12, 0.45] },
            { r: 0.45, g: 0.20, b: 0.98, baseR: 0.32, baseOpacity: 0.56, at: [0.88, 0.30] },
            { r: 0.80, g: 0.04, b: 0.11, baseR: 0.24, baseOpacity: 0.46, at: [0.62, 0.90] },
            { r: 0.36, g: 0.16, b: 0.86, baseR: 0.26, baseOpacity: 0.46, at: [0.35, 0.60] },
        ];
        var XMAS_LIGHT = [
            { r: 1.00, g: 0.62, b: 0.66, baseR: 0.70, baseOpacity: 0.55 },
            { r: 0.76, g: 0.61, b: 1.00, baseR: 0.65, baseOpacity: 0.50 },
            { r: 1.00, g: 0.72, b: 0.76, baseR: 0.60, baseOpacity: 0.45 },
            { r: 0.86, g: 0.70, b: 1.00, baseR: 0.55, baseOpacity: 0.40 },
        ];
        function xmas() { return document.documentElement.classList.contains('xmas'); }

        function makeOrb(def, speedScale) {
            speedScale = speedScale || 1;
            return {
                def: def,
                x: def.at ? def.at[0] + rand(-0.08, 0.08) : rand(0.05, 0.95),
                y: def.at ? def.at[1] + rand(-0.08, 0.08) : rand(0.05, 0.95),
                driftAmpX: rand(0.08, 0.20),
                driftAmpY: rand(0.08, 0.20),
                driftSpeedX: rand(0.00010, 0.00030) * speedScale,
                driftSpeedY: rand(0.00008, 0.00025) * speedScale,
                phaseX: rand(0, Math.PI * 2),
                phaseY: rand(0, Math.PI * 2),
                pulseSpeed: rand(0.00025, 0.00060),
                pulsePhase: rand(0, Math.PI * 2),
                pulseAmp: rand(0.08, 0.22),
                sizeSpeed: rand(0.00015, 0.00040),
                sizePhase: rand(0, Math.PI * 2),
                sizeAmp: rand(0.06, 0.16),
            };
        }

        var bgOrbs = [], midOrbs = [], spotOrbs = [];

        function initOrbs() {
            isLight = document.body.classList.contains('light-mode');
            bgOrbs   = (isLight ? (xmas() ? XMAS_LIGHT : LIGHT_BG) : (xmas() ? XMAS_BG : DARK_BG)).map(function(d){ return makeOrb(d, 0.8); });
            midOrbs  = (isLight ? [] : (xmas() ? XMAS_MID : DARK_MID)).map(function(d){ return makeOrb(d, 1.3); });
            spotOrbs = (isLight ? []         : DARK_SPOTS).map(function(d){ return makeOrb(d, 1.0); });
        }

        function resize() {
            var w = window.innerWidth, h = window.innerHeight;
            if (canvas.width === w && canvas.height === h) return;
            canvas.width  = w;
            canvas.height = h;
        }

        var resizeTimer = null;
        function onResize() {
            if (resizeTimer) clearTimeout(resizeTimer);
            resizeTimer = setTimeout(resize, 120);
        }

        resize();
        initOrbs();
        window.addEventListener('resize', onResize);
        window.addEventListener('tvfs-christmas', function(){ initOrbs(); redrawIfStill(); });

        var themeToggle = document.getElementById('themeToggle');
        if (themeToggle) themeToggle.addEventListener('click', function(){ setTimeout(function(){ initOrbs(); redrawIfStill(); }, 50); });

        var raf, t = 0;
        // "Background motion" setting: 0 = still frame, 30 / 60 = frame cap, 'full' = every screen refresh
        var motion = localStorage.getItem('tvfs_bg_motion') || 'full';
        var capTimer = null, nextDue = 0;
        function stopLoop() { cancelAnimationFrame(raf); clearTimeout(capTimer); capTimer = null; }
        function startLoop() { stopLoop(); lastTs = null; nextDue = 0; fpsFrames = 0; fpsSince = 0; showFps(); if (!document.hidden) raf = requestAnimationFrame(draw); }
        // Settings > Background motion: "Now: N FPS" (like the app), counted from the frames this loop really draws;
        // written once a second and only while the setting is on screen. Off = "Now: still" (no loop runs then).
        var fpsFrames = 0, fpsSince = 0, fpsNow = null;
        function showFps(fps) {
            var el = fpsNow || (fpsNow = document.getElementById('bgFpsNow'));
            if (!el || (motion !== '0' && el.offsetParent === null)) return;
            el.textContent = motion === '0' ? 'Now: still' : 'Now: ' + (fps === undefined ? '…' : fps) + ' FPS';
        }
        // After a frame: next one at the next screen refresh (full), or a timer until the
        // capped frame is due, then the refresh after it (no wake-ups just to skip frames)
        function scheduleNext(ts) {
            if (motion === 'full') { raf = requestAnimationFrame(draw); return; }
            if (motion !== '30' && motion !== '60') return;
            var frameMs = 1000 / Number(motion);
            var now = performance.now();
            nextDue = (nextDue && nextDue > now - frameMs) ? nextDue + frameMs : now + frameMs;
            capTimer = setTimeout(function() { capTimer = null; raf = requestAnimationFrame(draw); }, Math.max(0, nextDue - now - 3));
        }
        function redrawIfStill() { if (motion === '0') startLoop(); }
        window.TVFS_setBgMotion = function(val) { motion = val; startLoop(); };
        window.addEventListener('resize', function(){ setTimeout(redrawIfStill, 150); });
        var animSpeedTarget = 1.0;
        var animSpeedCurrent = 1.0;
        var lastTs = null;

        // Exposed so upload code can tie the ambient animation's pace to live
        // upload speed — clamp to sane bounds so it can never fully freeze or
        // spin absurdly fast even with a bad input.
        window.TVFS_setAnimSpeed = function(scale) {
            if (typeof scale !== 'number' || !isFinite(scale)) return;
            animSpeedTarget = Math.max(0.05, Math.min(3.5, scale));
        };

        function drawOrb(o, diag, W, H, composite) {
            var d = o.def;
            var cx = (o.x + Math.sin(t * o.driftSpeedX + o.phaseX) * o.driftAmpX) * W;
            var cy = (o.y + Math.cos(t * o.driftSpeedY + o.phaseY) * o.driftAmpY) * H;
            var opMod = 1 + Math.sin(t * o.pulseSpeed + o.pulsePhase) * o.pulseAmp;
            var opacity = Math.max(0.02, Math.min(1.0, d.baseOpacity * opMod));
            var rMod = 1 + Math.sin(t * o.sizeSpeed + o.sizePhase) * o.sizeAmp;
            var radius = d.baseR * rMod * diag;

            var col = Math.round(d.r*255)+','+Math.round(d.g*255)+','+Math.round(d.b*255);
            var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
            g.addColorStop(0,    'rgba('+col+','+(opacity)+')');
            g.addColorStop(0.25, 'rgba('+col+','+(opacity*0.75)+')');
            g.addColorStop(0.55, 'rgba('+col+','+(opacity*0.35)+')');
            g.addColorStop(0.80, 'rgba('+col+','+(opacity*0.10)+')');
            g.addColorStop(1,    'rgba('+col+',0)');

            ctx.save();
            ctx.globalCompositeOperation = composite;
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // Frame-rate watch: with Glass on, two 4 s windows in a row below 2/3 of the target rate (60, or the cap)
        // offer turning Glass off (02-views.js asks once per browser). Gaps over 250 ms are pauses, not slow frames.
        var watch = { frames: 0, ms: 0, slow: 0, from: performance.now() + 3000, done: false };
        function watchFrame(dt) {
            if (watch.done || motion === '0' || dt <= 0 || dt > 250) return;
            if (document.body.classList.contains('no-glass') || performance.now() < watch.from) return;
            watch.frames++;
            watch.ms += dt;
            if (watch.ms < 4000) return;
            var fps = watch.frames * 1000 / watch.ms;
            var target = motion === '30' ? 30 : 60;
            watch.slow = fps < target * 2 / 3 ? watch.slow + 1 : 0;
            watch.frames = 0;
            watch.ms = 0;
            if (watch.slow >= 2) {
                watch.done = true;
                if (window.TVFS_suggestGlassOff) window.TVFS_suggestGlassOff(fps);
            }
        }

        function draw(ts) {
            if (lastTs === null) lastTs = ts;
            var dt = ts - lastTs;
            lastTs = ts;
            watchFrame(dt);
            fpsFrames++;
            if (!fpsSince) fpsSince = ts;
            else if (ts - fpsSince >= 1000) { showFps(Math.round(fpsFrames * 1000 / (ts - fpsSince))); fpsFrames = 0; fpsSince = ts; }
            // Ease the current multiplier toward the target so speed changes
            // (driven by live upload throughput) feel like a smooth glide,
            // not a jump cut.
            animSpeedCurrent += (animSpeedTarget - animSpeedCurrent) * 0.03;
            t += dt * animSpeedCurrent;

            var W = canvas.width, H = canvas.height;
            var diag = Math.sqrt(W*W + H*H);

            ctx.clearRect(0, 0, W, H);

            if (!isLight) {
                // Very dark base — almost black, tiny bit of blue-green tint
                ctx.fillStyle = xmas() ? '#060104' : '#010605';
                ctx.fillRect(0, 0, W, H);

                // Layer 1: big bg orbs with screen — saturate the whole canvas
                for (var i = 0; i < bgOrbs.length; i++) drawOrb(bgOrbs[i], diag, W, H, xmas() ? 'source-over' : 'screen');

                // Layer 2: mid orbs, brighter pops of color
                for (var j = 0; j < midOrbs.length; j++) drawOrb(midOrbs[j], diag, W, H, xmas() ? 'source-over' : 'screen');

                // Layer 3: dark spot orbs — multiply to punch dark holes
                for (var k = 0; k < spotOrbs.length; k++) drawOrb(spotOrbs[k], diag, W, H, 'multiply');

            } else {
                ctx.fillStyle = xmas() ? '#fbeef2' : '#e8f7f4';
                ctx.fillRect(0, 0, W, H);
                for (var i = 0; i < bgOrbs.length; i++) drawOrb(bgOrbs[i], diag, W, H, 'multiply');
            }

            scheduleNext(ts);
        }

        raf = requestAnimationFrame(draw);

        document.addEventListener('visibilitychange', function() {
            if (document.hidden) stopLoop();
            else { stopLoop(); raf = requestAnimationFrame(draw); }
        });
    })();
