/* drag-drop-manager.js */
/* Handles the Dashboard UI, Drag & Drop Logic, and View States */

window.GEN_DRAG_PAYLOAD = null;
window.returningIndex = -1;
window.returningSide = null;
window.returningId = null;

// --- 1. INITIALIZATION & RENDERING ---
window.initSlots = function(id) {
    var h = '';
    let side = id.includes('alb') ? 'alb' : 'biu';
    for (var i = 0; i < 6; i++) {
        h += `<div class="slot" data-idx="${i}" data-side="${side}"
                ondragstart="slotDragStart(event)" ondragend="slotDragEnd(event)"
                ondragover="allowDrop(event)" ondragleave="leaveDrop(event)" ondrop="drop(event)"></div>`;
    }
    document.getElementById(id).innerHTML = h;
};

// Put a Pokémon into a slot (or empty it when p is null)
window.fillSlot = function(el, p) {
    if (!el) return;
    el.innerHTML = '';
    el.classList.toggle('filled', !!p);
    el.draggable = !!p;
    if (!p) return;

    const img = document.createElement('img');
    img.alt = p.name || p.id;
    img.onerror = () => { img.onerror = null; img.src = `https://play.pokemonshowdown.com/sprites/gen5/${p.id}.png`; };
    img.src = p.img;

    const data = document.createElement('div');         // hidden, read by export and Battle
    data.className = 'slot-txt';
    data.dataset.id = p.id;
    data.textContent = p.name;

    const label = document.createElement('div');        // the name shown on hover
    label.className = 'slot-overlay-name';
    label.textContent = p.name;

    el.append(img, data, label);
};

// Read the Pokémon currently in a slot (null if empty)
window.readSlot = function(el) {
    if (!el) return null;
    var img = el.querySelector('img');
    var txt = el.querySelector('.slot-txt');
    return (img && txt) ? { img: img.src, name: txt.textContent, id: txt.dataset.id } : null;
};

window.renderColumn = function(side, data) {
    if (!data) data = [null, null, null, null, null, null];

    var container = document.getElementById('slots-' + side);
    if (!container) return;

    var kids = container.getElementsByClassName('slot');
    for (var i = 0; i < kids.length; i++) {
        var current = window.readSlot(kids[i]);
        var incoming = data[i] || null;
        if (incoming) {
            if (!current || current.id !== incoming.id) window.fillSlot(kids[i], incoming);
        } else if (current) {
            window.fillSlot(kids[i], null);
        }
    }
    if (window.isCollapsed) generateMiniIcons(side);
};

