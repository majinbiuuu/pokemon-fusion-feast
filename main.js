/* main.js */
/* Entry point: Initializers, Global Event Listeners, and Auto-Labeling */

const mainDb = firebase.database(); // Local ref
window.lastTopVol = 100; // Track last volume for unmuting

/* --- UI SFX (Generator + Column Drop) --- */
let uiSfxCtx = null;
const UI_SFX_MASTER = 7; // Match play.html SFX_MASTER

function getUiSfxCtx() {
    if (!uiSfxCtx) uiSfxCtx = new (window.AudioContext || window.webkitAudioContext)();
    return uiSfxCtx;
}

function createUiNoiseBuffer(duration = 0.15) {
    const ctx = getUiSfxCtx();
    const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * duration)), ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }

    return buffer;
}

function playUiTone({ freq = 440, type = 'sine', when = 0, dur = 0.08, gain = 0.04, slideTo = null }) {
    const ctx = getUiSfxCtx();
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);

    if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, when + dur);
    }

    const outGain = Math.max(0.0001, gain * UI_SFX_MASTER);

    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(outGain, when + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(when);
    osc.stop(when + dur + 0.02);
}

function playUiNoiseBurst({ when = 0, dur = 0.08, gain = 0.015, highpass = 900 }) {
    const ctx = getUiSfxCtx();
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();

    src.buffer = createUiNoiseBuffer(dur);
    filter.type = 'highpass';
    filter.frequency.value = highpass;

    const outGain = Math.max(0.0001, gain * UI_SFX_MASTER);

    amp.gain.setValueAtTime(outGain, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    src.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);

    src.start(when);
    src.stop(when + dur + 0.01);
}

function playUiSfxNow(name) {
    const ctx = getUiSfxCtx();
    const t = ctx.currentTime + 0.01;

    if (name === 'generator_roll') {
        playUiNoiseBurst({ when: t, dur: 0.016, gain: 0.003, highpass: 1500 });
        playUiTone({ freq: 760, type: 'square', when: t, dur: 0.030, gain: 0.010, slideTo: 980 });
        playUiTone({ freq: 980, type: 'triangle', when: t + 0.030, dur: 0.050, gain: 0.012, slideTo: 1280 });
        playUiTone({ freq: 1310, type: 'triangle', when: t + 0.075, dur: 0.080, gain: 0.013, slideTo: 1560 });
        return;
    }

    if (name === 'column_drop') {
        playUiNoiseBurst({ when: t, dur: 0.012, gain: 0.0025, highpass: 1400 });
        playUiTone({ freq: 520, type: 'triangle', when: t, dur: 0.035, gain: 0.010, slideTo: 430 });
        playUiTone({ freq: 690, type: 'sine', when: t + 0.012, dur: 0.055, gain: 0.007, slideTo: 560 });
    }

        if (name === 'column_remove') {
        playUiNoiseBurst({ when: t, dur: 0.014, gain: 0.0022, highpass: 1800 });
        playUiTone({ freq: 680, type: 'triangle', when: t, dur: 0.030, gain: 0.009, slideTo: 420 });
        playUiTone({ freq: 430, type: 'sine', when: t + 0.018, dur: 0.050, gain: 0.006, slideTo: 260 });
        return;
    }
}

window.playUiSfx = function(name) {
    const ctx = getUiSfxCtx();

    if (ctx.state === 'suspended') {
        ctx.resume().then(() => playUiSfxNow(name));
        return;
    }

    playUiSfxNow(name);
};

window.uiSfxClientId = window.uiSfxClientId || ('uisfx-' + Math.random().toString(36).slice(2) + Date.now());
window.lastUiSfxId = null;
window.uiSfxReady = false;

window.emitUiSfx = function(name) {
    if (!name) return;

    const payload = {
        id: 'uisfx-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
        sound: name,
        sourceId: window.uiSfxClientId,
        timestamp: Date.now()
    };

    window.lastUiSfxId = payload.id;
    window.playUiSfx(name);
    mainDb.ref('uiSfx').set(payload);
};

