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
    window.db.ref('config/' + key).set(val);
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
    // Transaction = both players can click at the same time without losing a point.
    // The dashboard listener below updates the DOM (Firebase fires it locally right away).
    window.db.ref('dashboard/score' + (p==='alb'?'Alb':'Biu')).transaction(current => {
        const n = parseInt(current, 10) || 0;
        return op === 'add' ? n + 1 : Math.max(0, n - 1);
    });
};

window.db.ref('dashboard').on('value', snap => {
    // No syncLock gate: skipping events here dropped the other player's changes for good.
    const s = snap.val() || {};
    window.scores.alb = s.scoreAlb || 0; 
    window.scores.biu = s.scoreBiu || 0;
    
    if(document.getElementById('score-alb')) document.getElementById('score-alb').innerText = window.scores.alb;
    if(document.getElementById('score-biu')) document.getElementById('score-biu').innerText = window.scores.biu;
    
    if(typeof window.renderColumn === 'function') {
        window.renderColumn('alb', s.slotsAlb);
        window.renderColumn('biu', s.slotsBiu);
    }
});

/* --- 6. HOT STREAK SCORE FX + TIER 5 LIGHTNING SFX --- */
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

function applyStreakTier(el, streak) {
    if (!el) return;

    el.classList.remove('streak-1', 'streak-2', 'streak-3', 'streak-4', 'streak-5');

    let tierClass = '';
    if (streak >= 5) tierClass = 'streak-5';
    else if (streak >= 4) tierClass = 'streak-4';
    else if (streak >= 3) tierClass = 'streak-3';
    else if (streak >= 2) tierClass = 'streak-2';
    else if (streak >= 1) tierClass = 'streak-1';

    if (tierClass) el.classList.add(tierClass);

    el.dataset.streak = streak || 0;
    el.title = streak ? `Hot streak: ${streak} win${streak === 1 ? '' : 's'}` : '';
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