// --- 2. THE DRAGGED POKEMON ---
// The browser's own drag picture is a flat, see-through screenshot. It is hidden, and this draws
// a lifted sprite that swings with the mouse, leaves sparks, leans into slots and lands or flies home.
const BLANK_DRAG_IMAGE = new Image();
BLANK_DRAG_IMAGE.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const dragGhost = {
    el: null, canvas: null, active: false, target: null, sparks: [],
    x: 0, y: 0, mx: 0, my: 0, tilt: 0, scale: 1,
    calm: window.matchMedia('(prefers-reduced-motion: reduce)'),

    build() {
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'drag-sparks';
        this.el = document.createElement('div');
        this.el.className = 'drag-ghost';
        this.el.innerHTML = '<div class="drag-ghost-glow"></div><img alt=""><div class="drag-ghost-shadow"></div>';
        document.body.append(this.canvas, this.el);
        this.ctx = this.canvas.getContext('2d');
    },

    start(img, x, y, home) {
        if (!this.el) this.build();
        clearTimeout(this.hideTimer);
        this.el.querySelector('img').src = img;
        this.el.getAnimations().forEach(a => a.cancel());
        this.el.classList.add('show');
        this.home = home;                       // rectangle to fly back to if the drop is cancelled
        this.x = this.mx = x;
        this.y = this.my = y;
        this.tilt = 0;
        this.scale = 0.7;
        this.target = null;
        this.active = true;
        this.color = window.currentAccent || '#00ff9d';
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
        document.body.classList.add('drag-live');
        this.last = performance.now();
        if (!this.running) { this.running = true; requestAnimationFrame(t => this.frame(t)); }
    },

    move(x, y) { this.mx = x; this.my = y; },

    frame(now) {
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;

        if (this.active) {
            // over a slot the sprite is pulled toward its centre
            let tx = this.mx, ty = this.my, size = 1.12;
            if (this.target) {
                const r = this.target.getBoundingClientRect();
                tx += (r.left + r.width / 2 - tx) * 0.55;
                ty += (r.top + r.height / 2 - ty) * 0.55;
                size = 0.95;
            }
            const ease = this.calm.matches ? 1 : 1 - Math.exp(-dt * 26);
            const px = this.x, py = this.y;
            this.x += (tx - this.x) * ease;
            this.y += (ty - this.y) * ease;
            this.scale += (size - this.scale) * (1 - Math.exp(-dt * 14));

            if (!this.calm.matches && dt > 0) {
                const speed = (this.x - px) / dt;
                this.tilt += (Math.max(-24, Math.min(24, speed * 0.022)) - this.tilt) * (1 - Math.exp(-dt * 10));
                const moved = Math.hypot(this.x - px, this.y - py);
                for (let n = Math.min(4, moved / 7 + Math.random() * 0.4); n >= 1; n--) this.spark(1);
            }
            this.place();
        }
        this.drawSparks(dt);

        if (this.active || this.sparks.length) requestAnimationFrame(t => this.frame(t));
        else { this.running = false; }
    },

    place() {
        this.el.style.transform = `translate(${this.x}px, ${this.y}px) rotate(${this.tilt}deg) scale(${this.scale})`;
    },

    spark(power) {
        const angle = Math.random() * Math.PI * 2, speed = (15 + Math.random() * 35) * power;
        this.sparks.push({
            x: this.x + (Math.random() - 0.5) * 44 / power, y: this.y + (Math.random() - 0.5) * 44 / power,
            vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed + 12,
            size: 1.2 + Math.random() * 2, life: 0.35 + Math.random() * 0.4, age: 0
        });
    },

    drawSparks(dt) {
        const ctx = this.ctx;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.sparks = this.sparks.filter(s => (s.age += dt) < s.life);
        ctx.globalCompositeOperation = 'lighter';
        this.sparks.forEach(s => {
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            const k = 1 - s.age / s.life;
            ctx.fillStyle = this.color;
            ctx.globalAlpha = k * 0.3;
            ctx.beginPath(); ctx.arc(s.x, s.y, s.size * 3 * k, 0, 7); ctx.fill();
            ctx.fillStyle = '#fff';
            ctx.globalAlpha = k;
            ctx.beginPath(); ctx.arc(s.x, s.y, s.size * k, 0, 7); ctx.fill();
        });
        ctx.globalAlpha = 1;
    },

    // how: 'land' (into a slot), 'absorb' (back into the generator), 'cancel' (flies home)
    finish(how) {
        if (!this.active) return;
        this.active = false;
        this.target = null;
        document.body.classList.remove('drag-live', 'drag-from-column');

        const from = this.el.style.transform;
        let to = `translate(${this.x}px, ${this.y}px) scale(0.2)`, time = 180;
        if (how === 'cancel' && this.home) {
            to = `translate(${this.home.left + this.home.width / 2}px, ${this.home.top + this.home.height / 2}px) scale(0.8)`;
            time = 260;
        }
        if (how === 'land') time = 60;          // the slot plays its own landing animation
        if (how !== 'cancel' && !this.calm.matches) for (let i = 0; i < 22; i++) this.spark(4.5);

        this.el.animate(
            [{ transform: from, opacity: 1 }, { transform: to, opacity: 0 }],
            { duration: this.calm.matches ? 1 : time, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' }
        );
        this.hideTimer = setTimeout(() => this.el.classList.remove('show'), time);
    }
};

const uiSound = (name, opts) => { if (typeof window.playUiSfx === 'function') window.playUiSfx(name, opts); };       // only you hear it
const sharedSound = (name, opts) => { if (typeof window.emitUiSfx === 'function') window.emitUiSfx(name, opts); };   // both players hear it
const countFilled = side => document.querySelectorAll('#slots-' + side + ' .slot.filled').length;

// Sound for a new Pokemon: the note climbs with every slot filled, and the sixth one gets a fanfare
function addedSound(side, before) {
    const now = countFilled(side);
    if (now === 6 && before < 6) sharedSound('column_full');
    else sharedSound('column_drop', { step: now });
}

function landIn(slot) {
    slot.classList.remove('landed');
    void slot.offsetWidth;
    slot.classList.add('landed');
    setTimeout(() => slot.classList.remove('landed'), 600);
}

// The mouse position inside a tab page, converted to a position on the dashboard
function framePoint(frame, e) {
    const r = frame.getBoundingClientRect();
    const zoom = r.width / (frame.contentWindow.innerWidth || r.width);     // Settings > Text size
    return { x: r.left + e.clientX * zoom, y: r.top + e.clientY * zoom, zoom, left: r.left, top: r.top };
}

// Tab pages swallow mouse events, so listen inside each of them as well
function watchFrame(frame) {
    let doc = null;
    try { doc = frame.contentDocument; } catch (e) {}
    if (!doc || doc._dragWatched) return;
    doc._dragWatched = true;

    doc.addEventListener('dragover', e => { const p = framePoint(frame, e); dragGhost.move(p.x, p.y); }, true);
    if (frame.id !== 'frame-gen') return;

    // Picking a card up in the Generator (runs after gen.html's own dragstart)
    doc.addEventListener('dragstart', e => {
        const card = e.target.closest && e.target.closest('.poke-card');
        const p = window.GEN_DRAG_PAYLOAD;
        if (!card || !p) return;
        const at = framePoint(frame, e), r = card.getBoundingClientRect();
        e.dataTransfer.setDragImage(BLANK_DRAG_IMAGE, 0, 0);
        window.returningElement = null;
        dragGhost.start(p.img, at.x, at.y, {
            left: at.left + r.left * at.zoom, top: at.top + r.top * at.zoom, width: r.width * at.zoom, height: r.height * at.zoom
        });
        uiSound('column_pick');
        setTimeout(() => { card.style.opacity = '0.3'; }, 0);
        card.addEventListener('dragend', () => {
            card.style.opacity = '';
            window.GEN_DRAG_PAYLOAD = null;
            if (dragGhost.active) { dragGhost.finish('cancel'); uiSound('column_cancel'); }
        }, { once: true });
    });
}

document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.tab-content iframe').forEach(frame => {
        frame.addEventListener('load', () => watchFrame(frame));
        watchFrame(frame);
    });
    document.addEventListener('dragover', e => dragGhost.move(e.clientX, e.clientY), true);
});


