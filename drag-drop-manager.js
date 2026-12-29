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
    if (p) {
        el.innerHTML = `<img src="${p.img}" onerror="this.src='https://play.pokemonshowdown.com/sprites/gen5/${p.id}.png'"><div class="slot-txt" data-id="${p.id}">${p.name}</div>`;
        el.classList.add('filled');
        el.draggable = true;
    } else {
        el.innerHTML = '';
        el.classList.remove('filled');
        el.draggable = false;
    }
};

// Read the Pokémon currently in a slot (null if empty)
window.readSlot = function(el) {
    if (!el) return null;
    var img = el.querySelector('img');
    var txt = el.querySelector('.slot-txt');
    return (img && txt) ? { img: img.src, name: txt.innerText || txt.textContent, id: txt.dataset.id } : null;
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

// --- 2. DRAG & DROP LOGIC ---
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

    window.GEN_DRAG_PAYLOAD = null; // this is a column move, not a generator drop
    window.returningId = p.id;
    window.returningIndex = parseInt(el.dataset.idx, 10);
    window.returningSide = el.dataset.side;
    window.returningElement = el;

    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/return', p.id);
    el.classList.add('dragging');
};

window.slotDragEnd = function() {
    // Short delay so a drop on the generator (sent via postMessage) is handled first
    setTimeout(window.clearReturnState, 150);
};

window.allowDrop = function(ev) {
    ev.preventDefault();
    ev.currentTarget.classList.add('drag-over');
    ev.dataTransfer.dropEffect = window.returningElement ? 'move' : 'copy';
};

window.leaveDrop = function(ev) { ev.currentTarget.classList.remove('drag-over'); };

window.drop = function(ev) {
    ev.preventDefault();
    var target = ev.currentTarget;
    target.classList.remove('drag-over');

    // A) Moving a Pokémon that's already in a column (same or other column)
    if (window.returningElement) {
        window.moveSlot(window.returningElement, target);
        window.clearReturnState();
        return;
    }

    // B) New Pokémon dragged in from the generator
    var data = window.GEN_DRAG_PAYLOAD;
    if (!data) { try { data = JSON.parse(ev.dataTransfer.getData('text/plain')); } catch (e) {} }
    if (!data || !data.id) return;

    window.syncLock = true;
    var side = target.dataset.side;
    var replaced = window.readSlot(target);

    window.fillSlot(target, data);
    saveColumnState(side);

    var frame = document.getElementById('frame-gen');
    if (frame && frame.contentWindow) {
        // If we dropped on top of another Pokémon, give that one back to the generator
        if (replaced && replaced.id !== data.id) {
            frame.contentWindow.postMessage({ type: 'freePokemon', id: replaced.id }, '*');
        }
        frame.contentWindow.postMessage({ type: 'markUsed', id: data.id }, '*');
    }

    if (typeof window.emitUiSfx === 'function') window.emitUiSfx('column_drop');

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

    window.syncLock = true;
    window.fillSlot(toEl, moving);
    window.fillSlot(fromEl, other);

    // Save both columns in ONE write so the other user never sees a half-finished move
    var sides = [fromEl.dataset.side, toEl.dataset.side].filter((s, i, a) => a.indexOf(s) === i);
    var update = {};
    sides.forEach(s => {
        update['slots' + (s === 'alb' ? 'Alb' : 'Biu')] = window.getColumnState(s);
        if (window.isCollapsed) generateMiniIcons(s);
    });
    window.db.ref('dashboard').update(update);

    if (typeof window.emitUiSfx === 'function') window.emitUiSfx('column_drop');
    setTimeout(() => window.syncLock = false, 1000);
};

// --- 3. RETURN TO GENERATOR LOGIC ---
window.allowReturnDrop = function(ev) { if (window.returningId) ev.preventDefault(); };
window.returnDrop = function(ev) { ev.preventDefault(); handleReturnLogic(); };

window.handleReturnLogic = function() {
    if (window.returningId && window.returningSide && window.returningIndex > -1) {
        let frame = document.getElementById('frame-gen');
        if (frame && frame.contentWindow) {
            frame.contentWindow.postMessage({ type: 'freePokemon', id: window.returningId }, '*');
        }

        if (typeof window.emitUiSfx === 'function') {
            window.emitUiSfx('column_remove');
        }

        window.fillSlot(window.returningElement, null);
        let dbKey = (window.returningSide === 'alb') ? 'slotsAlb' : 'slotsBiu';
        window.db.ref('dashboard/' + dbKey + '/' + window.returningIndex).set(null);
        if (window.isCollapsed) generateMiniIcons(window.returningSide);
    }
    window.clearReturnState();
};

// --- 4. STATE MANAGEMENT ---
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

    if (hadPokemon && typeof window.emitUiSfx === 'function') {
        window.emitUiSfx('column_remove');
    }

    window.initSlots('slots-' + p);

    let emptySlots = [null, null, null, null, null, null];
    window.db.ref('dashboard/slots' + (p === 'alb' ? 'Alb' : 'Biu')).set(emptySlots);

    setTimeout(() => window.syncLock = false, 1000);
    if (window.isCollapsed) generateMiniIcons(p);
};

// --- 5. VIEW & COLLAPSE LOGIC ---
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
    const miniRow = document.getElementById('mini-' + side);
    const slots = document.getElementById('slots-' + side).getElementsByClassName('slot');
    let html = '';
    for(let i=0; i < slots.length; i++) {
        const img = slots[i].querySelector('img');
        if (img) html += `<div class="mini-slot"><img src="${img.src}"></div>`;
        else html += `<div class="mini-slot empty"></div>`;
    }
    miniRow.innerHTML = html;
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

// --- 6. SEND A WHOLE COLUMN TO THE BATTLE TAB ---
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