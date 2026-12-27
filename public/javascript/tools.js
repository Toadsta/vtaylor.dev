// Client-side image tools (svg → png, square image, corner rounder).
// Ported from QuickPic (https://github.com/Toadsta/quickpic-vic, MIT, Theo Browne).
// Everything happens in the browser on a <canvas>; nothing is uploaded.
(function () {
    const root = document.querySelector('.tool');
    if (!root) return;

    const mode = root.dataset.mode;
    const $ = (role) => root.querySelector(`[data-role="${role}"]`);
    const drop = $('drop');
    const input = $('input');
    const workspace = $('workspace');
    const preview = $('preview');
    const errorEl = $('error');

    // Canvas size limits vary by browser; this is a safe ceiling for Safari/Chrome/Firefox.
    const MAX_SIDE = 16384;
    const MAX_AREA = 16384 * 16384 / 4;

    let current = null; // { name, width, height, url, svgText? }
    let renderToken = 0;

    // ---- options (chip groups), remembered per tool in localStorage ----
    const options = {};
    root.querySelectorAll('.tool-chips').forEach((group) => {
        const key = group.dataset.option;
        const storageKey = `tools_${mode}_${key}`;
        const custom = group.querySelector('.tool-custom');
        const max = Number(group.dataset.customMax);
        const step = Number(group.dataset.customStep);
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem(storageKey)); } catch (e) { /* ignore */ }
        const state = saved && typeof saved === 'object' ? saved : { choice: group.dataset.default, custom: Number(custom ? custom.value : 0) };
        if (!group.querySelector(`[data-value="${state.choice}"]`)) state.choice = group.dataset.default;

        const sync = () => {
            group.querySelectorAll('.tool-chip').forEach((chip) => {
                const on = chip.dataset.value === state.choice;
                chip.classList.toggle('is-selected', on);
                chip.setAttribute('aria-pressed', on);
            });
            if (custom) {
                custom.hidden = state.choice !== 'custom';
                custom.value = state.custom;
            }
            try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch (e) { /* ignore */ }
        };

        group.addEventListener('click', (e) => {
            const chip = e.target.closest('.tool-chip');
            if (!chip) return;
            state.choice = chip.dataset.value;
            sync();
            if (state.choice === 'custom') custom.focus();
            render();
        });

        if (custom) {
            const setCustom = (v) => {
                if (!Number.isFinite(v)) return;
                state.custom = Math.min(max, Math.max(Number(custom.min), Number(v.toFixed(1))));
                sync();
                render();
            };
            custom.addEventListener('input', () => {
                const v = parseFloat(custom.value);
                if (Number.isFinite(v)) { state.custom = Math.min(max, v); render(); }
            });
            custom.addEventListener('change', () => setCustom(parseFloat(custom.value)));
            // shift = ×10, alt = ×0.1 (where the tool allows fractions), as in the original
            custom.addEventListener('keydown', (e) => {
                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                e.preventDefault();
                let s = 1;
                if (e.shiftKey) s = 10;
                if (e.altKey && step < 1) s = 0.1;
                setCustom(state.custom + (e.key === 'ArrowUp' ? s : -s));
            });
        }

        options[key] = () => (state.choice === 'custom' ? state.custom : isNaN(Number(state.choice)) ? state.choice : Number(state.choice));
        sync();
    });

    // ---- loading files ----
    function svgDimensions(svgEl) {
        const w = parseFloat(svgEl.getAttribute('width'));
        const h = parseFloat(svgEl.getAttribute('height'));
        const pct = (a) => /%$/.test(svgEl.getAttribute(a) || '');
        if (w > 0 && h > 0 && !pct('width') && !pct('height')) return { width: w, height: h };
        const vb = (svgEl.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
        if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return { width: vb[2], height: vb[3] };
        return { width: 300, height: 150 };
    }

    // Returns serialized SVG with explicit pixel width/height so it rasterizes at that size.
    function sizedSvg(svgText, width, height) {
        const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
        const svgEl = doc.documentElement;
        if (!svgEl.getAttribute('viewBox')) {
            const dims = svgDimensions(svgEl);
            svgEl.setAttribute('viewBox', `0 0 ${dims.width} ${dims.height}`);
        }
        svgEl.setAttribute('width', width);
        svgEl.setAttribute('height', height);
        return new XMLSerializer().serializeToString(doc);
    }

    function loadImage(url) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('could not read that image'));
            img.src = url;
        });
    }

    function isSvg(file) {
        return file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    }

    async function loadFile(file) {
        if (!file) return;
        const svg = isSvg(file);
        if (mode === 'svg' && !svg) return showError('that\'s not an svg file');
        if (!svg && !file.type.startsWith('image/')) return showError('that doesn\'t look like an image');

        reset();
        try {
            let next;
            if (svg) {
                const text = await file.text();
                const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
                if (doc.documentElement.nodeName.toLowerCase() !== 'svg') throw new Error('could not parse that svg');
                const { width, height } = svgDimensions(doc.documentElement);
                const url = URL.createObjectURL(new Blob([sizedSvg(text, width, height)], { type: 'image/svg+xml' }));
                next = { name: file.name, width: Math.round(width), height: Math.round(height), url, svgText: text };
            } else {
                const url = URL.createObjectURL(file);
                const img = await loadImage(url);
                next = { name: file.name || 'pasted-image.png', width: img.naturalWidth, height: img.naturalHeight, url, img };
            }
            current = next;
            $('filename').textContent = current.name;
            $('size-original').textContent = `${current.width} × ${current.height}`;
            drop.hidden = true;
            workspace.hidden = false;
            render();
        } catch (err) {
            showError(err.message);
        }
    }

    function reset() {
        if (current) URL.revokeObjectURL(current.url);
        current = null;
        preview.replaceChildren();
        input.value = '';
        hideError();
    }

    // ---- rendering ----
    function outputSize() {
        if (!current) return null;
        const { width, height } = current;
        if (mode === 'svg') {
            const s = options.scale();
            return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
        }
        if (mode === 'square') {
            const side = Math.max(width, height);
            return { width: side, height: side };
        }
        return { width, height };
    }

    function tooBig({ width, height }) {
        return width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_AREA;
    }

    function roundedPath(ctx, w, h, r) {
        r = Math.max(0, Math.min(r, w / 2, h / 2));
        ctx.beginPath();
        ctx.moveTo(r, 0);
        ctx.arcTo(w, 0, w, h, r);
        ctx.arcTo(w, h, 0, h, r);
        ctx.arcTo(0, h, 0, 0, r);
        ctx.arcTo(0, 0, w, 0, r);
        ctx.closePath();
    }

    async function draw() {
        const size = outputSize();
        const canvas = document.createElement('canvas');
        canvas.width = size.width;
        canvas.height = size.height;
        const ctx = canvas.getContext('2d');

        if (mode === 'svg') {
            const url = URL.createObjectURL(new Blob([sizedSvg(current.svgText, size.width, size.height)], { type: 'image/svg+xml' }));
            try {
                ctx.drawImage(await loadImage(url), 0, 0, size.width, size.height);
            } finally {
                URL.revokeObjectURL(url);
            }
            return canvas;
        }

        const img = current.img || await loadImage(current.url);
        if (mode === 'square') {
            ctx.fillStyle = options.background();
            ctx.fillRect(0, 0, size.width, size.height);
            ctx.drawImage(img, (size.width - current.width) / 2, (size.height - current.height) / 2, current.width, current.height);
        } else {
            const bg = options.background();
            if (bg !== 'transparent') {
                ctx.fillStyle = bg;
                ctx.fillRect(0, 0, size.width, size.height);
            }
            roundedPath(ctx, size.width, size.height, options.radius());
            ctx.clip();
            ctx.drawImage(img, 0, 0, size.width, size.height);
        }
        return canvas;
    }

    async function render() {
        if (!current) return;
        hideError();
        const size = outputSize();
        $('size-output').textContent = `${size.width} × ${size.height}`;
        $('save').disabled = tooBig(size);
        if (tooBig(size)) showError('that\'s bigger than browsers can draw, try a smaller scale');

        const token = ++renderToken;
        if (mode === 'svg') {
            // Preview the vector itself; the (possibly huge) canvas is only built on save.
            if (!preview.firstChild) {
                const img = document.createElement('img');
                img.src = current.url;
                img.alt = current.name;
                preview.replaceChildren(img);
            }
            return;
        }
        try {
            const canvas = await draw();
            if (token === renderToken) preview.replaceChildren(canvas);
        } catch (err) {
            showError(err.message);
        }
    }

    async function save() {
        if (!current) return;
        const size = outputSize();
        if (tooBig(size)) return;
        const button = $('save');
        button.disabled = true;
        try {
            const canvas = await draw();
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (!blob) throw new Error('the browser couldn\'t make a png that big, try a smaller scale');
            const base = current.name.replace(/\.[^.]+$/, '') || 'image';
            const suffix = mode === 'svg' ? `-${options.scale()}x` : mode === 'square' ? '-squared' : '-rounded';
            const link = document.createElement('a');
            link.href = URL.createObjectURL(blob);
            link.download = `${base}${suffix}.png`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        } catch (err) {
            showError(err.message);
        } finally {
            button.disabled = false;
        }
    }

    function showError(msg) {
        errorEl.textContent = msg;
        errorEl.hidden = false;
        if (!current) {
            // surface errors on the upload screen too
            workspace.hidden = true;
            drop.hidden = false;
            drop.after(errorEl);
        } else if (errorEl.parentNode !== workspace) {
            workspace.appendChild(errorEl);
        }
    }

    function hideError() {
        errorEl.hidden = true;
    }

    // ---- wiring ----
    input.addEventListener('change', () => loadFile(input.files[0]));

    $('cancel').addEventListener('click', () => {
        reset();
        workspace.hidden = true;
        drop.hidden = false;
    });

    $('save').addEventListener('click', save);

    ['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => {
        if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
        e.preventDefault();
        drop.classList.add('is-dragging');
    }));
    ['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => {
        if (ev === 'dragleave' && e.relatedTarget) return;
        drop.classList.remove('is-dragging');
    }));
    document.addEventListener('drop', (e) => {
        if (!e.dataTransfer || !e.dataTransfer.files.length) return;
        e.preventDefault();
        loadFile(e.dataTransfer.files[0]);
    });

    document.addEventListener('paste', (e) => {
        const items = e.clipboardData ? Array.from(e.clipboardData.items) : [];
        const item = items.find((i) => i.kind === 'file' && (mode === 'svg' ? i.type === 'image/svg+xml' : i.type.startsWith('image/')));
        if (!item) return;
        e.preventDefault();
        loadFile(item.getAsFile());
    });
})();
