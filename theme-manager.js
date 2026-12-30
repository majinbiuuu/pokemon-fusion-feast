/* theme-manager.js */
/* Themes, Party Mode, Wallpapers, Saved Looks and the Settings window */

// USE GLOBAL DB (Defined in sync-manager.js)

// --- 1. SAVE STATUS ---
// Every settings write goes through trackSave, so the window can show
// "Saving...", "All changes saved" or "Could not save" with a Retry button.
const saveState = { pending: 0, failed: null, online: true, note: '', undo: null };

function renderSaveState() {
    const el = document.getElementById('st-save-state');
    if (!el) return;
    let state = 'saved', text = saveState.note || 'All changes saved', button = null;

    if (saveState.failed) {
        state = 'failed';
        text = saveState.failed.text;
        if (saveState.failed.retry) button = ['Retry', saveState.failed.retry];
    } else if (saveState.pending && !saveState.online) {
        state = 'offline';
        text = 'No connection. Will save when you are back online.';
    } else if (saveState.pending) {
        state = 'saving';
        text = 'Saving...';
    } else if (saveState.undo) {
        button = ['Undo', saveState.undo];
    }

    el.className = 'st-save-state is-' + state;
    el.textContent = text;
    if (button) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = button[0];
        b.onclick = () => { saveState.failed = null; saveState.undo = null; saveState.note = ''; renderSaveState(); button[1](); };
        el.appendChild(b);
    }
}

function showSaveError(text, retry) {
    saveState.failed = { text, retry };
    renderSaveState();
}

// write = function that returns a Firebase promise. Resolves to true or false.
window.trackSave = async function(write, opts = {}) {
    saveState.pending++;
    saveState.failed = null;
    saveState.note = '';
    saveState.undo = null;
    renderSaveState();
    try {
        await write();
        saveState.note = opts.note || '';
        saveState.undo = opts.undo || null;
        return true;
    } catch (err) {
        console.error('Settings save failed', err);
        saveState.failed = { text: 'Could not save that change.', retry: () => window.trackSave(write, opts) };
        return false;
    } finally {
        saveState.pending--;
        renderSaveState();
    }
};

window.db.ref('.info/connected').on('value', snap => { saveState.online = snap.val() === true; renderSaveState(); });

// Closing the tab halfway through an upload used to lose the wallpaper without a word
window.addEventListener('beforeunload', e => {
    if (saveState.pending) { e.preventDefault(); e.returnValue = ''; }
});


// --- 2. THEME COLOUR ---
const DEFAULT_ACCENT = '#00ff9d';
const themeColors = [
    '#00ff9d', '#ff0055', '#00aaff', '#ffaa00',
    '#d400ff', '#ffee00', '#ff00ff', '#00ffff',
    '#ff4400', '#88ff00', '#ffffff', '#6e00ff'
];
const MAX_CUSTOM_COLORS = 12;

let currentThemeMode = 'static';
let currentThemeColor = DEFAULT_ACCENT;
let partyInterval = null;
let hue = 0;

function applyThemeColor(color) {
    document.documentElement.style.setProperty('--accent', color);
    document.documentElement.style.setProperty('--theme-green', color);
    window.currentAccent = color;

    ['frame-play', 'frame-gen', 'frame-music', 'frame-hist', 'frame-lib', 'frame-battle'].forEach(id => {
        const frame = document.getElementById(id);
        if (frame && frame.contentWindow) {
            try {
                frame.contentWindow.document.documentElement.style.setProperty('--accent', color);
                frame.contentWindow.document.documentElement.style.setProperty('--theme-green', color);
            } catch (e) {}
            frame.contentWindow.postMessage({ type: 'THEME_UPDATE', color: color }, '*');
        }
    });
}

window.setThemeColor = function(color) {
    if (!color) return;
    return window.trackSave(() => window.db.ref('theme').set({ color: color, mode: 'static' }));
};

// Colours chosen with the picker are also kept in "Your colours"
window.pickCustomColor = async function(color) {
    if (!(await window.setThemeColor(color))) return;
    if (themeColors.includes(color)) return;
    window.trackSave(() => window.db.ref('config/savedColors').transaction(cur => {
        const list = Object.values(cur || {}).filter(c => c && c !== color);
        list.unshift(color);
        return list.slice(0, MAX_CUSTOM_COLORS);
    }));
};

