// TVFS upload page - progress of a multi-file upload
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
//
// One overall block for the whole batch: bytes of all files, "file 4 of 8", ONE speed for the batch (sampled
// every 500 ms, smoothed) and a calm time-left estimate that does not start over with every file. Below it a
// short list: failed files on top, done files folded into one line, the files being sent, the next few
// waiting ones and the rest folded too. While a batch runs, the per-file code leaves these labels alone.

var BatchProgress = (function () {
    var TICK_MS = 500;
    var WAITING_SHOWN = 3;
    var cur = null;

    function el(tag, cls, text) {
        var e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;
        return e;
    }

    // "73 MB", "1.9 GB", "640 KB": short, for the batch block
    function size(b) {
        if (!b || b < 0) return '0 B';
        var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
        while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
        return (i === 0 || b >= 10 ? Math.round(b) : b.toFixed(1)) + ' ' + u[i];
    }

    function speed(bps) { return fmtSpeedMBs(bps / (1024 * 1024)); }

    // "15 of 17 MB total"; the unit is written once when both sides share it ("900 KB of 1.2 GB total" otherwise)
    function ofTotal(a, b) {
        var ua = a.split(' ').pop(), ub = b.split(' ').pop();
        return (ua === ub ? a.slice(0, a.length - ua.length).trim() : a) + ' of ' + b + ' total';
    }

    // TVFS's own ETA: the exact remaining time (bytes left at the smoothed speed), as the single-file upload shows it
    function leftText(s) {
        return 'ETA: ' + fmtTime(Math.max(0, s));
    }

    // a status the rest of the page put there on purpose (paused, reconnecting, resuming, cancelled) stays
    function headerIsTaken() {
        var s = els.progStatus;
        if (!s) return true;
        if (uploadControl.paused || uploadControl.killed) return true;
        if (s.querySelector('.dots')) return true;
        return /chunks already uploaded|Cancelled|Paused|Finishing current chunk/.test(s.textContent);
    }

    function sentBytes() {
        var n = 0;
        cur.files.forEach(function (f) {
            if (f.state === 'done') n += f.size;
            else if (f.state === 'up' || f.state === 'proc') n += f.sent;
        });
        return n;
    }

    function totalBytes() {
        var n = 0;
        cur.files.forEach(function (f) { if (f.state !== 'failed') n += f.size; });
        return n;
    }

    function count(state) {
        return cur.files.filter(function (f) { return f.state === state; }).length;
    }

    // ---- list ---------------------------------------------------------------------------------------

    function fileRow(f) {
        var row = el('div', 'per-file-row bp-' + f.state);
        var name = el('span', 'per-file-name', f.name);
        name.title = f.name;
        row.appendChild(name);
        var track = el('div', 'per-file-track');
        var fill = el('div', 'per-file-fill ' + ({ up: 'active', proc: 'proc', done: 'done', failed: 'failed', waiting: 'pending' })[f.state]);
        track.appendChild(fill);
        row.appendChild(track);
        var status = el('span', 'per-file-status');
        row.appendChild(status);
        f.fillEl = fill;
        f.statusEl = status;
        paintRow(f);
        return row;
    }

    function paintRow(f) {
        if (!f.statusEl) return;
        if (f.state === 'up') {
            f.fillEl.style.width = (f.size ? Math.min(100, f.sent / f.size * 100) : 0) + '%';
            f.statusEl.textContent = size(f.sent) + ' / ' + size(f.size);
        } else if (f.state === 'proc') {
            f.fillEl.style.width = '100%';
            f.statusEl.textContent = 'processing';
        } else if (f.state === 'done') {
            f.statusEl.textContent = 'done · ' + size(f.size);
        } else if (f.state === 'failed') {
            f.fillEl.style.width = '100%';
            f.statusEl.textContent = 'failed';
            f.statusEl.title = f.error || '';
        } else {
            f.statusEl.textContent = 'waiting · ' + size(f.size);
        }
    }

    function foldRow(text, open, onToggle) {
        var row = el('div', 'per-file-row bp-fold');
        row.appendChild(el('span', 'bp-fold-text', text));
        var b = el('button', 'bp-fold-btn', open ? 'hide' : 'show');
        b.type = 'button';
        b.addEventListener('click', function () { onToggle(); renderList(true); });
        row.appendChild(b);
        return row;
    }

    function listKey() {
        return cur.files.map(function (f) { return f.state[0]; }).join('') + (cur.showDone ? 'D' : '') + (cur.showWaiting ? 'W' : '');
    }

    function renderList(force) {
        var key = listKey();
        if (!force && key === cur.key) {
            cur.files.forEach(function (f) { if (f.state === 'up') paintRow(f); });
            return;
        }
        cur.key = key;
        var box = els.perFileProgress;
        var keep = box.scrollTop;
        box.innerHTML = '';
        cur.files.forEach(function (f) { f.fillEl = f.statusEl = null; });

        cur.files.forEach(function (f) {
            if (f.state === 'failed') {
                var r = fileRow(f);
                if (f.error) r.appendChild(el('div', 'bp-reason', f.error));
                box.appendChild(r);
            }
        });
        var done = cur.files.filter(function (f) { return f.state === 'done'; });
        if (done.length) {
            var doneBytes = done.reduce(function (a, f) { return a + f.size; }, 0);
            box.appendChild(foldRow('\u2713 ' + done.length + ' file' + (done.length === 1 ? '' : 's') + ' done · ' + size(doneBytes),
                cur.showDone, function () { cur.showDone = !cur.showDone; }));
            if (cur.showDone) done.forEach(function (f) { box.appendChild(fileRow(f)); });
        }
        cur.files.forEach(function (f) {
            if (f.state === 'up' || f.state === 'proc') box.appendChild(fileRow(f));
        });
        var waiting = cur.files.filter(function (f) { return f.state === 'waiting'; });
        var shown = cur.showWaiting ? waiting.length : Math.min(WAITING_SHOWN, waiting.length);
        // folding a single line saves nothing
        if (waiting.length === shown + 1) shown++;
        waiting.slice(0, shown).forEach(function (f) { box.appendChild(fileRow(f)); });
        var rest = waiting.slice(shown);
        if (rest.length || (cur.showWaiting && waiting.length > WAITING_SHOWN + 1)) {
            var restBytes = rest.reduce(function (a, f) { return a + f.size; }, 0);
            box.appendChild(cur.showWaiting
                ? foldRow('all ' + waiting.length + ' waiting files shown', true, function () { cur.showWaiting = false; })
                : foldRow('+ ' + rest.length + ' more waiting · ' + size(restBytes), false, function () { cur.showWaiting = true; }));
        }
        box.scrollTop = keep;
        if (typeof perFileEdges === 'function') perFileEdges();
    }

    // ---- overall block ------------------------------------------------------------------------------

    function tick() {
        if (!cur) return;
        var now = Date.now();
        var dt = (now - cur.lastT) / 1000;
        cur.lastT = now;
        var sent = sentBytes();
        var total = totalBytes();

        // pauses and waiting for the user's answer do not count as time spent (speed, average and elapsed would sink)
        var idle = uploadControl.paused || !!cur.note;
        if (idle) {
            cur.pausedMs += dt * 1000;
            cur.lastBytes = sent;
            cur.lastMoveT = now;
        } else if (!cur.finishing) {
            var moved = sent - cur.lastBytes;
            cur.lastBytes = sent;
            if (moved > 0) cur.lastMoveT = now;
            var inst = Math.max(0, moved) / Math.max(dt, 0.05);
            var active = (now - cur.startT - cur.pausedMs) / 1000;
            if (cur.ewma === null) {
                if (active >= 1 && sent > 0) cur.ewma = sent / active;
            } else {
                // ~3.5 s time constant: calm, but follows a real change of the link within seconds
                cur.ewma = 0.15 * inst + 0.85 * cur.ewma;
            }
        }

        var activeS = Math.max(0, (now - cur.startT - cur.pausedMs) / 1000);
        var pct = total > 0 ? sent / total * 100 : 0;
        // 100 % only once the server has confirmed the whole batch
        var shownPct = cur.finishing ? 100 : Math.min(99, Math.floor(pct));
        els.progFill.style.width = (cur.finishing ? 100 : Math.min(99.5, pct)) + '%';
        els.progPct.textContent = shownPct + '%';

        var doneN = count('done'), failedN = count('failed'), n = cur.files.length;
        var stalled = !cur.finishing && !uploadControl.paused && cur.ewma !== null && now - cur.lastMoveT > 5000 &&
            cur.files.some(function (f) { return f.state === 'up'; });
        if (cur.note) {
            if (els.progStatus.textContent !== cur.note) els.progStatus.textContent = cur.note;
        } else if (!headerIsTaken()) {
            var head;
            if (cur.finishing) head = 'Finishing\u2026';
            else if (stalled) head = 'Stalled \u2014 retrying\u2026';
            else head = 'Uploading ' + Math.min(n, doneN + failedN + 1) + ' of ' + n + ' files';
            if (els.progStatus.textContent !== head) els.progStatus.textContent = head;
        }

        // time left: remaining bytes at the smoothed speed + a moment of server work per file still to finish
        var left = null;
        if (!cur.finishing && !idle && cur.ewma > 0 && activeS >= 3 && sent >= 2 * 1024 * 1024) {
            var unfinished = n - doneN - failedN;
            cur.eta = (total - sent) / cur.ewma + unfinished * 0.3;
            left = leftText(cur.eta);
        }

        var cs = (cur.ewma || 0) / (1024 * 1024);
        els.progSize.textContent = ofTotal(size(sent), size(total));
        if (cur.finishing) els.progEta.textContent = 'creating the links\u2026';
        else if (cur.note) els.progEta.textContent = '';
        else if (left) els.progEta.textContent = speed(cur.ewma) + ' \u2022 ' + left;
        else els.progEta.textContent = cur.ewma ? speed(cur.ewma) : 'measuring speed\u2026';
        if (els.progElapsed) els.progElapsed.textContent = 'TE: ' + fmtTime(activeS);
        if (els.progSpeedMbps && els.progSpeedAvg) {
            els.progSpeedMbps.textContent = activeS >= 2 ? 'avg ' + speed(sent / activeS) : 'avg --';
            els.progSpeedAvg.textContent = cur.ewma ? fmtSpeedMbps(cs) : '-- Mbps';
        }
        if (cur.ewma && !cur.finishing && !idle) {
            updateSpeedVisuals(cs);
            UploadStatsEngine.feedSpeed(cs);
        }
        if (cur.note) document.title = cur.note + ' \u2013 ' + tvfsName();
        else document.title = shownPct + '%' + (left ? ' \u2013 ' + left.replace(/^~/, '') : '') + ' \u2013 ' + tvfsName();

        renderList(false);
    }

    function wake(on) {
        try {
            if (on && navigator.wakeLock && !cur.lock) {
                navigator.wakeLock.request('screen').then(function (l) { if (cur) cur.lock = l; else l.release(); }).catch(function () {});
            } else if (!on && cur && cur.lock) {
                cur.lock.release().catch(function () {});
                cur.lock = null;
            }
        } catch (e) {}
    }

    function onVisible() {
        // the browser drops a wake lock when the tab is hidden; take it again on return
        if (cur && document.visibilityState === 'visible') { cur.lock = null; wake(true); }
    }

    return {
        active: function () { return !!cur; },

        start: function (files) {
            if (cur) this.stop();
            cur = {
                files: files.map(function (f) { return { name: f.name, size: f.size, state: 'waiting', sent: 0, error: '' }; }),
                startT: Date.now(), lastT: Date.now(), lastMoveT: Date.now(), lastBytes: 0, pausedMs: 0,
                ewma: null, eta: null, finishing: false, showDone: false, showWaiting: false, key: '', lock: null,
            };
            els.progSection.classList.add('batch-mode');
            els.perFileProgress.innerHTML = '';
            els.perFileProgress.classList.add('visible');
            if (typeof perFileScrollInit === 'function') perFileScrollInit();
            wake(true);
            document.addEventListener('visibilitychange', onVisible);
            cur.timer = setInterval(tick, TICK_MS);
            tick();
        },

        fileStart: function (i) {
            if (!cur || !cur.files[i]) return;
            var f = cur.files[i];
            f.state = 'up'; f.sent = 0; f.error = '';
            renderList(true);
        },

        fileBytes: function (i, bytes) {
            if (!cur || !cur.files[i]) return;
            var f = cur.files[i];
            f.sent = Math.min(bytes, f.size);
            // everything sent, the server still assembles / stores it
            if (f.state === 'up' && f.size > 0 && bytes >= f.size) { f.state = 'proc'; renderList(true); }
        },

        fileDone: function (i) {
            if (!cur || !cur.files[i]) return;
            cur.files[i].state = 'done';
            renderList(true);
        },

        fileFailed: function (i, reason) {
            if (!cur || !cur.files[i]) return;
            cur.files[i].state = 'failed';
            cur.files[i].error = reason || 'Upload failed';
            renderList(true);
        },

        // files already on the server: how many and their size (for the cancel prompt)
        uploaded: function () {
            var n = 0, b = 0;
            if (cur) cur.files.forEach(function (f) { if (f.state === 'done' || f.state === 'proc') { n++; b += f.size; } });
            return { count: n, bytes: b, size: size(b) };
        },

        // the files that can be retried, in order
        failed: function () {
            if (!cur) return [];
            var out = [];
            cur.files.forEach(function (f, i) { if (f.state === 'failed') out.push(i); });
            return out;
        },

        // a fixed header line while the page waits for the user (null: back to the live line)
        note: function (text) {
            if (cur) cur.note = text || null;
        },

        finishing: function () {
            if (!cur) return;
            cur.finishing = true;
            tick();
        },

        stop: function () {
            if (!cur) return;
            clearInterval(cur.timer);
            wake(false);
            document.removeEventListener('visibilitychange', onVisible);
            els.progSection.classList.remove('batch-mode');
            cur = null;
            updateTitleStatic();
        },
    };
})();

