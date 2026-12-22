/* export-manager.js */
/* Handles fetching data and generating the Showdown export text */

// Maps both Showdown-style keys (atk/def/spa/spd/spe) and calc setdex keys (at/df/sa/sd/sp)
const EXPORT_STAT_LABELS = {
    hp: 'HP',
    atk: 'Atk', at: 'Atk',
    def: 'Def', df: 'Def',
    spa: 'SpA', sa: 'SpA',
    spd: 'SpD', sd: 'SpD',
    spe: 'Spe', sp: 'Spe'
};

// Set fields can be arrays of alternatives; take the first one
function exportFirstOption(v) {
    return Array.isArray(v) ? exportFirstOption(v[0]) : v;
}

// Shown when the clipboard API refuses (e.g. Safari after the slow setdex fetch)
window.showCopyFallback = function(text) {
    let wrap = document.getElementById('copy-fallback');
    if (wrap) wrap.remove();

    wrap = document.createElement('div');
    wrap.id = 'copy-fallback';
    wrap.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.7);display:flex;align-items:center;justify-content:center;';
    wrap.innerHTML = `
        <div style="background:#111;border:1px solid #444;border-radius:10px;padding:14px;width:min(560px,92vw);display:flex;flex-direction:column;gap:10px;font-family:'Segoe UI',sans-serif;color:#ddd;">
            <div style="font-weight:700;">Clipboard blocked, press Ctrl+C / Cmd+C to copy</div>
            <textarea readonly style="width:100%;height:320px;background:#000;color:#eee;border:1px solid #333;border-radius:6px;padding:8px;font-family:monospace;font-size:12px;"></textarea>
            <button type="button" style="align-self:flex-end;padding:6px 14px;border-radius:6px;border:1px solid #555;background:#222;color:#fff;cursor:pointer;">Close</button>
        </div>`;
    const ta = wrap.querySelector('textarea');
    ta.value = text;
    wrap.querySelector('button').onclick = () => wrap.remove();
    wrap.addEventListener('click', e => { if (e.target === wrap) wrap.remove(); });
    document.body.appendChild(wrap);
    ta.focus();
    ta.select();
};

