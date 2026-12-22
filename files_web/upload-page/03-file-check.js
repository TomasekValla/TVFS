// TVFS upload page - file check
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // FILE CHECK (formerly check.html) — POST /api/probe
        // ============================================================
        // a link on any host of this TVFS (for the original: old files., the page host tvfs., the content host)
        function isTvfsLink(text) {
            var I = window.TVFS_INSTANCE;
            var hosts = I ? [I.page, I.content].concat(I.original ? ['https://files.tomasekvalla.cz', 'https://tvfs.tomasekvalla.cz', 'https://tvfs-usercontent.tomasekvalla.cz'] : [])
                : ['https://files.tomasekvalla.cz', 'https://tvfs.tomasekvalla.cz', 'https://tvfs-usercontent.tomasekvalla.cz'];
            return hosts.some(function(h) { return h && text.indexOf(h + '/') === 0; });
        }

        var chk = {
            input: document.getElementById('chkUrlInput'),
            btn: document.getElementById('chkProbeBtn'),
            btnText: document.getElementById('chkProbeBtnText'),
            error: document.getElementById('chkError'),
            results: document.getElementById('chkResults'),
            formatCard: document.getElementById('chkFormatCard'),
            streams: document.getElementById('chkStreams'),
            rawToggle: document.getElementById('chkRawToggle'),
            raw: document.getElementById('chkRaw'),
        };
        var chkVisit = 0;   // bumped on every open; a probe that returns after leaving is dropped
        var chkBusy = false;

        // Opens empty every time, like reloading the old check.html
        function checkOpened() {
            chkVisit++;
            chkSetBusy(false);
            chk.input.value = '';
            chk.error.style.display = 'none';
            chk.results.style.display = 'none';
            chkShowRaw(false);
            setTimeout(function() { if (currentView === 'check') chk.input.focus(); }, 50);
        }
        function chkSetBusy(v) {
            chkBusy = v;
            chk.btn.disabled = v;
            chk.btn.classList.toggle('busy', v);
            chk.btnText.textContent = v ? 'Probing...' : 'Inspect';
        }
        function chkShowRaw(v) {
            chk.raw.style.display = v ? 'block' : 'none';
            chk.rawToggle.textContent = v ? 'Hide raw ffprobe JSON' : 'Show raw ffprobe JSON';
            if (v) chk.raw.scrollTop = 0;
        }
        chk.rawToggle.addEventListener('click', function() { chkShowRaw(chk.raw.style.display === 'none'); });
        chk.btn.addEventListener('click', chkProbe);
        chk.input.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') chkProbe();
            if (e.key === 'Escape') chk.input.blur();
        });

        // Paste on the check view: a TVFS link fills the field. Pasted files are only
        // added to the upload on the main view.
        document.addEventListener('paste', function(e) {
            if (!currentView) return;
            e.stopImmediatePropagation();
            if (currentView !== 'check' || document.activeElement === chk.input) return;
            var text = (e.clipboardData.getData('text/plain') || '').trim();
            // a link on any TVFS host (old files., the page host tvfs. or the content host tvfs-usercontent.)
            if (isTvfsLink(text)) {
                chk.input.value = text;
                e.preventDefault();
            }
        }, true);

        async function chkProbe() {
            var url = chk.input.value.trim();
            if (!url || chkBusy) return;
            var visit = chkVisit;
            chk.error.style.display = 'none';
            chk.results.style.display = 'none';
            chkShowRaw(false);
            chkSetBusy(true);
            var data = null, err = null;
            try {
                var r = await fetch('/api/probe', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ url: url })
                });
                var body = await r.json().catch(function() { return {}; });
                if (!r.ok) err = body.error || ('Error ' + r.status);
                else data = body;
            } catch (e) {
                err = 'Network error: ' + e.message;
            }
            if (visit !== chkVisit) return;
            chkSetBusy(false);
            if (err) { chk.error.textContent = err; chk.error.style.display = 'block'; return; }
            chkRender(data);
        }

        function chkBytes(b) {
            if (!b) return '—';
            b = parseInt(b);
            var k = 1024, s = ['B', 'KB', 'MB', 'GB'];
            var i = Math.floor(Math.log(b) / Math.log(k));
            return (b / Math.pow(k, i)).toFixed(2) + ' ' + s[i];
        }
        function chkDuration(s) {
            if (!s) return '—';
            s = parseFloat(s);
            var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = (s % 60).toFixed(3);
            if (h > 0) return h + 'h ' + m + 'm ' + sec + 's';
            if (m > 0) return m + 'm ' + sec + 's';
            return sec + 's';
        }
        function chkBitrate(bps) {
            if (!bps) return '—';
            bps = parseInt(bps);
            if (bps >= 1000000) return (bps / 1000000).toFixed(2) + ' Mbps';
            return (bps / 1000).toFixed(0) + ' kbps';
        }
        function chkFrameRate(fr) {
            if (!fr || fr === '0/0') return '—';
            if (fr.indexOf('/') >= 0) {
                var p = fr.split('/').map(Number);
                if (p[1] === 0) return '—';
                return (p[0] / p[1]).toFixed(3).replace(/\.?0+$/, '') + ' fps';
            }
            return fr + ' fps';
        }
        function chkEl(cls, text) {
            var el = document.createElement(text === undefined ? 'div' : 'span');
            el.className = cls;
            if (text !== undefined) el.textContent = text;
            return el;
        }
        // Built with textContent, never innerHTML: ffprobe values and file names come from uploaded files
        function chkGrid(stats) {
            var grid = chkEl('chk-grid');
            stats.forEach(function(st) {
                var cell = chkEl('chk-stat');
                var val = (st[1] === undefined || st[1] === null || st[1] === '') ? '—' : String(st[1]);
                cell.appendChild(chkEl('chk-stat-label', st[0]));
                cell.appendChild(chkEl('chk-stat-val' + (st[2] ? ' accent' : ''), val));
                grid.appendChild(cell);
            });
            return grid;
        }
        function chkRender(data) {
            var f = data.format;
            chk.formatCard.innerHTML = '';
            // text and Markdown files: counts instead of media streams
            if (data.text) {
                var t = data.text, num = function(v) { return v === undefined || v === null ? '—' : Number(v).toLocaleString('en-US'); };
                var stats = [
                    ['Format', f ? f.format_long_name : t.kind, true],
                    ['Words', num(t.words), true],
                    ['Lines', num(t.lines), true],
                    ['Characters', num(t.characters)],
                    ['Without spaces', num(t.charactersNoSpaces)],
                    ['Reading time', t.readingMinutes ? 'about ' + t.readingMinutes + ' min' : '—'],
                    ['Encoding', t.encoding],
                    ['Line endings', t.lineEndings],
                ];
                if (t.headings !== undefined) stats.push(['Headings', num(t.headings)]);
                stats.push(['File Size', chkBytes(t.size)]);
                stats.push(['Filename', f ? f.filename : '—']);
                chk.formatCard.appendChild(chkGrid(stats));
                chk.streams.innerHTML = '';
                chk.raw.textContent = JSON.stringify(data.raw, null, 2);
                chk.results.style.display = 'flex';
                return;
            }
            chk.formatCard.appendChild(f ? chkGrid([
                ['Format', f.format_long_name || f.format_name, true],
                ['Duration', chkDuration(f.duration), true],
                ['File Size', chkBytes(f.size)],
                ['Overall Bitrate', chkBitrate(f.bit_rate), true],
                ['Streams', f.nb_streams],
                ['Filename', (function() { try { return decodeURIComponent(new URL(f.filename).pathname.split('/').pop()); } catch (e) { return f.filename; } })()],
            ]) : chkEl('chk-empty', 'No format info'));

            chk.streams.innerHTML = '';
            (data.streams || []).forEach(function(s) {
                var type = s.codec_type === 'video' || s.codec_type === 'audio' ? s.codec_type : 'other';
                var stats = null;
                if (type === 'video') stats = [
                    ['Resolution', s.width && s.height ? s.width + ' × ' + s.height : '—', true],
                    ['Frame Rate', chkFrameRate(s.r_frame_rate), true],
                    ['Avg Frame Rate', chkFrameRate(s.avg_frame_rate)],
                    ['Bitrate', chkBitrate(s.bit_rate), true],
                    ['Pixel Format', s.pix_fmt],
                    ['Profile', s.profile],
                    ['Color Space', s.color_space],
                    ['Color Range', s.color_range],
                    ['Duration', chkDuration(s.duration)],
                    ['Frames', s.nb_frames],
                ];
                else if (type === 'audio') stats = [
                    ['Sample Rate', s.sample_rate ? s.sample_rate + ' Hz' : '—', true],
                    ['Channels', s.channels, true],
                    ['Layout', s.channel_layout],
                    ['Bitrate', chkBitrate(s.bit_rate), true],
                    ['Duration', chkDuration(s.duration)],
                ];
                var card = chkEl('chk-stream');
                var head = chkEl('chk-stream-head ' + type);
                var long = chkEl('chk-codec-long', s.codec_long_name || '');
                long.title = s.codec_long_name || '';
                head.appendChild(chkEl('chk-badge ' + type, s.codec_type || 'unknown'));
                head.appendChild(chkEl('chk-codec', s.codec_name || '—'));
                head.appendChild(long);
                card.appendChild(head);
                if (stats) {
                    var body = chkEl('chk-stream-body');
                    body.appendChild(chkGrid(stats));
                    card.appendChild(body);
                }
                chk.streams.appendChild(card);
            });
            chk.raw.textContent = JSON.stringify(data.raw, null, 2);
            chk.results.style.display = 'flex';
        }
        applyView();
        viewReady = true;

