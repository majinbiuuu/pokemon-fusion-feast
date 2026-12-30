/* sync-manager.js */
/* Handles Firebase connection, Identity, and Global State Synchronization */

// --- 1. FIREBASE CONFIG ---
const firebaseConfig = {
  apiKey: "AIzaSyDz82Dp56EISYqk3hza3upJ2pAjsStgMKo",
  authDomain: "pokemon-masters-d153a.firebaseapp.com",
  databaseURL: "https://pokemon-masters-d153a-default-rtdb.firebaseio.com",
  projectId: "pokemon-masters-d153a",
  storageBucket: "pokemon-masters-d153a.firebasestorage.app",
  messagingSenderId: "67655442054",
  appId: "1:67655442054:web:705baa26ffda58b5d3fb07",
  measurementId: "G-LGW9RJZDP3"
};

if (!firebase.apps.length) {
  firebase.initializeApp(firebaseConfig);
}

// ESTABLISH GLOBAL DB CONNECTION TO PREVENT CONFLICTS
window.db = firebase.database();

// --- 2. GLOBAL STATE ---
window.appData = {};
window.scores = { alb: 0, biu: 0 };
window.syncLock = false;
window.playerColors = { p1: '#ff4444', p2: '#4488ff' };
window.myRole = localStorage.getItem('myRole') || 'spectator';

// --- 3. IDENTITY & PRESENCE LOGIC ---
var myId = localStorage.getItem('presenceId');
if (!myId) { 
    myId = Date.now().toString() + Math.random().toString().slice(2,5); 
    localStorage.setItem('presenceId', myId); 
}

var presenceRef = window.db.ref('presence');
var connectedRef = window.db.ref('.info/connected');

connectedRef.on('value', function(snap) {
    if (snap.val() === true) {
        var userRef = presenceRef.child('list/' + myId);
        userRef.onDisconnect().remove();
        userRef.set(true);
    }
});

presenceRef.child('list').on('value', function(snap) {
    var val = snap.val() || {};
    var count = Object.keys(val).length;
    document.getElementById('presence-count').innerHTML = `<i class="fas fa-users" style="font-size: 11px;"></i> ${count}`;
});

window.setIdentity = function(role) {
    if(window.myRole && window.myRole !== 'spectator') {
        window.db.ref('presence/' + window.myRole).remove();
        window.db.ref('presence/' + window.myRole).onDisconnect().cancel(); 
    }
    window.myRole = role;
    localStorage.setItem('myRole', role);
    updateIdentityUI();
    if(role !== 'spectator') {
        window.db.ref('presence/' + role).onDisconnect().remove();
        updatePresence();
    }
};

window.updateIdentityUI = function() {
    document.querySelectorAll('.who-btn').forEach(b => b.classList.remove('active'));
    const btn = document.getElementById('role-' + (window.myRole === 'spectator' ? 'spec' : window.myRole));
    if(btn) btn.classList.add('active');
};

window.updatePresence = function() {
    if(window.myRole === 'spectator') return;
    let currentTabId = document.querySelector('.tab.active') ? document.querySelector('.tab.active').dataset.id : 'tab-play';
    let tabShort = currentTabId.replace('tab-', '');
    window.db.ref('presence/' + window.myRole).update({ tab: tabShort, timestamp: Date.now() });
};

window.initPresenceSystem = function() {
    window.db.ref('presence').on('value', snap => {
        const p = snap.val() || {};
        const roles = ['p1', 'p2'];
        document.querySelectorAll('.tab-badges').forEach(el => el.innerHTML = '');
        roles.forEach(role => {
            if(role === window.myRole) return; 
            const data = p[role];
            if(!data) return;
            if(data.tab) {
                const targetTab = document.querySelector(`.tab[data-id="tab-${data.tab}"]`);
                if(targetTab) {
                    const badgeContainer = targetTab.querySelector('.tab-badges');
                    if(badgeContainer) {
                        const dot = document.createElement('div');
                        dot.className = `p-dot ${role}`;
                        dot.style.backgroundColor = window.playerColors[role] || (role==='p1'?'#ff4444':'#4488ff');
                        dot.style.color = dot.style.backgroundColor;
                        badgeContainer.appendChild(dot);
                    }
                }
            }
            if(data.interaction) {
                const frames = ['frame-battle', 'frame-play', 'frame-gen', 'frame-music', 'frame-hist', 'frame-lib'];
                frames.forEach(id => {
                    let el = document.getElementById(id);
                    if(el && el.contentWindow) {
                        el.contentWindow.postMessage({
                            type: 'PEER_INTERACTION',
                            role: role,
                            color: window.playerColors[role] || '#fff',
                            id: data.interaction.id,
                            action: data.interaction.action,
                            timestamp: data.interaction.timestamp
                        }, '*');
                    }
                });
            }
        });
    });
};

