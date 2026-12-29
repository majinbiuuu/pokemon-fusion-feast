/* chat-manager.js  v2.1 */
/* Desktop chat: General + Improvements (synced), Local (this browser only).
   Unread bubbles, resizable + remembered window, no auto-deleting of history. */

const CHAT_ROOMS = {
    general: { path: 'chat', local: false, label: 'General' },
    improvements: { path: 'chatRooms/improvements', local: false, label: 'Improvements' },
    local: { path: null, local: true, label: 'Local' }
};
const CHAT_REMOTE_ROOMS = ['general', 'improvements'];
const CHAT_LOCAL_NOTES_KEY = 'chat_local_notes_v2';   // shared with mobile.html on the same browser
const CHAT_RECT_KEY = 'chatWindowRect';
const CHAT_MAX_LEN = 2000;
const CHAT_DEFAULT_SIZE = { width: 420, height: 600 };

window.isChatOpen = false;
window.chatRoomRef = null; // kept for older code that checks it
window.currentChatRoom = CHAT_ROOMS[localStorage.getItem('chatRoom')] ? localStorage.getItem('chatRoom') : 'general';

const chatState = {
    cache: { general: [], improvements: [], local: [] },
    ready: { general: false, improvements: false },
    remoteReads: {},
    remoteReadsRef: null,
    remoteReadsRole: null,
    remoteReadsLoaded: false,
    newMarker: {},
    atBottom: true,
    names: { p1: 'P1', p2: 'P2' },
    baseTitle: document.title
};

let savedFont = parseInt(localStorage.getItem('chatMessageFontPx') || '15', 10);
window.chatMessageFontPx = Number.isNaN(savedFont) ? 15 : savedFont;

document.addEventListener('DOMContentLoaded', () => {
    chatState.baseTitle = document.title;
    initChatSystem();
    initDraggableChat();
    applyChatMessageFont(window.chatMessageFontPx);
    syncChatTabs();
});

/* -------------------------------------------------- helpers */
function escapeHtml(str) {
    return String(str ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[m]);
}

function chatSafeColor(c, fallback) {
    return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i.test(String(c || '').trim()) ? String(c).trim() : fallback;
}

function chatMyRole() { return window.myRole || localStorage.getItem('myRole') || 'spectator'; }

function chatPresenceId() {
    let id = localStorage.getItem('presenceId');
    if (!id) { id = Date.now().toString() + Math.random().toString().slice(2, 5); localStorage.setItem('presenceId', id); }
    return id;
}
function chatSenderKey() { return `${chatPresenceId()}::${chatMyRole()}`; }

function chatNameForRole(role) {
    if (role === 'p1') return (document.getElementById('st-p1-name')?.value || chatState.names.p1 || 'Player 1');
    if (role === 'p2') return (document.getElementById('st-p2-name')?.value || chatState.names.p2 || 'Player 2');
    return 'Spectator';
}

function chatColorForRole(role) {
    if (role === 'p1') return 'var(--p1-color, #ff4444)';
    if (role === 'p2') return 'var(--p2-color, #4488ff)';
    return '#999999';
}

function getChatPath(room) { return (CHAT_ROOMS[room] || CHAT_ROOMS.general).path; }
function getChatRoomLabel(room) { return (CHAT_ROOMS[room] || CHAT_ROOMS.general).label; }
function isLocalRoom(room) { return !!(CHAT_ROOMS[room] || CHAT_ROOMS.general).local; }

/* -------------------------------------------------- shared clock
   Every PC clock is a little off, so a message stamped with the sender's own clock can land above
   an older one. Firebase builds each message key from the SERVER's time, so the key gives one clock
   that is the same for everyone. It also corrects messages that were already saved with a wrong time. */
let chatServerOffset = 0;
function chatNow() { return Date.now() + chatServerOffset; }

const CHAT_PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
function chatKeyTime(key) {
    if (!/^-[-\w]{19}$/.test(key || '')) return 0;
    let t = 0;
    for (let i = 0; i < 8; i++) t = t * 64 + CHAT_PUSH_CHARS.indexOf(key[i]);
    return t;
}

function chatListFromSnapshot(v) {
    return Object.entries(v || {})
        .filter(([, m]) => m && typeof m === 'object' && m.text)
        .map(([k, m]) => ({ ...m, _k: k, timestamp: chatKeyTime(k) || Number(m.timestamp) || 0 }))
        .sort((a, b) => (a.timestamp - b.timestamp) || (a._k < b._k ? -1 : 1));
}

