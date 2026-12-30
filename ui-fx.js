/* ui-fx.js */
/* Shared visuals for the dashboard AND columns-popout.html:
   1. fitNames   - player names always show in full, at any window size or zoom
   2. ColumnFx   - the fire behind each column that grows from 1 to 6 Pokemon   */

(function () {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    /* ===== 1. NAMES THAT NEVER GET CUT OFF =====
       Starts from the size in the CSS and shrinks only as far as needed.
       If the name still does not fit at MIN_NAME_PX it wraps onto two lines. */
    const MIN_NAME_PX = 12;

    function fitName(el) {
        el.classList.remove('name-wrap');
        el.style.fontSize = '';
        const room = el.clientWidth;
        if (!room || el.scrollWidth <= room) return;      // hidden, or it already fits
        const full = parseFloat(getComputedStyle(el).fontSize) || 16;
        const size = Math.floor(full * room / el.scrollWidth * 2 - 0.5) / 2;
        el.style.fontSize = Math.max(MIN_NAME_PX, size) + 'px';
        if (el.scrollWidth > el.clientWidth) el.classList.add('name-wrap');
    }

    window.initFitNames = function (selector) {
        const names = Array.from(document.querySelectorAll(selector));
        const fitAll = () => names.forEach(fitName);
        const watchSize = new ResizeObserver(() => requestAnimationFrame(fitAll));
        names.forEach(el => {
            watchSize.observe(el.parentElement);
            new MutationObserver(() => { el.title = el.textContent; fitName(el); })
                .observe(el, { childList: true, characterData: true, subtree: true });
        });
        window.addEventListener('resize', fitAll);        // also fires on browser zoom
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAll);
        fitAll();
    };

    /* ===== 2. COLUMN FIRE =====
       One line per number of Pokemon in the column. This is the place to tune it.
       height = how far up the column the flames reach (1 = the very top)
       flames / embers = how many per second, size = flame size in px
       glow = strength of the light at the bottom, bolts = lightning per second */
    const COLUMN_LEVELS = {
        0: { height: 0,    flames: 0,   size: 0,  embers: 0,  glow: 0,    bolts: 0 },
        1: { height: 0.10, flames: 22,  size: 17, embers: 3,  glow: 0.10, bolts: 0 },
        2: { height: 0.20, flames: 42,  size: 21, embers: 6,  glow: 0.16, bolts: 0 },
        3: { height: 0.34, flames: 68,  size: 25, embers: 11, glow: 0.23, bolts: 0 },
        4: { height: 0.50, flames: 98,  size: 29, embers: 18, glow: 0.31, bolts: 0 },
        5: { height: 0.70, flames: 132, size: 33, embers: 28, glow: 0.40, bolts: 0.25 },
        6: { height: 1.00, flames: 175, size: 38, embers: 44, glow: 0.52, bolts: 0.8 }
    };
    const FULL = 6;

    class ColumnFx {
        constructor(card) {
            this.card = card;
            this.canvas = document.createElement('canvas');
            this.canvas.className = 'column-canvas';
            this.canvas.setAttribute('aria-hidden', 'true');
            card.prepend(this.canvas);
            this.ctx = this.canvas.getContext('2d');
            this.level = 0;
            this.glow = 0;
            this.parts = [];
            this.bolts = [];
            this.waves = [];
            this.debt = { flame: 0, ember: 0 };
            this.running = false;
        }

        setLevel(level) {
            const before = this.level;
            if (level === before) return;
            this.level = level;
            for (let i = 1; i <= FULL; i++) this.card.classList.toggle('fire-' + i, i === level);
            this.start();
            if (level === before + 1) this.celebrate();   // one Pokemon was added (not a page load)
        }

        // One-off surge when a Pokemon lands
        celebrate() {
            if (reducedMotion.matches) return;
            this.waves.push({ age: 0, life: 0.75 });
            for (let i = 0; i < 8 + this.level * 6; i++) this.addEmber(true);
            if (this.level === FULL) {
                this.waves.push({ age: -0.18, life: 0.8 }, { age: -0.36, life: 0.85 });
                [0, 0.1, 0.24, 0.42, 0.7].forEach(delay => this.addBolt(delay));
            }
        }

        start() {
            if (this.running || reducedMotion.matches) return;   // CSS shows a still glow instead
            this.running = true;
            this.last = performance.now();
            this.colorAge = Infinity;
            this.measure();
            requestAnimationFrame(t => this.frame(t));
        }

        measure() {
            const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
            this.w = this.canvas.clientWidth || 1;
            this.h = this.canvas.clientHeight || 1;
            const pw = Math.round(this.w * dpr), ph = Math.round(this.h * dpr);
            if (this.canvas.width !== pw || this.canvas.height !== ph) { this.canvas.width = pw; this.canvas.height = ph; }
            this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        }

        // Follows the theme colour, so Party mode works too
        refreshColor() {
            const css = getComputedStyle(this.card).getPropertyValue('--accent').trim() || '#00ff9d';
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
            this.flameDot = dot(0.05, 0.27);
            this.hotDot = dot(0.4, 0.27);
            this.emberDot = dot(0.75, 1);
            this.rgb = rgb.join(',');
        }

        addFlame(cfg) {
            const life = 0.7 + Math.random() * 0.7;
            const x = Math.random() * this.w;
            const reach = cfg.height * this.h * (0.45 + Math.random() * 0.6);
            this.parts.push({
                kind: 'flame', x, y: this.h + 8, vx: (Math.random() - 0.5) * 12, vy: -reach / life,
                size: cfg.size * (0.7 + Math.random() * 0.6), life, age: 0, hot: Math.random() < 0.25, seed: Math.random() * 7
            });
        }

        addEmber(burst) {
            const life = burst ? 0.6 + Math.random() * 0.8 : 1.4 + Math.random() * 1.4;
            const reach = burst ? 0.5 + Math.random() * 0.5 : Math.min(1, 0.25 + this.level * 0.14) * (0.5 + Math.random() * 0.6);
            this.parts.push({
                kind: 'ember', x: Math.random() * (this.w || 180), y: (this.h || 400) + 2,
                vx: (Math.random() - 0.5) * (burst ? 60 : 16), vy: -reach * (this.h || 400) / life,
                size: 2.4 + Math.random() * 2.8, life, age: 0, seed: Math.random() * 7
            });
        }

        addBolt(delay) { this.bolts.push({ age: -delay, life: 0.28, x: 0.1 + Math.random() * 0.8, path: null }); }

        boltPath(x) {
            let pts = [[x * this.w, -2], [(0.1 + Math.random() * 0.8) * this.w, this.h + 2]];
            for (let sway = Math.min(60, this.h / 8); sway > 2; sway /= 2) {
                const next = [pts[0]];
                for (let i = 1; i < pts.length; i++) {
                    const a = pts[i - 1], b = pts[i];
                    next.push([(a[0] + b[0]) / 2 + (Math.random() - 0.5) * 2 * sway, (a[1] + b[1]) / 2], b);
                }
                pts = next;
            }
            const path = new Path2D();
            pts.forEach((p, i) => i ? path.lineTo(p[0], p[1]) : path.moveTo(p[0], p[1]));
            for (let n = 0; n < 2; n++) {
                let [fx, fy] = pts[Math.floor(pts.length * (0.2 + Math.random() * 0.5))];
                const dir = Math.random() < 0.5 ? -1 : 1;
                path.moveTo(fx, fy);
                for (let s = 0; s < 3; s++) {
                    fx += dir * (6 + Math.random() * 12);
                    fy += 10 + Math.random() * 16;
                    path.lineTo(fx, fy);
                }
            }
            return path;
        }

        frame(now) {
            const dt = Math.min(0.05, (now - this.last) / 1000);
            this.last = now;
            this.measure();
            this.colorAge += dt;
            if (this.colorAge > 0.3) { this.refreshColor(); this.colorAge = 0; }

            const cfg = COLUMN_LEVELS[this.level];
            const ctx = this.ctx, w = this.w, h = this.h;
            ctx.clearRect(0, 0, w, h);

            // light rising from the bottom; breathes harder as the column fills
            this.glow += (cfg.glow - this.glow) * Math.min(1, dt * 4);
            if (this.glow > 0.005) {
                const breathe = 1 + Math.sin(now / (520 - this.level * 55)) * 0.03 * this.level;
                const top = h - h * Math.min(1, 0.25 + this.level * 0.15);
                const fill = ctx.createLinearGradient(0, h, 0, top);
                fill.addColorStop(0, `rgba(${this.rgb},${Math.min(1, this.glow * breathe)})`);
                fill.addColorStop(1, `rgba(${this.rgb},0)`);
                ctx.fillStyle = fill;
                ctx.fillRect(0, 0, w, h);
            }

            // wide cards need more flames, short (collapsed) cards need smaller ones
            const wide = Math.min(2.5, w / 190);
            const scale = Math.max(0.5, Math.min(1.3, h / 560));
            this.debt.flame += cfg.flames * wide * dt;
            this.debt.ember += cfg.embers * wide * dt;
            while (this.debt.flame >= 1) { this.debt.flame--; this.addFlame(cfg); }
            while (this.debt.ember >= 1) { this.debt.ember--; this.addEmber(false); }
            if (Math.random() < cfg.bolts * dt) this.addBolt(0);

            ctx.globalCompositeOperation = 'lighter';
            this.parts = this.parts.filter(p => (p.age += dt) < p.life);
            this.parts.forEach(p => {
                const k = p.age / p.life;
                p.x += (p.vx + Math.sin(now / 180 + p.seed) * (p.kind === 'flame' ? 14 : 18)) * dt;
                p.y += p.vy * dt;
                if (p.kind === 'flame') {
                    const s = p.size * scale * (1 - k * 0.7);
                    ctx.globalAlpha = Math.min(1, k * 6) * (1 - k);
                    ctx.drawImage(p.hot && k < 0.5 ? this.hotDot : this.flameDot, p.x - s, p.y - s * 1.6, s * 2, s * 3.2);
                } else {
                    const s = p.size * (1 - k * 0.5);
                    ctx.globalAlpha = (1 - k) * (0.75 + 0.25 * Math.sin(now / 60 + p.seed));
                    ctx.drawImage(this.emberDot, p.x - s, p.y - s, s * 2, s * 2);
                }
            });

            // band of light that sweeps up the column when a Pokemon lands
            this.waves = this.waves.filter(v => (v.age += dt) < v.life);
            this.waves.forEach(v => {
                if (v.age < 0) return;
                const k = v.age / v.life;
                const y = h * (1 - (1 - Math.pow(1 - k, 2)) * 1.1), band = 70 * scale;
                const fill = ctx.createLinearGradient(0, y - band, 0, y + band);
                fill.addColorStop(0, `rgba(${this.rgb},0)`);
                fill.addColorStop(0.5, `rgba(${this.rgb},1)`);
                fill.addColorStop(1, `rgba(${this.rgb},0)`);
                ctx.globalAlpha = (1 - k) * 0.7;
                ctx.fillStyle = fill;
                ctx.fillRect(0, y - band, w, band * 2);
            });

            this.bolts = this.bolts.filter(b => (b.age += dt) < b.life);
            this.bolts.forEach(b => {
                if (b.age < 0) return;
                if (!b.path) b.path = this.boltPath(b.x);
                const k = b.age / b.life;
                const light = k < 0.25 ? 1 : (k < 0.4 ? 0.25 : 1 - k);      // strike, dip, fade
                ctx.globalAlpha = light * 0.12;
                ctx.fillStyle = `rgb(${this.rgb})`;
                ctx.fillRect(0, 0, w, h);
                ctx.lineJoin = 'round';
                ctx.globalAlpha = light * 0.5;
                ctx.strokeStyle = `rgb(${this.rgb})`;
                ctx.lineWidth = 7;
                ctx.stroke(b.path);
                ctx.globalAlpha = light;
                ctx.strokeStyle = '#fff';
                ctx.lineWidth = 1.6;
                ctx.stroke(b.path);
            });
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';

            // Empty column: let the last sparks burn out, then stop completely
            if (!this.level && !this.parts.length && !this.bolts.length && !this.waves.length && this.glow < 0.005) {
                ctx.clearRect(0, 0, w, h);
                this.running = false;
                return;
            }
            requestAnimationFrame(t => this.frame(t));
        }
    }

    // card = the whole column, list = the element holding the slots.
    // Watches the slots, so it reacts no matter what filled or emptied them.
    window.initColumnFx = function (cardId, listId) {
        const card = document.getElementById(cardId), list = document.getElementById(listId);
        if (!card || !list) return;
        const fx = new ColumnFx(card);
        const update = () => fx.setLevel(Math.min(FULL, list.querySelectorAll('.filled').length));
        new MutationObserver(update).observe(list, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
        update();
    };
})();
