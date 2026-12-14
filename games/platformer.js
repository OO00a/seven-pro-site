/* 2D 闖關遊戲。投 1 枚代幣可玩 3UP（3 條命），死光就 GAME OVER，要再投幣。
   介面：Games.platformer.mount(container, api) / unmount()；api 由 index.html 提供（sb、fail、me、insertCoin）。 */
window.Games = window.Games || {};
(function () {
  const keyMap = { ArrowLeft: 'l', a: 'l', A: 'l', ArrowRight: 'r', d: 'r', D: 'r', ArrowUp: 'j', w: 'j', W: 'j', ' ': 'j' };
  const K = { l: 0, r: 0, j: 0 };
  let api, root, G, sid, lives, raf, btn, info, cv;

  function genLevel(L) {
    let s = L * 7919 + 13; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    const W = 2400 + 300 * L, pl = [], en = []; let x = 0;
    while (x < W) {
      const len = 320 + Math.floor(r() * 260);
      pl.push({ x, y: 380, w: len, h: 70 });
      if (x > 400 && r() < Math.min(0.9, 0.3 + L * 0.08)) en.push({ x: x + len / 2, y: 350, w: 28, h: 30, d: 1, a: x + 20, b: x + len - 48, dead: 0 });
      if (r() < 0.5) pl.push({ x: x + 60 + r() * 100, y: 290, w: 110, h: 14 });
      x += len + 50 + Math.floor(r() * (10 + Math.min(L, 10) * 5));
    }
    pl.push({ x: W - 300, y: 380, w: 700, h: 70 });
    return { W, pl, en };
  }

  const kd = e => key(e, 1), ku = e => key(e, 0);
  function key(e, v) { const k = keyMap[e.key]; if (!k || !G || !G.run) return; K[k] = v; e.preventDefault(); }

  function mount(el, a) {
    api = a; root = el; G = null; sid = null; lives = 0; K.l = K.r = K.j = 0;
    root.innerHTML = `<p class="mut">← → 或 A D 移動，↑ W 或空白鍵跳躍。踩扁紅色敵人、避開坑洞，抵達右端旗幟即過關，每過 1 關經驗值 +1。<br>
      投 1 枚代幣可玩 3UP（3 條命），3 條命用完就 GAME OVER，要再投幣。過關後繼續下一關不用再投幣。</p>
    <div style="margin:8px 0"><button class="p" style="margin:0" id="pf-go">${api.COIN} 投幣開始（3UP）</button> <span id="pf-info" class="mut"></span></div>
    <canvas id="pf-cv" width="800" height="450" style="display:none;width:100%;border:1px solid var(--line);border-radius:8px;touch-action:none"></canvas>
    <div id="pf-tc" style="display:none;justify-content:space-between;margin-top:10px"><div><button class="s" data-k="l">◀</button> <button class="s" data-k="r">▶</button></div><button class="s" data-k="j">跳</button></div>`;
    btn = root.querySelector('#pf-go'); info = root.querySelector('#pf-info'); cv = root.querySelector('#pf-cv');
    btn.onclick = go;
    root.querySelectorAll('#pf-tc button').forEach(b => {
      const k = b.dataset.k; b.style.cssText = 'font-size:22px;padding:14px 24px;touch-action:none';
      b.onpointerdown = e => { K[k] = 1; e.preventDefault(); };
      b.onpointerup = b.onpointerleave = b.onpointercancel = () => K[k] = 0;
    });
    addEventListener('keydown', kd); addEventListener('keyup', ku);
  }
  function unmount() { removeEventListener('keydown', kd); removeEventListener('keyup', ku); if (G) G.run = false; cancelAnimationFrame(raf); G = null; }

  async function go() {
    btn.disabled = true;
    if (!sid || lives <= 0) {                       // 需要投幣
      const r = await api.insertCoin('platformer');
      if (!r) { btn.disabled = false; return; }
      sid = r.session_id; lives = 3;
    }
    const { data, error } = await api.sb.rpc('game_start', { p_session: sid });
    if (error) { api.fail(error); btn.disabled = false; return; }
    G = { run: true, over: false, id: data.run_id, level: data.level, lv: genLevel(data.level), p: { x: 40, y: 300, w: 24, h: 36, vx: 0, vy: 0, onG: false }, acc: 0, last: performance.now() };
    cv.style.display = 'block'; btn.style.display = 'none';
    if ('ontouchstart' in window) root.querySelector('#pf-tc').style.display = 'flex';
    info.textContent = `第 ${data.level} 關`;
    raf = requestAnimationFrame(loop);
  }
  function loop(t) {
    if (!G || !G.run) return;
    G.acc += Math.min(100, t - G.last); G.last = t;
    while (G.acc >= 16.67 && G.run) { step(); G.acc -= 16.67; }
    draw(); if (G.run) raf = requestAnimationFrame(loop);
  }
  function die() {
    lives--; api.sb.rpc('game_die', { p_session: sid }).then(() => {});
    if (lives <= 0) { G.run = false; G.over = true; draw(); showEnd('GAME OVER，要再玩請投幣', `${api.COIN} 投幣再玩`); return; }
    Object.assign(G.p, { x: 40, y: 300, vx: 0, vy: 0 }); G.lv.en.forEach(e => e.dead = 0);
  }
  function step() {
    const p = G.p, lv = G.lv;
    p.vx = (K.r - K.l) * 4;
    if (K.j && p.onG) { p.vy = -12; p.onG = false; }
    p.vy += 0.6; p.x = Math.max(0, p.x + p.vx);
    const prevB = p.y + p.h; p.y += p.vy; p.onG = false;
    for (const q of lv.pl) if (p.vy >= 0 && p.x + p.w > q.x && p.x < q.x + q.w && prevB <= q.y + 1 && p.y + p.h >= q.y) { p.y = q.y - p.h; p.vy = 0; p.onG = true; }
    for (const e of lv.en) {
      if (e.dead) continue;
      e.x += e.d * 1.2; if (e.x < e.a || e.x > e.b) e.d *= -1;
      if (p.x + p.w > e.x && p.x < e.x + e.w && p.y + p.h > e.y && p.y < e.y + e.h) {
        if (p.vy > 0 && prevB <= e.y + 8) { e.dead = 1; p.vy = -8; } else return die();
      }
    }
    if (p.y > 520) return die();
    if (p.x > lv.W - 60) { G.run = false; K.l = K.r = K.j = 0; finish(); }
  }
  function showEnd(msg, label) { info.textContent = msg; btn.innerHTML = label; btn.style.display = ''; btn.disabled = false; }
  async function finish() {
    const { data, error } = await api.sb.rpc('game_finish', { rid: G.id });
    if (!root) return;
    if (error) return showEnd('⚠ ' + error.message, '再玩一次');
    api.me().exp = data; showEnd(`🎉 通過第 ${G.level} 關！經驗值 +1（目前 ${data}）`, '下一關');
  }
  function draw() {
    const c = cv.getContext('2d'), p = G.p, lv = G.lv, cx = Math.max(0, Math.min(lv.W + 200 - 800, p.x - 300));
    c.fillStyle = '#9ad7ff'; c.fillRect(0, 0, 800, 450);
    c.save(); c.translate(-cx, 0);
    c.fillStyle = '#6b8e4e'; lv.pl.forEach(q => c.fillRect(q.x, q.y, q.w, q.h));
    c.fillStyle = '#d04a4a'; lv.en.forEach(e => { if (!e.dead) c.fillRect(e.x, e.y, e.w, e.h); });
    c.fillStyle = '#fff'; c.fillRect(lv.W - 20, 280, 6, 100); c.fillStyle = '#f5c542'; c.fillRect(lv.W - 14, 280, 34, 22);
    c.fillStyle = '#3d6fb4'; c.fillRect(p.x, p.y + 14, p.w, p.h - 14);
    c.fillStyle = '#ffe3d6'; c.beginPath(); c.arc(p.x + p.w / 2, p.y + 8, 9, 0, 7); c.fill();
    c.fillStyle = '#c0392b'; c.fillRect(p.x - 2, p.y - 2, 6, 6); c.fillRect(p.x + p.w - 4, p.y - 2, 6, 6);
    c.restore();
    c.fillStyle = '#1d2a26'; c.font = 'bold 22px sans-serif'; c.textBaseline = 'top';
    c.fillText(`${Math.max(lives, 0)}UP　第 ${G.level} 關`, 14, 10);
    if (G.over) {
      c.fillStyle = 'rgba(0,0,0,.6)'; c.fillRect(0, 0, 800, 450);
      c.fillStyle = '#fff'; c.font = 'bold 64px sans-serif'; c.textAlign = 'center'; c.fillText('GAME OVER', 400, 170); c.textAlign = 'left';
    }
  }
  Games.platformer = { name: '2D 闖關', icon: '🏃', desc: '橫向闖關。投 1 枚代幣玩 3UP，每過 1 關經驗值 +1。', mount, unmount };
})();