// --- 4. CONFIG SYNC ---
window.saveConfig = function(key, val) {
    const write = () => window.db.ref('config/' + key).set(val);
    return window.trackSave ? window.trackSave(write) : write();     // shows Saving / Saved in Settings
};

window.db.ref('config').on('value', snap => {
    const c = snap.val() || {};
    
    // Theme color now lives at /theme (see theme-manager.js) so desktop, mobile and popout share one source.
    
    const p1Name = c.p1Name || "ALB";
    const p1Color = c.p1Color || "#ff4444";
    window.playerColors.p1 = p1Color;
    document.documentElement.style.setProperty('--p1-color', p1Color);
    
    const p2Name = c.p2Name || "BIU";
    const p2Color = c.p2Color || "#4488ff";
    window.playerColors.p2 = p2Color;
    document.documentElement.style.setProperty('--p2-color', p2Color);

    if(document.getElementById('disp-p1-name')) {
        document.getElementById('disp-p1-name').innerText = p1Name;
        document.getElementById('disp-p1-name').style.color = p1Color;
    }
    if(document.getElementById('disp-p2-name')) {
        document.getElementById('disp-p2-name').innerText = p2Name;
        document.getElementById('disp-p2-name').style.color = p2Color;
    }

    if(document.activeElement !== document.getElementById('st-p1-name') && document.getElementById('st-p1-name')) 
        document.getElementById('st-p1-name').value = p1Name;
    if(document.getElementById('st-p1-color')) document.getElementById('st-p1-color').value = p1Color;

    if(document.activeElement !== document.getElementById('st-p2-name') && document.getElementById('st-p2-name')) 
        document.getElementById('st-p2-name').value = p2Name;
    if(document.getElementById('st-p2-color')) document.getElementById('st-p2-color').value = p2Color;

    ['frame-play', 'frame-gen', 'frame-music', 'frame-hist', 'frame-lib'].forEach(id => {
        let el = document.getElementById(id);
        if(el && el.contentWindow) el.contentWindow.postMessage({ type: 'CONFIG_UPDATE', p1Name, p1Color, p2Name, p2Color }, '*');
    });

    // #5: one-time backfill so every match stores winnerRole (survives future renames)
    window.backfillWinnerRoles(p1Name, p2Name);
});

window._winnerRoleBackfillStarted = false;
window.backfillWinnerRoles = function(p1Name, p2Name) {
    if (window._winnerRoleBackfillStarted) return;
    window._winnerRoleBackfillStarted = true;

    const p1 = String(p1Name || 'ALB').trim().toUpperCase();
    const p2 = String(p2Name || 'BIU').trim().toUpperCase();

    window.db.ref('history').once('value').then(snap => {
        const all = snap.val() || {};
        const updates = {};

        Object.entries(all).forEach(([key, entry]) => {
            if (!entry || entry.separator) return;
            if (entry.winnerRole === 'p1' || entry.winnerRole === 'p2') return;

            const raw = String(entry.winner || '').trim().toUpperCase();
            if ([p1, 'ALB', 'P1', 'A'].includes(raw)) updates[key + '/winnerRole'] = 'p1';
            else if ([p2, 'BIU', 'P2', 'B'].includes(raw)) updates[key + '/winnerRole'] = 'p2';
        });

        if (Object.keys(updates).length > 0) {
            window.db.ref('history').update(updates);
        }
    }).catch(err => console.warn('winnerRole backfill failed', err));
};