// --- 3. DRAG & DROP LOGIC ---
window.clearReturnState = function() {
    window.returningId = null;
    window.returningIndex = -1;
    window.returningSide = null;
    window.returningElement = null;
    document.querySelectorAll('.slot.dragging').forEach(s => s.classList.remove('dragging'));
};

window.slotDragStart = function(e) {
    var el = e.currentTarget;
    var p = window.readSlot(el);
    if (!p) { e.preventDefault(); return; }

    clearTimeout(window.returnTimer);
    window.clearReturnState();
    window.GEN_DRAG_PAYLOAD = null; // this is a column move, not a generator drop
    window.returningId = p.id;
    window.returningIndex = parseInt(el.dataset.idx, 10);
    window.returningSide = el.dataset.side;
    window.returningElement = el;

    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/return', p.id);
    e.dataTransfer.setDragImage(BLANK_DRAG_IMAGE, 0, 0);
    dragGhost.start(p.img, e.clientX, e.clientY, el.getBoundingClientRect());
    document.body.classList.add('drag-from-column');
    el.classList.add('dragging');
    uiSound('column_pick');
};

window.slotDragEnd = function(e) {
    const cancel = () => {
        if (dragGhost.active) { dragGhost.finish('cancel'); uiSound('column_cancel'); }
        window.clearReturnState();
    };
    if (e && e.dataTransfer && e.dataTransfer.dropEffect === 'none') { cancel(); return; }
    // Short delay so a drop on the generator (sent via postMessage) is handled first
    window.returnTimer = setTimeout(cancel, 150);
};

