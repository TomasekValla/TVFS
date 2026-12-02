// A small FLAC encoder for the player's export (lossless, no library): fixed predictors (order 0-4) or a constant
// per subframe, Rice-coded residuals with partitions, one frame per 4096 samples. Runs in the page and in Node
// (backend test: encode, decode with ffmpeg, compare every sample).
var TVFSFlac = (function () {
    'use strict';
    var BLOCK = 4096;

    // ── bit writer
    function Writer(cap) { this.buf = new Uint8Array(cap || 1 << 16); this.pos = 0; this.acc = 0; this.n = 0; }
    Writer.prototype.grow = function (need) {
        if (this.pos + need <= this.buf.length) return;
        var b = new Uint8Array(Math.max(this.buf.length * 2, this.pos + need + 1024));
        b.set(this.buf.subarray(0, this.pos)); this.buf = b;
    };
    // value: 0 <= value < 2^bits, bits <= 32 (split above 24 to stay exact)
    Writer.prototype.bits = function (value, bits) {
        if (bits > 24) { var hi = Math.floor(value / 0x1000000); this.bits(hi, bits - 24); value = value - hi * 0x1000000; bits = 24; }
        this.grow(8);
        for (var i = bits - 1; i >= 0; i--) {
            this.acc = (this.acc << 1) | ((value >>> i) & 1);
            if (++this.n === 8) { this.buf[this.pos++] = this.acc; this.acc = 0; this.n = 0; }
        }
    };
    Writer.prototype.signed = function (value, bits) { this.bits(value < 0 ? value + Math.pow(2, bits) : value, bits); };
    Writer.prototype.zeros = function (count) { while (count > 24) { this.bits(0, 24); count -= 24; } if (count > 0) this.bits(0, count); };
    Writer.prototype.align = function () { if (this.n) this.bits(0, 8 - this.n); };

    // ── checksums
    var CRC8 = new Uint8Array(256), CRC16 = new Uint16Array(256);
    (function () {
        for (var i = 0; i < 256; i++) {
            var c = i;
            for (var j = 0; j < 8; j++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
            CRC8[i] = c;
            var d = i << 8;
            for (j = 0; j < 8; j++) d = d & 0x8000 ? ((d << 1) ^ 0x8005) & 0xffff : (d << 1) & 0xffff;
            CRC16[i] = d;
        }
    })();
    function crc8(b, from, to) { var c = 0; for (var i = from; i < to; i++) c = CRC8[c ^ b[i]]; return c; }
    function crc16(b, from, to) { var c = 0; for (var i = from; i < to; i++) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ b[i]]; return c; }

    // ── residuals of the fixed predictors
    function residual(x, order, out) {
        var n = x.length, i;
        for (i = order; i < n; i++) {
            switch (order) {
                case 0: out[i] = x[i]; break;
                case 1: out[i] = x[i] - x[i - 1]; break;
                case 2: out[i] = x[i] - 2 * x[i - 1] + x[i - 2]; break;
                case 3: out[i] = x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3]; break;
                default: out[i] = x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4];
            }
        }
    }
    function zigzag(r) { return r >= 0 ? 2 * r : -2 * r - 1; }

    // the best Rice parameter of one partition and its size in bits
    function riceCost(res, from, to, maxParam) {
        var sum = 0, n = to - from, i;
        for (i = from; i < to; i++) sum += zigzag(res[i]);
        if (!n) return { param: 0, bits: 0 };
        var p = 0, mean = sum / n;
        while (p < maxParam && Math.pow(2, p + 1) <= mean) p++;
        var best = null;
        for (var q = Math.max(0, p - 1); q <= Math.min(maxParam, p + 1); q++) {
            var bits = n * (q + 1), d = Math.pow(2, q);
            for (i = from; i < to; i++) bits += Math.floor(zigzag(res[i]) / d);
            if (!best || bits < best.bits) best = { param: q, bits: bits };
        }
        return best;
    }

    // partition order (0..6) with the fewest bits; partitions of a frame must divide its size
    function planResidual(res, order, n, maxParam, paramBits) {
        var best = null;
        for (var po = 0; po <= 6; po++) {
            var parts = 1 << po;
            if (n % parts || (n >> po) <= order) break;
            var size = n >> po, total = 0, params = [];
            for (var p = 0; p < parts; p++) {
                var from = p === 0 ? order : p * size, c = riceCost(res, from, (p + 1) * size, maxParam);
                total += c.bits + paramBits; params.push(c.param);
            }
            if (!best || total < best.bits) best = { order: po, params: params, bits: total };
        }
        return best;
    }

    function writeSubframe(w, x, bps, scratch) {
        var n = x.length, i, constant = true;
        for (i = 1; i < n; i++) if (x[i] !== x[0]) { constant = false; break; }
        if (constant) { w.bits(0, 8); w.signed(x[0], bps); return; } // 0 000000 0 = CONSTANT
        var maxParam = 30, paramBits = 5, best = null;
        for (var order = 0; order <= Math.min(4, n - 1); order++) {
            residual(x, order, scratch[order]);
            var plan = planResidual(scratch[order], order, n, maxParam, paramBits);
            if (!plan) continue;
            var bits = order * bps + plan.bits;
            if (!best || bits < best.bits) best = { order: order, plan: plan, bits: bits };
        }
        if (!best || best.bits >= n * bps) { // VERBATIM is smaller
            w.bits(0x02, 8); // 0 000001 0
            for (i = 0; i < n; i++) w.signed(x[i], bps);
            return;
        }
        w.bits(0, 1); w.bits(0x08 | best.order, 6); w.bits(0, 1); // FIXED, no wasted bits
        for (i = 0; i < best.order; i++) w.signed(x[i], bps);
        var res = scratch[best.order], plan = best.plan, parts = 1 << plan.order, size = n >> plan.order;
        w.bits(1, 2); // RICE2: 5-bit parameters
        w.bits(plan.order, 4);
        for (var p = 0; p < parts; p++) {
            var param = plan.params[p], d = Math.pow(2, param);
            w.bits(param, paramBits);
            for (i = p === 0 ? best.order : p * size; i < (p + 1) * size; i++) {
                var u = zigzag(res[i]), q = Math.floor(u / d);
                w.zeros(q); w.bits(1, 1);
                if (param) w.bits(u - q * d, param);
            }
        }
    }

    function utf8Number(w, v) { // frame number, "UTF-8" coded
        if (v < 0x80) { w.bits(v, 8); return; }
        var bytes = [];
        var lead = 0xc0, max = 0x7ff, k = 1;
        while (v > max) { k++; max = Math.pow(2, 5 * k + 6) - 1; lead = (lead >> 1) | 0x80; }
        for (var i = 0; i < k; i++) { bytes.unshift(0x80 | (v & 0x3f)); v = Math.floor(v / 64); }
        w.bits(lead | v, 8);
        bytes.forEach(function (b) { w.bits(b, 8); });
    }

    // channels: Float32Array per channel (-1..1), bps: 16 or 24. onProgress(fraction) optional.
    // Returns a Promise of Uint8Array (yields to the page between frames so a progress bar can move).
    function encode(channels, sampleRate, bps, onProgress) {
        var ch = channels.length, total = channels[0].length;
        var w = new Writer(Math.max(1 << 16, total * ch * bps / 16 | 0));
        // fLaC + STREAMINFO (last metadata block)
        [0x66, 0x4c, 0x61, 0x43].forEach(function (b) { w.bits(b, 8); });
        w.bits(1, 1); w.bits(0, 7); w.bits(34, 24);
        w.bits(Math.min(BLOCK, total || 1), 16); w.bits(BLOCK, 16);
        w.bits(0, 24); w.bits(0, 24); // frame sizes unknown
        w.bits(sampleRate, 20); w.bits(ch - 1, 3); w.bits(bps - 1, 5);
        w.bits(Math.floor(total / 0x100000000), 4); w.bits(total % 0x100000000, 32);
        for (var m = 0; m < 16; m++) w.bits(0, 8); // MD5 unknown (allowed)

        var scale = Math.pow(2, bps - 1), maxv = scale - 1;
        var ints = new Float64Array(BLOCK), scratch = [0, 1, 2, 3, 4].map(function () { return new Float64Array(BLOCK); });
        var frame = 0, start = 0;
        return new Promise(function (resolve) {
            function some() {
                var until = Date.now() + 25;
                while (start < total && Date.now() < until) {
                    var n = Math.min(BLOCK, total - start), x = ints.subarray(0, n);
                    var head = w.pos;
                    w.bits(0xfff8, 16);                 // sync, fixed block size
                    w.bits(0x7, 4); w.bits(0x0, 4);     // block size: 16 bits at the end; sample rate from STREAMINFO
                    w.bits(ch - 1, 4); w.bits(0, 3); w.bits(0, 1); // independent channels; sample size from STREAMINFO
                    utf8Number(w, frame);
                    w.bits(n - 1, 16);
                    w.bits(crc8(w.buf, head, w.pos), 8);
                    for (var c = 0; c < ch; c++) {
                        var s = channels[c];
                        for (var i = 0; i < n; i++) {
                            var v = Math.round(s[start + i] * scale);
                            x[i] = v > maxv ? maxv : v < -scale ? -scale : v;
                        }
                        for (var o = 0; o < 5; o++) scratch[o] = scratch[o].length >= n ? scratch[o] : new Float64Array(BLOCK);
                        writeSubframe(w, x, bps, scratch.map(function (a) { return a.subarray(0, n); }));
                    }
                    w.align();
                    w.bits(crc16(w.buf, head, w.pos), 16);
                    start += n; frame++;
                }
                if (onProgress) onProgress(total ? start / total : 1);
                if (start < total) setTimeout(some, 0); else resolve(w.buf.slice(0, w.pos));
            }
            some();
        });
    }

    return { encode: encode };
})();
if (typeof module !== 'undefined') module.exports = TVFSFlac;