// Some files of a batch failed: offer to send them again before the batch is closed. Resolves with
// true (retry) or false (finish without them); a cancelled upload finishes.
function askRetryFailed(n) {
    return new Promise(function (resolve) {
        var bar = document.createElement('div');
        bar.className = 'bp-retry';
        bar.setAttribute('role', 'group');
        var msg = document.createElement('span');
        msg.textContent = n === 1 ? 'Send it again, or finish the batch without it?' : 'Send them again, or finish the batch without them?';
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'bp-retry-btn';
        retry.textContent = 'Retry failed (' + n + ')';
        var skip = document.createElement('button');
        skip.type = 'button';
        skip.className = 'bp-skip-btn';
        skip.textContent = 'Finish without them';
        bar.appendChild(msg);
        bar.appendChild(retry);
        bar.appendChild(skip);
        els.progSection.appendChild(bar);
        BatchProgress.note(n + ' file' + (n === 1 ? '' : 's') + ' failed');
        var watch = setInterval(function () { if (uploadControl.killed) done(false); }, 300);
        function done(v) {
            clearInterval(watch);
            BatchProgress.note(null);
            bar.remove();
            resolve(v);
        }
        retry.addEventListener('click', function () { done(true); });
        skip.addEventListener('click', function () { done(false); });
        retry.focus({ preventScroll: true });
    });
}
