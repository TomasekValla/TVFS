// TVFS upload page - files modes
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // ============================================================
        // FILE SELECTION — Drag & Drop, Click, Paste
        // ============================================================
        function addFiles(newFiles) {
            for (var i = 0; i < newFiles.length; i++) {
                var f = newFiles[i];
                if (f.size > MAX_FILE_SIZE) {
                    showError('File "' + f.name + '" exceeds 10 GB limit');
                    continue;
                }
                var folder = (f.webkitRelativePath || '').split('/').slice(0, -1).join('/');
                var parts = splitNameExt(f.name);
                var ext = parts.ext;
                // No extension — try to sniff from MIME
                if (!ext) {
                    ext = extFromMime(f.type);
                    if (!ext) {
                        showError('File "' + f.name + '" has no extension and its type (' + (f.type || 'unknown') + ') could not be detected. Please rename it with an extension before uploading.');
                        continue;
                    }
                    // Re-wrap file with guessed name so backend gets proper name
                    var guessedName = parts.base + ext;
                    f = new File([f], guessedName, { type: f.type, lastModified: f.lastModified });
                    parts = splitNameExt(guessedName);
                    ext = parts.ext;
                }
                selectedFiles.push({ file: f, customName: parts.base, ext: ext, anon: false, anonName: null, folder: folder });
            }
            renderFileList();
        }

        function traverseEntry(entry) {
            return new Promise(function(resolve) {
                if (entry.isFile) {
                    entry.file(function(f) {
                        var parts = splitNameExt(f.name);
                        var ext = parts.ext || extFromMime(f.type);
                        if (ext) {
                            var name = parts.base + (parts.ext || ext);
                            if (!parts.ext) f = new File([f], name, { type: f.type, lastModified: f.lastModified });
                            selectedFiles.push({ file: f, customName: parts.base, ext: parts.ext || ext, anon: false, anonName: null,
                                folder: entry.fullPath.split('/').slice(1, -1).join('/') });
                        }
                        // silently skip no-ext files from folder drops (can't show error mid-traversal cleanly)
                        resolve();
                    });
                } else if (entry.isDirectory) {
                    var reader = entry.createReader();
                    var allEntries = [];
                    (function readAll() {
                        reader.readEntries(function(entries) {
                            if (entries.length === 0) {
                                Promise.all(allEntries.map(function(e) { return traverseEntry(e); })).then(resolve);
                            } else {
                                allEntries = allEntries.concat(Array.from(entries));
                                readAll();
                            }
                        });
                    })();
                } else {
                    resolve();
                }
            });
        }

        function handleDrop(e) {
            e.preventDefault();
            els.dropZone.classList.remove('dragging');
            var items = e.dataTransfer.items;
            var promises = [];
            if (items) {
                for (var i = 0; i < items.length; i++) {
                    var entry = items[i].webkitGetAsEntry ? items[i].webkitGetAsEntry() : null;
                    if (entry) {
                        promises.push(traverseEntry(entry));
                    } else if (items[i].kind === 'file') {
                        var f = items[i].getAsFile();
                        if (f) {
                            var _p = splitNameExt(f.name);
                            var _e = _p.ext || extFromMime(f.type);
                            if (_e) selectedFiles.push({ file: f, customName: _p.base, ext: _p.ext || _e, anon: false, anonName: null });
                        }
                    }
                }
            } else if (e.dataTransfer.files.length) {
                for (var j = 0; j < e.dataTransfer.files.length; j++) {
                    var _f = e.dataTransfer.files[j];
                    var _fp = splitNameExt(_f.name);
                    var _fe = _fp.ext || extFromMime(_f.type);
                    if (_fe) selectedFiles.push({ file: _f, customName: _fp.base, ext: _fp.ext || _fe, anon: false, anonName: null });
                }
            }
            Promise.all(promises).then(function() { renderFileList(); });
        }

        els.dropZone.addEventListener('dragover', function(e) {
            e.preventDefault();
            els.dropZone.classList.add('dragging');
        });
        els.dropZone.addEventListener('dragleave', function() {
            els.dropZone.classList.remove('dragging');
        });
        els.dropZone.addEventListener('drop', handleDrop);

        els.dropZone.addEventListener('click', function(e) {
            if (state.uploadMode === 'folders') {
                folderInput.click();
            } else if (state.uploadMode === 'create') {
                // Show inline sub-menu overlay inside the drop zone
                showCaptureMenu();
            } else {
                fileInput.click();
            }
        });

        // ============================================================
        // UPLOAD MODE TOGGLE (Files / Folders / Create / Text)
        // ============================================================
        var textModePanel = document.getElementById('textModePanel');
        var textNameInput = document.getElementById('textNameInput');
        var textContentInput = document.getElementById('textContentInput');
        var textSizeIndicator = document.getElementById('textSizeIndicator');
        var textAddBtn = document.getElementById('textAddBtn');

        function setUploadMode(mode) {
            if (mode !== 'create') closeActiveCreateOverlay();
            state.uploadMode = mode;
            var allBtns = [els.modeFilesBtn, els.modeFoldersBtn, els.modeCreateBtn, els.modeTextBtn];
            allBtns.forEach(function(b) { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });

            var isText = mode === 'text';

            // Animate drop zone out, swap text, animate back in
            if (!isText && els.dropZone.style.display !== 'none') {
                els.dropZone.classList.remove('mode-switching');
                void els.dropZone.offsetWidth; // force reflow
                els.dropZone.classList.add('mode-switching');
                els.dropZone.addEventListener('animationend', function handler() {
                    els.dropZone.classList.remove('mode-switching');
                    els.dropZone.removeEventListener('animationend', handler);
                });
            }

            els.dropZone.style.display = isText ? 'none' : '';
            textModePanel.style.display = isText ? 'flex' : 'none';

            if (mode === 'files') {
                els.modeFilesBtn.classList.add('active'); els.modeFilesBtn.setAttribute('aria-selected', 'true');
                els.uploadText.textContent = 'Drop your files here, paste them or click to browse';
            } else if (mode === 'folders') {
                els.modeFoldersBtn.classList.add('active'); els.modeFoldersBtn.setAttribute('aria-selected', 'true');
                els.uploadText.textContent = 'Drop a folder here or click to browse';
            } else if (mode === 'create') {
                els.modeCreateBtn.classList.add('active'); els.modeCreateBtn.setAttribute('aria-selected', 'true');
                els.uploadText.textContent = 'Take a photo or record a video to upload';
            } else if (mode === 'text') {
                els.modeTextBtn.classList.add('active'); els.modeTextBtn.setAttribute('aria-selected', 'true');
            }
            if (typeof updateAiSection === 'function') updateAiSection();
            placeTextEditor();
        }

        // Text mode on a wide window (the desktop layout with a right column): the text field moves into the
        // "Your text" card on the right, where it can be big. Narrow windows and phones keep it in the upload card.
        // It is the same element, so its text, the TXT / MD detection and the AI paste detection go with it.
        var wideLayout = window.matchMedia('(min-width: 900px)');
        function placeTextEditor() {
            var area = document.getElementById('textContentInput'), card = document.getElementById('writeCard');
            if (!area || !card) return;
            var off = false;
            try { off = localStorage.getItem('tvfs_text_side') === 'off'; } catch (e) {} // Settings > Text field on the right
            var side = state.uploadMode === 'text' && wideLayout.matches && !off;
            var slot = document.getElementById(side ? 'writeSlot' : 'textHomeSlot');
            if (area.previousElementSibling !== slot) slot.parentNode.insertBefore(area, slot.nextSibling);
            card.classList.toggle('on', side);
            document.body.classList.toggle('text-on-side', side);
        }
        if (wideLayout.addEventListener) wideLayout.addEventListener('change', placeTextEditor);

        els.modeFilesBtn.addEventListener('click', function() { setUploadMode('files'); });
        els.modeFoldersBtn.addEventListener('click', function() { setUploadMode('folders'); });
        els.modeCreateBtn.addEventListener('click', function() { setUploadMode('create'); });
        els.modeTextBtn.addEventListener('click', function() { setUploadMode('text'); });

        // Strip text extensions from name
        function stripTxtExt(name) {
            return name.replace(/\.(txt|md)$/i, '').trim();
        }

        // textarea input — update size indicator + Magix auto-detect
        textContentInput.addEventListener('input', function() {
            var bytes = new Blob([textContentInput.value]).size;
            textSizeIndicator.textContent = fmtBytes(bytes);
            if (!magixUserOverride) magixSetMode(magixDetect(textContentInput.value), false);
        });

        // "Add as a file" button — convert textarea to File object
        textAddBtn.addEventListener('click', function() {
            var text = textContentInput.value;
            if (!text.trim()) { showError('Text cannot be empty'); return; }
            var rawName = stripTxtExt(textNameInput.value.trim());
            if (!rawName) {
                var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
                rawName = Array.from({length: 8}, function() { return chars[Math.floor(Math.random()*chars.length)]; }).join('');
            }
            var isMd  = magixCurrentMode === 'md';
            var ext   = isMd ? '.md' : '.txt';
            var mime  = isMd ? 'text/markdown' : 'text/plain';
            var blob  = new Blob([text], { type: mime });
            var file  = new File([blob], rawName + ext, { type: mime, lastModified: Date.now() });
            // the Text mode's "written with AI" goes with this file (its own row switch in the list from now on)
            var aiNow = typeof aiSwitch !== 'undefined' && aiSwitch ? aiSwitch.get() : 'no';
            if (aiNow === 'partly' || aiNow === 'fully') aiLevels.set(voiceKey(file), aiNow);
            if (typeof aiSwitch !== 'undefined' && aiSwitch) aiSwitch.set('no');
            addFiles([file]);
            textNameInput.value = '';
            textContentInput.value = '';
            textSizeIndicator.textContent = '0 B';
            magixReset();
            setUploadMode('files');
        });

        fileInput.addEventListener('change', function(e) {
            if (e.target.files.length) addFiles(Array.from(e.target.files));
            fileInput.value = '';
        });

        folderInput.addEventListener('change', function(e) {
            if (e.target.files.length) addFiles(Array.from(e.target.files));
            folderInput.value = '';
        });

        cameraPhotoInput.addEventListener('change', function(e) {
            if (e.target.files.length) addFiles(Array.from(e.target.files));
            cameraPhotoInput.value = '';
            if (els.uploadAreaInner) els.uploadAreaInner.classList.remove('hidden');
            setUploadMode('files');
        });

        cameraVideoInput.addEventListener('change', function(e) {
            if (e.target.files.length) addFiles(Array.from(e.target.files));
            cameraVideoInput.value = '';
            if (els.uploadAreaInner) els.uploadAreaInner.classList.remove('hidden');
            setUploadMode('files');
        });

        // Capture sub-menu (shown inside the drop zone when Create mode is clicked)
        // Tracks whichever create-mode overlay (capture menu or voice recorder)
        // is currently open, so switching to another upload mode (or re-clicking
        // the drop zone) can cleanly tear it down — stopping any mic stream/timers
        // instead of leaving it dangling behind the newly shown UI.
        var activeCreateOverlayClose = null;
        function closeActiveCreateOverlay() {
            if (activeCreateOverlayClose) {
                var fn = activeCreateOverlayClose;
                activeCreateOverlayClose = null;
                fn();
            }
        }

        function showCaptureMenu() {
            // Don't open twice
            if (document.getElementById('captureMenu')) return;
            closeActiveCreateOverlay();

            // Hide the drop zone inner text with animation
            if (els.uploadAreaInner) els.uploadAreaInner.classList.add('hidden');
            els.dropZone.classList.add('capture-open');

            var menu = document.createElement('div');
            menu.id = 'captureMenu';
            menu.style.cssText = [
                'position:absolute', 'inset:0', 'display:flex', 'flex-direction:column',
                'align-items:center', 'justify-content:center', 'gap:14px',
                'background:rgba(3,7,10,0.72)', 'backdrop-filter:blur(8px)',
                '-webkit-backdrop-filter:blur(8px)', 'border-radius:22px', 'z-index:20',
                'padding:20px',
                'opacity:0', 'transition:opacity 0.22s ease'
            ].join(';');

            function dismissMenu() {
                menu.style.opacity = '0';
                if (els.uploadAreaInner) els.uploadAreaInner.classList.remove('hidden');
                els.dropZone.classList.remove('capture-open');
                if (activeCreateOverlayClose === dismissMenu) activeCreateOverlayClose = null;
                setTimeout(function() { menu.remove(); }, 220);
            }
            activeCreateOverlayClose = dismissMenu;

            function makeCapBtn(emoji, label, handler) {
                var btn = document.createElement('button');
                btn.style.cssText = [
                    'background:var(--glass-bg)', 'border:1px solid var(--glass-border)',
                    'color:var(--text-main)', 'border-radius:14px', 'padding:14px 28px',
                    'font-size:0.9rem', 'font-weight:700', 'cursor:pointer', 'width:100%',
                    'display:flex', 'align-items:center', 'justify-content:center', 'gap:10px'
                ].join(';');
                btn.innerHTML = '<span style="font-size:1.4rem">' + emoji + '</span><span>' + label + '</span>';
                btn.addEventListener('click', function(e) {
                    e.stopPropagation();
                    dismissMenu();
                    handler();
                });
                return btn;
            }

            menu.appendChild(makeCapBtn('📷', 'Take a photo', function() { cameraPhotoInput.click(); }));
            menu.appendChild(makeCapBtn('🎥', 'Record a video', function() { cameraVideoInput.click(); }));
            menu.appendChild(makeCapBtn('🎙️', 'Record a voice note', function() { showVoiceRecorder(); }));

            var cancelBtn = document.createElement('button');
            cancelBtn.textContent = 'Cancel';
            cancelBtn.style.cssText = 'background:none;border:none;color:var(--text-secondary);font-size:0.8rem;cursor:pointer;margin-top:4px;';
            cancelBtn.addEventListener('click', function(e) { e.stopPropagation(); dismissMenu(); });
            menu.appendChild(cancelBtn);

            // Drop zone must be position:relative (already has overflow:hidden)
            els.dropZone.style.position = 'relative';
            els.dropZone.appendChild(menu);

            // Trigger fade-in on next frame
            requestAnimationFrame(function() {
                requestAnimationFrame(function() { menu.style.opacity = '1'; });
            });
        }

        // Voice note recorder (shown inside the drop zone from the Create menu)
        // Formats like the naTiVeFS app. The browser's MediaRecorder encodes Opus / AAC while recording (so the choice
        // is made before Start); FLAC is encoded here from the raw microphone samples.
        var AAC_MIMES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4;codecs=aac', 'audio/mp4'];
        var VOICE_FORMATS = [
            { id: 'opus', label: 'Opus', bits: 128000, mimes: ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus'], note: 'Opus 128 kbit/s · small, plays in every browser' },
            { id: 'aac96', label: 'AAC 96', bits: 96000, mimes: AAC_MIMES, note: 'AAC 96 kbit/s · M4A, plays everywhere' },
            { id: 'aac160', label: 'AAC 160', bits: 160000, mimes: AAC_MIMES, note: 'AAC 160 kbit/s · M4A, plays everywhere' },
            { id: 'aac192', label: 'AAC 192', bits: 192000, mimes: AAC_MIMES, note: 'AAC 192 kbit/s · M4A, plays everywhere' },
            { id: 'flac', label: 'FLAC', pcm: true, note: 'FLAC · lossless, the biggest file' }
        ];
        var VOICE_MAX_PCM_SECONDS = 30 * 60; // raw samples are kept in memory until Stop (like the app)
        var PCM_WORKLET = "registerProcessor('tvfs-pcm', class extends AudioWorkletProcessor {" +
            "constructor() { super(); this.b = []; this.n = 0; this.port.onmessage = () => {" +
            " this.port.postMessage(this.b); this.b = []; this.n = 0; this.port.postMessage('end'); }; }" +
            "process(inputs) { const c = inputs[0]; if (c && c.length) { this.b.push(c.map(a => a.slice())); this.n += c[0].length;" +
            " if (this.n >= 4096) { this.port.postMessage(this.b); this.b = []; this.n = 0; } } return true; } });";

        // the MIME type this browser records the format in, '' = not available here
        function voiceFormatMime(f) {
            if (f.pcm) {
                var AC = window.AudioContext || window.webkitAudioContext;
                return AC && (window.AudioWorkletNode || AC.prototype.createScriptProcessor) ? 'audio/flac' : '';
            }
            if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
            for (var i = 0; i < f.mimes.length; i++) if (MediaRecorder.isTypeSupported(f.mimes[i])) return f.mimes[i];
            return '';
        }

        function extFromRecorderMime(mime) {
            if (!mime) return '.webm';
            if (mime.indexOf('ogg') !== -1) return '.ogg';
            if (mime.indexOf('mp4') !== -1) return '.m4a';
            if (mime.indexOf('flac') !== -1) return '.flac';
            return '.webm';
        }

        // Small FLAC encoder for 16-bit PCM: fixed predictors (order 0-4), Rice-coded residuals with partitions,
        // stereo as independent / left-side / right-side, whichever is smallest. Yields to the page between blocks.
        var flacCrc = (function() {
            var c8 = new Uint8Array(256), c16 = new Uint16Array(256);
            for (var i = 0; i < 256; i++) {
                var a = i, b = i << 8;
                for (var j = 0; j < 8; j++) {
                    a = (a & 0x80) ? ((a << 1) ^ 0x07) & 0xff : (a << 1) & 0xff;
                    b = (b & 0x8000) ? ((b << 1) ^ 0x8005) & 0xffff : (b << 1) & 0xffff;
                }
                c8[i] = a; c16[i] = b;
            }
            return { c8: c8, c16: c16 };
        })();

        function FlacBits(size) { this.buf = new Uint8Array(size); this.pos = 0; this.acc = 0; this.n = 0; }
        FlacBits.prototype.write = function(v, bits) { // bits <= 24
            this.acc = (this.acc << bits) | (v & ((1 << bits) - 1));
            this.n += bits;
            while (this.n >= 8) {
                this.n -= 8;
                if (this.pos >= this.buf.length) { var nb = new Uint8Array(this.buf.length * 2); nb.set(this.buf); this.buf = nb; }
                this.buf[this.pos++] = (this.acc >>> this.n) & 0xff;
                this.acc &= (1 << this.n) - 1;
            }
        };
        FlacBits.prototype.align = function() { if (this.n) this.write(0, 8 - this.n); };
        FlacBits.prototype.rice = function(u, k) {
            var q = u >>> k;
            if (q + 1 + k <= 24) { this.write((1 << k) | (u & ((1 << k) - 1)), q + 1 + k); return; }
            while (q > 24) { this.write(0, 24); q -= 24; }
            this.write(1, q + 1);
            if (k > 16) { this.write(u >>> 16 & ((1 << (k - 16)) - 1), k - 16); this.write(u & 0xffff, 16); }
            else if (k) this.write(u & ((1 << k) - 1), k);
        };

        function flacRiceParam(sum, count) { // estimated best parameter and bits for `count` zigzag values summing to `sum`
            var best = 0, bestBits = Infinity;
            for (var k = 0; k <= 30; k++) {
                var bits = count * (k + 1) + Math.floor(sum / Math.pow(2, k));
                if (bits < bestBits) { bestBits = bits; best = k; } else break;
            }
            return { k: best, bits: bestBits };
        }

        function flacPlan(x, n, bps, res) { // choose how to code one channel of one block
            var same = true;
            for (var i = 1; i < n; i++) if (x[i] !== x[0]) { same = false; break; }
            if (same) return { type: 'const', bits: 8 + bps };
            var sums = [0, 0, 0, 0, 0];
            for (i = 4; i < n; i++) {
                var e0 = x[i], e1 = e0 - x[i - 1], e2 = e1 - (x[i - 1] - x[i - 2]);
                var e3 = e2 - (x[i - 1] - 2 * x[i - 2] + x[i - 3]), e4 = e3 - (x[i - 1] - 3 * x[i - 2] + 3 * x[i - 3] - x[i - 4]);
                sums[0] += Math.abs(e0); sums[1] += Math.abs(e1); sums[2] += Math.abs(e2); sums[3] += Math.abs(e3); sums[4] += Math.abs(e4);
            }
            var order = 0;
            for (i = 1; i <= 4 && i < n; i++) if (sums[i] < sums[order]) order = i;
            var u = new Uint32Array(n);
            for (i = order; i < n; i++) {
                var r = order === 0 ? x[i] : order === 1 ? x[i] - x[i - 1] : order === 2 ? x[i] - 2 * x[i - 1] + x[i - 2]
                    : order === 3 ? x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3] : x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4];
                u[i] = r >= 0 ? 2 * r : -2 * r - 1;
            }
            var maxP = 0;
            while (maxP < 8 && n % (1 << (maxP + 1)) === 0 && (n >> (maxP + 1)) > order) maxP++;
            var parts = [], size = n >> maxP;
            for (var p = 0; p < (1 << maxP); p++) {
                var s = 0, a = p === 0 ? order : p * size, z = (p + 1) * size;
                for (i = a; i < z; i++) s += u[i];
                parts.push({ sum: s, count: z - a });
            }
            var best = null;
            for (var po = maxP; po >= 0; po--) {
                var ks = [], bits = 6;
                for (p = 0; p < parts.length; p++) { var rp = flacRiceParam(parts[p].sum, parts[p].count); ks.push(rp.k); bits += rp.bits; }
                var wide = ks.some(function(k) { return k > 14; });
                bits += parts.length * (wide ? 5 : 4);
                if (!best || bits < best.rbits) best = { porder: po, ks: ks, wide: wide, rbits: bits };
                var up = [];
                for (p = 0; p + 1 < parts.length; p += 2) up.push({ sum: parts[p].sum + parts[p + 1].sum, count: parts[p].count + parts[p + 1].count });
                parts = up;
            }
            var total = 8 + order * bps + best.rbits;
            if (total >= 8 + n * bps) return { type: 'verbatim', bits: 8 + n * bps };
            return { type: 'fixed', order: order, u: u, porder: best.porder, ks: best.ks, wide: best.wide, bits: total };
        }

        function flacWriteSub(w, x, n, bps, plan) {
            if (plan.type === 'const') { w.write(0, 8); w.write(x[0], bps); return; }
            if (plan.type === 'verbatim') { w.write(2, 8); for (var i = 0; i < n; i++) w.write(x[i], bps); return; }
            w.write((8 + plan.order) << 1, 8);
            for (i = 0; i < plan.order; i++) w.write(x[i], bps);
            w.write(plan.wide ? 1 : 0, 2);
            w.write(plan.porder, 4);
            var parts = 1 << plan.porder, size = n >> plan.porder;
            for (var p = 0; p < parts; p++) {
                var k = plan.ks[p];
                w.write(k, plan.wide ? 5 : 4);
                for (i = p === 0 ? plan.order : p * size; i < (p + 1) * size; i++) w.rice(plan.u[i], k);
            }
        }

        // channels: Int16Array per channel (1 or 2), same length. Resolves to a Blob of audio/flac.
        function encodeFlac(channels, rate, onProgress) {
            var nch = channels.length, total = channels[0].length, BLOCK = 4096;
            var w = new FlacBits(Math.max(65536, total * nch + 4096));
            [0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34].forEach(function(b) { w.write(b, 8); });
            w.write(BLOCK, 16); w.write(BLOCK, 16); w.write(0, 24); w.write(0, 24);
            w.write(rate >>> 4, 16); w.write(rate & 15, 4); w.write(nch - 1, 3); w.write(15, 5);
            w.write(Math.floor(total / 4294967296), 4); w.write(total >>> 16, 16); w.write(total & 0xffff, 16);
            for (var m = 0; m < 16; m++) w.write(0, 8); // MD5 unknown (allowed)
            var RATES = { 88200: 1, 176400: 2, 192000: 3, 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10, 96000: 11 };
            var srCode = RATES[rate] || 0;
            var L = new Int32Array(BLOCK), R = new Int32Array(BLOCK), S = new Int32Array(BLOCK);
            var frame = 0, offset = 0;
            return new Promise(function(resolve) {
                function step() {
                    var until = Date.now() + 30;
                    while (offset < total && Date.now() < until) {
                        var n = Math.min(BLOCK, total - offset);
                        for (var i = 0; i < n; i++) {
                            L[i] = channels[0][offset + i];
                            if (nch === 2) { R[i] = channels[1][offset + i]; S[i] = L[i] - R[i]; }
                        }
                        var start = w.pos, chan, subs;
                        if (nch === 1) { chan = 0; subs = [[L, 16, flacPlan(L, n, 16)]]; }
                        else {
                            var pl = flacPlan(L, n, 16), pr = flacPlan(R, n, 16), ps = flacPlan(S, n, 17);
                            var ind = pl.bits + pr.bits, ls = pl.bits + ps.bits, rs = ps.bits + pr.bits;
                            if (ind <= ls && ind <= rs) { chan = 1; subs = [[L, 16, pl], [R, 16, pr]]; }
                            else if (ls <= rs) { chan = 8; subs = [[L, 16, pl], [S, 17, ps]]; }
                            else { chan = 9; subs = [[S, 17, ps], [R, 16, pr]]; }
                        }
                        w.write(0xfff8, 16);
                        w.write((7 << 4) | srCode, 8);
                        w.write((chan << 4) | (4 << 1), 8);
                        if (frame < 0x80) w.write(frame, 8);
                        else {
                            var extra = frame < 0x800 ? 1 : frame < 0x10000 ? 2 : frame < 0x200000 ? 3 : 4;
                            w.write((0xff00 >> (extra + 1)) & 0xff | (frame >>> (6 * extra)), 8);
                            for (var e = extra - 1; e >= 0; e--) w.write(0x80 | ((frame >>> (6 * e)) & 0x3f), 8);
                        }
                        w.write(n - 1, 16);
                        var crc = 0;
                        for (i = start; i < w.pos; i++) crc = flacCrc.c8[crc ^ w.buf[i]];
                        w.write(crc, 8);
                        subs.forEach(function(sb) { flacWriteSub(w, sb[0], n, sb[1], sb[2]); });
                        w.align();
                        crc = 0;
                        for (i = start; i < w.pos; i++) crc = ((crc << 8) & 0xffff) ^ flacCrc.c16[(crc >> 8) ^ w.buf[i]];
                        w.write(crc, 16);
                        offset += n;
                        frame++;
                    }
                    if (onProgress && onProgress(total ? offset / total : 1) === false) { resolve(null); return; }
                    if (offset < total) setTimeout(step, 0);
                    else resolve(new Blob([w.buf.subarray(0, w.pos)], { type: 'audio/flac' }));
                }
                step();
            });
        }

        function showVoiceRecorder() {
            if (document.getElementById('voiceRecorder')) return;
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                showError('Voice recording is not supported in this browser.');
                return;
            }
            closeActiveCreateOverlay();

            if (els.uploadAreaInner) els.uploadAreaInner.classList.add('hidden');
            els.dropZone.classList.add('recorder-open');

            // Same layout as the naTiVeFS app: status, timer, waveform (live while recording, the whole take in review),
            // buttons, Cancel. The take plays back through our own controls (play / pause, click the waveform to seek).
            var panel = document.createElement('div');
            panel.id = 'voiceRecorder';
            panel.className = 'voice-panel';
            panel.innerHTML =
                '<div class="voice-status"><span class="voice-dot"></span><span class="voice-status-text">Requesting microphone…</span></div>' +
                '<div class="voice-time">0:00</div>' +
                '<div class="voice-wave" aria-hidden="true"></div>' +
                '<div class="voice-mic-row" hidden><span>Microphone</span><select class="voice-mic" aria-label="Microphone"></select></div>' +
                '<div class="voice-gain" hidden></div>' +
                '<div class="voice-format"></div>' +
                '<div class="voice-row voice-row-main"></div>' +
                '<div class="voice-row voice-row-review"></div>' +
                '<button class="voice-cancel" type="button">Cancel</button>';
            var statusEl = panel.querySelector('.voice-status');
            var statusText = panel.querySelector('.voice-status-text');
            var timerEl = panel.querySelector('.voice-time');
            var waveEl = panel.querySelector('.voice-wave');
            var formatEl = panel.querySelector('.voice-format');
            var gainEl = panel.querySelector('.voice-gain');
            var micRow = panel.querySelector('.voice-mic-row');
            var micSel = panel.querySelector('.voice-mic');
            var rowMain = panel.querySelector('.voice-row-main');
            var rowReview = panel.querySelector('.voice-row-review');
            var cancelBtn = panel.querySelector('.voice-cancel');

            // format picker (remembered); greyed out = this browser cannot record it
            var formatMimes = VOICE_FORMATS.map(voiceFormatMime);
            var formatIdx = VOICE_FORMATS.findIndex(function(f) { return f.id === localStorage.getItem('tvfs_voice_format'); });
            function fixFormatIdx() {
                if (formatIdx < 0 || !formatMimes[formatIdx]) formatIdx = formatMimes.findIndex(function(m) { return !!m; });
            }
            fixFormatIdx();
            function renderFormatPicker() {
                formatEl.innerHTML = '';
                if (formatIdx < 0) return;
                var sw = document.createElement('div');
                sw.className = 'tri-switch';
                var note = document.createElement('div');
                note.className = 'voice-format-note';
                note.textContent = VOICE_FORMATS[formatIdx].note;
                VOICE_FORMATS.forEach(function(f, i) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'tri-btn' + (i === formatIdx ? ' active' : '');
                    b.textContent = f.label;
                    if (!formatMimes[i]) {
                        b.disabled = true;
                        b.title = f.label + ' cannot be recorded in this browser';
                    }
                    b.addEventListener('click', function(e) {
                        e.stopPropagation();
                        formatIdx = i;
                        localStorage.setItem('tvfs_voice_format', f.id);
                        renderFormatPicker();
                    });
                    sw.appendChild(b);
                });
                formatEl.appendChild(sw);
                formatEl.appendChild(note);
                if (formatMimes.some(function(m) { return !m; })) {
                    var hint = document.createElement('div');
                    hint.className = 'voice-format-note dim';
                    hint.textContent = 'Greyed out: this browser cannot record that format';
                    formatEl.appendChild(hint);
                }
                var clean = document.createElement('label');
                clean.className = 'voice-cleanup';
                clean.title = "The browser's noise suppression, echo cancellation and automatic gain. "
                    + 'Helps speech in noisy rooms or on speaker; off = the raw microphone (better for music and quiet rooms).';
                var box = document.createElement('input');
                box.type = 'checkbox';
                box.checked = cleanup;
                clean.appendChild(box);
                clean.appendChild(document.createTextNode('Browser noise & echo filter'));
                clean.addEventListener('click', function(e) { e.stopPropagation(); });
                box.addEventListener('change', function() {
                    cleanup = box.checked;
                    localStorage.setItem('tvfs_voice_cleanup', cleanup ? '1' : '0');
                    stopTracks();
                    openMic();
                });
                formatEl.appendChild(clean);
            }
            function renderFormatInfo(fmt, mime, size) {
                formatEl.innerHTML = '';
                var note = document.createElement('div');
                note.className = 'voice-format-note';
                var kind = fmt.pcm ? 'FLAC · lossless'
                    : fmt.label.split(' ')[0] + ' ' + fmt.bits / 1000 + ' kbit/s · ' + extFromRecorderMime(mime).slice(1).toUpperCase();
                note.textContent = kind + ' · ' + fmtBytes(size) + (cleanup ? ' · noise & echo filter' : '');
                formatEl.appendChild(note);
            }

            var BARS = 40;
            var bars = [];
            for (var i = 0; i < BARS; i++) {
                var b = document.createElement('span');
                b.className = 'voice-bar';
                waveEl.appendChild(b);
                bars.push(b);
            }
            var levels = new Array(BARS).fill(0.08);

            function makeBtn(label, primary) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'voice-btn' + (primary ? ' primary' : '');
                b.textContent = label;
                return b;
            }
            var startBtn = makeBtn('● Start recording', true);
            var stopBtn = makeBtn('■ Stop', true);
            var listenBtn = makeBtn('▶ Listen', false);
            var useBtn = makeBtn('✓ Use recording', true);
            var discardBtn = makeBtn('Discard & retry', false);

            els.dropZone.style.position = 'relative';
            els.dropZone.appendChild(panel);
            requestAnimationFrame(function() {
                requestAnimationFrame(function() { panel.classList.add('on'); });
            });

            var stream = null, recorder = null, chunks = [], timerInterval = null, startedAt = 0;
            var ctx = null, analyser = null, levelTimer = null, sampleBuf = null;
            var audioEl = null, audioUrl = null, take = null, duration = 0, raf = 0;
            var micSrc = null, pcm = null, pcmModule = null, autoStop = null, closed = false;
            // input level chain: mic -> level (0-200 %) -> auto level -> soft clipper -> recorder / FLAC tap / meter
            var gainNode = null, agcNode = null, outNode = null, recDest = null, preAn = null, preBuf = null, agcTimer = null, meterTimer = null;
            var gainPct = parseInt(localStorage.getItem('tvfs_voice_gain'), 10);
            if (!(gainPct >= 0 && gainPct <= 200)) gainPct = 100;
            var autoLevel = localStorage.getItem('tvfs_voice_auto') === '1';
            var agcDb = 0, meterEl = null, gainValEl = null;

            function fmtTimer(sec) {
                var m = Math.floor(sec / 60), s = Math.floor(sec % 60);
                return m + ':' + String(s).padStart(2, '0');
            }
            // a peak (0..1) as a bar height: decibels over a 50 dB range, so quiet speech still shows
            function barHeight(peak) {
                var db = 20 * Math.log10(Math.max(peak, 1e-6));
                return Math.min(1, Math.max(0.08, (db + 50) / 50));
            }
            function drawBars(mode, progress) {
                for (var i = 0; i < BARS; i++) {
                    bars[i].style.height = Math.max(4, Math.round(levels[i] * 56)) + 'px';
                    var played = mode === 'review' && (i + 0.5) / BARS <= progress;
                    bars[i].className = 'voice-bar' + (mode === 'rec' ? ' rec' : played ? ' played' : '');
                    bars[i].style.opacity = mode === 'rec' ? (0.55 + 0.45 * levels[i]).toFixed(2) : '';
                }
            }
            function setStatus(text, opts) {
                statusText.textContent = text;
                statusEl.classList.toggle('recording', !!(opts && opts.recording));
                statusEl.classList.toggle('error', !!(opts && opts.error));
            }
            function setRows(main, review) {
                rowMain.innerHTML = '';
                rowReview.innerHTML = '';
                main.forEach(function(b) { rowMain.appendChild(b); });
                review.forEach(function(b) { rowReview.appendChild(b); });
                rowReview.style.display = review.length ? '' : 'none';
            }

            // Soft clipper: linear up to 0.8, then rounds off towards 0.95, so nothing ever hard-clips
            function clipCurve() {
                var n = 2049, c = new Float32Array(n);
                for (var i = 0; i < n; i++) {
                    var x = i / (n - 1) * 2 - 1, a = Math.abs(x);
                    c[i] = (a <= 0.8 ? a : 0.8 + 0.15 * Math.tanh((a - 0.8) / 0.15)) * (x < 0 ? -1 : 1);
                }
                return c;
            }
            function buildChain() {
                gainNode = ctx.createGain();
                gainNode.gain.value = gainPct / 100;
                agcNode = ctx.createGain();
                var clip = ctx.createWaveShaper();
                clip.curve = clipCurve();
                clip.oversample = '2x';
                preAn = ctx.createAnalyser();
                preAn.fftSize = 2048;
                preBuf = new Float32Array(preAn.fftSize);
                analyser = ctx.createAnalyser();
                analyser.fftSize = 2048;
                sampleBuf = new Float32Array(analyser.fftSize);
                micSrc.connect(gainNode);
                gainNode.connect(preAn);
                gainNode.connect(agcNode);
                agcNode.connect(clip);
                clip.connect(analyser);
                outNode = clip;
                if (ctx.createMediaStreamDestination) {
                    recDest = ctx.createMediaStreamDestination();
                    recDest.channelCount = Math.min(2, micSrc.channelCount || 1);
                    recDest.channelCountMode = 'explicit';
                    clip.connect(recDest);
                }
                agcDb = 0;
                agcTimer = setInterval(agcStep, 50);
                meterTimer = setInterval(meterStep, 50);
            }
            // Automatic level: a slow gain that moves the voice towards -18 dBFS RMS (attack 0.15 s, release 1.5 s),
            // at most +18 dB, never more than the peaks allow (-1 dBFS). Pauses hold the gain.
            function agcStep() {
                if (!preAn) return;
                if (autoLevel) {
                    preAn.getFloatTimeDomainData(preBuf);
                    var sum = 0, peak = 0;
                    for (var i = 0; i < preBuf.length; i++) { var v = preBuf[i], a = Math.abs(v); sum += v * v; if (a > peak) peak = a; }
                    var rmsDb = 20 * Math.log10(Math.max(Math.sqrt(sum / preBuf.length), 1e-6));
                    var peakDb = 20 * Math.log10(Math.max(peak, 1e-6));
                    if (rmsDb < -50) return;
                    var want = Math.min(Math.max(-18 - rmsDb, -12), 18, -1 - peakDb);
                    var tau = want < agcDb ? 0.15 : 1.5;
                    agcDb += (want - agcDb) * (1 - Math.exp(-0.05 / tau));
                } else {
                    agcDb = 0;
                }
                agcNode.gain.setTargetAtTime(Math.pow(10, agcDb / 20), ctx.currentTime, 0.04);
            }
            function meterStep() {
                if (!analyser || !meterEl) return;
                analyser.getFloatTimeDomainData(sampleBuf);
                var peak = 0;
                for (var i = 0; i < sampleBuf.length; i++) { var a = Math.abs(sampleBuf[i]); if (a > peak) peak = a; }
                var db = 20 * Math.log10(Math.max(peak, 1e-6));
                meterEl.style.width = Math.max(0, Math.min(100, (db + 60) / 60 * 100)) + '%';
                meterEl.classList.toggle('hot', db > -3);
            }
            function setGain(pct) {
                gainPct = pct;
                localStorage.setItem('tvfs_voice_gain', String(pct));
                if (gainNode) gainNode.gain.setTargetAtTime(pct / 100, ctx.currentTime, 0.02);
                if (gainValEl) gainValEl.textContent = pct + ' %';
            }
            function renderGain() {
                gainEl.innerHTML = '';
                if (!micSrc) { gainEl.hidden = true; return; }
                gainEl.hidden = false;
                var row = document.createElement('div');
                row.className = 'voice-gain-row';
                var lbl = document.createElement('span');
                lbl.textContent = 'Input level';
                var range = document.createElement('input');
                range.type = 'range'; range.min = '0'; range.max = '200'; range.step = '5'; range.value = String(gainPct);
                range.setAttribute('aria-label', 'Input level');
                gainValEl = document.createElement('span');
                gainValEl.className = 'voice-gain-val';
                gainValEl.textContent = gainPct + ' %';
                range.addEventListener('input', function() { setGain(parseInt(range.value, 10)); });
                row.appendChild(lbl); row.appendChild(range); row.appendChild(gainValEl);
                var meter = document.createElement('div');
                meter.className = 'voice-meter';
                meter.setAttribute('aria-hidden', 'true');
                meterEl = document.createElement('i');
                meter.appendChild(meterEl);
                var row2 = document.createElement('div');
                row2.className = 'voice-gain-row';
                var lbl2 = document.createElement('span');
                lbl2.textContent = 'Auto level';
                lbl2.title = 'Keeps the voice at a steady level while you record (gentle automatic gain, up to +18 dB, with a limiter).';
                var sw = document.createElement('div');
                sw.className = 'tri-switch';
                [['0', 'Off'], ['1', 'On']].forEach(function(o) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'tri-btn' + ((autoLevel ? '1' : '0') === o[0] ? ' active' : '');
                    b.textContent = o[1];
                    b.addEventListener('click', function(e) {
                        e.stopPropagation();
                        autoLevel = o[0] === '1';
                        localStorage.setItem('tvfs_voice_auto', o[0]);
                        Array.prototype.forEach.call(sw.children, function(c, i) { c.classList.toggle('active', String(i) === o[0]); });
                    });
                    sw.appendChild(b);
                });
                row2.appendChild(lbl2); row2.appendChild(sw);
                gainEl.appendChild(row); gainEl.appendChild(meter); gainEl.appendChild(row2);
            }

            function stopLevels() {
                if (levelTimer) { clearInterval(levelTimer); levelTimer = null; }
            }
            function stopTracks() {
                stopLevels();
                if (agcTimer) { clearInterval(agcTimer); agcTimer = null; }
                if (meterTimer) { clearInterval(meterTimer); meterTimer = null; }
                gainNode = agcNode = outNode = recDest = preAn = null;
                if (stream) stream.getTracks().forEach(function(t) { t.stop(); });
                stream = null;
                if (ctx) { ctx.close().catch(function() {}); ctx = null; }
            }
            function stopPlayback() {
                if (raf) { cancelAnimationFrame(raf); raf = 0; }
                if (audioEl) { audioEl.pause(); }
            }
            function dropTake() {
                stopPlayback();
                if (audioEl) { audioEl.removeAttribute('src'); audioEl = null; }
                if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; }
                take = null;
                duration = 0;
            }

            function closePanel() {
                closed = true;
                if (navigator.mediaDevices.removeEventListener) navigator.mediaDevices.removeEventListener('devicechange', onDeviceChange);
                if (timerInterval) clearInterval(timerInterval);
                if (autoStop) { clearTimeout(autoStop); autoStop = null; }
                if (pcm) { pcm.node.disconnect(); pcm = null; }
                stopTracks();
                dropTake();
                panel.classList.remove('on');
                if (els.uploadAreaInner) els.uploadAreaInner.classList.remove('hidden');
                els.dropZone.classList.remove('recorder-open', 'recorder-review');
                if (activeCreateOverlayClose === closePanel) activeCreateOverlayClose = null;
                setTimeout(function() { panel.remove(); }, 220);
            }
            activeCreateOverlayClose = closePanel;
            cancelBtn.addEventListener('click', function(e) { e.stopPropagation(); closePanel(); });
            panel.addEventListener('click', function(e) { e.stopPropagation(); });

            function showStartState() {
                els.dropZone.classList.remove('recorder-review');
                levels.fill(0.08);
                drawBars('idle', 0);
                waveEl.classList.remove('seekable');
                setRows([startBtn], []);
                showMicRow();
                renderGain();
                renderFormatPicker();
                setStatus('Ready when you are');
                timerEl.textContent = '0:00';
            }

            function showRecordingState() {
                micRow.hidden = true;
                setRows([stopBtn], []);
                formatEl.innerHTML = '';
                setStatus('Recording…', { recording: true });
            }

            // review: the whole take as bars, our own play / pause + seek on the waveform
            function showReviewState(blob, mime, fmt) {
                if (closed) return;
                take = { blob: blob, mime: mime };
                renderFormatInfo(fmt, mime, blob.size);
                els.dropZone.classList.add('recorder-review');
                setRows([listenBtn], [useBtn, discardBtn]);
                setStatus('Recording ready — listen back or use it');
                listenBtn.textContent = '▶ Listen';
                waveEl.classList.add('seekable');
                audioUrl = URL.createObjectURL(blob);
                audioEl = new Audio(audioUrl);
                audioEl.preload = 'auto';
                audioEl.addEventListener('ended', function() {
                    stopPlayback();
                    audioEl.currentTime = 0;
                    listenBtn.textContent = '▶ Listen';
                    showPosition(0);
                });
                // WebM from MediaRecorder often reports no duration: decode it for the length and the waveform
                duration = (Date.now() - startedAt) / 1000;
                showPosition(0);
                blob.arrayBuffer().then(function(buf) {
                    var dctx = new (window.AudioContext || window.webkitAudioContext)();
                    return dctx.decodeAudioData(buf).then(function(audio) {
                        dctx.close().catch(function() {});
                        if (!take || take.blob !== blob) return;
                        duration = audio.duration;
                        var data = audio.getChannelData(0), n = data.length;
                        for (var i = 0; i < BARS; i++) {
                            var a = Math.floor(i * n / BARS), z = Math.max(a + 1, Math.floor((i + 1) * n / BARS)), peak = 0;
                            for (var j = a; j < z; j++) { var v = Math.abs(data[j]); if (v > peak) peak = v; }
                            levels[i] = barHeight(peak);
                        }
                        showPosition(audioEl ? audioEl.currentTime : 0);
                    });
                }).catch(function() { /* keeps the live bars of the last seconds */ });

                useBtn.onclick = function(e) {
                    e.stopPropagation();
                    var ext = extFromRecorderMime(mime);
                    var name = 'voice-note-' + new Date().toISOString().replace(/[:.]/g, '-') + ext;
                    // without the ";codecs=..." part: the server sorts files by the plain type
                    var file = new File([blob], name, { type: (mime || 'audio/webm').split(';')[0], lastModified: Date.now() });
                    voiceNoteKeys.add(voiceKey(file));
                    closePanel();
                    addFiles([file]);
                };
                discardBtn.onclick = function(e) {
                    e.stopPropagation();
                    dropTake();
                    chunks = [];
                    showStartState();
                };
            }

            function showPosition(t) {
                var p = duration > 0 ? Math.min(1, t / duration) : 0;
                drawBars('review', p);
                timerEl.textContent = fmtTimer(t) + ' / ' + fmtTimer(Math.round(duration));
            }
            function follow() {
                if (!audioEl || audioEl.paused) { raf = 0; return; }
                showPosition(audioEl.currentTime);
                raf = requestAnimationFrame(follow);
            }
            function play() {
                if (!audioEl) return;
                audioEl.play().then(function() {
                    listenBtn.textContent = 'Pause';
                    if (!raf) raf = requestAnimationFrame(follow);
                }).catch(function(err) { setStatus('Cannot play the recording: ' + err.message, { error: true }); });
            }
            listenBtn.addEventListener('click', function(e) {
                e.stopPropagation();
                if (!audioEl) return;
                if (audioEl.paused) play();
                else { stopPlayback(); listenBtn.textContent = '▶ Listen'; showPosition(audioEl.currentTime); }
            });
            waveEl.addEventListener('click', function(e) {
                e.stopPropagation();
                if (!audioEl || !duration) return;
                var r = waveEl.getBoundingClientRect();
                var f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
                audioEl.currentTime = f * duration;
                showPosition(audioEl.currentTime);
                play();
            });

            // FLAC: the raw microphone samples (16 bit) are collected here and encoded after Stop
            function startPcm(fmt) {
                if (!ctx || !micSrc) throw new Error('audio capture is not available');
                var got = { parts: [], frames: 0, rate: ctx.sampleRate, nch: 0 };
                function push(chs) {
                    if (!chs.length) return;
                    if (!got.nch) got.nch = Math.min(2, chs.length);
                    var n = chs[0].length, out = [];
                    for (var c = 0; c < got.nch; c++) {
                        var src = chs[Math.min(c, chs.length - 1)], d = new Int16Array(n);
                        for (var i = 0; i < n; i++) {
                            var v = src[i] < -1 ? -1 : src[i] > 1 ? 1 : src[i];
                            d[i] = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
                        }
                        out.push(d);
                    }
                    got.parts.push(out);
                    got.frames += n;
                }
                var made;
                if (window.AudioWorkletNode && ctx.audioWorklet) {
                    if (!pcmModule) pcmModule = ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([PCM_WORKLET], { type: 'text/javascript' })));
                    made = pcmModule.then(function() {
                        var node = new AudioWorkletNode(ctx, 'tvfs-pcm');
                        node.port.onmessage = function(ev) {
                            if (ev.data === 'end') { if (got.done) got.done(); }
                            else ev.data.forEach(push);
                        };
                        return node;
                    });
                } else {
                    made = Promise.resolve().then(function() {
                        var node = ctx.createScriptProcessor(4096, micSrc.channelCount, 1);
                        node.onaudioprocess = function(ev) {
                            var chs = [];
                            for (var c = 0; c < ev.inputBuffer.numberOfChannels; c++) chs.push(ev.inputBuffer.getChannelData(c).slice());
                            push(chs);
                        };
                        return node;
                    });
                }
                return made.then(function(node) {
                    // a node only runs when it leads to the speakers: through a muted gain
                    var mute = ctx.createGain();
                    mute.gain.value = 0;
                    (outNode || micSrc).connect(node);
                    node.connect(mute);
                    mute.connect(ctx.destination);
                    pcm = { node: node, mute: mute, got: got, fmt: fmt };
                });
            }
            function finishPcm(p) {
                var got = p.got;
                return new Promise(function(resolve) {
                    if (!p.node.port) { resolve(); return; }
                    got.done = resolve;
                    p.node.port.postMessage('flush');
                    setTimeout(resolve, 600);
                }).then(function() {
                    try { (outNode || micSrc).disconnect(p.node); } catch (err) {}
                    p.node.disconnect();
                    p.mute.disconnect();
                    var nch = got.nch || 1, channels = [], off = 0;
                    for (var c = 0; c < nch; c++) channels.push(new Int16Array(got.frames));
                    got.parts.forEach(function(part) {
                        for (var c = 0; c < nch; c++) channels[c].set(part[c], off);
                        off += part[0].length;
                    });
                    got.parts = [];
                    if (!got.frames) throw new Error('no audio was captured');
                    return { channels: channels, rate: got.rate };
                });
            }

            var starting = false;
            startBtn.addEventListener('click', function(e) {
                e.stopPropagation();
                if (starting || formatIdx < 0) return;
                if (ctx && ctx.state === 'suspended') ctx.resume();
                var fmt = VOICE_FORMATS[formatIdx], mime = formatMimes[formatIdx];
                chunks = [];
                starting = true;
                new Promise(function(resolve) {
                    if (fmt.pcm) { resolve(startPcm(fmt)); return; }
                    var rec = new MediaRecorder(recDest ? recDest.stream : stream, { mimeType: mime, audioBitsPerSecond: fmt.bits });
                    rec.ondataavailable = function(ev) { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
                    rec.onstop = function() {
                        if (timerInterval) clearInterval(timerInterval);
                        stopLevels();
                        var type = rec.mimeType || mime;
                        showReviewState(new Blob(chunks, { type: type }), type, fmt);
                    };
                    rec.start();
                    recorder = rec;
                    resolve();
                }).then(function() {
                    starting = false;
                    if (closed) return;
                    startedAt = Date.now();
                    levels.fill(0.08);
                    drawBars('rec', 0);
                    timerInterval = setInterval(function() {
                        timerEl.textContent = fmtTimer((Date.now() - startedAt) / 1000);
                    }, 250);
                    // live waveform: the newest peak enters on the right every 50 ms
                    if (analyser) {
                        levelTimer = setInterval(function() {
                            analyser.getFloatTimeDomainData(sampleBuf);
                            var peak = 0;
                            for (var i = 0; i < sampleBuf.length; i++) { var v = Math.abs(sampleBuf[i]); if (v > peak) peak = v; }
                            levels.shift();
                            levels.push(barHeight(peak));
                            drawBars('rec', 0);
                        }, 50);
                    }
                    if (fmt.pcm) autoStop = setTimeout(stopRecording, VOICE_MAX_PCM_SECONDS * 1000);
                    showRecordingState();
                }).catch(function(err) {
                    starting = false;
                    showError('Could not start recording: ' + err.message);
                });
            });

            function stopRecording() {
                if (autoStop) { clearTimeout(autoStop); autoStop = null; }
                if (pcm) {
                    var p = pcm;
                    pcm = null;
                    if (timerInterval) clearInterval(timerInterval);
                    stopLevels();
                    setRows([], []);
                    setStatus('Encoding FLAC…');
                    finishPcm(p).then(function(raw) {
                        return encodeFlac(raw.channels, raw.rate, function(f) {
                            if (closed) return false;
                            setStatus('Encoding FLAC… ' + Math.round(f * 100) + ' %');
                        });
                    }).then(function(blob) {
                        if (blob) showReviewState(blob, 'audio/flac', p.fmt);
                    }).catch(function(err) {
                        if (closed) return;
                        showStartState();
                        setStatus('Encoding failed: ' + err.message, { error: true });
                    });
                } else if (recorder && recorder.state !== 'inactive') recorder.stop();
            }
            stopBtn.addEventListener('click', function(e) {
                e.stopPropagation();
                stopRecording();
            });

            setRows([], []);
            drawBars('idle', 0);
            // the raw microphone like the app by default; the "noise & echo filter" box turns the browser's processing back on
            var cleanup = localStorage.getItem('tvfs_voice_cleanup') === '1';
            // the chosen microphone ('' = the system default), remembered in this browser; a device that is gone
            // (unplugged, or ids reset with the site data) quietly falls back to the default
            var micId = '', micCount = 0, micBusy = false;
            try { micId = localStorage.getItem('tvfs_voice_mic') || ''; } catch (e) {}
            function micConstraints(id) {
                var c = { echoCancellation: cleanup, noiseSuppression: cleanup, autoGainControl: cleanup };
                if (id) c.deviceId = { exact: id };
                return c;
            }
            function isRecording() { return !!(pcm || (recorder && recorder.state !== 'inactive') || starting); }
            function showMicRow() { micRow.hidden = micCount < 1 || isRecording() || !!take; }
            function refreshMics() {
                if (!navigator.mediaDevices.enumerateDevices) { micCount = 0; showMicRow(); return Promise.resolve([]); }
                return navigator.mediaDevices.enumerateDevices().then(function(list) {
                    // "default" / "communications" are Chrome's aliases of real devices: "System default" covers them
                    var mics = list.filter(function(d) { return d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'; });
                    // no labels = no permission yet: nothing to choose from
                    if (mics.some(function(d) { return !d.label; })) mics = [];
                    if (closed) return mics;
                    micSel.innerHTML = '';
                    [{ deviceId: '', label: 'System default' }].concat(mics).forEach(function(d) {
                        var o = document.createElement('option');
                        o.value = d.deviceId;
                        o.textContent = d.label;
                        micSel.appendChild(o);
                    });
                    micSel.value = mics.some(function(d) { return d.deviceId === micId; }) ? micId : '';
                    micCount = mics.length;
                    showMicRow();
                    return mics;
                }).catch(function() { micCount = 0; showMicRow(); return []; });
            }
            function onDeviceChange() {
                refreshMics().then(function(mics) {
                    // the chosen microphone was unplugged: back to the system default (not in the middle of a take)
                    if (closed || micBusy || !micId || isRecording() || take || !mics.length) return;
                    if (!mics.some(function(d) { return d.deviceId === micId; })) { micId = ''; stopTracks(); openMic(); }
                });
            }
            if (navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', onDeviceChange);
            micSel.addEventListener('change', function() {
                if (isRecording() || take) return;
                micId = micSel.value;
                try { if (micId) localStorage.setItem('tvfs_voice_mic', micId); else localStorage.removeItem('tvfs_voice_mic'); } catch (e) {}
                stopTracks();
                openMic();
            });
            function openMic() {
                setRows([], []);
                formatEl.innerHTML = '';
                setStatus('Requesting microphone…');
                micSrc = null;
                analyser = null;
                pcmModule = null;
                micBusy = true;
                micSel.disabled = true;
                navigator.mediaDevices.getUserMedia({ audio: micConstraints(micId) }).catch(function(err) {
                    if (!micId || !err || (err.name !== 'OverconstrainedError' && err.name !== 'NotFoundError')) throw err;
                    micId = '';
                    return navigator.mediaDevices.getUserMedia({ audio: micConstraints('') });
                }).then(function(s) {
                    stream = s;
                    micBusy = false;
                    micSel.disabled = false;
                    if (closed) { stopTracks(); return; }
                    refreshMics();
                    try {
                        var AC = window.AudioContext || window.webkitAudioContext;
                        var rate = s.getAudioTracks()[0].getSettings().sampleRate;
                        try { ctx = rate ? new AC({ sampleRate: rate }) : new AC(); } catch (err) { ctx = new AC(); }
                        micSrc = ctx.createMediaStreamSource(s);
                        buildChain();
                    } catch (err) { analyser = null; micSrc = null; outNode = null; recDest = null; }
                    if (!micSrc) {
                        formatMimes = formatMimes.map(function(m, i) { return VOICE_FORMATS[i].pcm ? '' : m; });
                        fixFormatIdx();
                    }
                    if (formatIdx < 0) {
                        setStatus('This browser cannot record audio.', { error: true });
                        setRows([], []);
                        return;
                    }
                    showStartState();
                }).catch(function(err) {
                    micBusy = false;
                    micSel.disabled = false;
                    if (closed) return;
                    // another microphone may still work (this one busy or failing): the picker stays
                    refreshMics();
                    setStatus('Microphone access denied or unavailable.', { error: true });
                    showError('Could not access microphone: ' + err.message);
                    setRows([], []);
                });
            }
            openMic();
        }

        document.addEventListener('paste', function(e) {
            if (e.clipboardData && e.clipboardData.files.length) {
                addFiles(Array.from(e.clipboardData.files));
            }
        });

        // ============================================================
        // "Open in the naTiVeFS app" bar of the generated pages (audio players, readers): shows what is remembered in this browser
        // and lets the user undo it. The keys are the ones appOffer.js writes on those pages (same origin).
        (function() {
            var KEYS = ['tvfs_app_never', 'tvfs_app_offer_hide', 'tvfs_app_auto_off', 'tvfs_app_always', 'tvfs_app_oks', 'tvfs_app_auto_last'];
            var statusEl = document.getElementById('appBarStatus'), btn = document.getElementById('appBarResetBtn');
            if (!statusEl || !btn) return;
            function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
            function describe() {
                var parts = [];
                if (get('tvfs_app_never') === '1') parts.push('"Don\'t show again" is on: the bar never appears.');
                if (Date.now() < (parseInt(get('tvfs_app_offer_hide'), 10) || 0)) parts.push('The bar was closed for 14 days.');
                if (get('tvfs_app_auto_off') === '1') parts.push('"Stay in browser" is on: links are never opened in the app automatically.');
                if (get('tvfs_app_always') === '1') parts.push('"Always open in the app" is on.');
                return (parts.length ? parts.join(' ') + ' ' : 'Nothing is remembered: audio and text pages offer to open in the desktop app. ')
                    + 'Reset forgets all of this. The bar is never shown on phones and tablets.';
            }
            statusEl.textContent = describe();
            btn.addEventListener('click', function() {
                KEYS.forEach(function(k) { try { localStorage.removeItem(k); } catch (e) {} });
                statusEl.textContent = describe();
            });
        })();