window.removeCustomColor = function(color) {
    window.trackSave(
        () => window.db.ref('config/savedColors').transaction(cur => Object.values(cur || {}).filter(c => c && c !== color)),
        { note: 'Colour removed.' }
    );
};

window.previewThemeColor = function(color) { if (currentThemeMode !== 'party') applyThemeColor(color); };

window.changeTheme = function() {
    const others = themeColors.filter(c => c !== currentThemeColor);
    window.setThemeColor(others[Math.floor(Math.random() * others.length)]);
};

window.toggleParty = function() {
    const next = (currentThemeMode === 'party') ? 'static' : 'party';
    window.trackSave(() => window.db.ref('theme').update({ mode: next, color: currentThemeColor }));
};

window.db.ref('theme').on('value', snap => {
    // One-time migration: seed /theme from the old config/theme value if /theme is empty
    if (!snap.exists()) {
        window.db.ref('config/theme').once('value').then(old => {
            if (old.val()) window.db.ref('theme').transaction(cur => cur || { color: old.val(), mode: 'static' });
        });
    }

    const t = snap.val() || {};
    currentThemeColor = t.color || DEFAULT_ACCENT;
    currentThemeMode = t.mode || 'static';

    const picker = document.getElementById('st-theme-color');
    if (picker && /^#[0-9a-f]{6}$/i.test(currentThemeColor)) picker.value = currentThemeColor;

    const partyOn = currentThemeMode === 'party';
    document.querySelectorAll('.theme-party-btn').forEach(b => {
        b.classList.toggle('party-active-btn', partyOn);
        b.setAttribute('aria-pressed', String(partyOn));
    });

    if (partyOn) {
        if (!partyInterval) {
            partyInterval = setInterval(() => {
                hue = (hue + 2) % 360;
                applyThemeColor(`hsl(${hue}, 100%, 60%)`);
            }, 50);
        }
    } else {
        clearInterval(partyInterval);
        partyInterval = null;
        applyThemeColor(currentThemeColor);
    }
    renderSwatches();
    renderLooks();
});


// --- 3. WALLPAPER ---
// config/bgUrl           = the wallpaper in use
// config/savedWallpapers = the gallery. Every wallpaper added goes in here automatically.
// config/bgColor, bgTint = tint colour and strength (0 to 80)
let themeConfig = {};
const MAX_IMAGE_EDGE = 1920;
const MAX_IMAGE_CHARS = 900000;     // roughly 650 KB per picture, so saving is quick and reliable
const MAX_GIF_BYTES = 3 * 1024 * 1024;

const wallpaperEntries = () => Object.entries(themeConfig.savedWallpapers || {}).filter(e => typeof e[1] === 'string' && e[1]);
const wallpaperList = () => wallpaperEntries().map(e => e[1]);
const cssUrl = src => `url("${String(src).replace(/[\\"\n\r]/g, c => encodeURIComponent(c))}")`;

// Short id for a wallpaper, so a saved look can point at one without copying it
function wallpaperId(src) {
    if (!src) return '';
    let h = 5381;
    for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0;
    return h.toString(36) + '-' + src.length.toString(36);
}

function applyBackground(url, color, tint) {
    const base = color || '#000000';
    const strength = Math.max(0, Math.min(80, Number(tint) || 0));
    const layers = [];
    if (url && strength) {
        const veil = `color-mix(in srgb, ${base} ${strength}%, transparent)`;
        layers.push(`linear-gradient(${veil}, ${veil})`);
    }
    if (url) layers.push(cssUrl(url));
    document.body.style.backgroundImage = layers.join(', ') || 'none';
    document.body.style.backgroundColor = base;
}

window.previewTint = function() {
    const color = document.getElementById('st-bg-color').value;
    const tint = document.getElementById('st-bg-tint').value;
    document.getElementById('st-bg-tint-val').textContent = tint + '%';
    applyBackground(themeConfig.bgUrl, color, tint);
};

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const timer = setTimeout(() => reject(new Error('timeout')), 15000);
        img.onload = () => { clearTimeout(timer); resolve(img); };
        img.onerror = () => { clearTimeout(timer); reject(new Error('not an image')); };
        img.src = src;
    });
}