window.exportTeam = async function(side) {
    var btn = document.getElementById('export-' + side);
    var originalIcon = '<i class="fas fa-file-export"></i> Export Team';
    btn.innerHTML = '<i class="fas fa-spinner"></i> Exporting...';
    
    var container = document.getElementById('slots-' + side);
    var kids = container.getElementsByClassName('slot');
    var exportText = "";
    var monsToFetch = [];
    
    // 1. Collect Pokemon from slots
    for(var i=0; i<kids.length; i++) {
        var txt = kids[i].querySelector('.slot-txt');
        if(txt && txt.dataset.id) {
            monsToFetch.push({ name: txt.innerText.trim(), id: txt.dataset.id });
        }
    }
    
    if(monsToFetch.length === 0) { 
        alert("Column is empty!"); 
        btn.innerHTML = originalIcon; 
        return; 
    }

    // 2. Load Setdex if not cached
    if (!window.SETDEX_CACHE) {
        try {
            const proxyUrl = "https://corsproxy.io/?";
            const calcUrl = "https://calc.pokemonshowdown.com/data/sets/gen9.js"; 
            const res = await fetch(proxyUrl + calcUrl);
            if(res.ok) {
                let text = await res.text();
                let start = text.indexOf('{');
                let end = text.lastIndexOf('}');
                if (start !== -1 && end !== -1) {
                    window.SETDEX_CACHE = JSON.parse(text.substring(start, end + 1));
                }
            }
        } catch(e) { console.warn("Setdex fetch failed", e); }
    }

    // 3. Generate Set Data
    for (let mon of monsToFetch) {
        let set = null;
        let baseName = mon.name;
        let isMega = false;
        let megaStone = "";
        
        // Handle Mega Logic
        if(baseName.includes("Mega")) {
            isMega = true;
            let parts = baseName.split(" Mega");
            let cleanBase = parts[0].trim();
            let suffix = parts[1] ? parts[1].trim() : "";
            let lookupName = cleanBase + (suffix ? " " + suffix : "");
            
            if(window.MEGA_STONE_EXCEPTIONS[lookupName]) megaStone = window.MEGA_STONE_EXCEPTIONS[lookupName];
            else if(window.MEGA_STONE_EXCEPTIONS[cleanBase]) megaStone = window.MEGA_STONE_EXCEPTIONS[cleanBase];
            else megaStone = cleanBase + "ite" + (suffix ? " " + suffix : "");
            
            if(cleanBase === "Kyogre" && suffix.includes("Primal")) megaStone = "Blue Orb";
            if(cleanBase === "Groudon" && suffix.includes("Primal")) megaStone = "Red Orb";
            if(cleanBase === "Rayquaza") megaStone = ""; 
            baseName = cleanBase;
        }

        // Try to find a set in local constants or external cache
        if (window.COMPETITIVE_SETS[baseName]) {
            set = window.COMPETITIVE_SETS[baseName];
        } else if (window.SETDEX_CACHE) {
            let setData = window.SETDEX_CACHE[baseName];
            if (!setData) {
                let cleanId = baseName.toLowerCase().replace(/[^a-z0-9]/g, '');
                let foundKey = Object.keys(window.SETDEX_CACHE).find(k => k.toLowerCase().replace(/[^a-z0-9]/g, '') === cleanId);
                if(foundKey) setData = window.SETDEX_CACHE[foundKey];
            }
            if (setData) {
                let firstSetName = Object.keys(setData)[0];
                set = setData[firstSetName];
            }
        }

        // Build String
        if (set) {
            let setItem = exportFirstOption(set.item);
            let setAbility = exportFirstOption(set.ability);
            let setNature = exportFirstOption(set.nature);
            let setTera = exportFirstOption(set.teraType);
            let setEvs = exportFirstOption(set.evs);

            let item = isMega && megaStone ? megaStone : (setItem || 'Leftovers');
            exportText += `${baseName} @ ${item}\n`;
            if(setAbility) exportText += `Ability: ${setAbility}\n`;
            if(set.level && set.level != 100) exportText += `Level: ${set.level}\n`;
            if(setTera && !isMega) exportText += `Tera Type: ${setTera}\n`;
            if(setEvs) {
                if(typeof setEvs === 'string') exportText += `EVs: ${setEvs}\n`;
                else {
                    let evList = [];
                    for (const [stat, val] of Object.entries(setEvs)) {
                        const label = EXPORT_STAT_LABELS[String(stat).toLowerCase()];
                        if(val > 0 && label) evList.push(`${val} ${label}`);
                    }
                    if(evList.length > 0) exportText += `EVs: ${evList.join(' / ')}\n`;
                }
            }
            if(setNature) exportText += `${setNature} Nature\n`;
            if(set.moves) set.moves.map(exportFirstOption).filter(Boolean).forEach(m => exportText += `- ${m}\n`);
            exportText += `\n`;
        } else {
            // FALLBACK API FETCH
            try {
                let query = baseName.toLowerCase().replace(/ /g, '-').replace(/[^a-z0-9-]/g, '');
                let res = await fetch(`https://pokeapi.co/api/v2/pokemon/${query}`);
                if(!res.ok) throw new Error("Not found");
                let data = await res.json();
                let stats = {};
                data.stats.forEach(s => stats[s.stat.name] = s.base_stat);
                let isFast = stats['speed'] >= 100;
                let isAttacker = stats['attack'] > stats['special-attack'];
                let isBulky = (stats['hp'] > 90 || stats['defense'] > 90 || stats['special-defense'] > 90) && stats['speed'] < 80;
                let smartItem = 'Leftovers';
                if (isMega && megaStone) smartItem = megaStone;
                else {
                    if (isFast && (stats['attack'] > 100 || stats['special-attack'] > 100)) smartItem = 'Life Orb';
                    else if (isBulky) smartItem = 'Leftovers';
                    else if (stats['speed'] > 130) smartItem = 'Focus Sash';
                    else smartItem = 'Heavy-Duty Boots';
                }
                // Defensive stat to invest in when bulky
                let bulkStat = (stats['defense'] > stats['special-defense']) ? 'Def' : 'SpD';

                // Nature: fast special attackers get Timid (Jolly lowered their SpA before)
                let nature;
                if (isBulky) nature = isAttacker ? 'Adamant' : (bulkStat === 'Def' ? 'Bold' : 'Calm');
                else if (isFast) nature = isAttacker ? 'Jolly' : 'Timid';
                else nature = isAttacker ? 'Adamant' : 'Modest';

                // Moves: prefer the newest game's level-up list so moves are legal in current gens
                const VG_PRIORITY = ['scarlet-violet', 'sword-shield', 'ultra-sun-ultra-moon', 'sun-moon'];
                let moves = [];
                for (const vg of VG_PRIORITY) {
                    let learned = [];
                    data.moves.forEach(m => {
                        m.version_group_details.forEach(d => {
                            if (d.version_group.name === vg && d.move_learn_method.name === 'level-up') {
                                learned.push({ name: m.move.name, lvl: d.level_learned_at });
                            }
                        });
                    });
                    if (learned.length > 0) {
                        learned.sort((a, b) => a.lvl - b.lvl);
                        moves = learned.slice(-4).map(x => x.name);
                        break;
                    }
                }
                if (moves.length === 0) {
                    let levelMoves = data.moves.filter(m => m.version_group_details.some(d => d.move_learn_method.name === 'level-up'));
                    moves = levelMoves.slice(-4).map(m => m.move.name);
                }
                moves = moves.map(n => n.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '));

                exportText += `${baseName} @ ${smartItem}\n`;
                let abil = data.abilities[0].ability.name.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
                exportText += `Ability: ${abil}\n`;
                exportText += `${nature} Nature\n`;
                // EVs: never list the same stat twice (bulky SpD used to give "252 SpD / 4 SpD")
                let offStat = isAttacker ? 'Atk' : 'SpA';
                let evLine;
                if (isBulky) evLine = `252 HP / 252 ${bulkStat} / 4 ${bulkStat === 'Def' ? 'SpD' : 'Def'}`;
                else if (isFast) evLine = `252 ${offStat} / 4 SpD / 252 Spe`;
                else evLine = `252 HP / 252 ${offStat} / 4 SpD`;
                exportText += `EVs: ${evLine}\n`;
                if(moves.length > 0) moves.forEach(m => exportText += `- ${m}\n`);
                else exportText += `- Tackle\n`;
                exportText += `\n`;
            } catch(e) { console.log("Export fallback failed", baseName); exportText += `${baseName}\n\n`; }
        }
    }
    
    // Copy to clipboard (button always resets, and you still get the text if the clipboard is blocked)
    navigator.clipboard.writeText(exportText).then(function() {
        btn.innerHTML = '<i class="fas fa-check" style="color:#0f0"></i> Copied!';
        setTimeout(() => { btn.innerHTML = originalIcon; }, 2000);
    }).catch(function(err) {
        console.warn('Clipboard write failed', err);
        btn.innerHTML = originalIcon;
        window.showCopyFallback(exportText);
    });
};