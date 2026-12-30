/* =====================================================================
   peer-presence.js  -  "where is the other player hovering" for the tabs
   that did not have it yet (battle, music, history, library).
   Play and Generator keep their own built-in version.

   Sends:    INTERACTION_REPORT { id, action }  -> main page -> Firebase
   Receives: PEER_INTERACTION   { id, color }   -> highlights that element
   Elements without an id are identified by their position in the page,
   prefixed with this page's name so other tabs ignore them.
   ===================================================================== */
(function () {
    if (window.__peerPresenceLoaded) return;
    window.__peerPresenceLoaded = true;

    var PAGE = document.documentElement.getAttribute('data-page') || 'page';
    var TARGETS = 'button, input, select, textarea, a, [onclick], .match-block, .li-row, .pc-row, .fixed-row, .q-item, .b-card, .stat-card';
    var lastId = null;
    var lastHover = 0;

    function pathOf(el) {
        var parts = [];
        var node = el;
        while (node && node.nodeType === 1 && node !== document.body) {
            if (node.id) { parts.unshift('#' + CSS.escape(node.id)); return parts.join(' > '); }
            var i = 1, sib = node;
            while ((sib = sib.previousElementSibling)) i++;
            parts.unshift(node.tagName.toLowerCase() + ':nth-child(' + i + ')');
            node = node.parentElement;
        }
        return 'body > ' + parts.join(' > ');
    }

    function keyOf(el) {
        return el.id ? el.id : PAGE + '|' + pathOf(el);
    }

    function findByKey(key) {
        if (!key) return null;
        var bar = key.indexOf('|');
        if (bar === -1) return document.getElementById(key);
        if (key.slice(0, bar) !== PAGE) return null;          /* belongs to another tab */
        try { return document.querySelector(key.slice(bar + 1)); } catch (e) { return null; }
    }

    function report(e) {
        var t = e.target && e.target.closest ? e.target.closest(TARGETS) : null;
        if (!t || !window.parent || window.parent === window) return;
        var key = keyOf(t);
        if (e.type === 'mouseover') {
            var now = performance.now();
            if (key === lastId || now - lastHover < 250) return;   /* only on change, max 4x per second */
            lastId = key;
            lastHover = now;
        }
        window.parent.postMessage({ type: 'INTERACTION_REPORT', id: key, action: e.type === 'click' ? 'click' : 'hover' }, '*');
    }

    function highlight(data) {
        document.querySelectorAll('.peer-interactive').forEach(function (el) { el.classList.remove('peer-interactive'); });
        var el = findByKey(data.id);
        if (!el) return;
        el.style.setProperty('--peer-color', data.color || '#fff');
        el.classList.add('peer-interactive');
        clearTimeout(el.__peerTimer);
        el.__peerTimer = setTimeout(function () { el.classList.remove('peer-interactive'); }, 4000);
    }

    window.addEventListener('message', function (event) {
        if (event.data && event.data.type === 'PEER_INTERACTION') highlight(event.data);
    });

    function start() {
        document.body.addEventListener('mouseover', report);
        document.body.addEventListener('click', report);
    }
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