const readAsDataUrl = blob => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
});

// Shrinks a picture to screen size. Full-size photos were too big for the database, which is why some never saved.
async function shrinkImage(blob) {
    if (blob.type === 'image/gif' && blob.size <= MAX_GIF_BYTES) return readAsDataUrl(blob);   // keep the animation

    const objectUrl = URL.createObjectURL(blob);
    try {
        const img = await loadImage(objectUrl);
        const w = img.naturalWidth || 1920, h = img.naturalHeight || 1080;
        let edge = MAX_IMAGE_EDGE, quality = 0.86, out = '';
        for (let tries = 0; tries < 8; tries++) {
            const scale = Math.min(1, edge / Math.max(w, h));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(w * scale));
            canvas.height = Math.max(1, Math.round(h * scale));
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            out = canvas.toDataURL('image/webp', quality);
            if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', quality);
            if (out.length <= MAX_IMAGE_CHARS) break;
            if (quality > 0.6) quality -= 0.1; else edge = Math.round(edge * 0.8);
        }
        return out;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

// Adds one picture to the gallery without rewriting the others,
// so two people adding at the same moment cannot overwrite each other.
async function addToGallery(src) {
    if (wallpaperList().includes(src)) return;
    let n = wallpaperEntries().reduce((max, e) => Math.max(max, Number(e[0]) + 1 || 0), 0);
    for (let tries = 0; tries < 20; tries++, n++) {
        const res = await window.db.ref('config/savedWallpapers/' + n)
            .transaction(cur => (cur === null || cur === src) ? src : undefined);
        if (res.committed) return;
    }
    throw new Error('Gallery is busy');
}

function useAndKeep(src, note) {
    applyBackground(src, themeConfig.bgColor, themeConfig.bgTint);      // show it right away
    return window.trackSave(async () => {
        await addToGallery(src);
        await window.db.ref('config/bgUrl').set(src);
    }, { note: note || 'Wallpaper saved to your gallery.' });
}

window.selectWallpaper = function(src) {
    applyBackground(src, themeConfig.bgColor, themeConfig.bgTint);
    return window.trackSave(() => window.db.ref('config/bgUrl').set(src || ''));
};

function setWallpaperBusy(on) {
    const zone = document.getElementById('drop-zone');
    if (zone) zone.classList.toggle('busy', on);
}

window.addWallpaperFiles = async function(files) {
    const images = Array.from(files || []).filter(f => f.type.startsWith('image/'));
    if (!images.length) { showSaveError('That file is not an image.'); return; }
    setWallpaperBusy(true);
    for (const file of images) {
        try { await useAndKeep(await shrinkImage(file)); }
        catch (err) { console.warn(err); showSaveError(`Could not open ${file.name}. Try a JPG or PNG.`); }
    }
    setWallpaperBusy(false);
};

window.addWallpaperUrl = async function(raw) {
    const field = document.getElementById('st-bg-url');
    const url = String(raw !== undefined ? raw : field.value).trim().replace(/^['"]|['"]$/g, '');
    if (!url) return;
    if (!/^(https?:|data:image\/)/i.test(url)) { showSaveError('Paste a link that starts with https://'); return; }

    setWallpaperBusy(true);
    try {
        // Keep our own copy when the site allows it, because links can expire (Discord links do)
        let copy = null;
        try {
            const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
            const blob = await res.blob();
            if (res.ok && blob.type.startsWith('image/')) copy = await shrinkImage(blob);
        } catch (e) { /* the site blocks copying, use the link itself */ }

        if (!copy) await loadImage(url);
        const saved = await useAndKeep(copy || url, copy ? '' : 'Saved as a link. It will stop working if that site removes the picture.');
        if (saved && field) field.value = '';
    } catch (err) {
        showSaveError('That link did not load a picture. Use a direct image link.');
    }
    setWallpaperBusy(false);
};

window.removeWallpaper = function(src) {
    const wasActive = themeConfig.bgUrl === src;
    window.trackSave(
        () => window.db.ref('config/savedWallpapers').transaction(cur => Object.values(cur || {}).filter(u => u && u !== src)),
        {
            note: wasActive ? 'Removed from the gallery. It is still your wallpaper until you pick another.' : 'Wallpaper removed.',
            undo: () => window.trackSave(() => addToGallery(src))
        }
    );
};

window.dragOverHandler = function(ev) { ev.preventDefault(); document.getElementById('drop-zone').classList.add('drag-over'); };
window.dragLeaveHandler = function() { document.getElementById('drop-zone').classList.remove('drag-over'); };
window.dropHandler = function(ev) {
    ev.preventDefault();
    window.dragLeaveHandler();
    if (ev.dataTransfer.files.length) return window.addWallpaperFiles(ev.dataTransfer.files);
    const link = ev.dataTransfer.getData('text/uri-list') || ev.dataTransfer.getData('text/plain');   // image dragged from another tab
    if (link) window.addWallpaperUrl(link.split('\n')[0]);
};

// Ctrl+V a screenshot or copied picture while Settings > Theme is open
document.addEventListener('paste', e => {
    const modal = document.getElementById('settings-modal'), panel = document.getElementById('st-panel-theme');
    if (!modal || modal.style.display !== 'flex' || !panel.classList.contains('active')) return;
    const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
    if (files.length) { e.preventDefault(); window.addWallpaperFiles(files); }
});


// --- 4. SAVED LOOKS (colour + tint + wallpaper together) ---
window.saveLook = function() {
    const field = document.getElementById('st-look-name');
    const count = Object.keys(themeConfig.savedLooks || {}).length;
    const src = themeConfig.bgUrl || '';
    const look = {
        name: field.value.trim().slice(0, 30) || 'Look ' + (count + 1),
        color: currentThemeColor,
        mode: currentThemeMode,
        bgColor: themeConfig.bgColor || '#000000',
        bgTint: Number(themeConfig.bgTint) || 0,
        wall: wallpaperId(src),
        at: Date.now()
    };
    const ref = window.db.ref('config/savedLooks').push();
    window.trackSave(async () => {
        if (src) await addToGallery(src);
        await ref.set(look);
    }, { note: `"${look.name}" saved.` });
    field.value = '';
};

const lookWallpaper = look => wallpaperList().find(src => wallpaperId(src) === look.wall);

window.applyLook = function(id) {
    const look = (themeConfig.savedLooks || {})[id];
    if (!look) return;
    // One write for everything, so a look can never be half applied
    const update = {
        theme: { color: look.color || DEFAULT_ACCENT, mode: look.mode || 'static' },
        'config/bgColor': look.bgColor || '#000000',
        'config/bgTint': look.bgTint || 0
    };
    const src = lookWallpaper(look);
    if (src) update['config/bgUrl'] = src;
    else if (!look.wall) update['config/bgUrl'] = '';
    window.trackSave(() => window.db.ref().update(update), {
        note: look.wall && !src ? 'Colours applied. The wallpaper for this look was removed from the gallery.' : ''
    });
};

window.removeLook = function(id) {
    const look = themeConfig.savedLooks[id];
    window.trackSave(() => window.db.ref('config/savedLooks/' + id).remove(), {
        note: `"${look.name}" removed.`,
        undo: () => window.trackSave(() => window.db.ref('config/savedLooks/' + id).set(look))
    });
};


// --- 5. DRAWING THE THEME PANEL ---
function makeTile(className, label, onUse, onRemove) {
    const tile = document.createElement('div');
    tile.className = className;
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'tile-use';
    use.setAttribute('aria-label', label);
    use.title = label;
    use.onclick = onUse;
    tile.appendChild(use);
    if (onRemove) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'tile-del';
        del.setAttribute('aria-label', 'Remove ' + label);
        del.title = 'Remove';
        del.textContent = '\u00d7';
        del.onclick = onRemove;
        tile.appendChild(del);
    }
    return tile;
}

function renderSwatches() {
    const presets = document.getElementById('st-swatches'), mine = document.getElementById('st-my-swatches');
    if (!presets || !mine) return;
    const draw = (box, colors, removable) => box.replaceChildren(...colors.map(c => {
        const active = currentThemeMode !== 'party' && c.toLowerCase() === currentThemeColor.toLowerCase();
        const tile = makeTile('swatch' + (active ? ' active' : ''), c, () => window.setThemeColor(c), removable ? () => window.removeCustomColor(c) : null);
        tile.style.setProperty('--swatch', c);
        return tile;
    }));
    const custom = Object.values(themeConfig.savedColors || {}).filter(Boolean);
    draw(presets, themeColors, false);
    draw(mine, custom, true);
    document.getElementById('st-my-colors').hidden = !custom.length;
}

let galleryKey = '';
function renderGallery() {
    const box = document.getElementById('saved-bg-list');
    if (!box) return;
    const list = wallpaperList(), active = themeConfig.bgUrl || '';
    const key = list.map(wallpaperId).join() + '|' + wallpaperId(active);
    if (key === galleryKey) return;                 // nothing changed, keep the pictures as they are
    galleryKey = key;

    const none = makeTile('saved-thumb no-wall' + (active ? '' : ' active'), 'No wallpaper', () => window.selectWallpaper(''));
    none.querySelector('.tile-use').textContent = 'None';
    box.replaceChildren(none, ...list.map((src, i) => {
        const tile = makeTile('saved-thumb' + (src === active ? ' active' : ''), 'wallpaper ' + (i + 1),
            () => window.selectWallpaper(src), () => window.removeWallpaper(src));
        tile.style.backgroundImage = cssUrl(src);
        return tile;
    }));
}

function renderLooks() {
    const box = document.getElementById('st-looks');
    if (!box) return;
    const looks = Object.entries(themeConfig.savedLooks || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
    const wallNow = wallpaperId(themeConfig.bgUrl || '');
    box.replaceChildren(...looks.map(([id, look]) => {
        const active = look.color === currentThemeColor && (look.mode || 'static') === currentThemeMode && look.wall === wallNow
            && (look.bgColor || '#000000') === (themeConfig.bgColor || '#000000') && (look.bgTint || 0) === (Number(themeConfig.bgTint) || 0);
        const tile = makeTile('look-tile' + (active ? ' active' : ''), look.name || 'Look', () => window.applyLook(id), () => window.removeLook(id));
        const src = lookWallpaper(look);
        tile.style.backgroundColor = look.bgColor || '#000';
        if (src) tile.style.backgroundImage = cssUrl(src);
        tile.style.setProperty('--swatch', look.mode === 'party' ? 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)' : look.color);
        const name = document.createElement('span');
        name.className = 'look-name';
        name.textContent = look.name || 'Look';
        tile.querySelector('.tile-use').appendChild(name);
        return tile;
    }));
    document.getElementById('st-looks-empty').hidden = looks.length > 0;
}

window.db.ref('config').on('value', snap => {
    themeConfig = snap.val() || {};
    applyBackground(themeConfig.bgUrl, themeConfig.bgColor, themeConfig.bgTint);

    const color = document.getElementById('st-bg-color'), tint = document.getElementById('st-bg-tint');
    if (color) color.value = /^#[0-9a-f]{6}$/i.test(themeConfig.bgColor || '') ? themeConfig.bgColor : '#000000';
    if (tint) {
        tint.value = Number(themeConfig.bgTint) || 0;
        document.getElementById('st-bg-tint-val').textContent = tint.value + '%';
    }
    renderSwatches();
    renderGallery();
    renderLooks();
});


// --- 6. SETTINGS WINDOW ---
window.switchSettingsTab = function(tabName) {
    document.querySelectorAll('#settings-modal .st-panel').forEach(p => p.classList.toggle('active', p.id === 'st-panel-' + tabName));
    document.querySelectorAll('#settings-modal .st-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
};

window.toggleSettings = function() {
    const el = document.getElementById('settings-modal');
    const open = el.style.display !== 'flex';
    el.style.display = open ? 'flex' : 'none';
    if (open) {
        if (window.updateIdentityUI) window.updateIdentityUI();
        window.switchSettingsTab('theme');
        renderSaveState();
    }
};

window.toggleFullScreen = function() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(e => console.log(e.message));
    else if (document.exitFullscreen) document.exitFullscreen();
};
