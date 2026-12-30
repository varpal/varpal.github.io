// OStritch demo: runs the kernel in a small RISC-V emulator (rv.wasm). Nothing is downloaded until the visitor presses Boot.
(() => {
  const root = document.querySelector('.os-demo');
  if (!root) return;
  const base = new URL('.', document.currentScript.src);
  const $ = name => root.querySelector('.os-' + name);
  const term = $('term'), kbd = $('kbd'), status = $('status'), canvas = $('screen');
  const touch = matchMedia('(pointer: coarse)').matches;
  // On phones, focusing the input opens the on-screen keyboard, so only do it when the visitor taps the terminal.
  const focus = () => { if (!touch) kbd.focus({ preventScroll: true }); };
  const COLS = 80, MAX = 400;
  let lines = [''], col = 0, esc = 0, dirty = true;
  function put(c) {
    if (esc) { if (esc === 1) esc = c === 91 ? 2 : 0; else if (c >= 64 && c <= 126) esc = 0; return; }
    const y = lines.length - 1;
    if (c === 27) esc = 1;
    else if (c === 13) col = 0;
    else if (c === 10) { lines.push(''); if (lines.length > MAX) lines.shift(); }
    else if (c === 8) { if (col) col--; }
    else if (c === 9) { do put(32); while (col % 8); }
    else if (c >= 32 && c < 127) {
      if (col >= COLS) { lines.push(''); col = 0; return put(c); }
      const l = lines[y].padEnd(col);
      lines[y] = l.slice(0, col) + String.fromCharCode(c) + l.slice(col + 1); col++;
    }
    dirty = true;
  }
  function draw() {
    if (!dirty) return; dirty = false;
    const last = lines[lines.length - 1].padEnd(col + 1);
    const cur = document.createElement('span'); cur.className = 'cursor'; cur.textContent = last[col];
    term.replaceChildren(lines.slice(0, -1).map(l => l + '\n').join('') + last.slice(0, col), cur, last.slice(col + 1));
    term.scrollTop = term.scrollHeight; // follow the output
  }
  let e, kernel, disk, playing = false, last = 0, running = false, t0 = 0, timer = 0;
  const mem = () => new Uint8Array(e.memory.buffer);
  async function load() {
    const [w, o] = await Promise.all(['rv.wasm', 'os.bin'].map(async f => {
      const r = await fetch(new URL(f, base)); if (!r.ok) throw new Error(f + ': ' + r.status); return new Uint8Array(await r.arrayBuffer()); }));
    e = (await WebAssembly.instantiate(w)).instance.exports;
    const s = e.rv_scratch(); mem().set(o, s); e.rv_unpack(o.length, 1);
    const z = mem().slice(s, s + o.length); mem().fill(0, s, s + o.length);
    const a = new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    const v = new DataView(a.buffer), k = v.getUint32(0, true);
    kernel = a.subarray(8, 8 + k); disk = a.subarray(8 + k);
  }
  function boot() {
    mem().set(kernel, e.rv_ram()); mem().set(disk, e.rv_disk()); e.rv_reset(kernel.length, disk.length);
    lines = ['']; col = 0; esc = 0; dirty = true; endGame(); last = 0; t0 = performance.now(); running = true;
    status.textContent = 'Running'; clearTimeout(timer); tick(); focus();
  }
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(640, 480), px = new Uint32Array(img.data.buffer);
  function frame() {
    const f = new Uint16Array(e.memory.buffer, e.rv_fb(), 640 * 480);
    let any = 0;
    for (let i = 0; i < f.length; i++) { const p = f[i]; any |= p; px[i] = 0xff000000 | (p & 31) << 19 | (p >> 5 & 63) << 10 | (p >> 11) << 3; }
    ctx.putImageData(img, 0, 0);
    if (any && !playing) { playing = true; root.classList.add('playing'); if (touch) kbd.blur(); $('game').scrollIntoView({ block: 'nearest' }); }
    // Snake blanks the display when it ends, then waits for a q before it returns to the shell.
    else if (!any && playing) { endGame(); if (last !== 113) key(113); }
  }
  function endGame() { playing = false; root.classList.remove('playing'); }
  function tick() {
    if (!running) return;
    const end = performance.now() + 10; let r;
    do {
      r = e.rv_run(100000, Math.floor((performance.now() - t0) * 1e4));
      const n = e.rv_outn(), b = e.rv_out(), p = e.rv_port(), m = mem();
      for (let i = 0; i < n; i++) if (m[p + i] < 2) put(m[b + i]);
    } while (r === 0 && performance.now() < end);
    if (e.rv_fbdirty()) frame();
    draw();
    if (r > 1) { running = false; status.textContent = r === 2 ? 'The OS shut down' : 'The kernel panicked'; return; }
    timer = setTimeout(tick, r === 1 ? 8 : 0);
  }
  const key = c => { if (running) { last = c; e.rv_key(1, c); } };
  const send = s => { for (const ch of s) { const c = ch.charCodeAt(0); if (c < 128) key(c === 10 ? 13 : c); } };
  kbd.addEventListener('keydown', ev => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const m = { Enter: 13, Backspace: 127, Escape: 27 }[ev.key]
      || (playing && { ArrowUp: 119, ArrowLeft: 97, ArrowDown: 115, ArrowRight: 100 }[ev.key]);
    if (m) { ev.preventDefault(); key(m); }
  });
  kbd.addEventListener('input', () => { send(kbd.value); kbd.value = ''; });
  term.addEventListener('mouseup', () => { if (!String(getSelection())) kbd.focus({ preventScroll: true }); });
  canvas.addEventListener('click', focus);
  root.querySelectorAll('[data-key]').forEach(b => b.addEventListener('pointerdown', ev => { ev.preventDefault(); key(b.dataset.key.charCodeAt(0)); }));
  root.querySelectorAll('[data-key]').forEach(b => b.addEventListener('click', ev => { if (!ev.detail) key(b.dataset.key.charCodeAt(0)); }));
  $('restart').onclick = () => boot();
  root.querySelectorAll('[data-cmd]').forEach(b => b.onclick = () => { if (!playing) send(b.dataset.cmd + '\n'); focus(); });
  $('start').onclick = async () => {
    $('start').disabled = true; status.textContent = 'Loading';
    try { await load(); root.classList.add('booted'); boot(); }
    catch (x) { status.textContent = 'Could not load the OS: ' + x.message; $('start').disabled = false; }
  };
})();
