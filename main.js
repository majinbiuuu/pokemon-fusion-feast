/* main.js */
/* Entry point: Initializers, Sounds, and Global Event Listeners */

const mainDb = firebase.database(); // Local ref
window.lastTopVol = 100; // Track last volume for unmuting

/* --- UI SFX (Score Card, Columns, Drag & Drop, Generator) --- */
/* All sounds are made here, there are no audio files.
   Change UI_SFX_VOLUME to make every one of them louder or quieter. */
const UI_SFX_VOLUME = 0.55;
let uiSfxCtx = null;
let uiSfxBus = null;

function getUiSfxCtx() {
    if (uiSfxCtx) return uiSfxCtx;
    const ctx = uiSfxCtx = new (window.AudioContext || window.webkitAudioContext)();

    // sounds -> volume -> limiter -> speakers, plus a little room echo so they are not dry beeps
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 6;
    limiter.connect(ctx.destination);

    uiSfxBus = ctx.createGain();
    uiSfxBus.gain.value = UI_SFX_VOLUME;
    uiSfxBus.connect(limiter);

    const length = Math.floor(ctx.sampleRate * 0.7);
    const room = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
        const data = room.getChannelData(ch);
        for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3.2);
    }
    const echo = ctx.createConvolver(), echoLevel = ctx.createGain();
    echo.buffer = room;
    echoLevel.gain.value = 0.16;
    uiSfxBus.connect(echo).connect(echoLevel).connect(limiter);
    return ctx;
}

function playUiTone({ freq = 440, type = 'sine', when = 0, dur = 0.08, gain = 0.1, slideTo = null, attack = 0.005 }) {
    const ctx = getUiSfxCtx();
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, when + dur);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(gain, when + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(amp).connect(uiSfxBus);
    osc.start(when);
    osc.stop(when + dur + 0.02);
}

// Filtered noise: short = click, long with a moving filter = whoosh
function playUiNoise({ when = 0, dur = 0.08, gain = 0.05, filter = 'highpass', freq = 900, slideTo = null, q = 0.8, attack = 0.002 }) {
    const ctx = getUiSfxCtx();
    const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * dur)), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource(), shape = ctx.createBiquadFilter(), amp = ctx.createGain();
    src.buffer = buffer;
    shape.type = filter;
    shape.Q.value = q;
    shape.frequency.setValueAtTime(freq, when);
    if (slideTo) shape.frequency.exponentialRampToValueAtTime(slideTo, when + dur);
    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(gain, when + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(shape).connect(amp).connect(uiSfxBus);
    src.start(when);
}

// Small bell: a soft body with quieter overtones that die away faster
function playUiBell(freq, when, gain = 0.2, dur = 0.4) {
    playUiTone({ freq, when, dur, gain });
    playUiTone({ freq: freq * 2, when, dur: dur * 0.55, gain: gain * 0.35 });
    playUiTone({ freq: freq * 3.01, when, dur: dur * 0.25, gain: gain * 0.16 });
}

function playUiThump(when, gain = 0.3, from = 150, to = 55, dur = 0.12) {
    playUiTone({ freq: from, slideTo: to, when, dur, gain, attack: 0.003 });
}

// Notes that always sound good together, so counting up plays a rising tune
const UI_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const uiNote = (step, base = 523.25) => base * Math.pow(2, UI_SCALE[((step % 10) + 10) % 10] / 12);

