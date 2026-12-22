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
    for(var i=0; i<6; i++) h += `<div class="slot" data-idx="${i}" data-side="${side}" ondragover="allowDrop(event)" ondragleave="leaveDrop(event)" ondrop="drop(event)"></div>`; 
    document.getElementById(id).innerHTML = h; 
};

// Read what's currently in a slot (null if empty)
window.readSlotData = function(slotEl) {
    if (!slotEl) return null;
    var img = slotEl.querySelector('img');
    var txt = slotEl.querySelector('.slot-txt');
    if (!img || !txt || !txt.dataset.id) return null;
    return { img: img.src, name: txt.textContent, id: txt.dataset.id };
};

// Fill (or empty) a slot. One place for the markup so render, drop and swap all match.
window.fillSlot = function(slotEl, data) {
    if (!slotEl) return;
    if (data) {
        slotEl.innerHTML = `<img src="${data.img}" alt="${data.name}" data-name="${data.name}" onerror="this.onerror=null; this.src='https://play.pokemonshowdown.com/sprites/gen5/${data.id}.png'"><div class="slot-txt" data-id="${data.id}">${data.name}</div>`;
        slotEl.classList.add('filled');
        slotEl.draggable = true;
        // Read id/index at drag time, so it's never stale after a swap
        slotEl.ondragstart = function(e) {
            var t = this.querySelector('.slot-txt');
            slotDragStart(e, t ? t.dataset.id : null, parseInt(this.dataset.idx, 10));
        };
        slotEl.ondragend = slotDragEnd;
    } else {
        slotEl.innerHTML = "";
        slotEl.classList.remove('filled');
        slotEl.draggable = false;
        slotEl.ondragstart = null;
        slotEl.ondragend = null;
    }
};

window.renderColumn = function(side, data) {
    if(!data) data = [null,null,null,null,null,null]; 
    
    var container = document.getElementById('slots-'+side);
    if(!container) return; 
    
    var kids = container.getElementsByClassName('slot');
    for(var i=0; i<kids.length; i++) {
        if(data[i]) {
            // Compare by the hidden .slot-txt (id + name). The slot's innerText includes the
            // uppercase overlay label, so it never matched and every slot re-rendered on every update.
            var txt = kids[i].querySelector('.slot-txt');
            var same = kids[i].classList.contains('filled') && txt &&
                       txt.dataset.id === String(data[i].id) && txt.textContent === data[i].name;
            if(!same) window.fillSlot(kids[i], data[i]);
        } else {
            if(kids[i].classList.contains('filled')) window.fillSlot(kids[i], null);
        }
    }
    if(window.isCollapsed) generateMiniIcons(side);
};

// --- 2. DRAG & DROP LOGIC ---
window.allowDrop = function(ev) { ev.preventDefault(); ev.currentTarget.classList.add('drag-over'); ev.dataTransfer.dropEffect = (window.returningId && !window.GEN_DRAG_PAYLOAD) ? "move" : "copy"; };
window.leaveDrop = function(ev) { ev.currentTarget.classList.remove('drag-over'); };

window.drop = function(ev) { 
    ev.preventDefault(); 
    ev.currentTarget.classList.remove('drag-over'); 

    // Slot -> slot: swap (works inside a column and across ALB/BIU)
    if (window.returningId && !window.GEN_DRAG_PAYLOAD) {
        window.swapSlots(window.returningElement, ev.currentTarget);
        clearReturnState();
        return;
    }

    var data = window.GEN_DRAG_PAYLOAD;
    if(!data) { try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); } catch(e){} }
    if(data) { 
        // If the slot already had a different mon, free it in the generator
        var prev = window.readSlotData(ev.currentTarget);
        if (prev && String(prev.id) !== String(data.id)) {
            let genFrame = document.getElementById('frame-gen');
            if (genFrame && genFrame.contentWindow) genFrame.contentWindow.postMessage({ type: 'freePokemon', id: prev.id }, '*');
        }

        window.fillSlot(ev.currentTarget, data);
        
        var parentId = ev.currentTarget.parentElement.id;
var side = parentId.split('-')[1]; 
saveColumnState(side);

if (typeof window.emitUiSfx === 'function') {
    window.emitUiSfx('column_drop');
}

let frame = document.getElementById('frame-gen');
if(frame && frame.contentWindow) frame.contentWindow.postMessage({ type: 'markUsed', id: data.id }, '*');
        
        window.GEN_DRAG_PAYLOAD = null;
        
        if(window.isCollapsed) generateMiniIcons(side);
    } 
};

window.swapSlots = function(srcEl, targetEl) {
    if (!srcEl || !targetEl || srcEl === targetEl) return;

    var a = window.readSlotData(srcEl);
    var b = window.readSlotData(targetEl);

    window.fillSlot(targetEl, a);
    window.fillSlot(srcEl, b);

    var sides = [srcEl.dataset.side, targetEl.dataset.side].filter((s, i, arr) => s && arr.indexOf(s) === i);
    sides.forEach(function(s) {
        saveColumnState(s);
        if (window.isCollapsed) generateMiniIcons(s);
    });

    if (typeof window.emitUiSfx === 'function') window.emitUiSfx('column_drop');
};

function clearReturnState() {
    window.returningId = null;
    window.returningIndex = -1;
    window.returningSide = null;
    window.returningElement = null;
}

window._slotDragToken = 0;

// Cancelled drags used to leave returningId set, so a later GENERATOR_DROP could delete an old slot.
// Clear on dragend, but slightly delayed: the generator's drop message arrives async from the iframe.
function slotDragEnd() {
    var token = window._slotDragToken;
    setTimeout(function() {
        if (window._slotDragToken === token) clearReturnState();
    }, 400);
}

function slotDragStart(e, id, idx) {
    e.dataTransfer.setData("text/return", id);
    e.dataTransfer.effectAllowed = "move";
    
    let el = e.target;
    if (!el.classList.contains('slot')) {
        el = el.closest('.slot');
    }
    
    window._slotDragToken++;
    window.GEN_DRAG_PAYLOAD = null; // a cancelled generator drag must not leak into this one
    window.returningId = id; 
    window.returningIndex = parseInt(idx, 10);
    window.returningElement = el;
    
    if(el && el.dataset.side) {
        window.returningSide = el.dataset.side;
    } else {
        let p = el.parentElement;
        if(p.id.includes('alb')) window.returningSide = 'alb';
        else window.returningSide = 'biu';
    }
}

// --- 3. RETURN TO GENERATOR LOGIC ---
window.allowReturnDrop = function(ev) { if(window.returningId) ev.preventDefault(); };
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

        let dbKey = (window.returningSide === 'alb') ? 'slotsAlb' : 'slotsBiu';
        window.db.ref('dashboard/' + dbKey + '/' + window.returningIndex).set(null);

        clearReturnState();
    }
};

// --- 4. STATE MANAGEMENT ---
window.saveColumnState = function(side) {
    var slots = [];
    var container = document.getElementById('slots-'+side);
    var kids = container.getElementsByClassName('slot');
    for(var i=0; i<kids.length; i++) {
        var img = kids[i].querySelector('img');
        var txt = kids[i].querySelector('.slot-txt');
        if(img && txt) slots.push({ img: img.src, name: txt.innerText, id: txt.dataset.id });
        else slots.push(null);
    }
    window.db.ref('dashboard/slots' + (side==='alb'?'Alb':'Biu')).set(slots);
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