// --- 5. SCORE & DASHBOARD SYNC ---
window.modScore = function(p, op) {
    const adding = op === 'add';
    const current = parseInt(window.scores[p], 10) || 0;
    if (!adding && current <= 0) {
        if (window.playUiSfx) window.playUiSfx('score_empty');
        return;
    }
    // Pitch follows the score, so counting up climbs and counting down falls
    if (window.emitUiSfx) window.emitUiSfx(adding ? 'score_add' : 'score_sub', { step: adding ? current + 1 : current - 1 });

    // Transaction = both players can click at the same time without losing a point.
    // The dashboard listener below updates the DOM (Firebase fires it locally right away).
    window.db.ref('dashboard/score' + (p==='alb'?'Alb':'Biu')).transaction(value => {
        const n = parseInt(value, 10) || 0;
        return adding ? n + 1 : Math.max(0, n - 1);
    });
};

// Writes the score: it jumps up when a point is added and dips when one is removed (not on first load)
function setScoreText(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    const next = String(value);
    const before = el.textContent;
    if (el.dataset.ready && before !== next) {
        el.classList.remove('bump', 'dip');
        void el.offsetWidth;
        el.classList.add(Number(next) > Number(before) ? 'bump' : 'dip');
    }
    el.dataset.ready = '1';
    el.textContent = next;
}

window.db.ref('dashboard').on('value', snap => {
    // No syncLock gate: skipping events here dropped the other player's changes for good.
    const s = snap.val() || {};
    window.scores.alb = s.scoreAlb || 0; 
    window.scores.biu = s.scoreBiu || 0;
    
    setScoreText('score-alb', window.scores.alb);
    setScoreText('score-biu', window.scores.biu);
    
    if(typeof window.renderColumn === 'function') {
        window.renderColumn('alb', s.slotsAlb);
        window.renderColumn('biu', s.slotsBiu);
    }
});

/* --- 6. WIN STREAK: PIPS, FIRE, LIGHTNING + TIER 5 SFX --- */
window.currentHotStreaks = { p1: 0, p2: 0 };
window.prevHotStreakTiers = { p1: 0, p2: 0 };
window.hotStreakFxReady = false;

let streakFxCtx = null;

function getStreakFxCtx() {
    if (!streakFxCtx) {
        streakFxCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return streakFxCtx;
}

function unlockStreakFx() {
    const ctx = getStreakFxCtx();
    if (ctx.state === 'suspended') ctx.resume();
}

document.addEventListener('pointerdown', unlockStreakFx, { passive: true });
document.addEventListener('keydown', unlockStreakFx);

function playLightningNoise(when, dur = 0.10, gain = 0.02, highpass = 1200) {
    const ctx = getStreakFxCtx();
    const buffer = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * dur)), ctx.sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < data.length; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }

    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const amp = ctx.createGain();

    src.buffer = buffer;
    filter.type = 'highpass';
    filter.frequency.value = highpass;

    amp.gain.setValueAtTime(gain, when);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    src.connect(filter);
    filter.connect(amp);
    amp.connect(ctx.destination);

    src.start(when);
    src.stop(when + dur + 0.01);
}

function playLightningZap(freq, when, dur = 0.08, gain = 0.018, slideTo = 260) {
    const ctx = getStreakFxCtx();
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, when);
    osc.frequency.exponentialRampToValueAtTime(slideTo, when + dur);

    amp.gain.setValueAtTime(0.0001, when);
    amp.gain.exponentialRampToValueAtTime(gain, when + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, when + dur);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(when);
    osc.stop(when + dur + 0.02);
}

function playStreakFiveLightningFx() {
    const ctx = getStreakFxCtx();
    const t = ctx.currentTime + 0.01;

    playLightningNoise(t, 0.11, 0.022, 1400);
    playLightningZap(1850, t, 0.08, 0.014, 420);

    playLightningNoise(t + 0.045, 0.08, 0.014, 1800);
    playLightningZap(1250, t + 0.03, 0.07, 0.012, 240);
}

function getStreakTier(streak) {
    if (streak >= 5) return 5;
    if (streak >= 4) return 4;
    if (streak >= 3) return 3;
    if (streak >= 2) return 2;
    if (streak >= 1) return 1;
    return 0;
}

