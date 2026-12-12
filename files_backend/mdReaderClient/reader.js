// TVFS Markdown reader: marked + DOMPurify, plus the Obsidian extras: properties (front matter), callouts (also
// foldable), foldable headings, ==highlights==, [[wiki links]] and ![[embeds]], %%comments%%, #tags, task lists,
// Mermaid diagrams.
// Inlined into every generated reader page by upload.js; already generated pages are never rewritten.
// Uploaded Markdown is untrusted: everything added here is built with DOM calls / textContent or goes through
// DOMPurify, never as raw HTML from the file.
function renderMd(el, t) {
    renderMd.diagrams = renderMd.diagrams || 0;
    var tries = 0;
    function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
    function okUrl(u) { var v = String(u || '').replace(/[\u0000- ]/g, ''); return !/^[a-z][a-z0-9+.\-]*:/i.test(v) || /^(https?|mailto):/i.test(v); }
    function make(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

    // ---- source passes
    // Front matter: a YAML block at the very top becomes a small Properties table (simple "key: value" and lists)
    function splitFrontMatter(src) {
        var m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
        if (!m) return { props: null, body: src };
        var props = [], cur = null;
        m[1].split(/\r?\n/).forEach(function (line) {
            var kv = /^([^\s:#][^:]*):[ \t]*(.*)$/.exec(line);
            var item = /^[ \t]+-[ \t]+(.*)$/.exec(line);
            if (kv) { cur = { key: kv[1].trim(), values: kv[2] ? [kv[2].trim()] : [] }; props.push(cur); }
            else if (item && cur) cur.values.push(item[1].trim());
        });
        props.forEach(function (p) {
            // inline lists [a, b] and quoted strings, like Obsidian shows them
            if (p.values.length === 1 && /^\[.*\]$/.test(p.values[0])) p.values = p.values[0].slice(1, -1).split(',').map(function (s) { return s.trim(); }).filter(Boolean);
            p.values = p.values.map(function (v) { return v.replace(/^(["'])(.*)\1$/, '$2'); });
        });
        return { props: props.length ? props : null, body: src.slice(m[0].length) };
    }
    // %%comments%% are hidden in Obsidian's reading view; fenced code blocks keep them
    function stripComments(src) {
        var out = [], buf = [], fence = null;
        function flush() { if (buf.length) { out.push(buf.join('\n').replace(/%%[\s\S]*?%%/g, '')); buf = []; } }
        src.split('\n').forEach(function (line) {
            var f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
            if (fence) { out.push(line); if (f && f[1].charAt(0) === fence.charAt(0) && f[1].length >= fence.length && /^\s*(`{3,}|~{3,})\s*$/.test(line)) fence = null; }
            else if (f) { flush(); fence = f[1]; out.push(line); }
            else buf.push(line);
        });
        flush();
        return out.join('\n');
    }

    // ---- marked extensions (inline)
    var extensions = [
        {
            name: 'mark', level: 'inline',
            start: function (src) { var i = src.indexOf('=='); return i < 0 ? undefined : i; },
            tokenizer: function (src) {
                var m = /^==(?=\S)([\s\S]*?\S)==(?!=)/.exec(src);
                if (m) return { type: 'mark', raw: m[0], tokens: this.lexer.inlineTokens(m[1]) };
            },
            renderer: function (tok) { return '<mark>' + this.parser.parseInline(tok.tokens) + '</mark>'; }
        },
        {
            name: 'wikilink', level: 'inline',
            start: function (src) { var i = src.indexOf('[['); return i < 0 ? undefined : (i > 0 && src.charAt(i - 1) === '!' ? i - 1 : i); },
            tokenizer: function (src) {
                var m = /^(!?)\[\[([^\[\]\n|]+)(?:\|([^\[\]\n]*))?\]\]/.exec(src);
                if (m) return { type: 'wikilink', raw: m[0], embed: m[1] === '!', target: m[2].trim(), alias: (m[3] || '').trim() };
            },
            renderer: function (tok) {
                var shown = tok.alias || tok.target.replace(/#\^?/g, ' > ').replace(/^ > /, '');
                // other notes are not part of this upload: shown as names; links to a heading here are fixed up later
                return tok.embed
                    ? '<span class="wiki-embed" title="Embedded file (not part of this upload)">' + esc(tok.target) + '</span>'
                    : '<span class="wiki-link" data-target="' + esc(tok.target) + '" title="' + esc(tok.target) + '">' + esc(shown) + '</span>';
            }
        }
    ];

    // ---- DOM passes (after sanitizing)
    var CALLOUT_ALIASES = { summary: 'abstract', tldr: 'abstract', hint: 'tip', important: 'tip', check: 'success', done: 'success',
        help: 'question', faq: 'question', caution: 'warning', attention: 'warning', fail: 'failure', missing: 'failure',
        error: 'danger', cite: 'quote' };
    var CALLOUT_KINDS = ['note', 'abstract', 'info', 'todo', 'tip', 'success', 'question', 'warning', 'failure', 'danger', 'bug', 'example', 'quote'];

    function callouts(root) {
        var quotes = root.querySelectorAll('blockquote');
        for (var i = 0; i < quotes.length; i++) {
            var bq = quotes[i], p = bq.firstElementChild;
            if (!p || p.tagName !== 'P' || !p.firstChild || p.firstChild.nodeType !== 3) continue;
            var m = /^\s*\[!([^\]\s]+)\]([+-]?)[ \t]*/.exec(p.firstChild.nodeValue);
            if (!m) continue;
            p.firstChild.nodeValue = p.firstChild.nodeValue.slice(m[0].length);
            var type = m[1].toLowerCase(), kind = CALLOUT_ALIASES[type] || type;
            if (CALLOUT_KINDS.indexOf(kind) < 0) kind = 'note';
            var titleNodes = [];
            while (p.firstChild && p.firstChild.nodeName !== 'BR') titleNodes.push(p.removeChild(p.firstChild));
            if (p.firstChild) p.removeChild(p.firstChild); // the line break after the title
            if (!p.textContent.trim() && !p.querySelector('img,input')) bq.removeChild(p);

            var fold = m[2];
            var box = make(fold ? 'details' : 'div', 'callout');
            box.setAttribute('data-callout', kind);
            if (fold === '+') box.open = true;
            var title = make(fold ? 'summary' : 'div', 'callout-title');
            title.appendChild(make('span', 'callout-icon'));
            var inner = make('span', 'callout-title-inner');
            var hasTitle = titleNodes.some(function (n) { return n.textContent.trim() || n.nodeName === 'IMG'; });
            if (hasTitle) titleNodes.forEach(function (n) { inner.appendChild(n); });
            else inner.textContent = type.charAt(0).toUpperCase() + type.slice(1);
            title.appendChild(inner);
            if (fold) title.appendChild(make('span', 'callout-fold'));
            box.appendChild(title);
            var content = make('div', 'callout-content');
            while (bq.firstChild) content.appendChild(bq.firstChild);
            if (content.childNodes.length) box.appendChild(content);
            bq.parentNode.replaceChild(box, bq);
        }
    }

    function slug(s) { return 'h-' + (s.toLowerCase().trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'section'); }

    function headings(root) {
        var used = {}, byText = {};
        var all = root.querySelectorAll('h1,h2,h3,h4,h5,h6');
        for (var i = 0; i < all.length; i++) {
            var h = all[i], base = slug(h.textContent), id = base, n = 1;
            while (used[id]) id = base + '-' + (++n);
            used[id] = true;
            h.id = id;
            var key = h.textContent.trim().toLowerCase();
            if (!byText[key]) byText[key] = id;
        }
        // [[#Heading]] and [[This note#Heading]]-style links to a heading of this document
        var links = root.querySelectorAll('.wiki-link');
        for (var j = 0; j < links.length; j++) {
            var target = links[j].getAttribute('data-target') || '';
            var hash = target.indexOf('#');
            if (hash < 0) continue;
            var want = byText[target.slice(hash + 1).replace(/^\^/, '').trim().toLowerCase()];
            if (!want || (hash > 0 && target.slice(0, hash).trim())) continue;
            var a = make('a', 'wiki-link');
            a.href = '#' + want;
            a.textContent = links[j].textContent;
            links[j].parentNode.replaceChild(a, links[j]);
        }
        // Fold buttons on top-level headings that have something under them
        var kids = root.children;
        for (var k = 0; k < kids.length; k++) {
            if (!/^H[1-6]$/.test(kids[k].tagName) || !kids[k].nextElementSibling) continue;
            var btn = make('button', 'fold-btn');
            btn.type = 'button';
            btn.setAttribute('aria-label', 'Fold section');
            btn.setAttribute('aria-expanded', 'true');
            kids[k].insertBefore(btn, kids[k].firstChild);
        }
        root.addEventListener('click', function (e) {
            var b = e.target.closest && e.target.closest('.fold-btn');
            if (!b || !root.contains(b)) return;
            var h = b.parentNode, folded = !h.classList.contains('is-folded');
            h.classList.toggle('is-folded', folded);
            b.setAttribute('aria-expanded', folded ? 'false' : 'true');
            b.setAttribute('aria-label', folded ? 'Unfold section' : 'Fold section');
            applyFolds(root);
        });
    }
    // A folded heading hides everything up to the next heading of the same or a higher level
    function applyFolds(root) {
        var foldLevel = Infinity, kids = root.children;
        for (var i = 0; i < kids.length; i++) {
            var el = kids[i], hm = /^H([1-6])$/.exec(el.tagName);
            if (hm && Number(hm[1]) <= foldLevel) foldLevel = Infinity;
            el.hidden = foldLevel !== Infinity;
            if (hm && !el.hidden && el.classList.contains('is-folded')) foldLevel = Number(hm[1]);
        }
    }

    // #tags in text (not in code, links or headings' fold buttons); a tag needs at least one non-digit, like in Obsidian
    function tags(root) {
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), nodes = [], n;
        while ((n = walker.nextNode())) {
            if (n.nodeValue.indexOf('#') >= 0 && !(n.parentNode.closest && n.parentNode.closest('code,pre,a,.wiki-link,.wiki-embed'))) nodes.push(n);
        }
        var re = /(^|[\s(])#([\p{L}\p{N}_\/-]*[\p{L}_\/-][\p{L}\p{N}_\/-]*)/gu;
        nodes.forEach(function (node) {
            var text = node.nodeValue, last = 0, m, frag = null;
            re.lastIndex = 0;
            while ((m = re.exec(text))) {
                frag = frag || document.createDocumentFragment();
                var at = m.index + m[1].length;
                frag.appendChild(document.createTextNode(text.slice(last, at)));
                frag.appendChild(make('span', 'tag', '#' + m[2]));
                last = at + 1 + m[2].length;
            }
            if (!frag) return;
            frag.appendChild(document.createTextNode(text.slice(last)));
            node.parentNode.replaceChild(frag, node);
        });
    }

    function taskLists(root) {
        var boxes = root.querySelectorAll('li > input[type="checkbox"]:first-child, li > p:first-child > input[type="checkbox"]:first-child');
        for (var i = 0; i < boxes.length; i++) {
            var li = boxes[i].closest('li');
            li.classList.add('task');
            if (boxes[i].checked) li.classList.add('done');
            if (li.parentNode) li.parentNode.classList.add('task-list');
        }
    }

    function properties(props) {
        var box = make('div', 'md-props');
        box.appendChild(make('div', 'md-props-title', 'Properties'));
        props.forEach(function (p) {
            var row = make('div', 'md-prop');
            row.appendChild(make('span', 'md-prop-key', p.key));
            var val = make('span', 'md-prop-val');
            if (!p.values.length) val.appendChild(make('span', 'md-prop-empty', 'Empty'));
            p.values.forEach(function (v) {
                var isTag = /^(tags?|aliases)$/i.test(p.key);
                val.appendChild(make('span', isTag ? 'tag' : 'md-prop-item', (isTag && /^tags?$/i.test(p.key) && v.charAt(0) !== '#' ? '#' : '') + v));
            });
            row.appendChild(val);
            box.appendChild(row);
        });
        return box;
    }

    // ---- Mermaid diagrams: ```mermaid blocks become pictures. The library (~3.5 MB, pinned, integrity-checked) loads
    // only for documents with a diagram. Mermaid's 'strict' level sanitizes every label (DOMPurify, no click
    // callbacks / javascript: links); the finished SVG is then shown inside an iframe sandboxed without scripts, so even
    // a diagram that slipped through could not run code on this origin. (Mermaid's own 'sandbox' level fails to draw in
    // 11.17.) A diagram Mermaid cannot draw stays as its code block.
    var MERMAID_SRC = 'https://cdn.jsdelivr.net/npm/mermaid@11.17.2/dist/mermaid.min.js';
    var MERMAID_SRI = 'sha384-EOXBFmc3gx5mb+vn0vPvvGqACToJD24hhacX5Yx+8NUUQrHIle/Qi5Bg9o3zKwW2';
    function diagrams(root) {
        var codes = root.querySelectorAll('pre > code.language-mermaid');
        if (!codes.length) return;
        var items = Array.prototype.map.call(codes, function (code) {
            var box = make('div', 'mermaid-box');
            box.hidden = true;
            code.parentNode.parentNode.insertBefore(box, code.parentNode);
            return { src: code.textContent, pre: code.parentNode, box: box };
        });
        function frameFor(svg) {
            var el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
            var vb = String(el.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
            var w = vb[2], h = vb[3];
            if (!(w > 0 && h > 0)) return null;
            var f = document.createElement('iframe');
            f.setAttribute('sandbox', '');
            f.setAttribute('title', 'Diagram');
            f.srcdoc = '<!DOCTYPE html><meta charset="utf-8"><style>html,body{margin:0;background:transparent;overflow:hidden}'
                + 'svg{display:block;width:100%!important;height:auto!important;max-width:none!important}</style>' + svg;
            f.style.width = 'min(100%, ' + Math.ceil(w) + 'px)';
            f.style.aspectRatio = w + ' / ' + h;
            return f;
        }
        var drawn = '';
        function draw() {
            var look = document.body.classList.contains('light') ? 'default' : 'dark';
            if (look === drawn) return;
            drawn = look;
            mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true, theme: look });
            items.reduce(function (p, it) {
                return p.then(function () {
                    var id = 'tvfs-mmd-' + (++renderMd.diagrams);
                    return mermaid.render(id, it.src).then(function (r) {
                        var frame = frameFor(r.svg);
                        if (!frame) throw new Error('no frame');
                        it.box.replaceChildren(frame);
                        it.box.hidden = false;
                        it.pre.hidden = true;
                    }).catch(function () {
                        it.box.hidden = true;
                        it.pre.hidden = false;
                        // what Mermaid may leave behind after an error (its measuring box)
                        ['d' + id, id].forEach(function (x) { var n = document.getElementById(x); if (n && !root.contains(n)) n.remove(); });
                    });
                });
            }, Promise.resolve());
        }
        function start() {
            draw();
            new MutationObserver(draw).observe(document.body, { attributes: true, attributeFilter: ['class'] });
        }
        if (typeof mermaid !== 'undefined') { start(); return; }
        var s = document.createElement('script');
        s.src = MERMAID_SRC;
        s.integrity = MERMAID_SRI;
        s.crossOrigin = 'anonymous';
        s.onload = function () { if (typeof mermaid !== 'undefined') start(); };
        document.head.appendChild(s);
    }

    function go() {
        if (typeof marked === 'undefined') {
            if (++tries > 100) { el.textContent = t; return; }
            setTimeout(go, 50); return;
        }
        var clean = typeof DOMPurify !== 'undefined';
        if (!renderMd.ready) {
            renderMd.ready = true;
            marked.use({ breaks: true, gfm: true, extensions: extensions, renderer: {
                html: function (h) { return clean ? false : esc(h); },
                link: function (href, title, text) { return okUrl(href) ? false : text; },
                image: function (href, title, text) { return okUrl(href) ? false : esc(text); }
            } });
        }
        var fm = splitFrontMatter(String(t).replace(/^﻿/, ''));
        var out = marked.parse(stripComments(fm.body));
        el.innerHTML = clean ? DOMPurify.sanitize(out) : out;
        try {
            callouts(el);
            headings(el);
            tags(el);
            taskLists(el);
            diagrams(el);
            if (fm.props) el.insertBefore(properties(fm.props), el.firstChild);
        } catch (e) { /* the plain rendering above stays usable */ }
    }
    go();
}