/* -------------------------------------------------- setup */
function initChatSystem() {
    const out = document.getElementById('chat-output');
    const input = document.getElementById('chat-input');
    if (!out) return;

    chatState.cache.local = getLocalChatMessages();

    if (window.db) {
        window.db.ref('.info/serverTimeOffset').on('value', snap => { chatServerOffset = Number(snap.val()) || 0; });

        window.db.ref('config').on('value', snap => {
            const c = snap.val() || {};
            chatState.names.p1 = c.p1Name || 'ALB';
            chatState.names.p2 = c.p2Name || 'BIU';
            renderChat();
        });

        CHAT_REMOTE_ROOMS.forEach(room => {
            window.db.ref(getChatPath(room)).on('value', snap => {
                chatState.cache[room] = chatListFromSnapshot(snap.val());
                chatState.ready[room] = true;
                maybeInitChatBaselines();
                if (room === window.currentChatRoom) {
                    renderChat();
                    if (isChatVisible()) markChatRead(room);
                }
                updateChatBadges();
            });
        });

        subscribeChatReads();
        // Role can change from the settings panel; re-point read tracking when it does
        setInterval(() => { if (chatState.remoteReadsRole !== chatMyRole()) { subscribeChatReads(); renderChat(); } }, 1500);
    }

    out.addEventListener('scroll', updateChatAtBottom, { passive: true });

    if (input) {
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                sendMessage();
            }
            if (e.key === 'Escape') { e.preventDefault(); toggleChat(false); }
        });
        input.addEventListener('input', () => {
            const stick = chatState.atBottom;
            autoResizeChatInput();
            updateChatComposeState();
            if (stick) scrollChatToBottom();
        });
        ['paste', 'copy', 'cut', 'drop'].forEach(evt => input.addEventListener(evt, ev => ev.stopPropagation()));
        autoResizeChatInput();
        updateChatComposeState();
    }

    window.addEventListener('storage', e => {
        const k = e.key || '';
        if (k === CHAT_LOCAL_NOTES_KEY || k.startsWith('chat_local_notes::')) {
            chatState.cache.local = getLocalChatMessages();
            if (isLocalRoom(window.currentChatRoom)) renderChat();
        }
        if (k.startsWith('chatLastRead::')) updateChatBadges();
    });

    document.addEventListener('visibilitychange', () => {
        if (isChatVisible()) markChatRead(window.currentChatRoom);
        updateChatBadges();
    });

    window.addEventListener('resize', () => { if (window.isChatOpen) clampChatWindow(true); });

    subscribeToChatRoom(window.currentChatRoom);
}

/* -------------------------------------------------- local notes (never trimmed, never auto-cleared) */
function getLocalChatMessages() {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(CHAT_LOCAL_NOTES_KEY) || '[]'); } catch (e) {}
    if (!Array.isArray(list)) list = [];

    // Merge notes saved under the old per-role keys so nothing goes missing when the role changes
    const seen = new Set(list.map(n => (n.timestamp || 0) + '|' + n.text));
    let changed = false;
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith('chat_local_notes::')) continue;
        try {
            (JSON.parse(localStorage.getItem(k) || '[]') || []).forEach(n => {
                if (!n || !n.text) return;
                const id = (n.timestamp || 0) + '|' + n.text;
                if (!seen.has(id)) { seen.add(id); list.push({ ...n, localOnly: true }); changed = true; }
            });
        } catch (e) {}
    }
    list.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
    if (changed) { try { localStorage.setItem(CHAT_LOCAL_NOTES_KEY, JSON.stringify(list)); } catch (e) {} }
    return list;
}

function setLocalChatMessages(list) {
    localStorage.setItem(CHAT_LOCAL_NOTES_KEY, JSON.stringify(list || []));
}

/* -------------------------------------------------- read tracking + unread bubbles */
function chatLrKey(room) { return 'chatLastRead::' + room; }
function getChatLastRead(room) {
    return Math.max(Number(localStorage.getItem(chatLrKey(room))) || 0, Number(chatState.remoteReads[room]) || 0);
}
function hasChatLastRead(room) { return localStorage.getItem(chatLrKey(room)) !== null || !!chatState.remoteReads[room]; }
function setChatLastRead(room, ts, localOnly) {
    if (!ts || ts <= getChatLastRead(room)) return;
    localStorage.setItem(chatLrKey(room), String(ts));
    const role = chatMyRole();
    if (!localOnly && window.db && (role === 'p1' || role === 'p2')) window.db.ref(`chatReads/${role}/${room}`).set(ts);
}
function chatLatestTs(room) { const l = chatState.cache[room]; return l.length ? (l[l.length - 1].timestamp || 0) : 0; }