function normalizeWinnerRole(rawWinner) {
    const raw = String(rawWinner || '').trim().toUpperCase();
    const p1Now = String(document.getElementById('disp-p1-name')?.innerText || 'ALB').trim().toUpperCase();
    const p2Now = String(document.getElementById('disp-p2-name')?.innerText || 'BIU').trim().toUpperCase();

    if ([p1Now, 'ALB', 'P1', 'A'].includes(raw)) return 'p1';
    if ([p2Now, 'BIU', 'P2', 'B'].includes(raw)) return 'p2';
    return null;
}

function getWinnerRoleFromHistoryEntry(entry) {
    if (entry && (entry.winnerRole === 'p1' || entry.winnerRole === 'p2')) {
        return entry.winnerRole;
    }
    return normalizeWinnerRole(entry?.winner);
}

function getCurrentHotStreaks(historyMap) {
    const entries = Object.values(historyMap || {})
        .filter(Boolean)
        .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

    let activeRole = null;
    let streak = 0;

    for (const entry of entries) {
        if (!entry) continue;

        if (entry.separator) {
            if (entry.subtype === 'season') break;
            continue;
        }

        const winnerRole = getWinnerRoleFromHistoryEntry(entry);
        if (!winnerRole) break;

        if (!activeRole) {
            activeRole = winnerRole;
            streak = 1;
            continue;
        }

        if (winnerRole !== activeRole) break;
        streak++;
    }

    return {
        p1: activeRole === 'p1' ? streak : 0,
        p2: activeRole === 'p2' ? streak : 0
    };
}

/* Fire, sparks and lightning drawn on the canvas inside each score card.
   One line per win count. Raise "flames" / "height" for more fire, "embers" for more sparks. */
const STREAK_LEVELS = {
    0: { flames: 0,   height: 0,  size: 0,  embers: 0,  bolts: 0 },
    1: { flames: 0,   height: 0,  size: 0,  embers: 5,  bolts: 0 },
    2: { flames: 80,  height: 20, size: 10, embers: 6,  bolts: 0 },
    3: { flames: 130, height: 34, size: 13, embers: 11, bolts: 0 },
    4: { flames: 170, height: 46, size: 15, embers: 16, bolts: 0 },
    5: { flames: 210, height: 58, size: 17, embers: 24, bolts: 0.55 }   // bolts = strikes per second
};

class StreakFx {
    constructor(card) {
        this.card = card;
        this.canvas = card.querySelector('.streak-canvas');
        this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
        this.level = 0;
        this.parts = [];
        this.bolts = [];
        this.debt = { flame: 0, ember: 0 };
        this.running = false;
        this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    }

    setLevel(level) { this.level = level; this.start(); }

    // One-off reaction when a win is added
    celebrate() {
        if (!this.ctx || this.reduced.matches) return;
        this.start();
        for (let i = 0; i < 12 + this.level * 6; i++) this.addEmber(true);
        if (this.level >= 5) { this.addBolt(0); this.addBolt(0.12); this.addBolt(0.3); }
    }

    start() {
        if (!this.ctx || this.running || this.reduced.matches || !this.level) return;
        this.running = true;
        this.last = performance.now();
        this.colorAge = Infinity;
        requestAnimationFrame(t => this.frame(t));
    }

    measure() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.w = this.canvas.clientWidth;
        this.h = this.canvas.clientHeight;
        const pw = Math.round(this.w * dpr), ph = Math.round(this.h * dpr);
        if (this.canvas.width !== pw || this.canvas.height !== ph) { this.canvas.width = pw; this.canvas.height = ph; }
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Soft glowing dots in the player's colour, redrawn only when that colour changes
    refreshColor() {
        const css = getComputedStyle(this.card).getPropertyValue('--streak-color').trim() || '#ffffff';
        if (css === this.color) return;
        this.color = css;
        const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        probe.fillStyle = css;
        probe.fillRect(0, 0, 1, 1);
        const rgb = Array.from(probe.getImageData(0, 0, 1, 1).data).slice(0, 3);
        const dot = (white, alpha) => {
            const c = document.createElement('canvas');
            c.width = c.height = 64;
            const g = c.getContext('2d');
            const mix = rgb.map(v => Math.round(v + (255 - v) * white)).join(',');
            const fill = g.createRadialGradient(32, 32, 0, 32, 32, 32);
            fill.addColorStop(0, `rgba(${mix},${alpha})`);
            fill.addColorStop(0.45, `rgba(${rgb.join(',')},${alpha * 0.4})`);
            fill.addColorStop(1, `rgba(${rgb.join(',')},0)`);
            g.fillStyle = fill;
            g.fillRect(0, 0, 64, 64);
            return c;
        };
        this.flameDot = dot(0.1, 0.36);
        this.hotDot = dot(0.5, 0.4);
        this.emberDot = dot(0.8, 1);
        this.rgb = rgb.join(',');
    }