mainDb.ref('uiSfx').on('value', snap => {
    const payload = snap.val();

    if (!window.uiSfxReady) {
        window.uiSfxReady = true;
        if (payload && payload.id) window.lastUiSfxId = payload.id;
        return;
    }

    if (!payload || !payload.id || payload.id === window.lastUiSfxId) return;

    window.lastUiSfxId = payload.id;
    window.playUiSfx(payload.sound);
});

/* --- 0. FORCE INJECT STYLES (Fixed Glow to Match Global Theme) --- */
const nameOverlayStyle = document.createElement('style');
nameOverlayStyle.innerHTML = `
    .slot { position: relative !important; }
    .slot-overlay-name {
        position: absolute; 
        bottom: 6px; 
        left: 0; 
        width: 100%;
        text-align: center; 
        font-size: 0.8rem; 
        font-weight: 600;
        text-transform: uppercase; 
        color: #fff; 
        pointer-events: none; 
        z-index: 10;
        white-space: nowrap; 
        overflow: hidden; 
        text-overflow: ellipsis;
        padding: 0 4px;
        font-family: 'Segoe UI', sans-serif;
        
        /* STRONG NEON GLOW USING GLOBAL THEME COLOR */
        text-shadow: 
            0 0 3px var(--theme-green, #00ff9d), 
            0 0 5px var(--theme-green, #00ff9d),
            0 0 10px var(--theme-green, #00ff9d),
            -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000;
    }
`;
document.head.appendChild(nameOverlayStyle);


/* --- 1. UNIVERSAL SMOGON DATA LOADER (All Gens) --- */
window.smogonData = {};
const GENS_TO_LOAD = ['gen9', 'gen8', 'gen7']; 

Promise.all(
    GENS_TO_LOAD.map(gen => 
        fetch(`https://pkmn.github.io/smogon/data/sets/${gen}.json`)
        .then(res => res.json())
        .then(data => ({ gen, data }))
    )
).then(results => {
    results.forEach(({ gen, data }) => {
        for (const [pokemon, formats] of Object.entries(data)) {
            if (!window.smogonData[pokemon]) {
                window.smogonData[pokemon] = formats;
            } else {
                window.smogonData[pokemon] = { ...formats, ...window.smogonData[pokemon] };
            }
        }
    });
    console.log("Universal Smogon Sets Loaded!");
}).catch(err => console.error("Failed to load Smogon sets", err));