window.allowDrop = function(ev) {
    ev.preventDefault();
    const slot = ev.currentTarget;
    ev.dataTransfer.dropEffect = window.returningElement ? 'move' : 'copy';
    if (slot.classList.contains('drag-over')) return;
    slot.classList.add('drag-over');
    if (slot === window.returningElement) return;
    dragGhost.target = slot;
    uiSound('column_hover', { step: Number(slot.dataset.idx) });
};

window.leaveDrop = function(ev) {
    ev.currentTarget.classList.remove('drag-over');
    if (dragGhost.target === ev.currentTarget) dragGhost.target = null;
};

window.drop = function(ev) {
    ev.preventDefault();
    var target = ev.currentTarget;
    target.classList.remove('drag-over');

    // A) Moving a Pokémon that's already in a column (same or other column)
    if (window.returningElement) {
        var from = window.returningElement;
        if (from === target) return;            // put back where it was: slotDragEnd handles it
        dragGhost.finish('land');
        window.moveSlot(from, target);
        window.clearReturnState();
        return;
    }

    // B) New Pokémon dragged in from the generator
    var data = window.GEN_DRAG_PAYLOAD;
    if (!data) { try { data = JSON.parse(ev.dataTransfer.getData('text/plain')); } catch (e) {} }
    if (!data || !data.id) return;

    window.syncLock = true;
    var side = target.dataset.side;
    var before = countFilled(side);
    var replaced = window.readSlot(target);

    dragGhost.finish('land');
    window.fillSlot(target, data);
    landIn(target);
    saveColumnState(side);

    var frame = document.getElementById('frame-gen');
    if (frame && frame.contentWindow) {
        // If we dropped on top of another Pokémon, give that one back to the generator
        if (replaced && replaced.id !== data.id) {
            frame.contentWindow.postMessage({ type: 'freePokemon', id: replaced.id }, '*');
        }
        frame.contentWindow.postMessage({ type: 'markUsed', id: data.id }, '*');
    }

    if (replaced) sharedSound('column_swap');
    else addedSound(side, before);

    window.GEN_DRAG_PAYLOAD = null;
    setTimeout(() => window.syncLock = false, 1000);
    if (window.isCollapsed) generateMiniIcons(side);
};

// Move a Pokémon between slots. Empty target = move, filled target = swap.
window.moveSlot = function(fromEl, toEl) {
    if (!fromEl || !toEl || fromEl === toEl) return;

    var moving = window.readSlot(fromEl);
    if (!moving) return;
    var other = window.readSlot(toEl);
    var toSide = toEl.dataset.side;
    var before = countFilled(toSide);

    window.syncLock = true;
    window.fillSlot(toEl, moving);
    window.fillSlot(fromEl, other);
    landIn(toEl);
    if (other) landIn(fromEl);

    // Save both columns in ONE write so the other user never sees a half-finished move
    var sides = [fromEl.dataset.side, toSide].filter((s, i, a) => a.indexOf(s) === i);
    var update = {};
    sides.forEach(s => {
        update['slots' + (s === 'alb' ? 'Alb' : 'Biu')] = window.getColumnState(s);
        if (window.isCollapsed) generateMiniIcons(s);
    });
    window.db.ref('dashboard').update(update);

    if (other) sharedSound('column_swap');
    else addedSound(toSide, before);
    setTimeout(() => window.syncLock = false, 1000);
};