    addFlame(cfg) {
        const life = 0.45 + Math.random() * 0.45;
        // flames in the middle reach higher than the ones at the edges
        const x = Math.random() * this.w;
        const reach = cfg.height * (0.55 + 0.45 * Math.sin(Math.PI * x / this.w)) * (0.6 + Math.random() * 0.6);
        this.parts.push({
            kind: 'flame', x, y: this.h + 4, vx: (Math.random() - 0.5) * 10, vy: -reach / life,
            size: cfg.size * (0.7 + Math.random() * 0.6), life, age: 0, hot: Math.random() < 0.3, seed: Math.random() * 7
        });
    }

    addEmber(burst) {
        const life = burst ? 0.5 + Math.random() * 0.6 : 1 + Math.random() * 1.1;
        this.parts.push({
            kind: 'ember', x: Math.random() * (this.w || 180), y: (this.h || 64) + 2,
            vx: (Math.random() - 0.5) * (burst ? 70 : 14), vy: -(burst ? 70 + Math.random() * 90 : 26 + Math.random() * 32),
            size: 2.4 + Math.random() * 2.6, life, age: 0, seed: Math.random() * 7
        });
    }

    addBolt(delay) {
        this.bolts.push({ age: -delay, life: 0.24, x: 0.12 + Math.random() * 0.76, path: null });
    }

    // Jagged line made by splitting the strike in half again and again
    boltPath(x) {
        let pts = [[x * this.w, -2], [x * this.w + (Math.random() - 0.5) * 60, this.h + 2]];
        for (let sway = 13; sway > 1.5; sway /= 2) {
            const next = [pts[0]];
            for (let i = 1; i < pts.length; i++) {
                const a = pts[i - 1], b = pts[i];
                next.push([(a[0] + b[0]) / 2 + (Math.random() - 0.5) * 2 * sway, (a[1] + b[1]) / 2], b);
            }
            pts = next;
        }
        const main = new Path2D();
        pts.forEach((p, i) => i ? main.lineTo(p[0], p[1]) : main.moveTo(p[0], p[1]));
        const fork = pts[Math.floor(pts.length * (0.3 + Math.random() * 0.3))];
        const dir = Math.random() < 0.5 ? -1 : 1;
        main.moveTo(fork[0], fork[1]);
        main.lineTo(fork[0] + dir * 9, fork[1] + 7);
        main.lineTo(fork[0] + dir * 13, fork[1] + 17);
        return main;
    }

    frame(now) {
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.measure();
        this.colorAge += dt;
        if (this.colorAge > 0.5) { this.refreshColor(); this.colorAge = 0; }

        const cfg = STREAK_LEVELS[this.level] || STREAK_LEVELS[0];
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.w, this.h);

        this.debt.flame += cfg.flames * (this.w / 180) * dt;
        this.debt.ember += cfg.embers * dt;
        while (this.debt.flame >= 1) { this.debt.flame--; this.addFlame(cfg); }
        while (this.debt.ember >= 1) { this.debt.ember--; this.addEmber(false); }
        if (Math.random() < cfg.bolts * dt) this.addBolt(0);

