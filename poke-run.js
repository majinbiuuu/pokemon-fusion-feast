/* poke-run.js - Pokemon Visitors
   Small Pokemon pop up now and then, and react to rolls, generators, points, wins and losses.
   - Weekly list: 41 Pokemon, new every Monday. Every Pokemon gets a turn before any comes back.
   - Everyone gets the same list and the same random visits. Both are worked out from the date,
     so nothing is written to Firebase.
   - Moods are personal: when P1 wins, P1 gets a happy visitor and P2 gets a sad one.
   - Click a visitor to pet it. Petting a sad one cheers it up. */

(function () {
    'use strict';

    // ==========================================
    // 1. THINGS YOU MAY WANT TO CHANGE
    // ==========================================
    const SLOT_MS = 60000;                                   // one possible random visit per minute...
    const RATES = { rare: 8, normal: 3, often: 1 };          // ...and we use every 8th / 3rd / 1st one
    const WEEK_SIZE = 41;                                    // Pokemon per week (41 x 25 weeks = all 1025)
    const MAX_ON_SCREEN = 4;
    const MAX_SIZE = 78;                                     // tallest visitor (px)
    const TEAM_CHANCE = 0.2;                                 // how often a random visitor comes from the columns
    const STAY = { visit: 7000, win: 7000, short: 4500 };    // how long they stay (ms)

    // How many show up for each thing
    const CROWD = { roll: 2, quick: 1, generator: 2, game: 1, match: 3, team: 2, score: 1 };

    // Only used when the full Pokemon list cannot be loaded
    const BACKUP = [
        'pikachu', 'gengar', 'eevee', 'mew', 'dragonite', 'snorlax', 'charizard', 'blastoise', 'venusaur',
        'squirtle', 'bulbasaur', 'charmander', 'jigglypuff', 'psyduck', 'machamp', 'lapras', 'ditto',
        'totodile', 'cyndaquil', 'chikorita', 'togepi', 'umbreon', 'espeon', 'tyranitar', 'scizor',
        'heracross', 'wobbuffet', 'ampharos', 'mudkip', 'torchic', 'treecko', 'gardevoir', 'metagross',
        'salamence', 'ludicolo', 'flygon', 'jirachi', 'lucario', 'garchomp', 'infernape', 'piplup'
    ];

    // {me} = your name, {mon} = the visitor, {winner} = player name, {n} = a number, {result} = what was rolled
    const LINES = {
        hi:         ['Hi!', 'Hello!', 'Hey {me}!', 'I am {mon}!', 'Just visiting!', 'What are we playing?'],
        happy:      ['Nice day!', 'This is fun!', 'Yay!', '{mon} is happy!'],
        dance:      ['Dance break!', 'Woo!', 'Watch this!'],
        music:      ['Good song!', 'Turn it up!', 'I love this one!'],
        sleepy:     ['So sleepy...', 'Is it bedtime?', '*yawn*'],
        rolling:    ['Rolling!', 'Ooh, what is it?', 'Come on...', 'Big roll!', 'No whammies!'],
        rolled:     ['{result}!', '{result}? Nice!', 'Ooh, {result}!'],
        rolledAll:  ['Good luck!', 'This will be fun!', 'Here we go!', 'Spicy!'],
        quick:      ['Ooh!', 'Good one!', 'Interesting...', 'I would take that!'],
        quickSame:  ['{result}!', 'It is {result}!', 'I knew it! {result}!'],
        generated:  ['Pick me!', 'Choose me!', '{mon} is ready!', 'I want to play!', 'Me! Me!'],
        shiny:      ['Look, I am shiny!', 'Shiny {mon}!'],
        score:      ['+1!', '{n}!', 'Point for {winner}!', 'Go {winner}!'],
        scoreTen:   ['{n} points!', 'Wow, {n}!'],
        gameWon:    ['Nice one!', 'Got that game!', 'Keep going!'],
        gameLost:   ['Aww...', 'Next game!', 'So close...'],
        matchWon:   ['You won!', 'We did it!', 'Champion!'],
        matchLost:  ['We lost...', 'Next time...', 'I believed in you...'],
        cheer:      ['Go {winner}!', 'Nice win, {winner}!'],
        streakWon:  ['{n} in a row!', 'Unstoppable!'],
        streakLost: ['{n} losses in a row...', 'Make it stop...'],
        hot:        ['{n} in a row! Wow!', 'You are on fire!'],
        cold:       ['We can come back!', 'Chin up, {me}...', 'It will be okay...'],
        teamReady:  ['Team ready!', 'Pick me first!', 'Let us battle!'],
        joined:     ['Someone is here!', 'Hi there!'],
        pet:        ['Hehe!', 'Again!', 'That tickles!'],
        comfort:    ['Thank you...', 'I feel better!']
    };

    // ==========================================
    // 2. SETTINGS (saved on this device)
    // ==========================================
    const load = (k, d) => { try { return localStorage.getItem(k) || d; } catch (e) { return d; } };
    const save = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

    let enabled = load('visitors_enabled', 'true') === 'true';
    let rate = load('visitors_rate', 'normal');
    if (!RATES[rate]) rate = 'normal';

    function syncButtons() {
        const on = document.getElementById('mascot-btn-on');
        const off = document.getElementById('mascot-btn-off');
        if (on) on.classList.toggle('is-selected', enabled);
        if (off) { off.classList.toggle('is-selected', !enabled); off.classList.toggle('off', !enabled); }
        document.querySelectorAll('[data-visitor-rate]').forEach(b =>
            b.classList.toggle('is-selected', b.dataset.visitorRate === rate));
    }

    window.setMascotState = function (on) {
        enabled = !!on;
        save('visitors_enabled', String(enabled));
        syncButtons();
        if (!enabled) { Object.values(reactionTimers).forEach(clearTimeout); removeAll(); }
        schedule();
    };

    window.setMascotRate = function (name) {
        if (!RATES[name]) return;
        rate = name;
        save('visitors_rate', rate);
        syncButtons();
        schedule();
    };

    // "Call one now" button, or a click on this week's list. Works even when visits are off.
    window.callMascot = function (id) {
        const mood = pick(['hi', 'happy', 'dance', 'sad', 'sleepy'], Math.random);
        const lines = mood === 'sad' ? 'cold' : mood;
        show({ kind: 'call', mood, lines, mons: id ? [monById(id)] : null, seed: Date.now() });
    };

    // ==========================================
    // 3. HELPERS
    // ==========================================
    // Same seed = same numbers on every screen
    function seeded(seed) {
        let a = 2166136261;
        for (const ch of String(seed)) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
        return () => {
            a = (a + 0x6D2B79F5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }
    const pick = (list, rnd) => list[Math.floor(rnd() * list.length)];

    let clockOffset = 0;
    const now = () => Date.now() + clockOffset;

    const nameOf = role => {
        const el = document.getElementById(`disp-${role}-name`);
        return el ? el.textContent.trim() : '';
    };
    const myRole = () => (window.myRole === 'p1' || window.myRole === 'p2' ? window.myRole : null);
    const other = role => (role === 'p1' ? 'p2' : 'p1');

    function team(role) {
        if (!window.readSlot) return [];
        const side = role === 'p1' ? 'alb' : 'biu';
        return Array.from(document.querySelectorAll(`#slots-${side} .slot.filled`)).map(window.readSlot).filter(Boolean)
            .map(p => Object.assign({}, monById(p.id), { img: p.img, name: p.name }));
    }

    // This week's Pokemon
    let dex = BACKUP.map(id => ({ id, name: id[0].toUpperCase() + id.slice(1), num: 1 }));
    let dexById = {};
    let weekCache = { key: '', list: [] };

    const monById = id => dexById[id] || { id, name: '', num: 0 };

    // Monday to Sunday, by your local date
    function weekNumber() {
        const d = new Date(now());
        return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000 + 3) / 7);
    }

    function weekList() {
        const week = weekNumber();
        const key = week + '|' + dex.length;
        if (weekCache.key === key) return weekCache.list;
        // Shuffle everyone once per round, then deal out a new stack each week
        const weeksPerRound = Math.max(1, Math.floor(dex.length / WEEK_SIZE));
        const rnd = seeded('round' + Math.floor(week / weeksPerRound));
        const deck = dex.slice();
        for (let i = deck.length - 1; i > 0; i--) {
            const k = Math.floor(rnd() * (i + 1));
            [deck[i], deck[k]] = [deck[k], deck[i]];
        }
        const start = (week % weeksPerRound) * WEEK_SIZE;
        weekCache = { key, list: deck.slice(start, start + WEEK_SIZE) };
        renderWeek();
        return weekCache.list;
    }

    // Same file the Generator uses, so the browser normally has it already
    function loadDex() {
        return fetch('https://play.pokemonshowdown.com/data/pokedex.json').then(r => r.json()).then(data => {
            const all = Object.entries(data)
                .filter(([, p]) => p.num > 0 && !p.forme)
                .map(([id, p]) => ({ id, name: p.name, num: p.num }))
                .sort((a, b) => a.num - b.num || (a.id < b.id ? -1 : 1));
            if (all.length < WEEK_SIZE) return;
            dex = all;
            dexById = Object.fromEntries(all.map(p => [p.id, p]));
        }).catch(err => console.warn('Visitors: using the backup list', err)).then(weekList);
    }

    // The grid in Settings > Mascots
    function renderWeek() {
        const box = document.getElementById('visitor-week');
        if (!box) return;
        box.textContent = '';
        weekCache.list.forEach(p => {
            const b = document.createElement('button');
            b.type = 'button';
            b.title = p.name;
            b.setAttribute('aria-label', 'Call ' + p.name);
            const img = new Image();
            img.loading = 'lazy';
            img.alt = '';
            img.src = `https://play.pokemonshowdown.com/sprites/gen5/${p.id}.png`;
            b.appendChild(img);
            b.addEventListener('click', () => { if (window.toggleSettings) window.toggleSettings(); window.callMascot(p.id); });
            box.appendChild(b);
        });
    }

    // Skips anyone who was here recently
    const recent = [];
    function nextMon(rnd) {
        const list = weekList();
        const start = Math.floor(rnd() * list.length);
        for (let i = 0; i < list.length; i++) {
            const p = list[(start + i) % list.length];
            if (!recent.includes(p.id)) return p;
        }
        return list[start];
    }
    function remember(id) {
        recent.push(id);
        if (recent.length > Math.floor(weekList().length * 0.6)) recent.shift();
    }

    function say(key, vars) {
        const fill = Object.assign({ me: myRole() ? nameOf(myRole()) : '' }, vars);
        // skip lines that need a name we do not have
        const usable = (LINES[key] || []).filter(l => !/\{(\w+)\}/.test(l) || l.match(/\{(\w+)\}/g).every(k => fill[k.slice(1, -1)]));
        return usable.length ? pick(usable, Math.random).replace(/\{(\w+)\}/g, (m, k) => fill[k]) : '';
    }

    // ==========================================
    // 4. LOOK AND ANIMATIONS
    // ==========================================
    const CSS = `
        .visitor { position: fixed; z-index: 1500; pointer-events: none; display: flex; justify-content: center; align-items: flex-end; }
        .visitor-clip { position: absolute; inset: -60px -40px 0; overflow: hidden; display: flex; justify-content: center; align-items: flex-end; }
        .visitor-rise { transform: translateY(110%); transition: transform .45s cubic-bezier(.3,1.5,.5,1); }
        .visitor.in .visitor-rise { transform: none; }
        .visitor.out .visitor-rise { transform: translateY(110%); transition: transform .35s ease-in; }
        .visitor-img { display: block; cursor: pointer; pointer-events: auto; transform-origin: 50% 100%; filter: drop-shadow(0 3px 4px rgba(0,0,0,.6)); }

        /* hanging from a top edge */
        .visitor.hang .visitor-clip { inset: 0 -40px -60px; transform: rotate(180deg); }
        .visitor.hang .visitor-say { bottom: auto; top: calc(100% + 12px); transform-origin: 50% -20%; }
        .visitor.hang .visitor-say::after { bottom: auto; top: -7px; border-width: 2px 0 0 2px; }
        /* leaning out from behind a column */
        .visitor.sideL .visitor-clip { inset: -60px -40px -14px 0; padding-bottom: 14px; justify-content: flex-start; }
        .visitor.sideR .visitor-clip { inset: -60px 0 -14px -40px; padding-bottom: 14px; justify-content: flex-end; }
        .visitor.sideL .visitor-rise, .visitor.sideL.out .visitor-rise { transform: translateX(-130%); }
        .visitor.sideR .visitor-rise, .visitor.sideR.out .visitor-rise { transform: translateX(130%); }
        .visitor.sideL.in:not(.out) .visitor-rise { transform: translateX(-8%) rotate(10deg); }
        .visitor.sideR.in:not(.out) .visitor-rise { transform: translateX(8%) rotate(-10deg); }
        /* out of thin air, with a puff */
        .visitor.pop .visitor-clip { overflow: visible; }
        .visitor.pop .visitor-rise, .visitor.pop.out .visitor-rise { transform: scale(0); transform-origin: 50% 70%; }
        .visitor.pop.in:not(.out) .visitor-rise { transform: none; }
        .visitor.pop::before { content: ''; position: absolute; left: 50%; top: 50%; width: 76px; height: 76px; margin: -38px; border-radius: 50%;
            background: radial-gradient(circle, rgba(255,255,255,.85) 15%, rgba(255,255,255,.35) 50%, transparent 70%); animation: vPuff .5s ease-out forwards; }
        @keyframes vPuff { from { transform: scale(.2); opacity: 1; } to { transform: scale(1.5); opacity: 0; } }

        .visitor:not(.in) .visitor-img, .visitor.out .visitor-img,
        body.drag-live .visitor-img, body.drag-from-column .visitor-img { pointer-events: none; }

        .visitor-say { position: absolute; bottom: calc(100% + 12px); left: 50%; width: max-content; max-width: 210px; box-sizing: border-box;
            padding: 6px 11px; background: #f8f8f0; color: #282830; border: 2px solid #484860; border-radius: 8px;
            font: 700 14px/1.3 'Segoe UI', sans-serif; text-align: center; overflow-wrap: anywhere;
            transform: translateX(calc(-50% + var(--shift, 0px))) scale(0); transform-origin: 50% 120%; transition: transform .2s cubic-bezier(.3,1.5,.5,1); }
        .visitor-say::after { content: ''; position: absolute; left: calc(50% - var(--shift, 0px)); bottom: -7px; width: 10px; height: 10px; margin-left: -6px;
            background: inherit; border: solid #484860; border-width: 0 2px 2px 0; transform: rotate(45deg); }
        .visitor.talk .visitor-say { transform: translateX(calc(-50% + var(--shift, 0px))) scale(1); }
        .visitor.shelf .visitor-say { bottom: auto; top: 50%; left: calc(100% + 14px); transform: translateY(-50%) scale(0); transform-origin: -10% 50%; font-size: 13px; padding: 4px 9px; }
        .visitor.shelf.talk .visitor-say { transform: translateY(-50%) scale(1); }
        .visitor.shelf .visitor-say::after { left: -7px; bottom: 50%; margin: 0 0 -5px; border-width: 0 0 2px 2px; }

        .visitor-bit { position: absolute; bottom: 65%; left: 50%; font: 900 18px/1 'Segoe UI', sans-serif; text-shadow: 0 1px 2px #000; animation: vBit 1.3s ease-out forwards; }
        .visitor-bit.tear { width: 6px; height: 9px; bottom: 55%; background: #7cc8ff; border-radius: 50% 50% 50% 50% / 70% 70% 40% 40%; animation: vTear .9s ease-in forwards; }
        @keyframes vBit { from { transform: translate(var(--x), 0) scale(.5); opacity: 1; } to { transform: translate(calc(var(--x) * 1.7), -44px) scale(1.1); opacity: 0; } }
        @keyframes vTear { from { transform: translate(var(--x), 0); opacity: 1; } to { transform: translate(calc(var(--x) * 1.3), 32px); opacity: 0; } }

        .visitor.in.hi .visitor-img { animation: vHi .5s ease-in-out .4s 4 alternate; }
        .visitor.in.happy .visitor-img { animation: vHop .5s ease-out infinite; }
        .visitor.in.dance .visitor-img { animation: vDance 1s ease-in-out infinite; }
        .visitor.in.sad .visitor-img { animation: vSad 2.4s ease-in-out infinite; filter: saturate(.5) brightness(.8) drop-shadow(0 3px 4px rgba(0,0,0,.6)); }
        .visitor.in.sleepy .visitor-img { animation: vSleep 2.6s ease-in-out infinite; }
        @keyframes vHi { from { transform: rotate(-9deg); } to { transform: rotate(9deg); } }
        @keyframes vHop { 0%, 100% { transform: scale(1.08, .9); } 45% { transform: translateY(-14px) scale(.96, 1.05); } }
        @keyframes vDance {
            0%, 100% { transform: translateX(-8px) rotate(-10deg); } 25% { transform: translateY(-9px); }
            50% { transform: translateX(8px) rotate(10deg); } 62% { transform: translateY(-9px) scaleX(-1); } 88% { transform: translateY(0) scaleX(-1); }
        }
        @keyframes vSad { 0%, 100% { transform: scale(1.04, .9) rotate(-2deg); } 50% { transform: scale(1.06, .85) rotate(2deg); } }
        @keyframes vSleep { 0%, 100% { transform: rotate(5deg) scaleY(.94); } 50% { transform: rotate(7deg) scaleY(1.01); } }

        #visitor-week { display: grid; grid-template-columns: repeat(auto-fill, minmax(46px, 1fr)); gap: 4px; }
        #visitor-week button { height: 46px; padding: 2px; background: rgba(255,255,255,.04); border: 1px solid transparent; border-radius: 6px; cursor: pointer; }
        #visitor-week button:hover, #visitor-week button:focus-visible { border-color: var(--accent); background: rgba(255,255,255,.1); }
        #visitor-week img { width: 100%; height: 100%; object-fit: contain; }

        @media (prefers-reduced-motion: reduce) {
            .visitor .visitor-img { animation: none !important; }
            .visitor-bit, .visitor.pop::before { display: none; }
            .visitor-rise, .visitor-say { transition: none !important; }
        }`;

    const BITS = { happy: ['\u2665', '#ff6b8b'], dance: ['\u266A', '#ffd84d'], sleepy: ['z', '#b9c8ff'], sad: ['tear'] };

    function addBit(el, kind) {
        const bit = BITS[kind];
        if (!bit) return;
        const s = document.createElement('span');
        s.className = 'visitor-bit';
        s.style.setProperty('--x', Math.round((Math.random() - 0.5) * 50) + 'px');
        if (bit[0] === 'tear') s.classList.add('tear');
        else { s.textContent = bit[0]; s.style.color = bit[1]; }
        s.addEventListener('animationend', () => s.remove());
        el.appendChild(s);
    }

    // ==========================================
    // 5. WHERE THEY CAN STAND
    // ==========================================
    const BUSY = 'button, input, select, textarea, a, [onclick], .slot, .chat-window, .top-score-box, .np-widget, .status-badge, .tab, #settings-modal';

    // True if there is a control at this point, also inside the tab pages. "strict" also avoids text.
    function busyAt(x, y, strict) {
        let el = document.elementFromPoint(x, y);
        if (el && el.tagName === 'IFRAME') {
            try {
                const r = el.getBoundingClientRect();
                // page text size can scale the frame, so convert to the page's own pixels
                const inner = el.contentDocument.elementFromPoint((x - r.left) * el.clientWidth / r.width, (y - r.top) * el.clientHeight / r.height);
                if (inner) el = inner;
                if (strict && Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim())) return true;
            } catch (e) {}
        }
        return !!(el && el.closest(BUSY));
    }

    // Greyed-out buttons let the mouse through, so the check above misses them. Look those up by position.
    function disabledButtons() {
        const rects = Array.from(document.querySelectorAll('button:disabled')).map(b => b.getBoundingClientRect());
        const frame = document.querySelector('.tab-content.active iframe');
        try {
            const r = frame.getBoundingClientRect(), sx = r.width / frame.clientWidth, sy = r.height / frame.clientHeight;
            frame.contentDocument.querySelectorAll('button:disabled').forEach(b => {
                const q = b.getBoundingClientRect();
                rects.push({ left: r.left + q.left * sx, right: r.left + q.right * sx, top: r.top + q.top * sy, bottom: r.top + q.bottom * sy });
            });
        } catch (e) {}
        return rects.filter(r => r.right > r.left);
    }

    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

    // The visitor plus its speech bubble
    function roomFor(type, left, top, w, h, talks) {
        const r = { left: left - 12, right: left + w + 12, top: top - 12, bottom: top + h + 12 };
        if (!talks) return r;
        if (type === 'shelf') r.right += 220;
        else {
            r.left = Math.min(r.left, left + w / 2 - 105);
            r.right = Math.max(r.right, left + w / 2 + 105);
            if (type === 'hang') r.bottom += 50; else r.top -= 50;
        }
        return r;
    }

    const rectOf = sel => {
        const el = document.querySelector(sel);
        const r = el && el.getBoundingClientRect();
        return r && r.width > 40 && r.height > 20 ? r : null;
    };

    // Each place returns { left, top, scale } for a w x h sprite, or null
    const fit = (w, h, max) => Math.min(1, max / h, 110 / w);
    const between = (from, to, rnd) => (to >= from ? from + rnd() * (to - from) : null);

    const PLACES = {
        // along the bottom of the window
        floor(w, h, rnd) {
            const scale = fit(w, h, MAX_SIZE);
            const left = between(12, window.innerWidth - 12 - w * scale, rnd);
            return left === null ? null : { left, top: window.innerHeight - h * scale, scale };
        },
        // the empty gaps in the top row, next to the logo and the Live badge
        shelf(w, h, rnd) {
            const row = rectOf('.top-row');
            if (!row || row.height < 34) return null;
            const scale = fit(w, h, Math.min(42, row.height - 6));
            const parts = ['.top-logo', '.status-badge', '.theme-gear-btn'].map(rectOf).filter(Boolean).sort((a, b) => a.left - b.left);
            if (parts.length < 2) return null;
            const i = 1 + Math.floor(rnd() * (parts.length - 1));
            const left = between(parts[i - 1].right + 20, parts[i].left - 235 - w * scale, rnd);      // room for the bubble
            return left === null ? null : { left, top: row.bottom - h * scale, scale };
        },
        // standing on top of the main window or a column
        ledge(w, h, rnd) {
            const r = rectOf(pick(['.col-c', '.col-c', '#col-alb', '#col-biu'], rnd));
            if (!r) return null;
            const scale = fit(w, h, 58);
            const left = between(r.left + 8, r.right - 8 - w * scale, rnd);
            return left === null ? null : { left, top: r.top - h * scale, scale };
        },
        // hanging upside down inside the main window
        hang(w, h, rnd) {
            const r = rectOf('.col-c');
            if (!r || r.height < 200) return null;
            const scale = fit(w, h, 62);
            const left = between(r.left + 20, r.right - 20 - w * scale, rnd);
            return left === null ? null : { left, top: r.top, scale };
        },
        // leaning out from behind the columns
        sideL(w, h, rnd) { return besideColumn('#col-alb', w, h, rnd); },
        sideR(w, h, rnd) { return besideColumn('#col-biu', w, h, rnd); },
        // popping up inside an empty column slot
        pop(w, h, rnd) {
            const slots = Array.from(document.querySelectorAll('.slot:not(.filled)')).map(e => e.getBoundingClientRect()).filter(r => r.width > 40 && r.height > 36);
            if (!slots.length) return null;
            const r = pick(slots, rnd);
            const scale = fit(w, h, Math.min(MAX_SIZE, r.height - 8));
            return { left: r.left + (r.width - w * scale) / 2, top: r.bottom - 5 - h * scale, scale, skipCheck: true };
        }
    };

    function besideColumn(sel, w, h, rnd) {
        const r = rectOf(sel);
        if (!r || r.height < 200) return null;
        const scale = fit(w, h, 70);
        const top = between(r.top + 60, r.bottom - 20 - h * scale, rnd);
        if (top === null) return null;
        return { left: sel === '#col-alb' ? r.right : r.left - w * scale, top, scale };
    }

    // On top of a player's score card
    function scoreSpot(role, w, h) {
        const r = rectOf(`.top-score-box.${role}-win`);
        if (!r) return null;
        const scale = fit(w, h, Math.min(46, r.top - 6));
        return { type: 'shelf', left: r.left + r.width * 0.62 - w * scale / 2, top: r.top - h * scale + 2, scale };
    }

    // Returns null when every spot would cover a control, some text or another visitor
    function findSpot(w, h, rnd, talks) {
        const taken = visitors.map(v => v.room);
        const disabled = disabledButtons();
        const tryPlace = (type, times, strict) => {
            for (let i = 0; i < times; i++) {
                const s = PLACES[type](w, h, rnd);
                if (!s) return null;
                const sw = w * s.scale, sh = h * s.scale;
                const room = roomFor(type, s.left, s.top, sw, sh, talks);
                if (taken.some(t => overlaps(t, room))) continue;
                let free = !disabled.some(d => overlaps(d, { left: s.left, right: s.left + sw, top: s.top, bottom: s.top + sh }));
                if (!s.skipCheck) for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.08, 0.5, 0.92]) {
                    if (busyAt(s.left + sw * fx, s.top + sh * fy, strict)) free = false;
                }
                if (free) return Object.assign(s, { type, room });
            }
            return null;
        };
        // every place is equally likely, whatever is left is the backup
        const order = Object.keys(PLACES).map(k => [rnd(), k]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
        for (const type of order) {
            const s = tryPlace(type, 14, true);
            if (s) return s;
        }
        return tryPlace('floor', 24, false);
    }

    // ==========================================
    // 6. SHOWING VISITORS
    // ==========================================
    const visitors = [];
    let batch = 0;            // goes up when everything is cleared, so sprites still loading are dropped

    function loadSprite(mon) {
        const base = 'https://play.pokemonshowdown.com/sprites/';
        const urls = [
            mon.shiny && `${base}ani-shiny/${mon.id}.gif`,
            mon.num > 0 && mon.num < 650 && !mon.shiny && `${base}gen5ani/${mon.id}.gif`,      // pixel sprites stop at gen 5
            `${base}ani/${mon.id}.gif`, mon.img, `${base}gen5/${mon.id}.png`
        ].filter(Boolean);
        return new Promise(resolve => {
            const img = new Image();
            let i = 0;
            img.onload = () => resolve(img);
            img.onerror = () => { if (++i < urls.length) img.src = urls[i]; else resolve(null); };
            img.src = urls[0];
        });
    }

    function remove(v) {
        const i = visitors.indexOf(v);
        if (i >= 0) visitors.splice(i, 1);
        v.timers.forEach(clearTimeout);
        clearInterval(v.bits);
        v.el.remove();
    }

    function removeAll() {
        batch++;
        visitors.slice().forEach(remove);
    }

    function leave(v) {
        if (v.leaving) return;
        v.leaving = true;
        v.timers.forEach(clearTimeout);
        clearInterval(v.bits);
        v.el.classList.remove('talk');
        v.el.classList.add('out');
        setTimeout(() => remove(v), 400);
    }

    function setMood(v, mood) {
        v.el.classList.remove('hi', 'happy', 'dance', 'sad', 'sleepy');
        v.el.classList.add(mood);
        v.mood = mood;
        clearInterval(v.bits);
        v.bits = setInterval(() => addBit(v.el, mood), mood === 'sad' ? 800 : 650);
    }

    function talk(v, key, vars) {
        const text = key ? say(key, Object.assign({ mon: v.mon.name }, vars)) : '';
        if (text) {
            v.bubble.textContent = text;
            // keep the bubble on screen
            const mid = v.left + v.width / 2, half = v.bubble.offsetWidth / 2 + 8;
            const shift = Math.max(half - mid, 0) || Math.min(window.innerWidth - half - mid, 0);
            v.bubble.style.setProperty('--shift', shift + 'px');
        }
        v.el.classList.toggle('talk', !!text);
    }

    function stay(v, ms) {
        v.timers.forEach(clearTimeout);
        v.timers = [setTimeout(() => talk(v, ''), ms - 900), setTimeout(() => leave(v), ms)];
    }

    function pet(v) {
        if (v.leaving) return;
        const wasSad = v.mood === 'sad';
        stay(v, 3500);
        setMood(v, 'happy');
        for (let i = 0; i < 4; i++) addBit(v.el, 'happy');
        talk(v, wasSad ? 'comfort' : 'pet');
    }

    /* opts: kind   visitors of the same kind make room for the new ones
             mood, lines (a key in LINES), vars
             count  how many; only the first one talks
             mons   use these Pokemon first (the rest come from this week's list)
             stay   ms, spot (w, h) => a fixed place
             then   { after, lines, vars, mood } says something else a bit later */
    async function show(opts) {
        const rnd = seeded(opts.seed);
        const mine = batch;
        const count = opts.count || 1;

        visitors.filter(v => v.kind === opts.kind).forEach(leave);
        const active = visitors.filter(v => !v.leaving);
        active.slice(0, Math.max(0, active.length + count - MAX_ON_SCREEN)).forEach(leave);

        const mons = (opts.mons || []).slice(0, count);
        while (mons.length < count) {
            const m = nextMon(rnd);
            remember(m.id);
            mons.push(m);
        }
        const started = Date.now();
        mons.forEach(async (mon, i) => {
            const img = await loadSprite(mon);
            if (i) await new Promise(r => setTimeout(r, Math.max(0, i * 220 - (Date.now() - started))));     // one after the other
            if (img && mine === batch) place(img, mon, opts, i === 0, rnd, started);
        });
    }

    function place(img, mon, opts, talks, rnd, started) {
        const w = img.naturalWidth || 70, h = img.naturalHeight || 70;
        let spot = talks && opts.spot && opts.spot(w, h);         // a fixed place only fits one
        if (spot) spot.room = roomFor(spot.type, spot.left, spot.top, w * spot.scale, h * spot.scale, talks);
        else spot = findSpot(w, h, rnd, talks);
        if (!spot) return;                                   // no free space: skip this one

        const width = w * spot.scale, height = h * spot.scale;
        const el = document.createElement('div');
        el.className = 'visitor ' + spot.type;
        el.style.cssText = `left:${spot.left}px;top:${spot.top}px;width:${width}px;height:${height}px`;
        const clip = document.createElement('div');
        clip.className = 'visitor-clip';
        if (spot.type === 'shelf') clip.style.top = '-20px';
        const rise = document.createElement('div');
        rise.className = 'visitor-rise';
        img.className = 'visitor-img';
        img.alt = '';
        img.draggable = false;
        img.style.height = height + 'px';
        const bubble = document.createElement('div');
        bubble.className = 'visitor-say';
        rise.appendChild(img);
        clip.appendChild(rise);
        el.append(clip, bubble);
        document.body.appendChild(el);

        const v = { el, bubble, mon, kind: opts.kind, room: spot.room, left: spot.left, width, timers: [], bits: null, mood: '', leaving: false };
        visitors.push(v);
        img.addEventListener('click', () => pet(v));
        void el.offsetWidth;                                 // so the entrance plays
        el.classList.add('in');
        setMood(v, opts.mood);
        stay(v, opts.stay || STAY.short);
        if (!talks) return;
        v.timers.push(setTimeout(() => talk(v, opts.lines, opts.vars), 350));
        const next = opts.then;
        if (next) v.timers.push(setTimeout(() => {
            talk(v, next.lines, next.vars);
            if (next.mood) setMood(v, next.mood);
        }, Math.max(900, next.after - (Date.now() - started))));
    }

    // ==========================================
    // 7. RANDOM VISITS
    // ==========================================
    let visitTimer = null;
    let musicPlaying = false;

    function visitAt(slot) { return slot * SLOT_MS + seeded('time' + slot)() * SLOT_MS * 0.8; }

    function schedule() {
        clearTimeout(visitTimer);
        if (!enabled) return;
        let slot = Math.floor(now() / SLOT_MS);
        while (slot % RATES[rate] !== 0 || visitAt(slot) <= now()) slot++;
        visitTimer = setTimeout(() => {
            if (!document.hidden && visitors.length < 2) {
                const rnd = seeded('who' + slot);
                const teams = rnd() < TEAM_CHANCE ? team('p1').concat(team('p2')) : [];
                const list = weekList();
                // walks through the weekly list, so all of them come by before one repeats
                const mon = teams.length ? pick(teams, rnd) : list[slot % list.length];
                remember(mon.id);
                show(Object.assign({ kind: 'visit', seed: 'visit' + slot, mons: [mon], stay: STAY.visit }, randomMood()));
            }
            schedule();
        }, visitAt(slot) - now());
    }

    // A random visitor still notices streaks, music and how late it is
    function randomMood() {
        const streaks = window.currentHotStreaks || {};
        const me = myRole();
        const r = Math.random();
        if (me && streaks[me] >= 2 && r < 0.5) return { mood: 'happy', lines: 'hot', vars: { n: streaks[me] } };
        if (me && streaks[other(me)] >= 2 && r < 0.5) return { mood: 'sad', lines: 'cold' };
        if (musicPlaying && r < 0.75) return { mood: 'dance', lines: 'music' };
        const hour = new Date().getHours();
        if ((hour >= 23 || hour < 5) && r < 0.85) return { mood: 'sleepy', lines: 'sleepy' };
        const mood = pick(['hi', 'hi', 'happy', 'dance'], Math.random);
        return { mood, lines: mood };
    }

    // ==========================================
    // 8. REACTIONS
    // ==========================================
    const reactionTimers = {};

    // Clicking fast only triggers the last one of each kind.
    // "build" runs at the last moment so names and teams are up to date.
    function react(kind, delay, build) {
        if (!enabled) return;
        clearTimeout(reactionTimers[kind]);
        reactionTimers[kind] = setTimeout(() => {
            const opts = enabled && !document.hidden && build();
            if (opts) show(Object.assign({ kind, count: CROWD[kind] || 1 }, opts));
        }, delay);
    }

    const shuffled = (list, seed) => {
        const rnd = seeded(seed);
        return list.map(x => [rnd(), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    };

    function resultReaction(winner, seed, won, lost, n) {
        const me = myRole();
        const vars = { winner: nameOf(winner), n };
        const mons = shuffled(team(me || winner), seed);
        if (!me) return { mood: 'dance', lines: 'cheer', mons, seed, vars };
        return me === winner
            ? { mood: won === 'gameWon' ? 'happy' : 'dance', lines: won, mons, seed, vars }
            : { mood: 'sad', lines: lost, mons, seed, vars };
    }

    // Long results do not fit in a speech bubble
    const shortText = t => { t = String(t || '').trim(); return t && t !== '-' && t.length <= 26 ? t : ''; };

    // Runs fn on every change, but not for the value that is already there on page load
    function onChange(path, fn) {
        let ready = false, last;
        firebase.database().ref(path).on('value', s => {
            const v = s.val(), key = JSON.stringify(v);
            const before = last;
            last = v;
            if (!ready) { ready = true; return; }
            if (key !== JSON.stringify(before)) fn(v, before);
        });
    }

    function listen() {
        const db = firebase.database();

        db.ref('.info/serverTimeOffset').on('value', s => { clockOffset = Number(s.val()) || 0; schedule(); });

        // ---------- Play tab: a roll ----------
        // They show up while it spins, and say the result when it lands
        onChange('dashboard/roll', roll => {
            if (!roll || !roll.id || !roll.cards) return;
            const cards = Object.values(roll.cards);
            const spin = Math.max(0, ...cards.map(c => Number(c.duration) || 0));
            const wait = Math.max(0, (Number(roll.startAt) || now()) - now());
            react('roll', 0, () => {
                const then = { after: Math.min(8000, wait + spin + 350), lines: 'rolledAll', mood: 'happy' };
                db.ref('dashboard/' + cards[0].key).once('value').then(s => {
                    const result = shortText(s.val());
                    if (cards.length === 1 && result) { then.lines = 'rolled'; then.vars = { result }; }
                });
                return { mood: 'dance', lines: 'rolling', seed: roll.id, then, stay: then.after + 3000 };
            });
        });

        // ---------- Play tab: Quick Gen ----------
        const gen = {};
        ['a', 'b'].forEach(k => db.ref('gen/' + k).on('value', s => { gen[k] = s.val(); }));
        onChange('gen/stamp', stamp => {
            if (!stamp) return;
            react('quick', 750, () => {
                const same = gen.a === gen.b && shortText(gen.a);
                return { mood: 'happy', lines: same ? 'quickSame' : 'quick', vars: { result: same }, seed: 'quick' + stamp };
            });
        });

        // ---------- Generator tab: Pokemon from the new team ask to be picked ----------
        onChange('gen/team', list => {
            const squash = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            const mons = Object.values(list || {}).filter(x => x && x.data && x.data.name).map(x => {
                const p = x.data, forme = squash(p.forme);
                return { id: squash(p.baseSpecies || p.name) + (forme ? '-' + forme : ''), name: p.name, num: p.num, shiny: !!x.shiny };
            });
            if (!mons.length) return;
            react('generator', 1300, () => {
                const seed = 'gen' + mons.map(m => m.id).join();
                const order = shuffled(mons, seed).sort((a, b) => b.shiny - a.shiny);
                return { mood: 'happy', lines: order[0].shiny ? 'shiny' : 'generated', mons: order, count: Math.min(CROWD.generator, order.length), seed };
            });
        });

        // ---------- score cards: a fan stands on the card ----------
        [['p1', 'scoreAlb'], ['p2', 'scoreBiu']].forEach(([role, key]) => {
            onChange('dashboard/' + key, (v, before) => {
                const n = Number(v) || 0;
                if (n <= (Number(before) || 0)) return;
                react('score-' + role, 150, () => {
                    const ten = n % 10 === 0;
                    return {
                        mood: ten ? 'dance' : 'happy', lines: ten ? 'scoreTen' : 'score', vars: { n, winner: nameOf(role) },
                        count: CROWD.score + (ten ? 2 : 0), seed: key + n + Math.floor(now() / 60000),
                        stay: 3500, spot: (w, h) => scoreSpot(role, w, h)
                    };
                });
            });
        });

        // ---------- a whole match was saved. Waits for the winner celebration to finish ----------
        const seen = new Set();
        db.ref('history').limitToLast(1).on('child_added', s => {
            const m = s.val() || {};
            if (seen.has(s.key)) return;
            seen.add(s.key);
            if (m.separator || (m.winnerRole !== 'p1' && m.winnerRole !== 'p2')) return;
            if (Math.abs(now() - (m.timestamp || 0)) > 30000) return;            // old match, or an edit
            clearTimeout(reactionTimers.game);
            react('match', 6000, () => {
                const n = (window.currentHotStreaks || {})[m.winnerRole] || 1;
                const r = n >= 3 ? resultReaction(m.winnerRole, s.key, 'streakWon', 'streakLost', n)
                                 : resultReaction(m.winnerRole, s.key, 'matchWon', 'matchLost', n);
                return Object.assign(r, { stay: STAY.win });
            });
        });

        // ---------- one game inside a match (the G1-G5 dots) ----------
        // Short wait, because clicking a dot cycles through the results
        let dots = null, dotTimer = null;
        db.ref('record/dots').on('value', s => {
            const next = Object.assign({}, s.val());
            if (!dots) { dots = next; return; }
            clearTimeout(dotTimer);
            dotTimer = setTimeout(() => {
                const changed = Object.keys(next).filter(i => next[i] !== dots[i] && (next[i] === 'A' || next[i] === 'B')).pop();
                dots = next;
                if (changed === undefined) return;
                const winner = next[changed] === 'A' ? 'p1' : 'p2';
                react('game', 0, () => resultReaction(winner, 'game' + changed + JSON.stringify(next), 'gameWon', 'gameLost'));
            }, 1500);
        });

        // ---------- a column just got its sixth Pokemon ----------
        const filled = v => Object.values(v || {}).filter(Boolean).length;
        [['p1', 'slotsAlb'], ['p2', 'slotsBiu']].forEach(([role, key]) => {
            onChange('dashboard/' + key, (v, before) => {
                if (filled(before) >= 6 || filled(v) < 6) return;
                const seed = 'team' + JSON.stringify(v).length + filled(before) + role;
                react('team', 1500, () => ({ mood: 'happy', lines: 'teamReady', mons: shuffled(team(role), seed), seed }));
            });
        });

        // ---------- someone opened the site (at most once a minute, so refreshing does not spam) ----------
        let lastHello = Date.now();
        onChange('presence/list', (v, before) => {
            if (Object.keys(v || {}).length <= Object.keys(before || {}).length || Date.now() - lastHello < 60000) return;
            lastHello = Date.now();
            react('joined', 1500, () => ({ mood: 'hi', lines: 'joined', seed: Date.now() }));
        });

        window.addEventListener('message', e => {
            if (e.data && e.data.type === 'PLAYER_STATE') musicPlaying = e.data.state === 'playing';
        });
    }

    // ==========================================
    // 9. START
    // ==========================================
    document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.id = 'visitor-styles';
        style.textContent = CSS;
        document.head.appendChild(style);
        syncButtons();
        loadDex();
        listen();
        schedule();
    });
})();