function maybeInitChatBaselines() {
    if (!chatState.remoteReadsLoaded) return;
    CHAT_REMOTE_ROOMS.forEach(room => {
        if (chatState.ready[room] && !hasChatLastRead(room)) setChatLastRead(room, chatLatestTs(room) || chatNow(), true);
    });
}

function subscribeChatReads() {
    if (chatState.remoteReadsRef) { chatState.remoteReadsRef.off(); chatState.remoteReadsRef = null; }
    chatState.remoteReads = {};
    const role = chatMyRole();
    chatState.remoteReadsRole = role;
    if (!window.db || (role !== 'p1' && role !== 'p2')) {
        chatState.remoteReadsLoaded = true;
        maybeInitChatBaselines();
        updateChatBadges();
        return;
    }
    chatState.remoteReadsLoaded = false;
    chatState.remoteReadsRef = window.db.ref('chatReads/' + role);
    chatState.remoteReadsRef.on('value', snap => {
        chatState.remoteReads = snap.val() || {};
        chatState.remoteReadsLoaded = true;
        maybeInitChatBaselines();
        updateChatBadges();
    });
}

function isOwnMessage(msg) {
    if (!msg) return false;
    if (msg.localOnly) return true;
    const role = chatMyRole();
    if (msg.role && role !== 'spectator') return msg.role === role;
    if (msg.senderId) return msg.senderId === chatSenderKey() || (role !== 'spectator' && String(msg.senderId).endsWith('::' + role));
    if (role === 'spectator') return false;
    return String(msg.name || '').trim().toUpperCase() === chatNameForRole(role).trim().toUpperCase();
}

function chatUnreadCount(room) {
    if (isLocalRoom(room)) return 0;
    const lr = getChatLastRead(room);
    let n = 0;
    chatState.cache[room].forEach(m => { if ((m.timestamp || 0) > lr && !isOwnMessage(m)) n++; });
    return n;
}

function isChatVisible() { return window.isChatOpen && document.visibilityState === 'visible'; }

function markChatRead(room) {
    if (isLocalRoom(room)) return;
    setChatLastRead(room, chatLatestTs(room));
    updateChatBadges();
}

function setChatBadge(el, n) {
    if (!el) return;
    const was = Number(el.dataset.n || 0);
    el.dataset.n = n;
    el.textContent = n > 99 ? '99+' : String(n);
    el.classList.toggle('show', n > 0);
    if (n > was) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
}

function updateChatBadges() {
    let total = 0;
    CHAT_REMOTE_ROOMS.forEach(room => {
        const n = chatUnreadCount(room);
        total += n;
        const hide = room === window.currentChatRoom && isChatVisible();
        setChatBadge(document.querySelector(`.chat-tab-badge[data-badge-room="${room}"]`), hide ? 0 : n);
    });
    const shownTotal = isChatVisible() ? 0 : total;
    setChatBadge(document.getElementById('chat-unread-badge'), shownTotal);
    document.title = shownTotal > 0 ? `(${shownTotal}) ${chatState.baseTitle}` : chatState.baseTitle;
}

/* -------------------------------------------------- rooms */
window.switchChatRoom = function(room) { subscribeToChatRoom(room); };

function subscribeToChatRoom(room) {
    const safeRoom = CHAT_ROOMS[room] ? room : 'general';
    window.currentChatRoom = safeRoom;
    localStorage.setItem('chatRoom', safeRoom);
    chatState.newMarker[safeRoom] = getChatLastRead(safeRoom);
    if (isLocalRoom(safeRoom)) chatState.cache.local = getLocalChatMessages();
    syncChatTabs();
    renderChat({ forceBottom: true, jumpToNew: true });
    if (isChatVisible()) markChatRead(safeRoom);
}

function syncChatTabs() {
    document.querySelectorAll('.chat-room-tab').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.room === window.currentChatRoom);
    });
    updateChatRoomUI();
    updateChatBadges();
}