        ctx.globalCompositeOperation = 'lighter';
        this.parts = this.parts.filter(p => (p.age += dt) < p.life);
        this.parts.forEach(p => {
            const k = p.age / p.life;
            const sway = Math.sin(now / 160 + p.seed) * (p.kind === 'flame' ? 7 : 12);
            p.x += (p.vx + sway) * dt;
            p.y += p.vy * dt;
            if (p.kind === 'flame') {
                const s = p.size * (1 - k * 0.75);
                ctx.globalAlpha = Math.min(1, k * 6) * (1 - k);
                ctx.drawImage(p.hot && k < 0.5 ? this.hotDot : this.flameDot, p.x - s, p.y - s * 1.5, s * 2, s * 3);
            } else {
                const s = p.size * (1 - k * 0.5);
                ctx.globalAlpha = (1 - k) * (0.75 + 0.25 * Math.sin(now / 60 + p.seed));
                ctx.drawImage(this.emberDot, p.x - s, p.y - s, s * 2, s * 2);
            }
        });

        this.bolts = this.bolts.filter(b => (b.age += dt) < b.life);
        this.bolts.forEach(b => {
            if (b.age < 0) return;
            if (!b.path) b.path = this.boltPath(b.x);
            const k = b.age / b.life;
            const glow = k < 0.25 ? 1 : (k < 0.4 ? 0.25 : 1 - k);     // strike, dip, fade
            ctx.globalAlpha = glow * 0.22;
            ctx.fillStyle = `rgb(${this.rgb})`;
            ctx.fillRect(0, 0, this.w, this.h);
            ctx.lineJoin = 'round';
            ctx.globalAlpha = glow * 0.55;
            ctx.strokeStyle = `rgb(${this.rgb})`;
            ctx.lineWidth = 5;
            ctx.stroke(b.path);
            ctx.globalAlpha = glow;
            ctx.strokeStyle = '#fff';
            ctx.lineWidth = 1.4;
            ctx.stroke(b.path);
        });
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';

        // When a streak ends, let the last sparks burn out and then stop completely
        if (!this.level && !this.parts.length && !this.bolts.length) {
            ctx.clearRect(0, 0, this.w, this.h);
            this.running = false;
            return;
        }
        requestAnimationFrame(t => this.frame(t));
    }
}

function applyStreakTier(el, streak) {
    if (!el) return;
    streak = streak || 0;

    const known = el.dataset.streak !== undefined;
    const before = Number(el.dataset.streak || 0);
    if (known && before === streak) return;     // nothing changed, leave the animation running

    const tier = getStreakTier(streak);
    el.classList.remove('streak-1', 'streak-2', 'streak-3', 'streak-4', 'streak-5', 'streak-up');
    if (tier) el.classList.add('streak-' + tier);
    el.dataset.streak = streak;
    el.title = streak ? `Win streak: ${streak}` : '';

    el.querySelectorAll('.ts-pips i').forEach((pip, i) => pip.classList.toggle('on', i < tier));
    const count = el.querySelector('.ts-pips span');
    if (count) count.textContent = streak > 5 ? `x${streak}` : '';

    if (!el._streakFx) el._streakFx = new StreakFx(el);
    el._streakFx.setLevel(tier);

    if (known && streak > before) {
        void el.offsetWidth;
        el.classList.add('streak-up');
        el._streakFx.celebrate();
    }
}

function updateHotStreakUI(streaks) {
    applyStreakTier(document.querySelector('.top-score-box.p1-win'), streaks.p1);
    applyStreakTier(document.querySelector('.top-score-box.p2-win'), streaks.p2);
}

window.db.ref('history').limitToLast(250).on('value', snap => {
    const streaks = getCurrentHotStreaks(snap.val() || {});
    const nextTiers = {
        p1: getStreakTier(streaks.p1),
        p2: getStreakTier(streaks.p2)
    };

    updateHotStreakUI(streaks);

    const crossedIntoTierFive =
        (window.prevHotStreakTiers.p1 < 5 && nextTiers.p1 >= 5) ||
        (window.prevHotStreakTiers.p2 < 5 && nextTiers.p2 >= 5);

    if (window.hotStreakFxReady && crossedIntoTierFive) {
        playStreakFiveLightningFx();
    }

    window.hotStreakFxReady = true;
    window.currentHotStreaks = streaks;
    window.prevHotStreakTiers = nextTiers;
});