// --- 2. GLOBAL MESSAGE LISTENER (Cross-Iframe Comms) ---
window.addEventListener('message', (event) => {
    // Theme Request
    if(event.data && event.data.type === 'REQUEST_THEME') {
        const c = window.currentAccent || '#00ff9d';
        if(event.source) event.source.postMessage({ type: 'THEME_UPDATE', color: c }, '*');
    }

    

    // Winner celebration from Play iframe
    if (event.data && event.data.type === 'WINNER_CELEBRATION') {
        window.runWinnerCelebration(event.data.winner, event.data.color);
    }
    
    // Clear Columns
    if (event.data && event.data.type === 'requestClearCols') {
        window.clearCol('alb'); 
        window.clearCol('biu');
    }
    
    // Generator Drop Return Logic
    if (event.data && event.data.type === 'GENERATOR_DROP') {
        window.handleReturnLogic();
    }

    if (event.data && event.data.type === 'PLAY_UI_SFX' && event.data.sound) {
    window.emitUiSfx(event.data.sound);
}

    // Volume Sync
        if (event.data && event.data.type === 'UPDATE_TOP_VOL') {
        const numeric = Math.max(0, Math.min(100, parseInt(event.data.value, 10) || 0));
        const slider = document.getElementById('top-vol-slider');
        if (slider) slider.value = numeric;
        localStorage.setItem('music_vol', String(numeric));
        if (window.updateTopVolIcon) window.updateTopVolIcon(numeric);
        if (numeric > 0) window.lastTopVol = numeric;
    }

    // TRACK SYNC
    if (event.data && event.data.type === 'TRACK_UPDATE') {
        window.updateMiniPlayerArt(event.data.img, event.data.title);
    }

    // PLAY STATE SYNC
    if (event.data && event.data.type === 'PLAYER_STATE') {
        const btn = document.getElementById('top-play-btn');
        if(btn) {
            btn.innerHTML = (event.data.state === 'playing') 
                ? '<span class="material-icons">pause</span>' 
                : '<span class="material-icons">play_arrow</span>';
            btn.setAttribute('aria-label', event.data.state === 'playing' ? 'Pause' : 'Play');
        }
    }

    // Auto-Population
    if (event.data && event.data.type === 'POPULATE_SLOTS') {
        if(window.populateColumnSlots) {
            window.populateColumnSlots(event.data.targetCol, event.data.pokemonList);
        }
    }

    // Interaction Reporting
    if (event.data && event.data.type === 'INTERACTION_REPORT') {
        if(window.myRole === 'spectator') return;
        mainDb.ref('presence/' + window.myRole + '/interaction').set({
            id: event.data.id,
            action: event.data.action,
            timestamp: Date.now()
        });
    }
});
window.runWinnerCelebration = function(winnerName, color) {
    const winnerColor = color || getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#00ff9d';

    document.body.style.setProperty('--winner-dance-color', winnerColor);

    let banner = document.getElementById('winner-banner');
    if (!banner) {
        banner = document.createElement('div');
        banner.id = 'winner-banner';
        banner.className = 'winner-banner';
        document.body.appendChild(banner);
    }

    banner.style.setProperty('--winner-dance-color', winnerColor);
    banner.innerText = `Winner: ${winnerName}`;

    document.body.classList.remove('winner-celebrating');
    void document.body.offsetWidth;
    document.body.classList.add('winner-celebrating');

    banner.style.display = 'block';

    clearTimeout(window._winnerBannerTimer);
    clearTimeout(window._winnerDanceTimer);

    window._winnerBannerTimer = setTimeout(() => {
        banner.style.display = 'none';
    }, 2600);

    window._winnerDanceTimer = setTimeout(() => {
        document.body.classList.remove('winner-celebrating');
    }, 4800);
};

// --- 3. INITIALIZATION ON LOAD ---
document.addEventListener('DOMContentLoaded', function() {
    if(window.initSlots) {
        window.initSlots('slots-alb'); 
        window.initSlots('slots-biu'); 
    }
    if(window.initPresenceSystem) window.initPresenceSystem();
    if(window.toggleCollapse) window.toggleCollapse(); 
    if(window.toggleCenterCollapse) window.toggleCenterCollapse(); 
    
    mainDb.ref('library').on('value', snap => {
        window.appData = snap.val() || {};
        ['frame-play', 'frame-gen', 'frame-battle'].forEach(id => {
            let el = document.getElementById(id);
            if(el && el.contentWindow) { try { el.contentWindow.appData = window.appData; } catch(e) {} }
        });
    });

    // --- AUTO-LABELER (Updated Cleaner) ---
    const observeColumn = (colId) => {
        const container = document.getElementById(colId);
        if (!container) return;

        // Run once on load for existing items
        container.querySelectorAll('.slot.filled img').forEach(img => addLabelToSlot(img.parentElement, img));

        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                mutation.addedNodes.forEach((node) => {
                    if (node.tagName === 'IMG') {
                        addLabelToSlot(node.parentElement, node);
                    }
                    if (node.nodeType === 1 && (node.classList.contains('filled') || node.querySelector('img'))) {
                        const img = node.tagName === 'IMG' ? node : node.querySelector('img');
                        if (img) addLabelToSlot(img.parentElement, img);
                    }
                });
            });
        });

        observer.observe(container, { childList: true, subtree: true });
    };

    const addLabelToSlot = (slot, img) => {
        if (!slot || !img) return;
        if (slot.querySelector('.slot-overlay-name')) return;

        let rawName = img.dataset.name || img.alt;
        if (!rawName) {
            const srcParts = img.src.split('/');
            const file = srcParts[srcParts.length - 1];
            // REMOVE .gif, .png, .jpg, .webp
            rawName = file.replace(/\.(gif|png|jpg|jpeg|webp)$/i, '').replace(/-/g, ' ');
        }
        
        const nameDiv = document.createElement('div');
        nameDiv.className = 'slot-overlay-name';
        nameDiv.innerText = rawName;
        
        slot.style.position = 'relative'; 
        slot.appendChild(nameDiv);
    };

    // 0 is a valid saved volume (muted), so only fall back to 100 when nothing usable is stored
    const storedVol = parseInt(localStorage.getItem('music_vol'), 10);
    const savedVol = Number.isNaN(storedVol) ? 100 : Math.max(0, Math.min(100, storedVol));
    const topSlider = document.getElementById('top-vol-slider');

    if (topSlider) {
        topSlider.value = savedVol;
        window.lastTopVol = savedVol > 0 ? savedVol : 100;
        if (window.updateTopVolIcon) window.updateTopVolIcon(savedVol);
    }

    const musicFrame = document.getElementById('frame-music');
    if (musicFrame) {
        musicFrame.addEventListener('load', () => {
            window.sendVolume(savedVol);
        }, { once: true });
    }

    initVolumePopover();

    observeColumn('slots-alb');
    observeColumn('slots-biu');
});