const UI_SOUNDS = {
    // ---------- score card (step = the new score) ----------
    score_add(t, step) {
        const tens = step > 0 && step % 10 === 0;
        const note = tens ? 523.25 : uiNote(step - 1);
        playUiNoise({ when: t, dur: 0.02, gain: 0.05, freq: 3500 });
        playUiThump(t, 0.28);
        playUiBell(note, t, 0.17, 0.22);
        playUiBell(note * 1.5, t + 0.075, 0.2, 0.5);
        if (tens) {                                         // 10, 20, 30... get a longer run
            playUiBell(note * 2, t + 0.15, 0.2, 0.55);
            playUiBell(note * 2.52, t + 0.225, 0.18, 0.6);
            playUiBell(note * 3, t + 0.3, 0.18, 0.9);
        }
    },
    score_sub(t, step) {
        const note = uiNote(step, 392);
        playUiNoise({ when: t, dur: 0.16, gain: 0.05, filter: 'bandpass', freq: 1400, slideTo: 260 });
        playUiTone({ freq: note, when: t, dur: 0.12, gain: 0.17, type: 'triangle' });
        playUiTone({ freq: note * 0.75, slideTo: note * 0.7, when: t + 0.085, dur: 0.24, gain: 0.19, type: 'triangle' });
        playUiThump(t + 0.085, 0.2, 110, 48, 0.16);
    },
    score_empty(t) {                                        // already at 0
        playUiThump(t, 0.24, 120, 70, 0.07);
        playUiThump(t + 0.09, 0.2, 105, 60, 0.08);
    },

    // ---------- drag & drop ----------
    column_pick(t) {
        playUiNoise({ when: t, dur: 0.13, gain: 0.07, filter: 'bandpass', freq: 500, slideTo: 2600, attack: 0.03 });
        playUiTone({ freq: 300, slideTo: 620, when: t, dur: 0.09, gain: 0.16 });
    },
    column_hover(t, step) {
        playUiTone({ freq: uiNote(step, 880), when: t, dur: 0.045, gain: 0.05 });
    },
    column_drop(t, step) {                                  // step = how many are in the column now
        playUiThump(t, 0.42, 190, 58, 0.13);
        playUiNoise({ when: t, dur: 0.03, gain: 0.1, filter: 'bandpass', freq: 2200 });
        playUiBell(uiNote(step - 1), t + 0.03, 0.13 + step * 0.012, 0.3 + step * 0.04);
    },
    column_full(t) {
        playUiThump(t, 0.5, 200, 42, 0.3);
        playUiNoise({ when: t, dur: 0.7, gain: 0.07, filter: 'bandpass', freq: 700, slideTo: 7000, attack: 0.25 });
        [1, 1.26, 1.5, 2].forEach((m, i) => playUiBell(523.25 * m, t + 0.03 + i * 0.075, 0.17, 0.5));
        [1, 1.26, 1.5, 2, 3].forEach(m => playUiBell(523.25 * m, t + 0.38, 0.1, 1.1));
        playUiThump(t + 0.38, 0.4, 130, 40, 0.3);
    },
    column_swap(t) {
        playUiTone({ freq: 420, slideTo: 840, when: t, dur: 0.11, gain: 0.13 });
        playUiTone({ freq: 840, slideTo: 420, when: t + 0.07, dur: 0.11, gain: 0.13 });
        playUiThump(t + 0.12, 0.34, 170, 60, 0.11);
        playUiNoise({ when: t + 0.12, dur: 0.025, gain: 0.07, filter: 'bandpass', freq: 2000 });
    },
    column_remove(t) {
        playUiNoise({ when: t, dur: 0.2, gain: 0.09, filter: 'bandpass', freq: 2800, slideTo: 350, attack: 0.02 });
        playUiTone({ freq: 700, slideTo: 230, when: t, dur: 0.17, gain: 0.14 });
        playUiTone({ freq: 340, slideTo: 760, when: t + 0.16, dur: 0.06, gain: 0.12 });     // pop
    },
    column_clear(t) {
        playUiNoise({ when: t, dur: 0.42, gain: 0.11, filter: 'bandpass', freq: 3600, slideTo: 220, attack: 0.04 });
        [5, 4, 3, 2, 1, 0].forEach((s, i) => playUiTone({ freq: uiNote(s, 440), when: t + i * 0.045, dur: 0.1, gain: 0.09, type: 'triangle' }));
        playUiThump(t + 0.28, 0.32, 120, 42, 0.2);
    },
    column_cancel(t) {
        playUiNoise({ when: t, dur: 0.15, gain: 0.045, filter: 'bandpass', freq: 1500, slideTo: 420, attack: 0.02 });
        playUiTone({ freq: 430, slideTo: 260, when: t, dur: 0.13, gain: 0.1 });
        playUiThump(t + 0.17, 0.16, 130, 75, 0.07);
    },

    // ---------- generator ----------
    generator_roll(t) {
        playUiNoise({ when: t, dur: 0.016, gain: 0.04, freq: 1500 });
        playUiTone({ freq: 760, type: 'square', when: t, dur: 0.030, gain: 0.10, slideTo: 980 });
        playUiTone({ freq: 980, type: 'triangle', when: t + 0.030, dur: 0.050, gain: 0.13, slideTo: 1280 });
        playUiTone({ freq: 1310, type: 'triangle', when: t + 0.075, dur: 0.080, gain: 0.14, slideTo: 1560 });
    }
};

window.playUiSfx = function(name, opts) {
    const sound = UI_SOUNDS[name];
    if (!sound) return;
    const ctx = getUiSfxCtx();
    const play = () => sound(ctx.currentTime + 0.005, Number(opts && opts.step) || 0);
    if (ctx.state === 'suspended') ctx.resume().then(play);
    else play();
};

window.uiSfxClientId = window.uiSfxClientId || ('uisfx-' + Math.random().toString(36).slice(2) + Date.now());
window.lastUiSfxId = null;
window.uiSfxReady = false;

// Plays a sound here and on the other player's screen
window.emitUiSfx = function(name, opts) {
    if (!name) return;

    const payload = {
        id: 'uisfx-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
        sound: name,
        step: Number(opts && opts.step) || 0,
        sourceId: window.uiSfxClientId,
        timestamp: Date.now()
    };

    window.lastUiSfxId = payload.id;
    window.playUiSfx(name, opts);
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
    window.playUiSfx(payload.sound, { step: payload.step });
});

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

    // ui-fx.js: full names on the score cards, fire behind the columns
    if (window.initFitNames) window.initFitNames('.ts-name');
    if (window.initColumnFx) {
        window.initColumnFx('col-alb', 'slots-alb');
        window.initColumnFx('col-biu', 'slots-biu');
    }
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
            
            // Name shown on hover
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