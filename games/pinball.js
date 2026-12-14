/* 夜市彈珠台（由 pinball2_5.py 移植）。投 1 枚代幣玩 20 顆珠；10 個溝槽全部有珠（滿排）可獲得 5 枚代幣。
   介面：Games.pinball.mount(container, api) / unmount()。 */
window.Games = window.Games || {};
(function () {
  const R = 8, DIA = 16, SLOT_W = DIA * 1.6, SLOT_H = DIA * 8.2, LAUNCH_W = SLOT_W, N = 10, WALL = 10;
  const PLAY_W = SLOT_W * N, SW = Math.floor(PLAY_W + LAUNCH_W + 40), SH = 800;
  const TOTAL = 20, GRAV = 0.25, BOUNCE = 0.52, PANIC = 480;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const BASIC = [[267, 330], [250, 312], [230, 299], [205, 290], [185, 328], [22, 360], [270, 360], [272, 390], [272, 455], [272, 515], [22, 320], [80, 290], [136, 299]];
  let api, root, cv, ctx, btn, info, st, TYPE, BG, landed, sid, playing, finished, result, raf, acc, last;

  function newGame() {
    const g = { left: 20, balls: TOTAL, state: 'READY', slots: Array.from({ length: N }, () => []), closed: true, timer: 0, charging: false, power: 0, launchT: 0, ball: { x: 0, y: 0 }, vel: { x: 0, y: 0 }, pins: [] };
    g.launcherLeft = g.left + PLAY_W; g.right = g.launcherLeft + LAUNCH_W;
    g.slotTop = 700 - SLOT_H; g.slotBottom = g.slotTop + SLOT_H; g.hopper = 770;
    g.ea = (g.right - g.left) / 2 + WALL; g.eb = g.ea * 0.85;
    g.dome = { x: g.left + g.ea - 2 * WALL, y: g.eb + 200 }; g.launchTop = g.dome.y + DIA * 4;
    const bottomRow = g.slotTop - DIA * 2;
    for (let r = 0; r < 6; r++) {
      const y = bottomRow - r * DIA * 2;
      if (r % 2 === 0) for (let c = 1; c <= N; c++) g.pins.push({ x: g.left + (c - 1) * SLOT_W + SLOT_W / (TYPE + 2), y, d: 3 });
      else for (let c = 0; c < N - 1; c++) g.pins.push({ x: g.left + (c + 1) * SLOT_W, y, d: 2 + (TYPE - c % 2) });
    }
    const extra = [[148, 210], [133, 240], [100, 240], [55, 250]][Math.floor(Math.random() * 4)];
    BASIC.concat([extra]).forEach(([x, y]) => g.pins.push({ x, y, d: 4 }));   // 想自訂釘子：在這裡加座標
    resetBall(g); return g;
  }
  function resetBall(g) {
    if (g.balls > 0) { g.ball = { x: g.launcherLeft + LAUNCH_W / 2 + 2, y: g.hopper - R }; g.vel = { x: 0, y: 0 }; g.state = 'READY'; }
    else g.state = 'GAME_OVER';
  }
  function bottomBounce(pos, vel, floorY) {
    const bb = pos.y + R;
    if (vel.y > 0 && bb >= floorY && Math.abs(bb - floorY) < DIA * 2) {
      pos.y = floorY - R;
      if (vel.y > 0.4) { vel.y *= -BOUNCE; vel.x *= 0.8; vel.x += rnd(-0.1, 0.1); return false; }
      vel.y = 0; vel.x = 0; return true;
    }
    return false;
  }
  function launch(g) {
    const sp = -12 + (-26 + 12) * g.power;
    g.vel = { x: 0, y: sp }; g.state = 'LAUNCHED'; g.balls--; g.launchT = 0;
  }

  function update() {
    const g = st;
    if (g.state === 'RESETTING') {
      g.timer--;
      g.slots.forEach(s => s.forEach(b => { b.vy += GRAV; b.y += b.vy; if (b.y > g.hopper - R) { b.y = g.hopper - R; b.vy = 0; } }));
      if (g.timer <= 0) { st = newGame(); playing = true; }
      return;
    }
    if (g.charging) g.power = Math.min(1, g.power + 0.015);
    if (g.state !== 'LAUNCHED') return;
    g.launchT = Math.min(PANIC, g.launchT + 1);
    const b = g.ball, v = g.vel;
    v.y += GRAV; b.x += v.x; b.y += v.y;
    if (b.x < g.left + R) { b.x = g.left + R; v.x *= -BOUNCE; }
    else if (b.x > g.right - R) { b.x = g.right - R; v.x *= -BOUNCE; }
    if (b.y > g.launchTop) {
      if (b.x + R > g.launcherLeft && b.x < g.launcherLeft + WALL) b.x = Math.min(b.x, g.launcherLeft - R);
      else if (b.x - R < g.launcherLeft && b.x > g.launcherLeft - WALL) { b.x = g.launcherLeft + R; v.x *= -BOUNCE; }
    }
    // 穹頂
    const dx = b.x - g.dome.x, dy = b.y - g.dome.y, sa = g.ea - R - WALL / 2, sb = g.eb - R;
    if (dy < 0 && dx * dx / (sa * sa) + dy * dy / (sb * sb) >= 1) {
      let nx = 2 * dx / (sa * sa), ny = 2 * dy / (sb * sb); const len = Math.hypot(nx, ny);
      if (len > 0) {
        nx /= len; ny /= len;
        const t = 1 / Math.sqrt(nx * nx / (sa * sa) + ny * ny / (sb * sb));
        b.x = g.dome.x + nx * t; b.y = g.dome.y + ny * t;
        const dot = v.x * nx + v.y * ny;
        if (dot > 0) { const k = 1 + BOUNCE; v.x -= k * dot * nx; v.y -= k * dot * ny; v.x *= rnd(0.9, 0.95); v.y *= rnd(0.85, 0.9); }
      }
    }
    // 釘子
    for (const p of g.pins) {
      const tx = b.x - p.x, ty = b.y - p.y, md = R + p.d;
      if (tx * tx + ty * ty < md * md) {
        let dist = Math.hypot(tx, ty); if (dist === 0) dist = 0.1;
        const nx = tx / dist, ny = ty / dist;
        b.x = p.x + nx * md; b.y = p.y + ny * md;
        const dot = v.x * nx + v.y * ny; v.x = (v.x - 2 * dot * nx) * BOUNCE; v.y = (v.y - 2 * dot * ny) * BOUNCE;
        const m = p.d === 4 ? 2.5 : p.d === 3 ? 1 : 0.3;
        v.x += rnd(-0.35, 0.35) * m; v.y += rnd(-0.1, 0.1) * m;
        if (p.x < g.left + SLOT_W) { if (v.x < 1) v.x = rnd(1.2, 2); }
        else if (p.x > g.launcherLeft - SLOT_W) { if (v.x > -1) v.x = rnd(-2, -1.2); }
      }
    }
    if (b.x >= g.launcherLeft && b.y >= g.hopper - R) {                 // 掉回發射道：珠子退回
      if (bottomBounce(b, v, g.hopper)) { g.balls++; resetBall(g); }
    } else if (b.x < g.launcherLeft && g.slotTop <= b.y && b.y <= g.slotBottom + 10) {   // 掉進溝槽
      let idx = Math.max(0, Math.min(N - 1, Math.floor((b.x - g.left) / SLOT_W)));
      if (b.y > g.slotTop + R) { v.x = 0; b.x = g.left + idx * SLOT_W + SLOT_W / 2; }
      const s = g.slots[idx], floor = s.length === 0 ? g.slotBottom : s[s.length - 1].y - R;
      if (bottomBounce(b, v, floor)) {
        let f = idx;
        if (s.length >= 7) {
          const ni = f === 0 ? 1 : f === N - 1 ? N - 2 : f + (Math.random() < 0.5 ? -1 : 1);
          if (g.slots[ni].length < 7) f = ni;
        }
        g.slots[f].push({ x: g.left + f * SLOT_W + SLOT_W / 2, y: g.slotBottom - R - g.slots[f].length * (DIA + 2) - 5, vy: 0 });
        landed.push(f); g.state = 'DONE'; resetBall(g);
      }
    }
    if (g.state === 'GAME_OVER' && !finished) { finished = true; playing = false; finish(); }
  }

  async function finish() {
    const occupied = st.slots.filter(s => s.length).length;
    result = { occupied, reward: 0, msg: '' };
    const { data, error } = await api.sb.rpc('pinball_finish', { p_session: sid, p_slots: landed });
    if (!root) return;
    if (error) result.msg = '⚠ ' + error.message;
    else { result.reward = data.reward; api.setCoins(data.coins); }
    btn.innerHTML = `${api.COIN} 投幣再玩`; btn.style.display = ''; btn.disabled = false;
  }
  function coinIcon(c, x, y) {            // ○ 裡面有 $
    c.save(); c.strokeStyle = '#ffe000'; c.fillStyle = '#ffe000'; c.lineWidth = 2;
    c.beginPath(); c.arc(x, y, 10, 0, 7); c.stroke();
    c.font = 'bold 14px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('$', x, y + 1); c.restore();
  }
  function prize(n) {
    if (n <= 3 || n === 10) return ['小卷冰淇淋大娃娃 1隻', '#ffe000', true];
    if (n === 4 || n === 9) return ['獲得小卷公仔 1個', '#00e040', false];
    if (n === 5 || n === 8) return ['獲得冰淇淋 1枝', '#4a8cff', false];
    return ['謝謝惠顧 O_O', '#a0a0a0', false];
  }

  async function go() {
    btn.disabled = true;
    const r = await api.insertCoin('pinball');
    if (!r) { btn.disabled = false; return; }
    sid = r.session_id; landed = []; finished = false; result = null; btn.style.display = 'none';
    if (st.slots.some(s => s.length)) { st.closed = false; st.state = 'RESETTING'; st.timer = 90; playing = false; }   // 放開隔板回收彈珠
    else { st = newGame(); playing = true; }
  }

  const kd = e => {
    if (!playing) return;
    if (e.code === 'Space') { e.preventDefault(); if (st.state === 'READY' && !st.charging && !e.repeat) { st.charging = true; st.power = 0; } }
    if (e.key === 'p' || e.key === 'P') panic();
  };
  const ku = e => { if (e.code === 'Space' && st && st.charging) { e.preventDefault(); release(); } };
  function release() { if (st.charging) { st.charging = false; if (st.state === 'READY') launch(st); } }
  function panic() { if (playing && st.state === 'LAUNCHED' && st.launchT === PANIC) { st.balls++; resetBall(st); } }

  function loop(t) {
    if (!root) return;
    acc += Math.min(100, t - last); last = t;
    while (acc >= 16.67) { update(); acc -= 16.67; }
    draw(); raf = requestAnimationFrame(loop);
  }

  function draw() {
    const g = st, c = ctx; c.clearRect(0, 0, SW, SH); c.fillStyle = BG; c.fillRect(0, 0, SW, SH);
    c.textBaseline = 'top'; c.font = '24px "Microsoft JhengHei","Noto Sans TC",sans-serif';
    c.fillStyle = '#404040'; c.fillRect(g.launcherLeft + 5, 550, 20, 200);
    if (g.charging) { const h = Math.floor(g.power * 200); c.fillStyle = '#00e040'; c.fillRect(g.launcherLeft + 5, 550 + 200 - h, 20, h); }
    c.strokeStyle = '#804000'; c.lineWidth = WALL;
    c.strokeRect(g.left - WALL + WALL / 2, 10 + WALL / 2, (g.right - g.left) + WALL, g.hopper - WALL);
    const ex = g.left - WALL + Math.floor(g.ea * 2) / 2, ey = g.dome.y - g.eb + Math.floor(g.eb * 2) / 2;
    c.beginPath(); c.ellipse(ex, ey, Math.floor(g.ea * 2) / 2 - WALL / 2, Math.floor(g.eb * 2) / 2 - WALL / 2, 0, Math.PI, 2 * Math.PI); c.stroke();
    c.beginPath(); c.moveTo(g.launcherLeft, g.launchTop - 50); c.lineTo(g.launcherLeft, g.slotBottom + 50); c.stroke();
    c.strokeStyle = '#a0a0a0'; c.lineWidth = 3;
    for (let i = 1; i < N; i++) { const x = g.left + i * SLOT_W; c.beginPath(); c.moveTo(x, g.slotTop); c.lineTo(x, g.slotBottom); c.stroke(); }
    c.strokeStyle = '#804000'; c.lineWidth = WALL; c.beginPath(); c.moveTo(g.left, g.slotBottom);
    if (g.closed) c.lineTo(g.launcherLeft, g.slotBottom); else c.lineTo(g.left + 50, g.slotBottom + 30); c.stroke();
    c.fillStyle = '#ffe000'; g.slots.forEach(s => s.forEach(b => { c.beginPath(); c.arc(b.x, b.y, R, 0, 7); c.fill(); }));
    c.fillStyle = '#a0a0a0'; g.pins.forEach(p => { if (p.x >= 20 && p.x <= 272 && p.y >= 210 && p.y <= 536) { c.beginPath(); c.arc(p.x, p.y, p.y > 360 ? 3 : 2, 0, 7); c.fill(); } });
    if (g.state === 'READY' || g.state === 'LAUNCHED') { c.fillStyle = '#ffe000'; c.beginPath(); c.arc(g.ball.x, g.ball.y, R, 0, 7); c.fill(); }
    let msg;
    if (!playing && g.state !== 'RESETTING' && g.state !== 'GAME_OVER') msg = '請按下方「投幣開始」';
    else if (g.state === 'RESETTING') msg = '正在放開隔板回收彈珠...';
    else if (g.state === 'GAME_OVER') msg = '遊戲結束';
    else if (g.state === 'READY') msg = '按住 [SPACE] 蓄力發射';
    else if (g.launchT === PANIC) msg = '發射失誤，按 [P] 重來';
    else msg = `彈珠發射中...請稍候 ${PANIC - g.launchT}`;
    [['頭獎：小卷冰淇淋娃娃', '#fff', 30], ['貳獎4,9排：小卷公仔', '#fff', 60], ['叁獎5,8排：冰淇淋 1 支', '#fff', 90], [`剩餘彈珠: ${g.balls} / ${TOTAL}`, '#ffe000', 130], [msg, '#00e040', 160]]
      .forEach(([t, col, y]) => { c.fillStyle = col; c.fillText(t, 30, y); });
    c.fillStyle = '#ffe000'; c.fillText('滿排（10 槽）獎勵 5 枚代幣', 30, 195);
    if (g.state === 'GAME_OVER' && result) {
      c.fillStyle = 'rgba(0,0,0,.86)'; c.fillRect(0, 0, SW, SH); c.textAlign = 'center';
      const [pz, col, top] = prize(result.occupied), cx = SW / 2;
      c.font = '28px "Microsoft JhengHei","Noto Sans TC",sans-serif';
      c.fillStyle = '#fff'; c.fillText(top ? '你太厲害了！' : '20 顆彈珠發射完畢！', cx, 290);
      c.font = '24px "Microsoft JhengHei","Noto Sans TC",sans-serif'; c.fillText(`總共投進 ${result.occupied} 個溝槽`, cx, 350);
      c.fillStyle = col; c.font = '28px "Microsoft JhengHei","Noto Sans TC",sans-serif'; c.fillText(top ? '恭喜獲得頭獎：' : '獎品揭曉：', cx, 410); c.fillText(pz, cx, 460);
      c.fillStyle = '#ffe000'; c.font = '24px "Microsoft JhengHei","Noto Sans TC",sans-serif';
      const line = result.msg || (result.reward ? `滿排獎勵：+${result.reward} 枚代幣` : '沒有滿排，這局沒有代幣獎勵');
      c.fillText(line, cx, 530);
      if (!result.msg && result.reward) coinIcon(c, cx - c.measureText(line).width / 2 - 16, 543);
      c.fillStyle = '#f04040'; c.fillText('點下方「投幣再玩」再來一局', cx, 590); c.textAlign = 'left';
    }
  }

  function mount(el, a) {
    api = a; root = el; TYPE = Math.floor(Math.random() * 2); BG = ['#a06020', '#202020'][TYPE];
    landed = []; sid = null; playing = false; finished = false; result = null; acc = 0; last = performance.now();
    root.innerHTML = `<p class="mut">按住 SPACE 蓄力、放開發射；珠子卡住時按 P 重發。投 1 枚代幣玩 20 顆珠，10 個溝槽全部有珠（滿排）可獲得 5 枚代幣。</p>
      <div style="margin:8px 0"><button class="p" style="margin:0" id="pb-go">${api.COIN} 投幣開始</button> <span id="pb-info" class="mut"></span></div>
      <canvas id="pb-cv" width="${SW}" height="${SH}" style="display:block;margin:0 auto;height:min(78vh,${SH}px);max-width:100%;border:1px solid var(--line);border-radius:8px;touch-action:none"></canvas>
      <div id="pb-tc" style="display:none;justify-content:space-between;margin-top:10px"><button class="s" id="pb-fire">按住蓄力，放開發射</button><button class="s" id="pb-p">卡珠重發 (P)</button></div>`;
    cv = root.querySelector('#pb-cv'); ctx = cv.getContext('2d'); btn = root.querySelector('#pb-go'); info = root.querySelector('#pb-info');
    btn.onclick = go; st = newGame();
    if ('ontouchstart' in window) {
      const tc = root.querySelector('#pb-tc'), f = root.querySelector('#pb-fire'), p = root.querySelector('#pb-p');
      tc.style.display = 'flex'; [f, p].forEach(b => b.style.cssText = 'font-size:18px;padding:14px 18px;touch-action:none');
      f.onpointerdown = e => { e.preventDefault(); if (playing && st.state === 'READY') { st.charging = true; st.power = 0; } };
      f.onpointerup = f.onpointercancel = () => { if (playing) release(); };
      p.onclick = panic;
    }
    addEventListener('keydown', kd); addEventListener('keyup', ku);
    raf = requestAnimationFrame(loop);
  }
  function unmount() { removeEventListener('keydown', kd); removeEventListener('keyup', ku); cancelAnimationFrame(raf); root = null; playing = false; }

  Games.pinball = { name: '夜市彈珠台', icon: '🎱', desc: '投 1 枚代幣玩 20 顆珠，滿排（10 槽都有珠）獲得 5 枚代幣。', mount, unmount };
})();
