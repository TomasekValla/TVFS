// TVFS upload page - helpers
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // MAGIX SWITCH
        // ============================================================
        var magixUserOverride = false;
        var magixCurrentMode  = 'txt';
        var MD_RE = /(?:^|\n)(#{1,6} |[*_]{1,2}[^\s*_]|```|\|.+\||-{3,}|\* |\d+\. )/;

        function magixDetect(text) { return MD_RE.test(text) ? 'md' : 'txt'; }

        function magixSetMode(mode, fromUser) {
            if (fromUser) magixUserOverride = true;
            magixCurrentMode = mode;
            var tb = document.getElementById('magixTxtBtn');
            var mb = document.getElementById('magixMdBtn');
            var h  = document.getElementById('magixHint');
            if (!tb) return;
            tb.classList.toggle('active', mode === 'txt');
            mb.classList.toggle('active', mode === 'md');
            if (h) h.textContent = magixUserOverride ? 'manual' : 'auto-detected';
        }

        function magixReset() { magixUserOverride = false; magixCurrentMode = 'txt'; magixSetMode('txt', false); }

        document.getElementById('magixTxtBtn').addEventListener('click', function() { magixSetMode('txt', true); });
        document.getElementById('magixMdBtn').addEventListener('click',  function() { magixSetMode('md',  true); });

        // PER-FILE ANON HELPERS
        // ============================================================
        function generateAnonName(ext) {
            var c = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
            return Array.from({length: 16}, function() { return c[Math.floor(Math.random()*c.length)]; }).join('') + ext;
        }

        // ============================================================
        // FORMAT HELPERS
        // ============================================================
        function fmtBytes(b) {
            if (!b) return '0 B';
            var k = 1024, s = ['B', 'KB', 'MB', 'GB', 'TB'];
            var i = Math.floor(Math.log(b) / Math.log(k));
            return (b / Math.pow(k, i)).toFixed(2) + ' ' + s[i];
        }

        function fmtTime(s) {
            if (s < 60) return Math.round(s) + 's';
            if (s < 3600) return Math.floor(s / 60) + 'm ' + Math.round(s % 60) + 's';
            return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
        }

        // Byte-based throughput (top line, e.g. "1.3 MB/s"). Below 1 MB/s
        // switches to KB/s so slow/sub-MB connections don't just show "0.1 MB/s".
        function fmtSpeedMBs(speedMB) {
            if (speedMB < 1) return (speedMB * 1024).toFixed(0) + ' KB/s';
            return speedMB.toFixed(1) + ' MB/s';
        }

        // Bit-based throughput (bottom line, e.g. "12.0 Mbps"). Same sub-1 fallback,
        // but in Kbps since this line is bits, not bytes.
        function fmtSpeedMbps(speedMB) {
            var mbps = speedMB * 8;
            if (mbps < 1) return (mbps * 1024).toFixed(0) + ' Kbps';
            return mbps.toFixed(1) + ' Mbps';
        }

        // Same as fmtSpeedMBs but returns { value, unit } separately, so the
        // unit can be placed on its own line instead of getting clipped by
        // text-overflow: ellipsis in the narrow min/med/avg/max tiles.
        function fmtSpeedMBsParts(speedMB) {
            if (speedMB < 1) return { value: (speedMB * 1024).toFixed(0), unit: 'KB/s' };
            return { value: speedMB.toFixed(1), unit: 'MB/s' };
        }

        // Truncate "really_long_filename_thing.mp4" -> "really_long_fil....mp4"
        // Keeps the start of the name + extension visible, full name goes in title (hover).
        function truncateFilename(name, maxLen) {
            maxLen = maxLen || 26;
            if (name.length <= maxLen) return name;
            var dot = name.lastIndexOf('.');
            var ext = (dot > 0 && name.length - dot <= 6) ? name.slice(dot) : '';
            var base = ext ? name.slice(0, dot) : name;
            var keep = Math.max(maxLen - ext.length - 3, 3);
            return base.slice(0, keep) + '...' + ext;
        }

        // ============================================================
        // RESUME STORAGE  (localStorage — survives page close)
        // ============================================================
        var RESUME_PREFIX = 'tvfs_resume_';

        // Deliberately NOT keyed by file.name: anonymize rebuilds the File
        // object with a fresh random name every time (see the anonBtn
        // handler), so a name-based key could never match again after a
        // crash + reselect, leaving a stale, unmatchable resume banner
        // behind forever. size + lastModified survive the rename/re-select
        // and stay stable, so they're what actually identify "the same file".
        function resumeKey(file) {
            return RESUME_PREFIX + btoa(unescape(encodeURIComponent(file.size + '|' + file.lastModified))).replace(/=/g, '');
        }

        // Resume record. Kept SMALL on purpose: with 96 KB chunks a big file is
        // tens of thousands of chunks, and this is written on every claim and every
        // completion - serialising a per-chunk index list + per-chunk byte-range map
        // each time starved the main thread (and could blow the localStorage quota,
        // which the old code swallowed silently, leaving a stale record behind).
        //   chunkPlanRuns  (auto mode)  [[sizeBytes, count], ...] in index order - claims are
        //                  strictly back to back, so this is the complete byte plan.
        //   doneBytes      bytes confirmed so far (for the NOT FINISHED card %)
        //   completedCount / completedChunks (only while small) - fallback only; the SERVER's
        //                  /upload/status is the source of truth for what actually landed.
        function saveResume(file, uploadId, completedChunks, totalChunks, batchId, expirationMinutes, dynamic, chunkPlanRuns, doneBytes) {
            var count = completedChunks ? (completedChunks.size !== undefined ? completedChunks.size : completedChunks.length) : 0;
            try {
                localStorage.setItem(resumeKey(file), JSON.stringify({
                    uploadId: uploadId,
                    completedCount: count,
                    completedChunks: (count > 0 && count <= 1500) ? Array.from(completedChunks) : [],
                    totalChunks: totalChunks,
                    dynamic: !!dynamic,                 // auto-managed chunk sizing was used for this attempt
                    chunkPlanRuns: chunkPlanRuns ? chunkPlanRuns.map(function(r) { return [r[0], r[1]]; }) : null,
                    doneBytes: doneBytes || 0,
                    batchId: batchId || null,
                    expirationMinutes: expirationMinutes,
                    savedAt: Date.now(),
                    name: file.name,
                    size: file.size,
                    lastModified: file.lastModified
                }));
            } catch(e) {
                console.warn('[resume] could not persist resume state:', e && e.name);
            }
        }

        // Rebuild index -> {start,end} from a saved record. Understands the new
        // run-length format AND the legacy {idx: [start,end]} object, so uploads
        // started before this change can still be resumed. Returns null if the
        // plan isn't a clean contiguous cover (then the caller must not trust it).
        function decodePlan(rec, fileSize) {
            var ranges = new Map(), pos = 0, i, idx;
            if (Array.isArray(rec.chunkPlanRuns)) {
                idx = 0;
                for (i = 0; i < rec.chunkPlanRuns.length; i++) {
                    var sz = rec.chunkPlanRuns[i][0], n = rec.chunkPlanRuns[i][1];
                    for (var k = 0; k < n; k++) {
                        ranges.set(idx++, { start: pos, end: pos + sz });
                        pos += sz;
                    }
                }
            } else if (rec.chunkPlanLog && typeof rec.chunkPlanLog === 'object') {
                var keys = Object.keys(rec.chunkPlanLog).map(function(k) { return parseInt(k, 10); }).sort(function(a, b) { return a - b; });
                for (i = 0; i < keys.length; i++) {
                    var r = rec.chunkPlanLog[keys[i]];
                    if (keys[i] !== i || r[0] !== pos) return null; // hole or overlap -> can't trust
                    ranges.set(keys[i], { start: r[0], end: r[1] });
                    pos = r[1];
                }
            } else {
                return null;
            }
            if (pos > fileSize) return null; // plan doesn't belong to this file
            return ranges;
        }

        function rangesToRuns(ranges) {
            var runs = [];
            for (var i = 0; i < ranges.size; i++) {
                var r = ranges.get(i), sz = r.end - r.start, last = runs[runs.length - 1];
                if (last && last[0] === sz) last[1]++; else runs.push([sz, 1]);
            }
            return runs;
        }

        function loadResume(file) {
            try {
                var raw = localStorage.getItem(resumeKey(file));
                if (!raw) return null;
                var data = JSON.parse(raw);
                if (Date.now() - data.savedAt > 24 * 60 * 60 * 1000) {
                    localStorage.removeItem(resumeKey(file));
                    return null;
                }
                return data;
            } catch(e) { return null; }
        }

        function clearResume(file) {
            try { localStorage.removeItem(resumeKey(file)); } catch(e) {}
        }

        // ============================================================
        // Unfinished uploads (chunks left on server, no completed File
        // object in memory) — surfaced inside the "Recently uploaded"
        // section as NOT FINISHED cards instead of a standalone banner.
        // Chunks already ACKed by the server persist on disk (manifest +
        // chunk files), and we persist the bookkeeping (uploadId + which
        // chunks landed) to localStorage after every chunk. The only thing
        // a reload actually loses is the in-memory File object — the browser
        // can't resurrect that, so we can't literally "auto-resume" without
        // the user picking the file again.
        //
        // Entries whose resumeKey matches an upload actively running in
        // THIS tab are excluded — otherwise every in-progress upload would
        // immediately (and pointlessly) show itself as "unfinished".
        var activeResumeKeys = {};
        // Server-side uploadIds this tab started. The server lists every
        // unfinished manifest of the account in /api/status, including the
        // one this tab is uploading (or assembling) right now — without this
        // it would show up as "uploaded from another device".
        var ownUploadIds = {};

        function getAllPendingResumes() {
            var out = [];
            try {
                for (var i = 0; i < localStorage.length; i++) {
                    var key = localStorage.key(i);
                    if (!key || key.indexOf(RESUME_PREFIX) !== 0) continue;
                    if (activeResumeKeys[key]) continue; // actively uploading right now in this tab
                    try {
                        var data = JSON.parse(localStorage.getItem(key));
                        if (!data || !data.savedAt) continue;
                        if (Date.now() - data.savedAt > 24 * 60 * 60 * 1000) {
                            localStorage.removeItem(key);
                            continue;
                        }
                        out.push({ key: key, data: data });
                    } catch (e) {}
                }
            } catch (e) {}
            return out;
        }

        // Safe both as element text and inside a quoted attribute (textContent/innerHTML left quotes as they were)
        function escapeHtmlClient(str) {
            return String(str == null ? '' : str)
                .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        }

        // ============================================================
        // SPEED-REACTIVE VISUALS
        // ============================================================
        // Maps live upload throughput onto both the progress bar color and
        // the ambient background animation pace: 1 Mbps or less -> reddest
        // and near-frozen; ~330 Mbps (this server's uplink) or more -> full
        // accent color and fastest. Log-scaled since the range is huge and
        // most real-world speeds cluster at the low end.
        // ============================================================
        // STATS RENDER THROTTLE
        // ============================================================
        // Native xhr progress events fire at whatever cadence the browser
        // feels like (chunk buffering, OS, connection type) — anywhere from
        // a few ms to multiple seconds apart. Rendering the stats UI on
        // every single event made updates feel jittery/inconsistent. This
        // gates DOM writes to a steady interval instead, independent of how
        // often progress events actually arrive. Faster networks get a
        // snappier interval (down to 300ms), slower ones a calmer one (up
        // to 600ms), so it never feels laggy on fast lines or flickery on
        // slow ones.
        function statsRenderIntervalMs(speedMBps) {
            if (!speedMBps || speedMBps <= 0) return 500;
            var mbps = speedMBps * 8; // MB/s -> Mbps
            if (mbps >= 100) return 300;
            if (mbps <= 5) return 600;
            var f = (mbps - 5) / (100 - 5);
            return Math.round(600 - f * 300);
        }

        var SPEED_LOW_MBPS = 1;
        var SPEED_HIGH_MBPS = 330;
        var SPEED_COLOR_LOW = [255, 71, 87]; // red
        var lastSpeedRGB = null;

        function lerp(a, b, f) { return a + (b - a) * f; }

        function speedToFactor(mbps) {
            if (mbps <= SPEED_LOW_MBPS) return 0;
            if (mbps >= SPEED_HIGH_MBPS) return 1;
            return Math.log(mbps / SPEED_LOW_MBPS) / Math.log(SPEED_HIGH_MBPS / SPEED_LOW_MBPS);
        }

        function getAccentSecondaryRGB() {
            try {
                var v = getComputedStyle(document.documentElement).getPropertyValue('--accent-secondary').trim();
                var hex = v.replace('#', '');
                if (hex.length === 3) hex = hex.split('').map(function(c) { return c + c; }).join('');
                var num = parseInt(hex, 16);
                return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
            } catch (e) {
                return [47, 255, 196];
            }
        }

        // speedMBps = megaBYTES/sec (as already computed by the upload code);
        // converted to megaBITS/sec here since that's how connections are usually rated.
        function updateSpeedVisuals(speedMBps) {
            var mbps = speedMBps * 8;
            var factor = speedToFactor(mbps);
            var hi = getAccentSecondaryRGB();
            var r = Math.round(lerp(SPEED_COLOR_LOW[0], hi[0], factor));
            var g = Math.round(lerp(SPEED_COLOR_LOW[1], hi[1], factor));
            var b = Math.round(lerp(SPEED_COLOR_LOW[2], hi[2], factor));
            lastSpeedRGB = 'rgb(' + r + ',' + g + ',' + b + ')';

            // Don't fight the reconnecting/resumed indicator colors — only
            // paint the speed color while progress is in its normal state.
            if (!els.progFill.classList.contains('reconnecting') && !els.progFill.classList.contains('resumed')) {
                els.progFill.style.background = lastSpeedRGB;
                els.progFill.style.boxShadow = '0 0 10px ' + lastSpeedRGB;
            }

            if (window.TVFS_setAnimSpeed) window.TVFS_setAnimSpeed(lerp(0.08, 3.2, factor));
        }

        function resetSpeedVisuals() {
            lastSpeedRGB = null;
            els.progFill.style.background = '';
            els.progFill.style.boxShadow = '';
            if (window.TVFS_setAnimSpeed) window.TVFS_setAnimSpeed(1.0);
        }

        // ============================================================
        // UPLOAD PERFORMANCE & STATS ENGINE
        // Replaces legacy funfacts with a modern liquid-glass upload
        // performance card tracking duration, throughput (MB/s + Mbps),
        // device history comparisons, 1 GB transfer estimates,
        // and upload speed/ping statistics (min/med/avg/max).
        // Auto-dismisses after 20 seconds.
        // ============================================================
        var UploadStatsEngine = (function() {
            var STORAGE_KEY = 'tvfs_device_upload_history';
            var startTime = 0;
            var speedSamples = [];
            var pingSamples = [];
            var pingInterval = null;
            var autoHideTimer = null;
            var leavingTimer = null;
            var active = false;

            function samplePing() {
                var t0 = Date.now();
                fetch('/api/status', { method: 'GET', credentials: 'include' })
                    .then(function(r) {
                        if (r.ok) {
                            var p = Date.now() - t0;
                            pingSamples.push(p);
                            state.lastPing = p;
                            if (els.pingStatus) {
                                var pingClass = p < 150 ? 'good' : (p < 400 ? 'warn' : 'bad');
                                els.pingStatus.innerHTML = '<span class="dot ' + pingClass + '"></span> ' + p + 'ms';
                            }
                        }
                    })
                    .catch(function() {});
            }

            function calcMedian(arr) {
                if (!arr || !arr.length) return 0;
                var sorted = arr.slice().sort(function(a, b) { return a - b; });
                var mid = Math.floor(sorted.length / 2);
                return (sorted.length % 2 !== 0) ? sorted[mid] : ((sorted[mid - 1] + sorted[mid]) / 2);
            }

            function calcAvg(arr) {
                if (!arr || !arr.length) return 0;
                var s = 0;
                for (var i = 0; i < arr.length; i++) s += arr[i];
                return s / arr.length;
            }

            function calcMin(arr) {
                var m = arr[0];
                for (var i = 1; i < arr.length; i++) if (arr[i] < m) m = arr[i];
                return m;
            }

            function calcMax(arr) {
                var m = arr[0];
                for (var i = 1; i < arr.length; i++) if (arr[i] > m) m = arr[i];
                return m;
            }

            function fmtElapsedStats(sec) {
                if (sec < 1) {
                    var v = sec < 0.01 ? 0.01 : sec;
                    return v.toFixed(2) + ' s';
                } else if (sec < 60) {
                    return sec.toFixed(1) + ' s';
                } else {
                    var m = Math.floor(sec / 60);
                    var s = Math.round(sec % 60);
                    if (s === 60) { m += 1; s = 0; }
                    var sStr = s < 10 ? '0' + s : '' + s;
                    return m + ' m ' + sStr + ' s';
                }
            }

            function fmt1GBTime(sec) {
                if (sec < 60) {
                    return (sec < 10 ? sec.toFixed(1) : Math.round(sec)) + ' s';
                }
                var m = Math.floor(sec / 60);
                var s = Math.round(sec % 60);
                if (s === 60) { m += 1; s = 0; }
                if (m < 60) {
                    return m + ' m ' + (s < 10 ? '0' : '') + s + ' s';
                }
                var h = Math.floor(m / 60);
                m = m % 60;
                return h + ' h' + (m ? ' ' + m + ' m' : '');
            }

            function getDeviceHistory() {
                try {
                    var raw = localStorage.getItem(STORAGE_KEY);
                    if (!raw) return null;
                    var d = JSON.parse(raw);
                    if (d && typeof d.count === 'number' && d.count > 0 && typeof d.sumMB === 'number') {
                        return d;
                    }
                } catch (e) {}
                return null;
            }

            function saveDeviceHistory(avgSpeedMB) {
                if (typeof avgSpeedMB !== 'number' || !isFinite(avgSpeedMB) || avgSpeedMB <= 0) return;
                try {
                    var d = getDeviceHistory() || { count: 0, sumMB: 0 };
                    d.count += 1;
                    d.sumMB += avgSpeedMB;
                    localStorage.setItem(STORAGE_KEY, JSON.stringify(d));
                } catch (e) {}
            }

            function start() {
                active = true;
                startTime = Date.now();
                speedSamples = [];
                pingSamples = [];
                clearInterval(pingInterval);
                clearTimeout(autoHideTimer);
                clearTimeout(leavingTimer);

                // Initial ping sample right at start + interval
                samplePing();
                pingInterval = setInterval(samplePing, 2500);
            }

            function feedSpeed(mbps) {
                if (typeof mbps === 'number' && isFinite(mbps) && mbps > 0) {
                    speedSamples.push(mbps);
                }
            }

            function finish(totalBytes, optElapsed) {
                if (!active && !startTime) return;
                active = false;
                clearInterval(pingInterval);

                var card = els.uploadStatsCard || document.getElementById('uploadStatsCard');
                if (!card) return;

                var totalElapsed = (typeof optElapsed === 'number' && optElapsed > 0)
                    ? optElapsed
                    : Math.max((Date.now() - startTime) / 1000, 0.05);

                // 1. Elapsed duration (<1s: 0.xx s, 1-60s: x.x s, 60+s: x m xx s)
                var elapsedStr = fmtElapsedStats(totalElapsed);
                var elElapsed = document.getElementById('statsElapsedVal');
                if (elElapsed) elElapsed.textContent = elapsedStr;

                // 2. Average speed (in MB/s and Mbps)
                // Use the true average of active transfer speed samples if available,
                // so that Min <= Avg <= Max is always mathematically consistent and doesn't
                // get skewed down by server-side disk write/hash/TTFB response latency.
                var avgSpeedMB = 0;
                if (speedSamples.length > 0) {
                    avgSpeedMB = calcAvg(speedSamples);
                } else if (totalBytes > 0 && totalElapsed > 0) {
                    avgSpeedMB = (totalBytes / (1024 * 1024)) / totalElapsed;
                }
                var speedMBStr = fmtSpeedMBs(avgSpeedMB);
                var speedMbpsStr = fmtSpeedMbps(avgSpeedMB);

                var elSpeedMB = document.getElementById('statsSpeedMBVal');
                if (elSpeedMB) elSpeedMB.textContent = speedMBStr;
                var elSpeedMbps = document.getElementById('statsSpeedMbpsVal');
                if (elSpeedMbps) elSpeedMbps.textContent = speedMbpsStr;

                // 3. Historical comparison (on this device via localStorage; omitted on 1st upload)
                var prevHistory = getDeviceHistory();
                var rowComp = document.getElementById('statsComparisonRow');
                var badgeComp = document.getElementById('statsComparisonBadge');
                var headlineComp = document.getElementById('statsComparisonHeadline');
                var subComp = document.getElementById('statsComparisonSub');

                if (prevHistory && prevHistory.count > 0 && avgSpeedMB > 0) {
                    var prevAvg = prevHistory.sumMB / prevHistory.count;
                    if (prevAvg > 0) {
                        var diffPct = Math.round(((avgSpeedMB - prevAvg) / prevAvg) * 100);
                        if (rowComp && badgeComp) {
                            rowComp.style.display = 'flex';
                            badgeComp.className = 'stats-comparison-badge ' + (diffPct > 0 ? 'faster' : (diffPct < 0 ? 'slower' : 'same'));
                            badgeComp.textContent = (diffPct > 0 ? '▲ +' : (diffPct < 0 ? '▼ ' : '• ')) + diffPct + '%';
                            if (headlineComp) {
                                headlineComp.textContent = diffPct > 0
                                    ? (diffPct + '% faster upload speed')
                                    : (diffPct < 0
                                        ? (Math.abs(diffPct) + '% lower upload speed')
                                        : 'Matches your usual upload speed');
                            }
                            if (subComp) {
                                subComp.textContent = 'Device average is ' + fmtSpeedMBs(prevAvg) + ' (' + fmtSpeedMbps(prevAvg) + ')';
                            }
                        }
                    } else if (rowComp) {
                        rowComp.style.display = 'none';
                    }
                } else if (rowComp) {
                    // First upload: omit this comparison
                    rowComp.style.display = 'none';
                }

                // Update device history after reading previous average
                if (avgSpeedMB > 0) {
                    saveDeviceHistory(avgSpeedMB);
                }

                // 4. Fun stat: 1 GB file transfer time
                var elFunText = document.getElementById('statsFunText');
                if (elFunText) {
                    if (avgSpeedMB > 0) {
                        var sec1GB = 1024 / avgSpeedMB;
                        var tStr = fmt1GBTime(sec1GB);
                        elFunText.innerHTML = '1 GB would upload in <strong class="stats-nowrap">' + tStr + '</strong>';
                    } else {
                        elFunText.textContent = 'Upload completed in ' + elapsedStr;
                    }
                }

                // 5. Speed breakdown (min / med / avg / max)
                var rowSpeed = document.getElementById('statsSpeedBreakdownRow');
                var wrapSpeed = document.getElementById('statsSpeedValsWrap');
                if (speedSamples.length >= 3 && rowSpeed && wrapSpeed) {
                    var sMin = calcMin(speedSamples);
                    var sMed = calcMedian(speedSamples);
                    var sAvg = calcAvg(speedSamples);
                    var sMax = calcMax(speedSamples);
                    function speedTile(label, speedMB) {
                        var parts = fmtSpeedMBsParts(speedMB);
                        return '<div class="stats-metric-col"><span class="stats-metric-k">' + label + '</span><span class="stats-metric-v">' + parts.value + '<span class="stats-metric-v-unit">' + parts.unit + '</span></span></div>';
                    }
                    wrapSpeed.innerHTML =
                        speedTile('Min', sMin) +
                        speedTile('Med', sMed) +
                        speedTile('Avg', sAvg) +
                        speedTile('Max', sMax);
                    rowSpeed.style.display = 'flex';
                } else if (rowSpeed) {
                    rowSpeed.style.display = 'none';
                }

                // 6. Ping breakdown (min / med / avg / max)
                var rowPing = document.getElementById('statsPingBreakdownRow');
                var wrapPing = document.getElementById('statsPingValsWrap');
                var pings = pingSamples.slice();
                if (pings.length === 0 && state.lastPing !== null) {
                    pings.push(state.lastPing);
                }

                if (pings.length >= 3 && rowPing && wrapPing) {
                    var pMin = calcMin(pings);
                    var pMed = calcMedian(pings);
                    var pAvg = calcAvg(pings);
                    var pMax = calcMax(pings);
                    wrapPing.innerHTML =
                        '<div class="stats-metric-col"><span class="stats-metric-k">Min</span><span class="stats-metric-v">' + Math.round(pMin) + ' ms</span></div>' +
                        '<div class="stats-metric-col"><span class="stats-metric-k">Med</span><span class="stats-metric-v">' + Math.round(pMed) + ' ms</span></div>' +
                        '<div class="stats-metric-col"><span class="stats-metric-k">Avg</span><span class="stats-metric-v">' + Math.round(pAvg) + ' ms</span></div>' +
                        '<div class="stats-metric-col"><span class="stats-metric-k">Max</span><span class="stats-metric-v">' + Math.round(pMax) + ' ms</span></div>';
                    wrapPing.style.gridTemplateColumns = 'repeat(4, 1fr)';
                    rowPing.style.display = 'flex';
                } else if (pings.length > 0 && rowPing && wrapPing) {
                    var pSingleAvg = calcAvg(pings);
                    wrapPing.innerHTML = '<div class="stats-metric-col" style="grid-column: 1 / -1;"><span class="stats-metric-k">Avg</span><span class="stats-metric-v">' + Math.round(pSingleAvg) + ' ms</span></div>';
                    wrapPing.style.gridTemplateColumns = '1fr';
                    rowPing.style.display = 'flex';
                } else if (rowPing) {
                    rowPing.style.display = 'none';
                }

                // 7. Show card with liquid glass animation
                card.style.display = 'flex';
                card.classList.remove('leaving');
                card.classList.remove('entering');
                void card.offsetWidth;
                card.classList.add('entering');

                // 8. 20s auto-dismiss progress bar animation
                var timerFill = document.getElementById('statsTimerFill');
                if (timerFill) {
                    timerFill.style.transition = 'none';
                    timerFill.style.width = '100%';
                    void timerFill.offsetWidth;
                    timerFill.style.transition = 'width 20s linear';
                    timerFill.style.width = '0%';
                }

                // 9. Auto-dismiss after 20 seconds
                clearTimeout(autoHideTimer);
                autoHideTimer = setTimeout(function() {
                    dismiss();
                }, 20000);
            }

            function dismiss() {
                clearTimeout(autoHideTimer);
                var card = els.uploadStatsCard || document.getElementById('uploadStatsCard');
                if (!card || card.style.display === 'none') return;
                card.classList.remove('entering');
                card.classList.add('leaving');
                clearTimeout(leavingTimer);
                leavingTimer = setTimeout(function() {
                    card.style.display = 'none';
                    card.classList.remove('leaving');
                }, 380);
            }

            function hide() {
                active = false;
                clearInterval(pingInterval);
                clearTimeout(autoHideTimer);
                clearTimeout(leavingTimer);
                var card = els.uploadStatsCard || document.getElementById('uploadStatsCard');
                if (card) {
                    card.style.display = 'none';
                    card.classList.remove('entering', 'leaving');
                }
            }

            // Close button click listener
            document.addEventListener('DOMContentLoaded', function() {
                var btn = els.uploadStatsCloseBtn || document.getElementById('uploadStatsCloseBtn');
                if (btn) {
                    btn.addEventListener('click', function(e) {
                        e.stopPropagation();
                        dismiss();
                    });
                }
            });
            setTimeout(function() {
                var btn = els.uploadStatsCloseBtn || document.getElementById('uploadStatsCloseBtn');
                if (btn) {
                    btn.addEventListener('click', function(e) {
                        e.stopPropagation();
                        dismiss();
                    });
                }
            }, 0);

            // MB/s average across every upload ever completed on this
            // device, or null if there's no history yet. Used as a fallback
            // seed for the auto chunk planner when this session has no real
            // samples of its own yet.
            function getDeviceAvgSpeedMB() {
                var d = getDeviceHistory();
                if (!d || !d.count) return null;
                return d.sumMB / d.count;
            }

            // MB/s average of every real speed sample fed in THIS session so
            // far (reset by start(), fed by feedSpeed() from actual chunk/
            // file transfers) — or null before the first sample exists.
            // The freshest, most relevant signal for the auto chunk planner:
            // real throughput on the network being used right now.
            function getRecentAvgSpeedMB() {
                if (speedSamples.length === 0) return null;
                return calcAvg(speedSamples);
            }

            return {
                start: start,
                feedSpeed: feedSpeed,
                finish: finish,
                hide: hide,
                dismiss: dismiss,
                getDeviceAvgSpeedMB: getDeviceAvgSpeedMB,
                getRecentAvgSpeedMB: getRecentAvgSpeedMB
            };
        })();

        // ============================================================
        // RECONNECT HELPERS
        // ============================================================
        function setReconnecting(msg) {
            els.progFill.classList.add('reconnecting');
            els.progFill.classList.remove('resumed');
            els.progFill.style.background = '';
            els.progFill.style.boxShadow = '';
            var statusEl = document.getElementById('progressStatus');
            if (statusEl) statusEl.innerHTML = '<span class="dots">' + (msg || 'Reconnecting') + '</span>';
        }

        function setResumed() {
            els.progFill.classList.remove('reconnecting');
            els.progFill.classList.add('resumed');
            els.progFill.style.background = '';
            els.progFill.style.boxShadow = '';
            // Reset the status text immediately so "Reconnecting" doesn't linger
            var statusEl = document.getElementById('progressStatus');
            if (statusEl && statusEl.querySelector('.dots')) {
                statusEl.textContent = 'Uploading...';
            }
            setTimeout(function() { els.progFill.classList.remove('resumed'); }, 2000);
        }

        function setNormalProgress() {
            els.progFill.classList.remove('reconnecting');
            els.progFill.classList.remove('resumed');
            // Restore whatever speed color was current before the interruption
            if (lastSpeedRGB) {
                els.progFill.style.background = lastSpeedRGB;
                els.progFill.style.boxShadow = '0 0 10px ' + lastSpeedRGB;
            }
        }

        function waitForConnection() {
            return new Promise(function(resolve) {
                if (navigator.onLine) { resolve(); return; }
                var done = false;
                function finish() {
                    if (done) return;
                    done = true;
                    clearInterval(pingInterval);
                    window.removeEventListener('online', onlineHandler);
                    setTimeout(resolve, 500);
                }
                var onlineHandler = function() { finish(); };
                window.addEventListener('online', onlineHandler);
                var pingInterval = setInterval(function() {
                    fetch('/api/status', { method: 'GET', credentials: 'include' })
                        .then(function(r) { if (r.ok) finish(); })
                        .catch(function() {});
                }, 2000);
            });
        }

        // Tri-state switch helper used by the settings cards and the sharing options
        function $enc(id) { return document.getElementById(id); }

        function wireTriSwitch(containerId, onChange) {
            var el = $enc(containerId);
            if (!el) return { get: function () { return null; }, set: function () {} };
            var current = el.querySelector('.tri-btn.active');
            current = current ? current.getAttribute('data-val') : null;
            el.addEventListener('click', function (e) {
                var btn = e.target.closest('.tri-btn');
                if (!btn) return;
                el.querySelectorAll('.tri-btn').forEach(function (b) { b.classList.remove('active'); });
                btn.classList.add('active');
                current = btn.getAttribute('data-val');
                if (onChange) onChange(current);
            });
            return { get: function () { return current; }, set: function (v) {
                current = v;
                el.querySelectorAll('.tri-btn').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-val') === v); });
            } };
        }