// --- 4. MEDIA CONTROLS ---

// Mini player thumbnail. There is no text in the player, so the song name lives in the tooltip.
window.updateMiniPlayerArt = function(img, title) {
    const widget = document.getElementById('np-widget');
    const imgEl = document.getElementById('np-img-top');
    const art = document.getElementById('np-art');
    if (!widget || !imgEl) return;

    if (art) art.title = img && title ? `${title} (open Music)` : 'Open Music';
    if (!img) {
        widget.classList.remove('has-art');
        imgEl.removeAttribute('src');
        return;
    }
    if (imgEl.getAttribute('src') === img) return;
    imgEl.onload = () => widget.classList.add('has-art');
    imgEl.onerror = () => widget.classList.remove('has-art');
    imgEl.src = img;
};

window.openMusicTab = function() {
    const tab = document.querySelector('.tab[data-id="tab-music"]');
    if (tab) tab.click();
};

// Volume slider drops down on hover or keyboard focus, and stays open while it is being dragged.
function initVolumePopover() {
    const wrap = document.getElementById('top-vol');
    const slider = document.getElementById('top-vol-slider');
    if (!wrap || !slider) return;

    let closeTimer = null, inside = false, dragging = false;
    const open = () => { clearTimeout(closeTimer); wrap.classList.add('open'); };
    const closeSoon = () => {
        clearTimeout(closeTimer);
        closeTimer = setTimeout(() => {
            if (!inside && !dragging) wrap.classList.remove('open');
        }, 220);
    };

    wrap.addEventListener('pointerenter', () => { inside = true; open(); });
    wrap.addEventListener('pointerleave', () => { inside = false; closeSoon(); });
    slider.addEventListener('pointerdown', () => { dragging = true; });
    ['pointerup', 'pointercancel'].forEach(evt => window.addEventListener(evt, () => {
        if (!dragging) return;
        dragging = false;
        closeSoon();
    }));
    wrap.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) open(); });
    wrap.addEventListener('focusout', closeSoon);

    // Scroll over the icon or the slider to nudge the volume
    wrap.addEventListener('wheel', e => {
        e.preventDefault();
        window.sendVolume(Number(slider.value) + (e.deltaY < 0 ? 5 : -5));
    }, { passive: false });
}

window.mediaAction = function(action) {
    const frame = document.getElementById('frame-music');
    if(frame && frame.contentWindow) {
        frame.contentWindow.postMessage({ type: 'mediaControl', action: action }, '*');
    }
};

window.sendVolume = function(val) {
    const numeric = Math.max(0, Math.min(100, parseInt(val, 10) || 0));
    localStorage.setItem('music_vol', String(numeric));

    const frame = document.getElementById('frame-music');
    if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage({ type: 'setVolume', value: numeric }, '*');
    }

    if (window.updateTopVolIcon) window.updateTopVolIcon(numeric);
    if (numeric > 0) window.lastTopVol = numeric;
};

