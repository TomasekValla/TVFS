// TVFS upload page - accessibility helpers
// Part of upload.html; all parts are classic scripts loaded in order and share one global scope.
// Code that runs at load time may only use names from this or earlier parts (see upload-page/README.md).
        // Accessibility helpers that work for every switch and dialog on the page, however it was built:
        // switches tell screen readers which option is on, and dialogs take the keyboard focus,
        // close with Escape (= their cancel button) and give the focus back when they close.
        (function () {
            function syncPressed(btn) {
                btn.setAttribute('aria-pressed', btn.classList.contains(btn.classList.contains('expiry-pill') ? 'selected' : 'active') ? 'true' : 'false');
            }
            function syncAll(root) { (root || document).querySelectorAll('.tri-btn[data-val], .expiry-pill').forEach(syncPressed); }
            var lastFocus = null;
            function dialogChanged(ov) {
                if (ov.classList.contains('visible')) {
                    if (ov.contains(document.activeElement)) return;
                    lastFocus = document.activeElement;
                    // a confirmation starts on Cancel, so Enter never deletes by accident
                    var first = ov.querySelector('.confirm-danger-btn') ? ov.querySelector('.cookie-skip-btn') : ov.querySelector('button:not([disabled]), input, [href]');
                    if (first) setTimeout(function () { first.focus(); }, 30);
                } else if (lastFocus && document.body.contains(lastFocus) && !document.querySelector('.cookie-picker-overlay.visible')) {
                    try { lastFocus.focus(); } catch (e) {}
                    lastFocus = null;
                }
            }
            document.addEventListener('DOMContentLoaded', function () {
                syncAll();
                new MutationObserver(function (list) {
                    list.forEach(function (m) {
                        var t = m.target;
                        if (m.type === 'childList') { m.addedNodes.forEach(function (n) { if (n.nodeType === 1) syncAll(n.parentNode || n); }); return; }
                        if (t.matches && t.matches('.tri-btn[data-val], .expiry-pill')) syncPressed(t);
                        else if (t.classList && t.classList.contains('cookie-picker-overlay')) dialogChanged(t);
                    });
                }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
            });
            document.addEventListener('keydown', function (e) {
                if (e.key !== 'Escape') return;
                var open = document.querySelector('.cookie-picker-overlay.visible');
                if (!open) return;
                var cancel = open.querySelector('.cookie-skip-btn');
                if (cancel) { e.preventDefault(); e.stopPropagation(); cancel.click(); }
            }, true);
        })();