function updateChatRoomUI() {
    const input = document.getElementById('chat-input');
    if (input) {
        input.placeholder = isLocalRoom(window.currentChatRoom)
            ? 'Write a private note (only in this browser)…'
            : `Message ${getChatRoomLabel(window.currentChatRoom)}…`;
    }
    autoResizeChatInput();
}

/* -------------------------------------------------- rendering */
function chatDayLabel(d) {
    const today = new Date(chatNow()); today.setHours(0, 0, 0, 0);
    const day = new Date(d); day.setHours(0, 0, 0, 0);
    const diff = Math.round((today - day) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    if (diff < 7) return d.toLocaleDateString([], { weekday: 'long' });
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: today.getFullYear() === day.getFullYear() ? undefined : 'numeric' });
}

function formatChatTime(timestamp) {
    return timestamp ? new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
}

function chatLinkify(escaped) {
    return escaped.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
}

// p1 / p2 for a message. Older messages have no role field, so check the sender id too.
function chatRoleOf(m) {
    if (m.role === 'p1' || m.role === 'p2') return m.role;
    const fromId = /::(p1|p2)$/.exec(String(m.senderId || ''));
    return fromId ? fromId[1] : null;
}

function chatSenderOf(m) {
    if (m.localOnly) return { id: 'local', name: 'Note', color: 'var(--accent)' };
    const role = chatRoleOf(m);
    if (role) return { id: role, name: chatNameForRole(role), color: chatColorForRole(role) };
    return { id: m.senderId || m.name || 'guest', name: m.name || 'Guest', color: chatSafeColor(m.color, '#bbbbbb') };
}

function renderEmptyState() {
    const out = document.getElementById('chat-output');
    if (!out) return;
    const local = isLocalRoom(window.currentChatRoom);
    out.innerHTML = `<div class="chat-empty"><i class="fas ${local ? 'fa-lock' : 'fa-comments'}"></i>${
        local ? 'No notes yet.<br>Notes here stay in this browser only.' : `No messages in ${escapeHtml(getChatRoomLabel(window.currentChatRoom))} yet.`}</div>`;
}

function renderChat(opts = {}) {
    const out = document.getElementById('chat-output');
    const jump = document.getElementById('chat-jump');
    if (!out) return;

    const room = window.currentChatRoom;
    const list = chatState.cache[room] || [];
    const roomChanged = out.dataset.room !== room;
    const prevMax = roomChanged ? Infinity : (Number(out.dataset.maxTs) || 0);
    const wasAtBottom = chatState.atBottom;
    out.dataset.room = room;

    if (!list.length) {
        renderEmptyState();
        out.dataset.maxTs = 0;
        if (jump) jump.classList.remove('show');
        return;
    }

    const marker = chatState.newMarker[room];
    let html = '', lastDay = '', prev = null, markerDone = false, maxTs = 0, newFromOthers = 0;

    list.forEach(m => {
        const ts = m.timestamp || 0;
        maxTs = Math.max(maxTs, ts);
        const d = new Date(ts);
        const day = d.toDateString();
        if (day !== lastDay) { html += `<div class="chat-day">${escapeHtml(chatDayLabel(d))}</div>`; lastDay = day; prev = null; }

        const own = isOwnMessage(m);
        if (!markerDone && marker != null && ts > marker && !own) {
            html += `<div class="chat-new-divider">New messages</div>`;
            markerDone = true; prev = null;
        }
        if (ts > prevMax && !own) newFromOthers++;

        const s = chatSenderOf(m);
        const grouped = prev && prev.id === s.id && (ts - prev.ts) < 5 * 60 * 1000;
        const fullTime = ts ? d.toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';

        html += `
            <div class="chat-row ${s.id === 'p1' ? 'other' : s.id === 'p2' ? 'self' : own ? 'self' : 'other'}${grouped ? ' grouped' : ''}${m.localOnly ? ' local-note' : ''}${ts > prevMax ? ' fresh' : ''}" style="--msg-color:${s.color}">
                ${grouped ? '' : `<div class="chat-meta">${own && !m.localOnly ? '' : `<span class="chat-name" style="color:${s.color}">${escapeHtml(s.name)}</span>`}<span class="chat-time">${escapeHtml(formatChatTime(ts))}</span></div>`}
                <div class="chat-bubble" title="${escapeHtml(fullTime)}">${chatLinkify(escapeHtml(m.text))}</div>
            </div>`;
        prev = { id: s.id, ts };
    });

    out.innerHTML = html;
    out.dataset.maxTs = maxTs;

    const lastOwn = isOwnMessage(list[list.length - 1]) && maxTs > prevMax;
    if (opts.forceBottom || roomChanged || wasAtBottom || lastOwn) {
        const divider = opts.jumpToNew ? out.querySelector('.chat-new-divider') : null;
        if (divider && divider.offsetTop < out.scrollHeight - out.clientHeight) {
            out.scrollTop = Math.max(0, divider.offsetTop - 40);
            updateChatAtBottom();
        } else {
            scrollChatToBottom();
        }
    } else if (newFromOthers > 0 && jump) {
        jump.querySelector('span').textContent = `${newFromOthers} new message${newFromOthers === 1 ? '' : 's'}`;
        jump.classList.add('show');
    }
}