window.toggleTopMute = function() {
    const slider = document.getElementById('top-vol-slider');
    let current = slider.value;
    if (current > 0) {
        window.lastTopVol = current;
        slider.value = 0;
        window.sendVolume(0);
    } else {
        let restore = window.lastTopVol || 100;
        slider.value = restore;
        window.sendVolume(restore);
    }
};

window.updateTopVolIcon = function(val) {
    // Keep the slider and its filled part in step, wherever the change came from
    const slider = document.getElementById('top-vol-slider');
    if (slider) {
        if (Number(slider.value) !== Number(val)) slider.value = val;
        slider.style.setProperty('--vol', val + '%');
    }
    const icon = document.getElementById('top-vol-icon');
    if(!icon) return;
    if(val == 0) icon.innerText = "volume_off";
    else if(val < 50) icon.innerText = "volume_down";
    else icon.innerText = "volume_up";
};

// --- 5. SLOT POPULATION & EXPORT ---

// pokemondb sprite slug: "Mr. Mime" -> mr-mime, "Type: Null" -> type-null, female/male symbols -> -f/-m, accents stripped
function toPokemonDbSlug(name) {
    return String(name || '')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/\u2640/g, '-f').replace(/\u2642/g, '-m')
        .replace(/['\u2019.:%]/g, '')
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

// Smogon set fields can be arrays of alternatives (["Leftovers", "Rocky Helmet"]). Take the first option.
function firstOption(v) {
    return Array.isArray(v) ? firstOption(v[0]) : v;
}

const SHOWDOWN_STAT_LABELS = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };

window.populateColumnSlots = async function(colSuffix, pokemonList) {
    const colId = 'slots-' + colSuffix;
    const container = document.getElementById(colId);
    if (!container) return;

    const emptySlots = Array.from(container.querySelectorAll('.slot:not(.filled)'));
    if (emptySlots.length < pokemonList.length) {
        alert(`Not enough slots in ${colSuffix.toUpperCase()}! Need ${pokemonList.length}.`);
        return;
    }

    for (let i = 0; i < pokemonList.length; i++) {
        const slot = emptySlots[i];
        const rawName = pokemonList[i];
        
        slot.innerText = "..."; 
        
        try {
            const cleanName = toPokemonDbSlug(rawName);
            const imgUrl = `https://img.pokemondb.net/sprites/home/normal/${cleanName}.png`;
            
            const img = document.createElement('img');
            img.src = imgUrl;
            img.classList.add('slot-img');
            img.alt = rawName; 
            img.dataset.name = rawName; 
            
            let buildData = null;
            if (window.smogonData && window.smogonData[rawName]) {
                const availableFormats = window.smogonData[rawName];
                const formatKeys = Object.keys(availableFormats);
                if (formatKeys.length > 0) {
                    let bestFormat = formatKeys.find(k => k.toLowerCase().includes('natdex')) 
                                  || formatKeys.find(k => k.toLowerCase().includes('ou'))
                                  || formatKeys[0];
                    const formatSets = availableFormats[bestFormat] || {};
                    const setNames = Object.keys(formatSets);
                    if (setNames.length > 0) {
                        const setName = setNames[0]; 
                        const rawSet = formatSets[setName] || {};
                        // Copy instead of mutating the shared smogonData cache
                        buildData = {
                            moves: (rawSet.moves || []).map(firstOption).filter(Boolean),
                            item: firstOption(rawSet.item) || '',
                            ability: firstOption(rawSet.ability) || '',
                            nature: firstOption(rawSet.nature) || '',
                            evs: firstOption(rawSet.evs) || {},
                            teraType: firstOption(rawSet.teratypes || rawSet.teraType) || '',
                            format: bestFormat,
                            setName: setName
                        };
                    }
                }
            }

            if (buildData) {
                img.dataset.hasBuild = "true";
                img.dataset.moves = JSON.stringify(buildData.moves || []);
                img.dataset.item = buildData.item || "";
                img.dataset.ability = buildData.ability || "";
                img.dataset.nature = buildData.nature || "";
                img.dataset.evs = JSON.stringify(buildData.evs || {});
                img.dataset.tera = buildData.teraType || "";
                img.title = `Set: ${buildData.setName} (${buildData.format})`;
            } else {
                img.dataset.hasBuild = "false";
                img.title = "No competitive data found";
            }

            slot.innerHTML = '';
            slot.appendChild(img);
            
            // Manual label addition (Observer will catch it anyway, but this is faster)
            const nameDiv = document.createElement('div');
            nameDiv.className = 'slot-overlay-name';
            nameDiv.innerText = rawName;
            slot.appendChild(nameDiv);

            slot.classList.add('filled');
        } catch (error) {
            console.error(error);
            slot.innerText = "Err";
        }
    }
};

window.exportTeamToClipboard = function(colSuffix) {
    const colId = 'slots-' + colSuffix;
    const container = document.getElementById(colId);
    if (!container) return;

    let exportText = "";
    const filledSlots = container.querySelectorAll('.slot.filled img');
    filledSlots.forEach(img => {
        const name = img.dataset.name || img.alt || "Pokemon";
        if (img.dataset.hasBuild === "true") {
            const item = img.dataset.item ? ` @ ${img.dataset.item}` : "";
            const ability = img.dataset.ability ? `Ability: ${img.dataset.ability}` : "";
            const nature = img.dataset.nature ? `${img.dataset.nature} Nature` : "";
            const moves = JSON.parse(img.dataset.moves || "[]");
            const evsObj = JSON.parse(img.dataset.evs || "{}");
            
            let evsLine = "";
            let evParts = [];
            for (const [stat, val] of Object.entries(evsObj)) {
                if (!val) continue;
                evParts.push(`${val} ${SHOWDOWN_STAT_LABELS[stat.toLowerCase()] || stat}`);
            }
            if (evParts.length > 0) evsLine = `EVs: ${evParts.join(' / ')}`;

            exportText += `${name}${item}\n`;
            if(ability) exportText += `${ability}\n`;
            if(img.dataset.tera) exportText += `Tera Type: ${img.dataset.tera}\n`;
            if(evsLine) exportText += `${evsLine}\n`;
            if(nature) exportText += `${nature}\n`;
            moves.forEach(move => exportText += `- ${move}\n`);
        } else {
            exportText += `${name} (No Set Found)\n`;
        }
        exportText += "\n";
    });

    navigator.clipboard.writeText(exportText).then(() => {
        alert(`Team for ${colSuffix.toUpperCase()} copied to clipboard!`);
    }).catch(err => {
        console.warn('Clipboard write failed', err);
        if (window.showCopyFallback) window.showCopyFallback(exportText);
        else alert('Copy failed. Check the console for the team text.');
    });
};

window.sideColumnsPopout = null;

window.openSideColumnsPopout = function() {
   const width = Math.min(
    window.screen.availWidth - 40,
    Math.max(980, Math.floor(window.screen.availWidth * 0.78))
);

const height = Math.min(
    window.screen.availHeight - 80,
    Math.max(820, Math.floor(window.screen.availHeight * 0.88))
);

    const left = Math.max(40, window.screenX + Math.round((window.outerWidth - width) / 2));
    const top = Math.max(40, window.screenY + 40);

    const features = [
        `width=${width}`,
        `height=${height}`,
        `left=${left}`,
        `top=${top}`,
        'resizable=yes',
        'scrollbars=no'
    ].join(',');

    if (window.sideColumnsPopout && !window.sideColumnsPopout.closed) {
        window.sideColumnsPopout.focus();
        return;
    }

    const pop = window.open('columns-popout.html', 'sideColumnsPopout', features);

    if (!pop) {
        window.open('columns-popout.html', '_blank');
        return;
    }

    window.sideColumnsPopout = pop;
    pop.focus();
};