// --- 4. RETURN TO GENERATOR LOGIC ---
window.allowReturnDrop = function(ev) { if (window.returningId) ev.preventDefault(); };
window.returnDrop = function(ev) { ev.preventDefault(); handleReturnLogic(); };

window.handleReturnLogic = function() {
    if (window.returningId && window.returningSide && window.returningIndex > -1) {
        let frame = document.getElementById('frame-gen');
        if (frame && frame.contentWindow) {
            frame.contentWindow.postMessage({ type: 'freePokemon', id: window.returningId }, '*');
        }

        dragGhost.finish('absorb');
        sharedSound('column_remove');

        window.fillSlot(window.returningElement, null);
        let dbKey = (window.returningSide === 'alb') ? 'slotsAlb' : 'slotsBiu';
        window.db.ref('dashboard/' + dbKey + '/' + window.returningIndex).set(null);
        if (window.isCollapsed) generateMiniIcons(window.returningSide);
    }
    window.clearReturnState();
};

// --- 5. STATE MANAGEMENT ---
window.getColumnState = function(side) {
    var slots = [];
    var kids = document.getElementById('slots-' + side).getElementsByClassName('slot');
    for (var i = 0; i < kids.length; i++) slots.push(window.readSlot(kids[i]));
    return slots;
};

window.saveColumnState = function(side) {
    window.db.ref('dashboard/slots' + (side === 'alb' ? 'Alb' : 'Biu')).set(window.getColumnState(side));
};

window.clearCol = function(p) {
    window.syncLock = true;

    var container = document.getElementById('slots-' + p);
    var kids = container.getElementsByClassName('slot');
    let frame = document.getElementById('frame-gen');
    let hadPokemon = false;

    for (var i = 0; i < kids.length; i++) {
        var txt = kids[i].querySelector('.slot-txt');
        if (txt && txt.dataset.id) {
            hadPokemon = true;
            if (frame && frame.contentWindow) {
                frame.contentWindow.postMessage({ type: 'freePokemon', id: txt.dataset.id }, '*');
            }
        }
    }

    if (hadPokemon) sharedSound('column_clear');

    window.initSlots('slots-' + p);

    let emptySlots = [null, null, null, null, null, null];
    window.db.ref('dashboard/slots' + (p === 'alb' ? 'Alb' : 'Biu')).set(emptySlots);

    setTimeout(() => window.syncLock = false, 1000);
    if (window.isCollapsed) generateMiniIcons(p);
};

// --- 6. VIEW & COLLAPSE LOGIC ---
window.isCollapsed = false;
window.toggleCollapse = function() {
    window.isCollapsed = !window.isCollapsed;

    const stage = document.querySelector('.stage');
    if (stage) stage.classList.toggle('side-collapsed', window.isCollapsed);

    const icons = document.querySelectorAll('.collapse-btn i');
    icons.forEach(icon => {
        icon.className = window.isCollapsed ? "fas fa-expand-alt" : "fas fa-compress-alt";
    });

    ['alb', 'biu'].forEach(side => {
        const col = document.getElementById('col-' + side);
        const list = document.getElementById('slots-' + side);
        const miniRow = document.getElementById('mini-' + side);

        if (!col || !list || !miniRow) return;

        if (window.isCollapsed) {
            generateMiniIcons(side);
            list.classList.add('collapsed');
            miniRow.classList.add('active');
            col.classList.add('collapsed-view');
        } else {
            list.classList.remove('collapsed');
            miniRow.classList.remove('active');
            col.classList.remove('collapsed-view');
        }
    });
};