// Older callers
function renderAllMessages() { renderChat(); }

function updateChatAtBottom() {
    const out = document.getElementById('chat-output');
    if (!out) return;
    chatState.atBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 60;
    if (chatState.atBottom) document.getElementById('chat-jump')?.classList.remove('show');
}

window.scrollChatToBottom = function(smooth) {
    const out = document.getElementById('chat-output');
    if (!out) return;
    out.scrollTo({ top: out.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    chatState.atBottom = true;
    document.getElementById('chat-jump')?.classList.remove('show');
};

/* -------------------------------------------------- compose */
function autoResizeChatInput() {
    const input = document.getElementById('chat-input');
    if (!input || input.tagName !== 'TEXTAREA' || !input.offsetParent) return;
    input.style.height = '42px';
    input.style.height = Math.min(input.scrollHeight, 160) + 'px';
    input.style.overflowY = input.scrollHeight > 160 ? 'auto' : 'hidden';
}

function updateChatComposeState() {
    const input = document.getElementById('chat-input');
    const btn = document.getElementById('chat-send-btn');
    const count = document.getElementById('chat-char-count');
    if (!input) return;
    const len = input.value.length;
    if (btn) btn.disabled = input.value.trim().length === 0 || len > CHAT_MAX_LEN;
    if (count) {
        count.textContent = len > CHAT_MAX_LEN - 300 ? `${len}/${CHAT_MAX_LEN}` : '';
        count.classList.toggle('over', len > CHAT_MAX_LEN);
    }
}

function getCurrentUserInfo() {
    const role = chatMyRole();
    if (role === 'p1') return { name: chatNameForRole('p1'), color: document.getElementById('st-p1-color')?.value || '#ff4444' };
    if (role === 'p2') return { name: chatNameForRole('p2'), color: document.getElementById('st-p2-color')?.value || '#4488ff' };
    return { name: 'Spectator', color: '#999999' };
}

window.sendMessage = function() {
    const input = document.getElementById('chat-input');
    if (!input) return;
    const text = input.value.replace(/\r/g, '').trim();
    if (!text || text.length > CHAT_MAX_LEN) return;

    const room = window.currentChatRoom;
    if (isLocalRoom(room)) {
        const notes = getLocalChatMessages();
        notes.push({ name: 'Local', text, timestamp: Date.now(), localOnly: true });
        try {
            setLocalChatMessages(notes);
        } catch (e) {
            alert('Browser storage is full, note not saved.');
            return;
        }
        chatState.cache.local = notes;
        chatState.newMarker.local = null;
        renderChat({ forceBottom: true });
    } else {
        const user = getCurrentUserInfo();
        chatState.newMarker[room] = null;
        chatState.atBottom = true;
        if (window.db) {
            window.db.ref(getChatPath(room)).push({
                name: user.name,
                color: user.color,
                text,
                timestamp: firebase.database.ServerValue.TIMESTAMP,
                senderId: chatSenderKey(),
                role: chatMyRole(),
                device: 'desktop'
            });
        }
    }

    input.value = '';
    autoResizeChatInput();
    updateChatComposeState();
    input.focus();
};

/* -------------------------------------------------- font zoom */
function applyChatMessageFont(px) {
    const win = document.getElementById('chat-window');
    const clamped = Math.max(12, Math.min(22, px));
    window.chatMessageFontPx = clamped;
    localStorage.setItem('chatMessageFontPx', String(clamped));
    if (win) win.style.setProperty('--chat-message-size', `${clamped}px`);
}

window.zoomChatFont = function(step) {
    applyChatMessageFont(window.chatMessageFontPx + (step > 0 ? 1 : -1));
};

/* -------------------------------------------------- open / close */
window.toggleChat = function(force) {
    const win = document.getElementById('chat-window');
    if (!win) return;

    window.isChatOpen = typeof force === 'boolean' ? force : !window.isChatOpen;

    if (window.isChatOpen) {
        win.style.display = 'flex';
        restoreChatRect();
        chatState.newMarker[window.currentChatRoom] = getChatLastRead(window.currentChatRoom);
        syncChatTabs();
        autoResizeChatInput();
        renderChat({ forceBottom: true, jumpToNew: true });
        markChatRead(window.currentChatRoom);
        setTimeout(() => document.getElementById('chat-input')?.focus(), 30);
    } else {
        win.style.display = 'none';
        updateChatBadges();
    }
};

/* -------------------------------------------------- window size + position (remembered) */
function readChatRect() {
    try { return JSON.parse(localStorage.getItem(CHAT_RECT_KEY) || 'null'); } catch (e) { return null; }
}

function saveChatRect() {
    const win = document.getElementById('chat-window');
    if (!win || win.style.display === 'none') return;
    localStorage.setItem(CHAT_RECT_KEY, JSON.stringify({
        left: win.offsetLeft, top: win.offsetTop, width: win.offsetWidth, height: win.offsetHeight
    }));
}

function restoreChatRect() {
    const win = document.getElementById('chat-window');
    if (!win) return;
    const r = readChatRect();
    const w = r?.width || CHAT_DEFAULT_SIZE.width;
    const h = r?.height || CHAT_DEFAULT_SIZE.height;
    win.style.width = w + 'px';
    win.style.height = h + 'px';
    win.style.left = (r ? r.left : window.innerWidth - w - 24) + 'px';
    win.style.top = (r ? r.top : 90) + 'px';
    clampChatWindow(false);
}

function clampChatWindow(save) {
    const win = document.getElementById('chat-window');
    if (!win) return;
    const maxW = window.innerWidth - 16, maxH = window.innerHeight - 16;
    if (win.offsetWidth > maxW) win.style.width = maxW + 'px';
    if (win.offsetHeight > maxH) win.style.height = maxH + 'px';
    const left = Math.max(8, Math.min(win.offsetLeft, window.innerWidth - win.offsetWidth - 8));
    const top = Math.max(8, Math.min(win.offsetTop, window.innerHeight - win.offsetHeight - 8));
    win.style.left = left + 'px';
    win.style.top = top + 'px';
    if (save) saveChatRect();
}

window.resetChatWindow = function() {
    localStorage.removeItem(CHAT_RECT_KEY);
    restoreChatRect();
    saveChatRect();
    scrollChatToBottom();
};

function initDraggableChat() {
    const win = document.getElementById('chat-window');
    const header = document.getElementById('chat-header');
    if (!win || !header) return;

    let dragging = false, offsetX = 0, offsetY = 0;

    header.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        if (e.target.closest('button, .chat-room-tab, .chat-header-actions, .chat-close')) return;
        dragging = true;
        offsetX = e.clientX - win.offsetLeft;
        offsetY = e.clientY - win.offsetTop;
        win.classList.add('dragging');
        header.setPointerCapture(e.pointerId);
    });

    header.addEventListener('pointermove', e => {
        if (!dragging) return;
        const left = Math.max(0, Math.min(e.clientX - offsetX, window.innerWidth - win.offsetWidth));
        const top = Math.max(0, Math.min(e.clientY - offsetY, window.innerHeight - win.offsetHeight));
        win.style.left = left + 'px';
        win.style.top = top + 'px';
    });

    const stop = () => {
        if (!dragging) return;
        dragging = false;
        win.classList.remove('dragging');
        saveChatRect();
    };
    header.addEventListener('pointerup', stop);
    header.addEventListener('pointercancel', stop);

    header.addEventListener('dblclick', e => {
        if (e.target.closest('button')) return;
        resetChatWindow();
    });

    // Corner resize (CSS resize: both) -> remember the size
    if ('ResizeObserver' in window) {
        let t;
        new ResizeObserver(() => {
            clearTimeout(t);
            t = setTimeout(() => {
                if (window.isChatOpen) {
                    saveChatRect();
                    if (chatState.atBottom) scrollChatToBottom();
                }
            }, 150);
        }).observe(win);
    }
}