window.generateMiniIcons = function(side) {
    const slots = document.getElementById('slots-' + side).getElementsByClassName('slot');
    document.getElementById('mini-' + side).replaceChildren(...Array.from(slots, slot => {
        const mini = document.createElement('div');
        const source = slot.querySelector('img');
        mini.className = 'mini-slot' + (source ? '' : ' empty');
        if (source) {
            const img = document.createElement('img');
            img.src = source.src;
            img.alt = source.alt;
            mini.title = source.alt;            // name on hover
            mini.appendChild(img);
        }
        return mini;
    }));
};

window.centerCollapsed = false;
window.toggleCenterCollapse = function() {
    window.centerCollapsed = !window.centerCollapsed;
    const colC = document.querySelector('.col-c');
    const icon = document.getElementById('c-collapse-icon');
    if(window.centerCollapsed) { colC.classList.add('minimized'); if(icon) icon.className = "fas fa-expand-alt"; }
    else { colC.classList.remove('minimized'); if(icon) icon.className = "fas fa-compress-alt"; }
};

// --- NEW: Master Toggle for Tab Bar Button ---
window.toggleAll = function() {
    // Determine target state based on center window
    // If Center is Open (collapsed=false), we want to Close All (target=true)
    // If Center is Closed (collapsed=true), we want to Open All (target=false)
    const targetState = !window.centerCollapsed;
    
    // 1. Set Center State
    if (window.centerCollapsed !== targetState) {
        window.toggleCenterCollapse();
    }
    
    // 2. Set Columns State (Match the center state)
    if (window.isCollapsed !== targetState) {
        window.toggleCollapse();
    }
};

window.switchTab = function(viewId, btn) { 
    if (document.querySelector('.tab.active').dataset.id === 'tab-' + viewId && !window.centerCollapsed) { window.toggleCenterCollapse(); return; }
    if (window.centerCollapsed) { window.toggleCenterCollapse(); }
    
    // UI Update
    document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active')); 
    document.querySelectorAll('.tab').forEach(el => el.classList.remove('active')); 
    document.getElementById('view-'+viewId).classList.add('active'); 
    btn.classList.add('active'); 
    
    // Sync Presence
    if(window.updatePresence) window.updatePresence();
};

// --- 7. SEND A WHOLE COLUMN TO THE BATTLE TAB ---
window.battleSendBusy = {};

// Sends one Pokemon and waits for battle.html to answer
function addOneToBattle(name) {
    return new Promise(resolve => {
        const frame = document.getElementById('frame-battle');
        if (!frame || !frame.contentWindow) return resolve(false);

        const requestId = 'col-' + Date.now() + '-' + Math.random();
        const done = ok => {
            clearTimeout(timer);
            window.removeEventListener('message', onReply);
            resolve(ok);
        };
        const onReply = e => {
            const d = e.data;
            if (d && d.type === 'BATTLE_ADD_RESULT' && d.requestId === requestId) done(!!d.ok);
        };
        const timer = setTimeout(() => done(false), 15000);

        window.addEventListener('message', onReply);
        frame.contentWindow.postMessage({ type: 'ADD_TO_BATTLE', name, requestId }, '*');
    });
}

// Returns true only if every Pokemon in the column was added
window.sendColumnToBattle = async function(side, btn) {
    if (window.battleSendBusy[side]) return false;
    const team = window.getColumnState(side).filter(Boolean);

    window.battleSendBusy[side] = true;
    if (btn) { btn.classList.remove('sent', 'failed'); btn.classList.add('sending'); }

    let added = 0;
    // Battle puts new cards on top, so send last-to-first to keep the column order
    for (let i = team.length - 1; i >= 0; i--) {
        if (await addOneToBattle(team[i].name || team[i].id)) added++;
    }

    const ok = team.length > 0 && added === team.length;
    window.battleSendBusy[side] = false;
    if (btn) {
        btn.classList.remove('sending');
        btn.classList.add(ok ? 'sent' : 'failed');
        setTimeout(() => btn.classList.remove('sent', 'failed'), 1500);
    }
    return ok;
};