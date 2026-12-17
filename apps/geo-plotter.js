/*!
 * geo-plotter.js  —  仿 GeoGebra 5.0 輸入列的數學繪圖 APP
 * 用法：
 *   <script src="geo-plotter.js"></script>
 *   <div id="plot"></div>
 *   <script>  const app = GeoPlotter.mount('#plot', { height: 520 });  app.execute('y=x^2'); </script>
 *
 * 支援的輸入（與 GeoGebra 相同寫法）：
 *   函數        f(x)=x^2-4      y=sin(x)      x^3-2x        （可用 sqrt abs ln log exp sin cos tan …）
 *   方程式      x^2+y^2=4      (x-1)^2/9+(y+2)^2/4=1      y^2=4x      x=3      2x+3y=6
 *   點          A=(1,2)         (3,-1)
 *   數值/滑桿   a=2   （之後可寫 y=a*x，並用清單中的滑桿調整）
 *   指令        Segment(A,B)  Line(A,B)  Ray(A,B)  Circle((0,0),3)  Circle(A,B)  Circle(A,B,C)
 *               Midpoint(A,B)  Intersect(a,b)  Tangent(P,c)  Curve(cos(t),sin(t),t,0,2pi)
 * 多坐標系（v2）：最多 6 個，共用同一輸入列；點選坐標系即成為「激活」者，輸入與工具列都作用於它。
 *   可勾選各坐標系的「同步」，讓工具列設定一併套用到多個坐標系；可設定排列方式。
 * v3：Ctrl+Z / Ctrl+Y 復原重做、文字大小 12px 起每級 4px、輸出不含方格紙邊框、下方函數式以 LaTeX 排版。
 * v3.1：專案存檔(.geoplot.json)、PNG 內嵌專案資料(可回讀)、1~4 倍高解析度輸出、匯入、
 *       直接儲存到專案資料夾覆蓋同名圖檔(Chrome/Edge)、Ctrl+S。
 * v3.2：預設 256×256、文字 16px；設定區／檔案區可收攏；右側清單點擊即可編輯定義；
 *       平移、縮放、排列都可復原重做；改用鍵盤 + / − 縮放（取消滾輪縮放）。
 * 公開 API： mount(target, opts) -> { execute, clear, remove, resetView, objects, addSystem, setActive(i), systemCount,
 *            setCfg(part), serialize(), load(json), executeLatex(latex), latex()（目前坐標系各式子的 LaTeX）, exportPNG(all=true), importFile(file), saveToFolder(), undo, redo, destroy }
 */
(function (global) {
  'use strict';

  /* ================= 運算式編譯器 ================= */
  const FUNCS = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
    ln: Math.log, exp: Math.exp, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign,
    sec: x => 1 / Math.cos(x), csc: x => 1 / Math.sin(x), cot: x => 1 / Math.tan(x),
    log: (a, b) => (b === undefined ? Math.log(a) : Math.log(b) / Math.log(a)), lg: Math.log10,
    max: Math.max, min: Math.min, mod: (a, b) => ((a % b) + b) % b, atan2: Math.atan2
  };
  const CONSTS = { pi: Math.PI, e: Math.E };

  function normalize(s) {
    return String(s).replace(/²/g, '^2').replace(/³/g, '^3').replace(/[−–—]/g, '-').replace(/[×·]/g, '*')
      .replace(/÷/g, '/').replace(/π/g, 'pi').replace(/√/g, 'sqrt').replace(/＝/g, '=')
      .replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/[，]/g, ',').replace(/\[/g, '(').replace(/\]/g, ')');
  }

  function tokenize(src, env) {
    const s = normalize(src), toks = [];
    const names = [...Object.keys(FUNCS), ...Object.keys(CONSTS), 'x', 'y', 't', ...Object.keys(env.vars), ...Object.keys(env.funcs)]
      .sort((a, b) => b.length - a.length);
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (/[0-9.]/.test(c)) {
        const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
        if (!m) throw new Error('數字格式錯誤');
        toks.push({ k: 'num', v: parseFloat(m[1]) }); i += m[1].length; continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        const n = names.find(n => s.startsWith(n, i));
        if (!n) throw new Error('不認得的符號：' + s.slice(i, i + 3));
        let type;
        if (n in env.vars) type = 'var';
        else if (n in env.funcs) type = 'ufunc';
        else if (n in FUNCS) type = 'func';
        else if (n in CONSTS) type = 'const';
        else type = 'axis';
        toks.push({ k: 'id', v: n, type }); i += n.length; continue;
      }
      if ('+-*/^(),'.includes(c)) { toks.push({ k: 'op', v: c }); i++; continue; }
      throw new Error('不支援的符號：' + c);
    }
    return toks;
  }

  function compile(src, env) {
    const toks = tokenize(src, env);
    if (!toks.length) throw new Error('內容是空的');
    const flags = { usesX: false, usesY: false, usesT: false };
    let p = 0;
    const peek = () => toks[p];
    const isOp = (tk, v) => tk && tk.k === 'op' && tk.v === v;
    const startsAtom = tk => tk && (tk.k === 'num' || tk.k === 'id' || isOp(tk, '('));

    function expr() {
      let l = term();
      while (isOp(peek(), '+') || isOp(peek(), '-')) {
        const op = toks[p++].v, a = l, b = term();
        l = op === '+' ? (x, y, t) => a(x, y, t) + b(x, y, t) : (x, y, t) => a(x, y, t) - b(x, y, t);
      }
      return l;
    }
    function term() {
      let l = unary();
      for (;;) {
        const tk = peek(); let r, op;
        if (isOp(tk, '*') || isOp(tk, '/')) { op = toks[p++].v; r = unary(); }
        else if (startsAtom(tk)) { op = '*'; r = power(); }
        else break;
        const a = l, b = r;
        l = op === '*' ? (x, y, t) => a(x, y, t) * b(x, y, t) : (x, y, t) => a(x, y, t) / b(x, y, t);
      }
      return l;
    }
    function unary() {
      if (isOp(peek(), '-')) { p++; const u = unary(); return (x, y, t) => -u(x, y, t); }
      if (isOp(peek(), '+')) { p++; return unary(); }
      return power();
    }
    function power() {
      const base = atom();
      if (isOp(peek(), '^')) { p++; const e = unary(); return (x, y, t) => Math.pow(base(x, y, t), e(x, y, t)); }
      return base;
    }
    function args() {
      const list = [expr()];
      while (isOp(peek(), ',')) { p++; list.push(expr()); }
      return list;
    }
    function atom() {
      const tk = toks[p++];
      if (!tk) throw new Error('式子不完整');
      if (tk.k === 'num') { const v = tk.v; return () => v; }
      if (isOp(tk, '(')) {
        const e = expr();
        if (!isOp(peek(), ')')) throw new Error('缺少右括號 )');
        p++; return e;
      }
      if (tk.k === 'id') {
        const n = tk.v;
        if (tk.type === 'axis') {
          if (n === 'x') { flags.usesX = true; return x => x; }
          if (n === 'y') { flags.usesY = true; return (x, y) => y; }
          flags.usesT = true; return (x, y, t) => t;
        }
        if (tk.type === 'var') return () => env.vars[n];
        if (tk.type === 'const') { const v = CONSTS[n]; return () => v; }
        // 函數
        let argv;
        if (isOp(peek(), '(')) {
          p++; argv = args();
          if (!isOp(peek(), ')')) throw new Error('缺少右括號 )');
          p++;
        } else argv = [power()];
        if (tk.type === 'ufunc') { const a0 = argv[0]; return (x, y, t) => env.funcs[n](a0(x, y, t)); }
        const fn = FUNCS[n];
        if (argv.length === 1) { const a0 = argv[0]; return (x, y, t) => fn(a0(x, y, t)); }
        return (x, y, t) => fn(...argv.map(a => a(x, y, t)));
      }
      throw new Error('語法錯誤：' + tk.v);
    }
    const f = expr();
    if (p < toks.length) throw new Error('語法錯誤：多餘的 ' + toks[p].v);
    f.usesX = flags.usesX; f.usesY = flags.usesY; f.usesT = flags.usesT;
    return f;
  }

  /* ================= 字串工具 ================= */
  function matchingClose(s, i) {
    let d = 0;
    for (let j = i; j < s.length; j++) {
      if (s[j] === '(') d++;
      else if (s[j] === ')') { d--; if (d === 0) return j; }
    }
    return -1;
  }
  function splitTop(s, ch) {
    const out = []; let d = 0, last = 0;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '(') d++;
      else if (s[i] === ')') d--;
      else if (s[i] === ch && d === 0) { out.push(s.slice(last, i)); last = i + 1; }
    }
    out.push(s.slice(last));
    return out;
  }
  function fmt(v) {
    if (!isFinite(v)) return String(v);
    if (Math.abs(v) < 1e-10) return '0';
    return String(parseFloat(v.toPrecision(6)));
  }
  function gcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a; }
  // Ax+By=D 的漂亮字串（盡量化成整數）
  function fmtLine(A, B, D) {
    let co = [A, B, D];
    const m = Math.max(Math.abs(A), Math.abs(B));
    if (m < 1e-12) return '';
    co = co.map(v => v / m);
    for (let k = 1; k <= 400; k++) {
      if (co.every(v => Math.abs(v * k - Math.round(v * k)) < 1e-6)) {
        co = co.map(v => Math.round(v * k));
        const g = gcd(gcd(co[0], co[1]), co[2]) || 1;
        co = co.map(v => v / g);
        break;
      }
    }
    if (co[0] < 0 || (co[0] === 0 && co[1] < 0)) co = co.map(v => -v);
    const term = (c, v, first) => {
      if (Math.abs(c) < 1e-12) return '';
      const sgn = c < 0 ? '-' : (first ? '' : '+');
      const a = Math.abs(c);
      return sgn + (Math.abs(a - 1) < 1e-12 ? '' : fmt(a)) + v;
    };
    let s = term(co[0], 'x', true);
    s += term(co[1], 'y', s === '');
    return s + '=' + fmt(co[2]);
  }

  /* ================= 幾何輔助 ================= */
  function solveLinear(M, b) { // 高斯消去
    const n = b.length, A = M.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-12) return null;
      [A[c], A[piv]] = [A[piv], A[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
      }
    }
    return A.map((r, i) => r[n] / r[i]);
  }
  // 以 6 點擬合 ax²+bxy+cy²+dx+ey+f，驗證後辨識圓或直線
  function analyzeImplicit(F) {
    const row = (x, y) => [x * x, x * y, y * y, x, y, 1];
    const seeds = [[0, 0], [1, 0], [0, 1], [1, 1], [2, 0], [0, 2]];
    const vals = seeds.map(([x, y]) => F(x, y));
    if (vals.some(v => !isFinite(v))) return null;
    const c = solveLinear(seeds.map(([x, y]) => row(x, y)), vals);
    if (!c) return null;
    const checks = [[-1, 2], [3, -1], [2, 3], [-2, -2], [1.5, .5], [4, 1]];
    for (const [x, y] of checks) {
      const v = F(x, y), est = row(x, y).reduce((s, r, i) => s + r * c[i], 0);
      if (!isFinite(v) || Math.abs(v - est) > 1e-6 * (1 + Math.abs(v))) return null;
    }
    const [a, b, cc, d, e, f] = c;
    const sc = Math.max(...c.map(Math.abs)) || 1, tol = 1e-9 * sc;
    if (Math.abs(a) < tol && Math.abs(b) < tol && Math.abs(cc) < tol) {
      if (Math.abs(d) + Math.abs(e) < tol) return null;
      return { type: 'line', A: d, B: e, C: f };
    }
    if (Math.abs(a) > tol && Math.abs(a - cc) < tol && Math.abs(b) < tol) {
      const h = -d / (2 * a), k = -e / (2 * a), r2 = h * h + k * k - f / a;
      if (r2 > 1e-12) return { type: 'circle', h, k, r: Math.sqrt(r2) };
    }
    return null;
  }
  function solve2(F, G, x0, y0) { // 牛頓法解 F=G=0
    let x = x0, y = y0;
    for (let it = 0; it < 60; it++) {
      const f = F(x, y), g = G(x, y);
      if (!isFinite(f) || !isFinite(g)) return null;
      const h = 1e-6 * (1 + Math.hypot(x, y));
      const fx = (F(x + h, y) - F(x - h, y)) / (2 * h), fy = (F(x, y + h) - F(x, y - h)) / (2 * h);
      const gx = (G(x + h, y) - G(x - h, y)) / (2 * h), gy = (G(x, y + h) - G(x, y - h)) / (2 * h);
      const det = fx * gy - fy * gx;
      if (Math.abs(det) < 1e-14) return Math.hypot(f, g) < 1e-9 ? [x, y] : null;
      const dx = (f * gy - fy * g) / det, dy = (fx * g - f * gx) / det;
      x -= dx; y -= dy;
      if (Math.hypot(dx, dy) < 1e-12) break;
    }
    return Math.hypot(F(x, y), G(x, y)) < 1e-7 ? [x, y] : null;
  }
  const snap = v => (Math.abs(v - Math.round(v)) < 1e-7 ? Math.round(v) : v);

  /* ================= 常數與樣式 ================= */
  const COLORS = ['#1565c0', '#c62828', '#2e7d32', '#6a1b9a', '#ef6c00', '#00838f', '#ad1457', '#4e342e'];
  const COMMANDS = ['segment', 'line', 'ray', 'circle', 'midpoint', 'intersect', 'tangent', 'curve'];
  const EXAMPLES = [
    'y=x^2', 'f(x)=sin(x)', 'x^2+y^2=4', '(x-1)^2/9+(y+2)^2/4=1', 'y^2=4x', 'x^2/4-y^2/9=1',
    'A=(1,2)', 'Segment((0,0),(3,4))', 'Circle((0,0),4)', 'Tangent((-1,2),x^2+y^2=4)',
    'Intersect(y=x,x^2+y^2=4)', 'a=2', 'y=a*x', 'Curve(2cos(t),sin(t),t,0,2pi)'
  ];
  const ARROW = 16, MAX_SYS = 6, FONT = 'sans-serif', FSZ = 20; // FSZ：下方 LaTeX 式子字級
  const DEF = { w: 256, h: 256, minCell: 32, showAxes: true, showOrigin: true, showGrid: true, font: 16, wPoint: 8, wGrid: 2, wShape: 3, wFunc: 3 };
  const LIM = { w: [128, 3000], h: [128, 3000], minCell: [32, 400], font: [12, 64], wPoint: [2, 10], wGrid: [2, 10], wShape: [2, 10], wFunc: [2, 10] };
  const FIELDS = [['w', '寬(px)'], ['h', '高(px)'], ['minCell', '最小格距(px)'], ['font', '文字大小(px)'], ['wPoint', '點粗'], ['wGrid', '格線粗'], ['wShape', '圖形粗'], ['wFunc', '函數粗']];
  const TOGGLES = [['showAxes', '坐標軸(含x,y)'], ['showOrigin', '原點(含O)'], ['showGrid', '格線']];
  const LIVE = ['wPoint', 'wGrid', 'wShape', 'wFunc'];
  function clampCfg(k, v) {
    if (!LIM[k]) return !!v;
    v = Math.round(Number(v)); if (isNaN(v)) return null;
    v = Math.min(LIM[k][1], Math.max(LIM[k][0], v));
    return k === 'font' ? 12 + Math.round((v - 12) / 4) * 4 : v; // 文字大小：12px 起、每級 4px
  }

  let cssDone = false;
  function injectCSS() {
    if (cssDone) return; cssDone = true;
    const st = document.createElement('style');
    st.textContent = `
.gp-root{font-family:system-ui,"Noto Sans TC","Microsoft JhengHei",sans-serif;border:1px solid #cfd8dc;border-radius:10px;background:#fff;overflow:hidden;color:#263238}
.gp-bar,.gp-tools{display:flex;gap:6px;padding:8px;flex-wrap:wrap;align-items:center}
.gp-bar{background:#eceff1}.gp-tools{background:#f5f7f8;border-top:1px solid #dde3e7;font-size:13px}
.gp-tools label{display:inline-flex;align-items:center;gap:3px;white-space:nowrap}
.gp-tools input[type=number]{width:62px;padding:3px 4px;border:1px solid #90a4ae;border-radius:5px}
.gp-sec{display:flex;gap:6px;padding:4px 8px;align-items:center;background:#e3e8eb;border-top:1px solid #dde3e7;font-size:12px;color:#546e7a}
.gp-fold{border:none;background:none;font-size:13px;font-weight:600;color:#37474f;cursor:pointer;padding:2px 6px}
.gp-scale{font-size:12px;color:#546e7a}
.gp-edit{flex:1;min-width:0;padding:3px 5px;font-family:Consolas,monospace;font-size:14px;border:1px solid #1565c0;border-radius:4px}
.gp-txt.editable{cursor:text}.gp-txt.editable:hover{background:#e3f2fd}
.gp-name{width:120px;padding:3px 6px;border:1px solid #90a4ae;border-radius:5px}
.gp-folder{color:#546e7a}
.gp-sep{width:1px;height:22px;background:#cfd8dc;margin:0 4px}
.gp-input{flex:1 1 260px;min-width:160px;padding:8px 10px;font-size:16px;border:1px solid #90a4ae;border-radius:6px;font-family:Consolas,monospace}
.gp-btn,.gp-sel{padding:6px 11px;font-size:14px;border:1px solid #90a4ae;border-radius:6px;background:#fff;cursor:pointer}
.gp-btn.primary{background:#1565c0;color:#fff;border-color:#1565c0}
.gp-btn:disabled{opacity:.45;cursor:not-allowed}
.gp-msg{padding:4px 10px;font-size:13px;min-height:20px;color:#2e7d32;background:#f5f7f8;border-top:1px solid #dde3e7}
.gp-msg.err{color:#c62828}
.gp-body{display:flex;flex-wrap:wrap}
.gp-stagewrap{flex:1 1 256px;min-width:min(256px,100%);overflow:auto;padding:10px;background:#eef2f4;max-height:80vh}
.gp-stage{display:grid;gap:12px;align-items:start;width:max-content}
.gp-panel{background:#fff;border:0;box-shadow:0 0 0 3px #cfd8dc;border-radius:6px;width:max-content}
.gp-panel.active{box-shadow:0 0 0 3px #1565c0}
.gp-phead{display:flex;gap:8px;align-items:center;padding:3px 8px;font-size:13px;background:#eceff1}
.gp-panel.active .gp-phead{background:#e3f2fd}
.gp-title{flex:1}
.gp-sync{display:inline-flex;gap:3px;align-items:center}
.gp-pdel{border:none;background:none;font-size:18px;color:#78909c;cursor:pointer}
.gp-pwrap{position:relative}
.gp-frame{position:absolute;left:0;top:0;border:1px solid #90a4ae;box-sizing:border-box;pointer-events:none;z-index:1}
.gp-pwrap canvas{display:block;touch-action:none;cursor:grab}
.gp-coord{position:absolute;left:6px;top:6px;font-size:12px;color:#546e7a;background:rgba(255,255,255,.85);padding:1px 5px;border-radius:4px;pointer-events:none}
.gp-h{position:absolute;width:14px;height:14px;background:rgba(21,101,192,.55);border:1px solid #fff;z-index:2;touch-action:none}
.gp-h.tl{left:0;top:0;cursor:nwse-resize}.gp-h.tr{right:0;top:0;cursor:nesw-resize}
.gp-h.bl{left:0;cursor:nesw-resize}.gp-h.br{right:0;cursor:nwse-resize}
.gp-list{flex:0 1 250px;max-height:80vh;overflow:auto;border-left:1px solid #cfd8dc;background:#fafafa}
.gp-row{display:flex;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid #eceff1;font-size:14px}
.gp-dot{width:14px;height:14px;border-radius:50%;border:2px solid;cursor:pointer;flex:none}
.gp-txt{flex:1;word-break:break-all;font-family:Consolas,monospace}
.gp-del{border:none;background:none;color:#90a4ae;font-size:18px;cursor:pointer}
.gp-row input[type=range]{width:70px}
@media(max-width:700px){.gp-list{flex:1 1 100%;border-left:none;border-top:1px solid #cfd8dc}}`;
    document.head.appendChild(st);
  }
  function niceStep(raw) {
    const mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
  }

  /* ================= LaTeX：轉換（輸入式 → LaTeX）與畫布排版 ================= */
  const LX_FN = { sin: '\\sin', cos: '\\cos', tan: '\\tan', asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan', sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh',
    ln: '\\ln', log: '\\ln', lg: '\\lg', sec: '\\sec', csc: '\\csc', cot: '\\cot' };
  function lxName(n) { const m = /^([A-Za-z]+?)(\d+)$/.exec(n); return m ? m[1] + '_{' + m[2] + '}' : n; }
  function convLatex(text, env) { return normalize(text).split('=').map(p => lxExpr(p, env)).join('='); }
  function lxExpr(src, env) {
    const toks = tokenize(src, env); if (!toks.length) throw new Error('empty');
    let p = 0;
    const isOp = (t, v) => t && t.k === 'op' && t.v === v;
    const startsAtom = t => t && (t.k === 'num' || t.k === 'id' || isOp(t, '('));
    const strip = n => (n.inner !== undefined ? n.inner : n.s);
    function expr() { let s = term().s; while (isOp(toks[p], '+') || isOp(toks[p], '-')) { const op = toks[p++].v; s += op + term().s; } return { s }; }
    function term() {
      let l = unary();
      for (;;) {
        const t = toks[p];
        if (isOp(t, '*')) { p++; const r = unary(); l = { s: l.s + '\\cdot ' + r.s }; }
        else if (isOp(t, '/')) { p++; const r = unary(); l = { s: '\\frac{' + strip(l) + '}{' + strip(r) + '}' }; }
        else if (startsAtom(t)) { const r = power(); l = { s: l.s + (/\d$/.test(l.s) && /^\d/.test(r.s) ? '\\cdot ' : ' ') + r.s }; }
        else break;
      }
      return l;
    }
    function unary() {
      if (isOp(toks[p], '-')) { p++; return { s: '-' + unary().s }; }
      if (isOp(toks[p], '+')) { p++; return unary(); }
      return power();
    }
    function power() {
      const b = atom();
      if (isOp(toks[p], '^')) { p++; const e = unary(); return { s: b.s + '^{' + strip(e) + '}' }; }
      return b;
    }
    function atom() {
      const tk = toks[p++]; if (!tk) throw new Error('incomplete');
      if (tk.k === 'num') return { s: String(tk.v) };
      if (isOp(tk, '(')) { const e = expr(); if (!isOp(toks[p], ')')) throw new Error('paren'); p++; return { s: '\\left(' + e.s + '\\right)', inner: e.s }; }
      if (tk.k !== 'id') throw new Error('syntax');
      const n = tk.v;
      if (tk.type === 'axis') return { s: n };
      if (tk.type === 'var') return { s: lxName(n) };
      if (tk.type === 'const') return { s: n === 'pi' ? '\\pi' : n };
      let args;
      if (isOp(toks[p], '(')) { p++; args = [expr()]; while (isOp(toks[p], ',')) { p++; args.push(expr()); } if (!isOp(toks[p], ')')) throw new Error('paren'); p++; }
      else args = [power()];
      const a = args.map(x => x.s);
      if (n === 'sqrt') return { s: '\\sqrt{' + a[0] + '}' };
      if (n === 'cbrt') return { s: '\\sqrt[3]{' + a[0] + '}' };
      if (n === 'abs') return { s: '\\left|' + a[0] + '\\right|' };
      if (n === 'exp') return { s: 'e^{' + a[0] + '}' };
      if (n === 'log' && a.length === 2) return { s: '\\log_{' + a[0] + '}\\left(' + a[1] + '\\right)' };
      const nm = tk.type === 'ufunc' ? lxName(n) : (LX_FN[n] || '\\operatorname{' + n + '}');
      return { s: nm + '\\left(' + a.join(',\\ ') + '\\right)' };
    }
    const r = expr(); if (p < toks.length) throw new Error('extra'); return r.s;
  }

  const SERIF = '"Latin Modern Math","STIX Two Math","Cambria Math","Times New Roman","Noto Serif TC",serif';
  const LX_SYM = { cdot: '·', times: '×', pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', lambda: 'λ', mu: 'μ', sigma: 'σ', phi: 'φ', omega: 'ω', in: '∈', le: '≤', ge: '≥', neq: '≠', pm: '±', infty: '∞', approx: '≈' };
  const LX_OP = new Set(['cdot', 'times', 'in', 'le', 'ge', 'neq', 'pm', 'approx']);
  const LX_FNS = new Set(['sin', 'cos', 'tan', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'ln', 'lg', 'log', 'exp', 'sec', 'csc', 'cot']);
  function lxParse(src) {
    let i = 0, lastRight = '';
    const ws = () => { while (src[i] === ' ') i++; };
    function cmd() { const m = /^[A-Za-z]+/.exec(src.slice(i)); if (m) { i += m[0].length; return m[0]; } return src[i++]; }
    function raw() { ws(); if (src[i] !== '{') return ''; let d = 0, s = ''; for (; i < src.length; i++) { const c = src[i]; if (c === '{') { if (d++ > 0) s += c; } else if (c === '}') { if (--d === 0) { i++; break; } s += c; } else s += c; } return s; }
    function group() { ws(); if (src[i] === '{') { i++; return seq('}'); } const a = atom(); return a ? [a] : []; }
    function delimChar() { ws(); if (src[i] === '\\') { i++; return cmd(); } return src[i++] || '.'; }
    function atom() {
      ws(); if (i >= src.length) return null;
      const c = src[i++];
      if (c === '{') return { t: 'grp', b: seq('}') };
      if (c !== '\\') return { t: 'ch', c };
      const n = cmd();
      switch (n) {
        case 'frac': return { t: 'frac', n: group(), d: group() };
        case 'sqrt': { let idx = null; ws(); if (src[i] === '[') { i++; const j = src.indexOf(']', i); idx = lxParse(src.slice(i, j)); i = j + 1; } return { t: 'sqrt', idx, b: group() }; }
        case 'overline': return { t: 'over', b: group() };
        case 'text': case 'mathrm': case 'operatorname': return { t: 'text', s: raw() };
        case 'left': { const l = delimChar(), b = seq('R'); return { t: 'delim', l, r: lastRight, b }; }
        case ',': return { t: 'sp', w: .17 };
        case ' ': return { t: 'sp', w: .28 };
      }
      if (n in LX_SYM) return { t: 'sym', n };
      if (LX_FNS.has(n)) return { t: 'fn', s: n };
      return { t: 'text', s: n };
    }
    function seq(end) {
      const out = [];
      for (;;) {
        ws(); if (i >= src.length) return out;
        if (end === '}' && src[i] === '}') { i++; return out; }
        if (end === 'R' && src.startsWith('\\right', i)) { i += 6; lastRight = delimChar(); return out; }
        let a = atom(); if (!a) return out;
        for (;;) {
          ws();
          if (src[i] === '^' || src[i] === '_') { const k = src[i++], g = group(); if (a.t !== 'script') a = { t: 'script', base: a, sup: null, sub: null }; if (k === '^') a.sup = g; else a.sub = g; }
          else break;
        }
        out.push(a);
      }
    }
    return seq(null);
  }
  function tBox(ctx, s, sz, italic) {
    const f = (italic ? 'italic ' : '') + sz + 'px ' + SERIF; ctx.font = f;
    return { w: ctx.measureText(s).width, a: sz * .72, d: sz * .22, draw(c, x, y) { c.font = f; c.fillText(s, x, y); } };
  }
  const gapBox = w => ({ w, a: 0, d: 0, draw() {} });
  function hbox(list) {
    let w = 0, a = 0, d = 0; list.forEach(b => { w += b.w; a = Math.max(a, b.a); d = Math.max(d, b.d); });
    return { w, a, d, draw(c, x, y) { let cx = x; list.forEach(b => { b.draw(c, cx, y); cx += b.w; }); } };
  }
  function seqBox(ctx, nodes, sz) {
    const out = []; let prevOp = true;
    for (const nd of nodes) {
      if (nd.t === 'ch') {
        const c = nd.c;
        if ('+-=<>'.includes(c)) {
          const bin = (c !== '+' && c !== '-') || !prevOp, g = (c === '=' ? .28 : .22) * sz, s = c === '-' ? '−' : c;
          if (bin) out.push(gapBox(g), tBox(ctx, s, sz, false), gapBox(g)); else out.push(tBox(ctx, s, sz, false));
          prevOp = true; continue;
        }
        if (c === ',') { out.push(tBox(ctx, ',', sz, false), gapBox(.17 * sz)); prevOp = true; continue; }
        out.push(tBox(ctx, c, sz, /[A-Za-z]/.test(c))); prevOp = false; continue;
      }
      if (nd.t === 'sym') {
        const s = LX_SYM[nd.n];
        if (LX_OP.has(nd.n)) { out.push(gapBox(.22 * sz), tBox(ctx, s, sz, false), gapBox(.22 * sz)); prevOp = true; }
        else { out.push(tBox(ctx, s, sz, true)); prevOp = false; }
        continue;
      }
      if (nd.t === 'fn') { out.push(tBox(ctx, nd.s, sz, false), gapBox(.14 * sz)); prevOp = false; continue; }
      out.push(nodeBox(ctx, nd, sz)); prevOp = false;
    }
    return hbox(out);
  }
  function nodeBox(ctx, nd, sz) {
    const lw = Math.max(1, sz * .06);
    switch (nd.t) {
      case 'grp': return seqBox(ctx, nd.b, sz);
      case 'sp': return gapBox(nd.w * sz);
      case 'text': return tBox(ctx, nd.s, sz, false);
      case 'frac': {
        const n = seqBox(ctx, nd.n, sz * .88), d = seqBox(ctx, nd.d, sz * .88), ax = .28 * sz, gp = .16 * sz, W = Math.max(n.w, d.w) + .3 * sz;
        return { w: W, a: ax + gp + n.a + n.d, d: Math.max(.05 * sz, d.a + d.d + gp - ax), draw(c, x, y) {
          n.draw(c, x + (W - n.w) / 2, y - ax - gp - n.d);
          c.fillRect(x + .05 * sz, y - ax - lw / 2, W - .1 * sz, lw);
          d.draw(c, x + (W - d.w) / 2, y - ax + gp + d.a);
        } };
      }
      case 'sqrt': {
        const b = seqBox(ctx, nd.b, sz), ix = nd.idx ? seqBox(ctx, nd.idx, sz * .55) : null, sw = .6 * sz, off = ix ? Math.max(0, ix.w - .25 * sz) : 0, top = b.a + .2 * sz;
        return { w: off + sw + b.w + .1 * sz, a: top + .06 * sz, d: b.d, draw(c, x, y) {
          const x0 = x + off; c.lineWidth = lw; c.beginPath();
          c.moveTo(x0, y - .3 * sz); c.lineTo(x0 + .14 * sz, y - .36 * sz); c.lineTo(x0 + .3 * sz, y + b.d); c.lineTo(x0 + .5 * sz, y - top); c.lineTo(x0 + sw + b.w + .05 * sz, y - top); c.stroke();
          b.draw(c, x0 + sw, y); if (ix) ix.draw(c, x, y - top * .55);
        } };
      }
      case 'over': {
        const b = seqBox(ctx, nd.b, sz);
        return { w: b.w, a: b.a + .16 * sz, d: b.d, draw(c, x, y) { b.draw(c, x, y); c.fillRect(x, y - b.a - .12 * sz, b.w, lw); } };
      }
      case 'delim': {
        const b = seqBox(ctx, nd.b, sz), gw = Math.max(.3 * sz, (b.a + b.d) * .12), a = b.a + .08 * sz, d = b.d + .08 * sz;
        const glyph = (c, ch, x, y) => {
          c.lineWidth = lw; c.beginPath();
          const mid = y + (d - a) / 2;
          if (ch === '(') { c.moveTo(x + gw * .8, y - a); c.quadraticCurveTo(x + gw * .05, mid, x + gw * .8, y + d); }
          else if (ch === ')') { c.moveTo(x + gw * .2, y - a); c.quadraticCurveTo(x + gw * .95, mid, x + gw * .2, y + d); }
          else if (ch === '[') { c.moveTo(x + gw * .8, y - a); c.lineTo(x + gw * .2, y - a); c.lineTo(x + gw * .2, y + d); c.lineTo(x + gw * .8, y + d); }
          else if (ch === ']') { c.moveTo(x + gw * .2, y - a); c.lineTo(x + gw * .8, y - a); c.lineTo(x + gw * .8, y + d); c.lineTo(x + gw * .2, y + d); }
          else if (ch === '|') { c.moveTo(x + gw / 2, y - a); c.lineTo(x + gw / 2, y + d); }
          c.stroke();
        };
        return { w: b.w + 2 * gw + .06 * sz, a, d, draw(c, x, y) { glyph(c, nd.l, x, y); b.draw(c, x + gw + .03 * sz, y); glyph(c, nd.r, x + gw + b.w + .06 * sz, y); } };
      }
      case 'script': {
        const base = nd.base.t === 'fn' ? tBox(ctx, nd.base.s, sz, false) : seqBox(ctx, [nd.base], sz), ss = sz * .7;
        const sup = nd.sup ? seqBox(ctx, nd.sup, ss) : null, sub = nd.sub ? seqBox(ctx, nd.sub, ss) : null;
        const up = Math.max(.38 * sz, base.a * .6), dn = .2 * sz, sw = Math.max(sup ? sup.w : 0, sub ? sub.w : 0) + .04 * sz;
        return { w: base.w + sw, a: Math.max(base.a, sup ? up + sup.a : 0), d: Math.max(base.d, sub ? dn + sub.d : 0), draw(c, x, y) {
          base.draw(c, x, y); if (sup) sup.draw(c, x + base.w + .02 * sz, y - up); if (sub) sub.draw(c, x + base.w + .02 * sz, y + dn);
        } };
      }
    }
    return gapBox(0);
  }
  const lxCache = new Map();
  function lxLayout(ctx, latex, sz) {
    const k = latex + '|' + sz; if (lxCache.has(k)) return lxCache.get(k);
    if (lxCache.size > 600) lxCache.clear();
    const b = seqBox(ctx, lxParse(latex), sz); lxCache.set(k, b); return b;
  }

  /* ================= PNG 內嵌專案資料（iTXt 區塊） ================= */
  const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  // 在 IEND 之前插入一個 iTXt 區塊（UTF-8、不壓縮）；LaTeX／圖片軟體會忽略它
  function pngAddText(buf, key, text) {
    const enc = new TextEncoder(), k = enc.encode(key), t = enc.encode(text), type = enc.encode('iTXt');
    const data = new Uint8Array(k.length + 5 + t.length); data.set(k, 0); data.set(t, k.length + 5); // key \0 旗標 方法 語言\0 譯名\0 文字
    const chunk = new Uint8Array(12 + data.length), dv = new DataView(chunk.buffer);
    dv.setUint32(0, data.length); chunk.set(type, 4); chunk.set(data, 8);
    const ci = new Uint8Array(4 + data.length); ci.set(type, 0); ci.set(data, 4); dv.setUint32(8 + data.length, crc32(ci));
    const at = buf.length - 12, out = new Uint8Array(buf.length + chunk.length); // IEND 固定在最後 12 bytes
    out.set(buf.subarray(0, at), 0); out.set(chunk, at); out.set(buf.subarray(at), at + chunk.length);
    return out;
  }
  function pngReadText(buf, key) {
    const sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (let i = 0; i < 8; i++) if (buf[i] !== sig[i]) return null;
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), dec = new TextDecoder();
    let p = 8;
    while (p + 12 <= buf.length) {
      const len = dv.getUint32(p), type = dec.decode(buf.subarray(p + 4, p + 8));
      if (type === 'iTXt') {
        const d = buf.subarray(p + 8, p + 8 + len), z = d.indexOf(0);
        if (z > 0 && dec.decode(d.subarray(0, z)) === key) {
          if (d[z + 1] !== 0) return null; // 不支援壓縮版
          let q = d.indexOf(0, z + 3) + 1; q = d.indexOf(0, q) + 1;
          return dec.decode(d.subarray(q));
        }
      }
      if (type === 'IEND') break;
      p += 12 + len;
    }
    return null;
  }
  // 記住使用者選過的資料夾（IndexedDB 可存放 FileSystemHandle）
  function idb(fn) {
    return new Promise((res, rej) => {
      const rq = indexedDB.open('geo-plotter', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('kv');
      rq.onsuccess = () => { const tx = rq.result.transaction('kv', 'readwrite'), r = fn(tx.objectStore('kv')); tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); };
      rq.onerror = () => rej(rq.error);
    });
  }

  /* ================= 單一坐標系 ================= */
  function createSystem(cfg0, notify) {
    const cfg = Object.assign({}, DEF, cfg0);
    const env = { vars: {}, funcs: {}, version: 0 };
    const objs = [];
    const view = { ox: cfg.w / 2, oy: cfg.h / 2, s: 40 };
    let colorIdx = 0, dpr = 1, fh = 0, flines = [], listTarget = null;
    const sys = { cfg, sync: false };

    const el = document.createElement('div'); el.className = 'gp-panel';
    el.innerHTML = '<div class="gp-phead"><b class="gp-title"></b><span class="gp-scale"></span><label class="gp-sync"><input type="checkbox">同步</label><button class="gp-pdel" title="刪除此坐標系">×</button></div>' +
      '<div class="gp-pwrap"><canvas></canvas><div class="gp-frame"></div><div class="gp-coord"></div><i class="gp-h tl"></i><i class="gp-h tr"></i><i class="gp-h bl"></i><i class="gp-h br"></i></div>';
    const canvas = el.querySelector('canvas'), ctx = canvas.getContext('2d'), wrap = el.querySelector('.gp-pwrap'), coordEl = el.querySelector('.gp-coord'), frameEl = el.querySelector('.gp-frame');
    const scaleEl = el.querySelector('.gp-scale'), hBL = el.querySelector('.gp-h.bl'), hBR = el.querySelector('.gp-h.br');
    sys.el = el; sys.canvas = canvas;

    const msg = (t, e) => notify.msg(t, e);
    const toPx = (x, y) => [view.ox + x * view.s, view.oy - y * view.s];
    const toMath = (px, py) => [(px - view.ox) / view.s, (view.oy - py) / view.s];
    const findObj = n => objs.find(o => o.name === n);

    /* ---------- 物件建立（與單一坐標系版相同） ---------- */
    function pointArg(s) {
      s = s.trim();
      const o = findObj(s);
      if (o && o.kind === 'point') return () => findObj(s).get();
      if (s[0] === '(' && matchingClose(s, 0) === s.length - 1) {
        const parts = splitTop(s.slice(1, -1), ',');
        if (parts.length === 2) { const fx = compile(parts[0], env), fy = compile(parts[1], env); return () => [fx(0, 0, 0), fy(0, 0, 0)]; }
      }
      throw new Error('需要一個點：' + s);
    }
    const isPointLike = s => { s = s.trim(); const o = findObj(s); return (o && o.kind === 'point') || (s[0] === '(' && matchingClose(s, 0) === s.length - 1 && splitTop(s.slice(1, -1), ',').length === 2); };
    function numArg(s) { const f = compile(s, env); if (f.usesX || f.usesY || f.usesT) throw new Error('這裡需要數值：' + s); return () => f(0, 0, 0); }
    function objArg(s) {
      s = s.trim();
      const o = findObj(s); if (o) return o;
      const arr = build(s);
      if (!arr.length) throw new Error('無法解析物件：' + s);
      return arr[0];
    }
    function implicitOf(o) {
      switch (o.kind) {
        case 'func': return (x, y) => y - o.f(x);
        case 'implicit': return o.F;
        case 'line': case 'segment': case 'ray':
          return (x, y) => { const [x1, y1] = o.a(), [x2, y2] = o.b(); return (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1); };
        case 'circle': return (x, y) => { const c = o.get(); return (x - c.h) ** 2 + (y - c.k) ** 2 - c.r * c.r; };
      }
      throw new Error('此物件無法求交點');
    }
    function inRange(o, x, y) {
      if (o.kind !== 'segment' && o.kind !== 'ray') return true;
      const [x1, y1] = o.a(), [x2, y2] = o.b(), dx = x2 - x1, dy = y2 - y1;
      const t = ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy);
      return o.kind === 'ray' ? t > -1e-9 : (t > -1e-9 && t < 1 + 1e-9);
    }
    function circleOf(o) {
      if (o.kind === 'circle') return o.get();
      if (o.kind === 'implicit') { const a = analyzeImplicit(o.F); if (a && a.type === 'circle') return a; }
      throw new Error('Tangent 目前只支援圓');
    }
    const lineFrom = (P, T, text) => ({ kind: 'line', a: () => P, b: () => T, text });

    function build(text) {
      text = text.trim();
      const m = /^([A-Za-z]+)\(/.exec(text);
      if (m && COMMANDS.includes(m[1].toLowerCase()) && matchingClose(text, m[0].length - 1) === text.length - 1) {
        return command(m[1].toLowerCase(), splitTop(text.slice(m[0].length, -1), ','), text);
      }
      if (text[0] === '(' && matchingClose(text, 0) === text.length - 1 && splitTop(text.slice(1, -1), ',').length === 2) {
        return [{ kind: 'point', get: pointArg(text), text }];
      }
      if (/[<>≤≥]/.test(text)) throw new Error('尚未支援不等式');
      if (text.includes('=')) {
        const parts = text.split('=');
        if (parts.length !== 2) throw new Error('方程式只能有一個 =');
        const L = compile(parts[0], env), R = compile(parts[1], env);
        if (parts[0].trim() === 'y' && !R.usesY) return [{ kind: 'func', f: x => R(x, 0, 0), text }];
        if (parts[1].trim() === 'y' && !L.usesY) return [{ kind: 'func', f: x => L(x, 0, 0), text }];
        if (!L.usesX && !L.usesY && !R.usesX && !R.usesY) throw new Error('方程式中沒有 x 或 y');
        return [{ kind: 'implicit', F: (x, y) => L(x, y, 0) - R(x, y, 0), text }];
      }
      const f = compile(text, env);
      if (f.usesY) throw new Error('含 y 的式子請寫成方程式，例如 x^2+y^2=4');
      if (f.usesX) return [{ kind: 'func', f: x => f(x, 0, 0), text: 'y=' + text }];
      throw new Error('這是數值：' + fmt(f(0, 0, 0)) + '（要建立數值請寫成 a=' + text + '）');
    }

    function command(name, a, text) {
      const need = n => { if (a.length !== n) throw new Error(name + ' 需要 ' + n + ' 個參數'); };
      switch (name) {
        case 'segment': case 'line': case 'ray': {
          need(2); return [{ kind: name, a: pointArg(a[0]), b: pointArg(a[1]), text }];
        }
        case 'midpoint': {
          need(2); const p = pointArg(a[0]), q = pointArg(a[1]);
          return [{ kind: 'point', get: () => { const u = p(), v = q(); return [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]; }, text }];
        }
        case 'circle': {
          if (a.length === 2) {
            const c = pointArg(a[0]);
            if (isPointLike(a[1])) { const q = pointArg(a[1]); return [{ kind: 'circle', get: () => { const u = c(), v = q(); return { h: u[0], k: u[1], r: Math.hypot(u[0] - v[0], u[1] - v[1]) }; }, text }]; }
            const r = numArg(a[1]);
            return [{ kind: 'circle', get: () => { const u = c(); return { h: u[0], k: u[1], r: r() }; }, text }];
          }
          if (a.length === 3) {
            const P = pointArg(a[0]), Q = pointArg(a[1]), R = pointArg(a[2]);
            return [{ kind: 'circle', text, get: () => {
              const [x1, y1] = P(), [x2, y2] = Q(), [x3, y3] = R();
              const d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
              if (Math.abs(d) < 1e-12) throw new Error('三點共線');
              const h = ((x1 * x1 + y1 * y1) * (y2 - y3) + (x2 * x2 + y2 * y2) * (y3 - y1) + (x3 * x3 + y3 * y3) * (y1 - y2)) / d;
              const k = ((x1 * x1 + y1 * y1) * (x3 - x2) + (x2 * x2 + y2 * y2) * (x1 - x3) + (x3 * x3 + y3 * y3) * (x2 - x1)) / d;
              return { h, k, r: Math.hypot(x1 - h, y1 - k) };
            } }];
          }
          throw new Error('Circle 需要 2 或 3 個參數');
        }
        case 'curve': {
          need(5);
          const fx = compile(a[0], env), fy = compile(a[1], env);
          if (a[2].trim() !== 't') throw new Error('Curve 的參數變數請用 t');
          return [{ kind: 'curve', fx, fy, t0: numArg(a[3]), t1: numArg(a[4]), text, args: a }];
        }
        case 'intersect': {
          need(2); const A = objArg(a[0]), B = objArg(a[1]);
          const F = implicitOf(A), G = implicitOf(B);
          const [xs, ye] = toMath(0, 0), [xe, ys] = toMath(cfg.w, cfg.h);
          const found = [];
          for (let i = 0; i <= 24; i++) for (let j = 0; j <= 24; j++) {
            const r = solve2(F, G, xs + (xe - xs) * i / 24, ys + (ye - ys) * j / 24);
            if (!r) continue;
            const p = [snap(r[0]), snap(r[1])];
            if (!inRange(A, p[0], p[1]) || !inRange(B, p[0], p[1])) continue;
            if (!found.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-5)) found.push(p);
          }
          if (!found.length) throw new Error('在目前視窗範圍內找不到交點');
          return found.slice(0, 20).map(p => ({ kind: 'point', get: () => p, text }));
        }
        case 'tangent': {
          need(2); const P = pointArg(a[0]), c = circleOf(objArg(a[1]));
          const [px, py] = P(), dx = px - c.h, dy = py - c.k, d2 = dx * dx + dy * dy, r2 = c.r * c.r;
          if (d2 < r2 - 1e-9) throw new Error('P 在圓內，沒有切線');
          if (Math.abs(d2 - r2) < 1e-9) {
            const ln = lineFrom([px, py], [px - dy, py + dx], ''); ln.text = fmtLine(dx, dy, dx * px + dy * py); return [ln];
          }
          const d = Math.sqrt(d2), ux = dx / d, uy = dy / d, cs = c.r / d, sn = Math.sqrt(1 - cs * cs);
          return [1, -1].map(sg => {
            const T = [c.h + c.r * (cs * ux - sg * sn * uy), c.k + c.r * (cs * uy + sg * sn * ux)];
            const A = T[1] - py, B = px - T[0];
            const ln = lineFrom([px, py], T, ''); ln.text = fmtLine(A, B, A * px + B * py); return ln;
          });
        }
      }
      throw new Error('未知指令：' + name);
    }

    function autoName(o) {
      if (o.kind === 'point') {
        for (let i = 0; i < 26; i++) { const n = String.fromCharCode(65 + i); if (!findObj(n)) return n; }
        for (let i = 1; ; i++) if (!findObj('P' + i)) return 'P' + i;
      }
      const pre = { func: 'f', implicit: 'e', line: 'l', segment: 's', ray: 'r', circle: 'c', curve: 'k' }[o.kind] || 'o';
      for (let i = 1; ; i++) if (!findObj(pre + i) && !(pre + i in env.vars)) return pre + i;
    }
    function addObj(o, name) {
      o.visible = true; o.auto = !name;
      const idx = name ? objs.findIndex(q => q.name === name) : -1;
      if (idx >= 0) { o.color = objs[idx].color; o.name = name; objs[idx] = o; }
      else { o.color = o.color || COLORS[colorIdx++ % COLORS.length]; o.name = name || autoName(o); objs.push(o); }
      env.version++;
    }
    const changed = () => { redraw(); renderList(); };

    sys.execute = function (raw, xo) {
      xo = xo || {};
      let text = normalize(raw || '').trim();
      if (!text) return null;
      try {
        let name = null, mm;
        if ((mm = /^([A-Za-z][A-Za-z0-9_]*)\s*\(\s*x\s*\)\s*=(.+)$/.exec(text)) && !(mm[1] in FUNCS)) {
          const fn = compile(mm[2], env);
          if (fn.usesY) throw new Error('函數中不可含 y');
          env.funcs[mm[1]] = x => fn(x, 0, 0);
          addObj({ kind: 'func', f: x => fn(x, 0, 0), text: mm[1] + '(x)=' + mm[2].trim(), src: text, fdef: true }, mm[1]);
          msg('已建立函數 ' + mm[1] + '(x)'); changed(); if (!xo.noCommit) notify.commit(); return true;
        }
        if ((mm = /^([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.+)$/.exec(text))) { name = mm[1]; text = mm[2].trim(); }
        else if ((mm = /^([A-Za-z][A-Za-z0-9_]*)\s*=\s*([^=]+)$/.exec(text)) && !/^[xyt]+$/.test(mm[1]) && !(mm[1] in FUNCS)) {
          const rhs = mm[2].trim();
          const cm = /^([A-Za-z]+)\(/.exec(rhs), isCmd = !!cm && COMMANDS.includes(cm[1].toLowerCase());
          const isPt = rhs[0] === '(' && matchingClose(rhs, 0) === rhs.length - 1 && splitTop(rhs.slice(1, -1), ',').length === 2;
          if (isCmd || isPt) { name = mm[1]; text = rhs; }
          else {
            let f = null; try { f = compile(rhs, env); } catch (e) { f = null; }
            if (f && !f.usesX && !f.usesY && !f.usesT) {
              const v = f(0, 0, 0);
              if (!isFinite(v)) throw new Error('數值無效');
              env.vars[mm[1]] = v;
              addObj({ kind: 'number', text: mm[1] + ' = ' + fmt(v), color: '#546e7a' }, mm[1]);
              msg(mm[1] + ' = ' + fmt(v)); changed(); if (!xo.noCommit) notify.commit(); return true;
            }
          }
        }
        const made = build(text);
        made.forEach((o, i) => { if (!o.text) o.text = text; o.src = text; o.idx = i; if (o.kind === 'point' && /^intersect/i.test(text)) o.fixed = o.get(); addObj(o, i === 0 ? (name || xo.forceName || null) : null); });
        const info = made.filter(o => o.kind === 'line' || o.kind === 'point').map(o => (o.kind === 'line' ? o.name + '：' + o.text : o.name + '(' + o.get().map(fmt).join(', ') + ')'));
        msg(made.length > 1 || /^(tangent|intersect)/i.test(text) ? info.join('　') : '已繪製');
        changed(); if (!xo.noCommit) notify.commit(); return true;
      } catch (e) { msg('⚠ ' + e.message, true); return false; }
    };

    /* ---------- 繪圖 ---------- */
    function lineABC(A, B, C) { // Ax+By+C=0
      const [xmin, ymax] = toMath(0, 0), [xmax, ymin] = toMath(cfg.w, cfg.h);
      if (Math.abs(B) >= Math.abs(A)) { ctx.moveTo(...toPx(xmin, -(C + A * xmin) / B)); ctx.lineTo(...toPx(xmax, -(C + A * xmax) / B)); }
      else { ctx.moveTo(...toPx(-(C + B * ymin) / A, ymin)); ctx.lineTo(...toPx(-(C + B * ymax) / A, ymax)); }
    }
    function drawGrid() {
      const W = cfg.w, H = cfg.h;
      const step = niceStep(cfg.minCell / view.s), cell = step * view.s;
      const [xmin, ymax] = toMath(0, 0), [xmax, ymin] = toMath(W, H);
      const i0 = Math.ceil(xmin / step), i1 = Math.floor(xmax / step), j0 = Math.ceil(ymin / step), j1 = Math.floor(ymax / step);
      if (cfg.showGrid) {
        ctx.lineWidth = cfg.wGrid; ctx.strokeStyle = '#dfe5e9'; ctx.beginPath();
        for (let i = i0; i <= i1; i++) { const px = toPx(i * step, 0)[0]; ctx.moveTo(px, 0); ctx.lineTo(px, H); }
        for (let j = j0; j <= j1; j++) { const py = toPx(0, j * step)[1]; ctx.moveTo(0, py); ctx.lineTo(W, py); }
        ctx.stroke();
      }
      const ax = Math.min(Math.max(view.ox, 1), W - 1), ay = Math.min(Math.max(view.oy, 1), H - 1);
      ctx.font = cfg.font + 'px ' + FONT; ctx.fillStyle = '#37474f';
      if (cfg.showAxes) {
        ctx.strokeStyle = '#263238'; ctx.fillStyle = '#263238'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0, ay); ctx.lineTo(W - ARROW + 1, ay); ctx.moveTo(ax, H); ctx.lineTo(ax, ARROW - 1); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(W, ay); ctx.lineTo(W - ARROW, ay - ARROW / 2); ctx.lineTo(W - ARROW, ay + ARROW / 2); ctx.closePath(); ctx.fill(); // 16×16 箭頭
        ctx.beginPath(); ctx.moveTo(ax, 0); ctx.lineTo(ax - ARROW / 2, ARROW); ctx.lineTo(ax + ARROW / 2, ARROW); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#37474f';
        const dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
        const lab = v => { const t = (Math.round(v / step) * step).toFixed(dec); return t.replace(/^-(0\.?0*)$/, '$1'); };
        const wmax = Math.max(ctx.measureText(lab(i0 * step)).width, ctx.measureText(lab(i1 * step)).width);
        const kx = Math.max(1, Math.ceil((wmax + 10) / cell)), ky = Math.max(1, Math.ceil((cfg.font + 4) / cell));
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        const below = ay + 6 + cfg.font <= H, ty = below ? ay + 6 : ay - 6 - cfg.font;
        for (let i = i0; i <= i1; i++) {
          if (i === 0 || i % kx) continue;
          const px = toPx(i * step, 0)[0]; if (px > W - 48 || px < 0) continue;
          ctx.fillText(lab(i * step), px, ty);
        }
        ctx.textBaseline = 'middle';
        for (let j = j0; j <= j1; j++) {
          if (j === 0 || j % ky) continue;
          const py = toPx(0, j * step)[1]; if (py < ARROW + cfg.font || py > H) continue;
          const t = lab(j * step), tw = ctx.measureText(t).width;
          if (ax - 8 - tw >= 0) { ctx.textAlign = 'right'; ctx.fillText(t, ax - 8, py); } else { ctx.textAlign = 'left'; ctx.fillText(t, ax + 8, py); }
        }
        // 軸名稱 x、y
        ctx.textAlign = 'right'; ctx.textBaseline = ay - 8 - cfg.font >= 0 ? 'bottom' : 'top';
        ctx.fillText('x', W - ARROW - 6, ay - 8 - cfg.font >= 0 ? ay - 8 : ay + 8);
        ctx.textBaseline = 'top'; ctx.textAlign = ax + 12 + 20 <= W ? 'left' : 'right';
        ctx.fillText('y', ax + 12 + 20 <= W ? ax + 12 : ax - 12, ARROW + 2);
      }
      if (cfg.showOrigin && view.ox >= 0 && view.ox <= W && view.oy >= 0 && view.oy <= H) {
        ctx.fillStyle = '#263238'; ctx.beginPath(); ctx.arc(view.ox, view.oy, Math.max(3, cfg.wPoint / 2), 0, 7); ctx.fill();
        ctx.font = cfg.font + 'px ' + FONT; ctx.textBaseline = 'top';
        const left = view.ox - 8 - 24 >= 0;
        ctx.textAlign = left ? 'right' : 'left'; ctx.fillText('O', left ? view.ox - 8 : view.ox + 8, view.oy + cfg.font + 8 <= H ? view.oy + 4 : view.oy - cfg.font - 4);
      }
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
    const MS = [null, [3, 2], [2, 1], [3, 1], [0, 1], null, [0, 2], [0, 3], [0, 3], [0, 2], null, [0, 1], [3, 1], [2, 1], [3, 2]];
    function marching(F) {
      const cs = cfg.w * cfg.h > 600000 ? 5 : 3, nx = Math.ceil(cfg.w / cs), ny = Math.ceil(cfg.h / cs), g = new Float64Array((nx + 1) * (ny + 1));
      for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const [x, y] = toMath(i * cs, j * cs); g[j * (nx + 1) + i] = F(x, y); }
      ctx.beginPath();
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const v0 = g[j * (nx + 1) + i], v1 = g[j * (nx + 1) + i + 1], v2 = g[(j + 1) * (nx + 1) + i + 1], v3 = g[(j + 1) * (nx + 1) + i];
        if (!(isFinite(v0) && isFinite(v1) && isFinite(v2) && isFinite(v3))) continue;
        const idx = (v0 > 0 ? 8 : 0) | (v1 > 0 ? 4 : 0) | (v2 > 0 ? 2 : 0) | (v3 > 0 ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const x0 = i * cs, y0 = j * cs, ip = (a, b) => a / (a - b);
        const E = [[x0 + cs * ip(v0, v1), y0], [x0 + cs, y0 + cs * ip(v1, v2)], [x0 + cs * ip(v3, v2), y0 + cs], [x0, y0 + cs * ip(v0, v3)]];
        let segs;
        if (idx === 5) segs = (v0 + v1 + v2 + v3) / 4 > 0 ? [[0, 3], [1, 2]] : [[0, 1], [3, 2]];
        else if (idx === 10) segs = (v0 + v1 + v2 + v3) / 4 > 0 ? [[0, 1], [3, 2]] : [[0, 3], [1, 2]];
        else segs = [MS[idx]];
        for (const [e1, e2] of segs) { ctx.moveTo(E[e1][0], E[e1][1]); ctx.lineTo(E[e2][0], E[e2][1]); }
      }
      ctx.stroke();
    }
    function drawFunc(o) {
      const W = cfg.w, H = cfg.h;
      ctx.beginPath();
      let prev = null, prevY = 0; const zeros = [];
      for (let px = 0; px <= W; px++) {
        const x = (px - view.ox) / view.s, y = o.f(x);
        if (!isFinite(y)) { prev = null; continue; }
        const py = view.oy - y * view.s;
        if (prev !== null && Math.abs(py - prev) < 2 * H + 200) {
          ctx.lineTo(px, Math.max(-1e5, Math.min(1e5, py)));
          if ((prevY < 0) !== (y < 0) || y === 0) zeros.push([(px - 1 - view.ox) / view.s, x]);
        } else ctx.moveTo(px, Math.max(-1e5, Math.min(1e5, py)));
        prev = py; prevY = y;
      }
      ctx.stroke();
      let n = 0;
      for (const [a, b] of zeros) {
        if (n >= 12) break;
        let lo = a, hi = b; if (!isFinite(o.f(lo))) continue;
        for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2, fm = o.f(mid); if ((fm < 0) === (o.f(lo) < 0)) lo = mid; else hi = mid; }
        const r = (lo + hi) / 2;
        if (Math.abs(o.f(r)) > 1e-5) continue;
        const [px, py] = toPx(snap(r), 0);
        ctx.fillStyle = '#c62828'; ctx.beginPath(); ctx.arc(px, py, cfg.wPoint / 2, 0, 7); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.stroke(); ctx.lineWidth = cfg.wFunc; ctx.strokeStyle = o.color; n++;
      }
    }
    function drawObj(o) {
      ctx.strokeStyle = o.color; ctx.fillStyle = o.color; ctx.lineWidth = o.kind === 'func' ? cfg.wFunc : cfg.wShape; ctx.setLineDash([]); ctx.lineJoin = 'round';
      const W = cfg.w, H = cfg.h;
      switch (o.kind) {
        case 'func': drawFunc(o); break;
        case 'implicit': {
          if (o._v !== env.version) { o._v = env.version; o._an = analyzeImplicit(o.F); }
          const an = o._an;
          if (an && an.type === 'line') { ctx.beginPath(); lineABC(an.A, an.B, an.C); ctx.stroke(); }
          else if (an && an.type === 'circle') { ctx.beginPath(); ctx.arc(...toPx(an.h, an.k), an.r * view.s, 0, 7); ctx.stroke(); }
          else marching(o.F);
          break;
        }
        case 'circle': { const c = o.get(); ctx.beginPath(); ctx.arc(...toPx(c.h, c.k), c.r * view.s, 0, 7); ctx.stroke(); break; }
        case 'line': case 'segment': case 'ray': {
          const p = o.a(), q = o.b(); ctx.beginPath();
          if (o.kind === 'line') lineABC(q[1] - p[1], p[0] - q[0], -((q[1] - p[1]) * p[0] + (p[0] - q[0]) * p[1]));
          else {
            const [x1, y1] = toPx(...p), [x2, y2] = toPx(...q);
            ctx.moveTo(x1, y1);
            if (o.kind === 'segment') ctx.lineTo(x2, y2);
            else { const L = Math.hypot(x2 - x1, y2 - y1) || 1, k = (W + H) * 3 / L; ctx.lineTo(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k); }
          }
          ctx.stroke(); break;
        }
        case 'curve': {
          const t0 = o.t0(), t1 = o.t1(); ctx.beginPath(); let started = false;
          for (let i = 0; i <= 1500; i++) {
            const t = t0 + (t1 - t0) * i / 1500, x = o.fx(0, 0, t), y = o.fy(0, 0, t);
            if (!isFinite(x) || !isFinite(y)) { started = false; continue; }
            const [px, py] = toPx(x, y);
            if (started) ctx.lineTo(px, py); else { ctx.moveTo(px, py); started = true; }
          }
          ctx.stroke(); break;
        }
      }
    }
    function drawPoint(o) {
      const [x, y] = o.get(), [px, py] = toPx(x, y), r = cfg.wPoint / 2;
      ctx.fillStyle = o.color; ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#263238'; ctx.font = cfg.font + 'px ' + FONT; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText(o.name, px + r + 3, py - r);
      ctx.textBaseline = 'alphabetic';
    }
    // 函數式子：一律以 LaTeX 排版，顯示在坐標系下方
    const lxMemo = new Map();
    function conv(text) {
      const k = text + '|' + env.version; if (lxMemo.has(k)) return lxMemo.get(k);
      let r; try { r = convLatex(text, env); } catch (e) { r = '\\text{' + String(text).replace(/[{}\\]/g, '') + '}'; }
      if (lxMemo.size > 400) lxMemo.clear(); lxMemo.set(k, r); return r;
    }
    function circleText(c) {
      const part = (v, n) => Math.abs(v) < 1e-9 ? n + '^2' : '(' + n + (v > 0 ? '-' : '+') + fmt(Math.abs(v)) + ')^2';
      return part(c.h, 'x') + '+' + part(c.k, 'y') + '=' + fmt(c.r * c.r);
    }
    function formulaLatex(o) {
      const pre = (o.auto && (o.kind === 'implicit' || o.kind === 'curve')) ? '' : lxName(o.name) + ':\\ ';
      switch (o.kind) {
        case 'func': case 'number': return conv(o.text);
        case 'implicit': return conv(o.text);
        case 'point': { const [x, y] = o.get(); return lxName(o.name) + '\\left(' + fmt(x) + ',\\ ' + fmt(y) + '\\right)'; }
        case 'line': case 'segment': case 'ray': {
          const p = o.a(), q = o.b(), A = q[1] - p[1], B = p[0] - q[0];
          let s = pre + conv(fmtLine(A, B, A * p[0] + B * p[1]));
          if (o.kind !== 'line') s += '\\ (\\text{' + (o.kind === 'segment' ? '線段' : '射線') + '})';
          return s;
        }
        case 'circle': return pre + conv(circleText(o.get()));
        case 'curve': { const a = o.args; return pre + '\\left(x,\\ y\\right)=\\left(' + conv(a[0]) + ',\\ ' + conv(a[1]) + '\\right),\\ t\\in\\left[' + conv(a[3]) + ',\\ ' + conv(a[4]) + '\\right]'; }
      }
      return '';
    }
    sys.latexOf = formulaLatex;
    sys.latexAll = () => objs.filter(o => o.visible).map(o => { try { return formulaLatex(o); } catch (e) { return ''; } }).filter(Boolean);
    // ---- 在清單中點擊編輯定義 ----
    function editString(o) {
      if (o.kind === 'number') return o.name + '=' + fmt(env.vars[o.name]);
      if (o.fixed || !o.src || /^\s*(tangent|intersect)\s*\(/i.test(o.src)) return null; // 由指令一次產生多個物件者，不能單獨改
      if (o.fdef || o.auto) return o.src;
      return o.name + (o.kind === 'point' ? '=' : ': ') + o.src;
    }
    sys.editObj = function (o, text) {
      const old = o.name;
      if (!sys.execute(text, { forceName: old, noCommit: true })) return false;
      const i = objs.indexOf(o), nw = findObj(old);
      if (i >= 0) objs.splice(i, 1); // 換了名字：舊物件移除
      if (o.kind === 'func' && o.fdef && (!nw || !nw.fdef)) delete env.funcs[old];
      if (o.kind === 'number' && (!nw || nw.kind !== 'number')) delete env.vars[old];
      env.version++; redraw(); renderList(); notify.commit(); return true;
    };
    function computeFormulas() {
      const maxW = cfg.w - 40; flines = []; let total = 0;
      for (const o of objs) {
        if (!o.visible) continue;
        let lx; try { lx = formulaLatex(o); } catch (e) { continue; }
        if (!lx) continue;
        const box = lxLayout(ctx, lx, FSZ), sc = Math.min(1, maxW / Math.max(1, box.w)), h = Math.max(28, (box.a + box.d) * sc + 12);
        flines.push({ c: o.color, box, sc, h }); total += h;
      }
      fh = flines.length ? Math.ceil(total + 8) : 0;
    }
    function drawFormulas() {
      if (!fh) return;
      let y = cfg.h + 4; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      flines.forEach(l => {
        ctx.fillStyle = l.c; ctx.fillRect(8, y + l.h / 2 - 5, 10, 10);
        ctx.fillStyle = '#263238'; ctx.strokeStyle = '#263238';
        ctx.save(); ctx.translate(26, y + l.h / 2 + (l.box.a - l.box.d) / 2 * l.sc); ctx.scale(l.sc, l.sc); l.box.draw(ctx, 0, 0); ctx.restore();
        y += l.h;
      });
    }
    function redraw(ratio) {
      scaleEl.textContent = '1單位＝' + fmt(view.s) + 'px';
      computeFormulas();
      dpr = ratio || window.devicePixelRatio || 1;
      const tw = cfg.w, th = cfg.h + fh;
      if (canvas.width !== Math.round(tw * dpr) || canvas.height !== Math.round(th * dpr)) {
        canvas.width = Math.round(tw * dpr); canvas.height = Math.round(th * dpr);
      }
      canvas.style.width = tw + 'px'; canvas.style.height = th + 'px'; wrap.style.width = tw + 'px';
      hBL.style.top = hBR.style.top = (cfg.h - 14) + 'px'; frameEl.style.width = cfg.w + 'px'; frameEl.style.height = cfg.h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, tw, th);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, cfg.w, cfg.h); ctx.clip();
      drawGrid();
      for (const o of objs) { if (!o.visible || o.kind === 'number' || o.kind === 'point') continue; try { drawObj(o); } catch (e) { /* 略過 */ } }
      for (const o of objs) { if (!o.visible || o.kind !== 'point') continue; try { drawPoint(o); } catch (e) { /* 略過 */ } }
      ctx.restore();
      drawFormulas();
    }
    sys.redraw = redraw;

    /* ---------- 清單 ---------- */
    function renderList(target) {
      if (target) listTarget = target;
      if (!listTarget) return;
      listTarget.innerHTML = '';
      objs.forEach(o => {
        const row = document.createElement('div'); row.className = 'gp-row';
        const dot = document.createElement('span'); dot.className = 'gp-dot'; dot.style.borderColor = o.color; dot.style.background = o.visible ? o.color : '#fff';
        dot.title = '顯示／隱藏'; dot.onclick = () => { o.visible = !o.visible; renderList(); redraw(); notify.commit(); };
        const tx = document.createElement('span'); tx.className = 'gp-txt';
        tx.textContent = (o.kind === 'func' || o.kind === 'number') ? o.text : o.name + '：' + o.text;
        const es = editString(o);
        if (es !== null) {
          tx.classList.add('editable'); tx.title = '點擊編輯定義';
          tx.onclick = () => {
            const inp = document.createElement('input'); inp.className = 'gp-edit'; inp.value = es; inp.spellcheck = false;
            let done = false;
            const apply = refocus => {
              if (done) return;
              if (inp.value.trim() === es || !inp.value.trim()) { done = true; renderList(); return; }
              if (sys.editObj(o, inp.value)) done = true; else if (refocus) inp.focus();
            };
            inp.onkeydown = e => {
              e.stopPropagation(); // 編輯框內的 Ctrl+Z 等交給瀏覽器處理文字
              if (e.key === 'Enter') { e.preventDefault(); apply(true); }
              else if (e.key === 'Escape') { done = true; renderList(); }
            };
            inp.onblur = () => apply(false);
            tx.replaceWith(inp); inp.focus(); inp.select();
          };
        }
        row.append(dot, tx);
        if (o.kind === 'number') {
          const v = env.vars[o.name], lim = Math.max(10, Math.abs(v) * 2);
          const sl = document.createElement('input'); sl.type = 'range'; sl.min = -lim; sl.max = lim; sl.step = 0.1; sl.value = v;
          sl.oninput = () => { env.vars[o.name] = parseFloat(sl.value); o.text = o.name + ' = ' + fmt(env.vars[o.name]); tx.textContent = o.text; env.version++; redraw(); };
          sl.onchange = () => notify.commit(); row.appendChild(sl);
        }
        const cp = document.createElement('button'); cp.className = 'gp-del'; cp.textContent = '⧉'; cp.title = '複製 LaTeX 原始碼';
        cp.onclick = () => { let lx = ''; try { lx = formulaLatex(o); } catch (e) { /* 略過 */ } if (navigator.clipboard) navigator.clipboard.writeText(lx).catch(() => {}); msg('LaTeX：' + lx); };
        row.appendChild(cp);
        const del = document.createElement('button'); del.className = 'gp-del'; del.textContent = '×'; del.title = '刪除';
        del.onclick = () => sys.remove(o.name);
        row.appendChild(del); listTarget.appendChild(row);
      });
    }
    sys.renderList = renderList;
    sys.remove = function (name) {
      const i = objs.findIndex(o => o.name === name); if (i < 0) return;
      const o = objs[i]; objs.splice(i, 1);
      delete env.vars[name]; if (o.kind === 'func') delete env.funcs[name];
      env.version++; renderList(); redraw(); notify.commit();
    };
    sys.clear = function () { objs.length = 0; env.vars = {}; env.funcs = {}; env.version++; colorIdx = 0; changed(); notify.commit(); };
    sys.resetView = function () { view.s = 40; view.ox = cfg.w / 2; view.oy = cfg.h / 2; redraw(); };
    sys.objects = () => objs.map(o => ({ name: o.name, kind: o.kind, text: o.text, visible: o.visible }));
    sys.snapshot = () => ({ objs: objs.map(o => Object.assign({}, o)), vars: Object.assign({}, env.vars), funcs: Object.assign({}, env.funcs), colorIdx, cfg: Object.assign({}, cfg), view: Object.assign({}, view) });
    sys.restore = function (s) {
      objs.length = 0; s.objs.forEach(o => objs.push(Object.assign({}, o)));
      env.vars = Object.assign({}, s.vars); env.funcs = Object.assign({}, s.funcs); colorIdx = s.colorIdx;
      Object.assign(cfg, s.cfg); if (s.view) Object.assign(view, s.view);
      env.version++; redraw();
    };
    // ---- 專案存檔：每個物件只存「可重建的指令」，不存函式 ----
    sys.toSpec = () => ({
      cfg: Object.assign({}, cfg), view: { ox: view.ox, oy: view.oy, s: view.s }, sync: !!sys.sync,
      objects: objs.map(o => {
        const sp = { name: o.name, auto: !!o.auto, color: o.color, visible: o.visible !== false, kind: o.kind };
        if (o.kind === 'number') sp.num = env.vars[o.name];
        else { sp.src = o.src; sp.text = o.text; if (o.idx) sp.idx = o.idx; if (o.fdef) sp.fdef = true; if (o.fixed) sp.fixed = o.fixed; }
        return sp;
      })
    });
    sys.loadSpec = function (sp) {
      objs.length = 0; env.vars = {}; env.funcs = {}; env.version++;
      sys.setCfg(sp.cfg || {});
      const v = sp.view || {};
      if ([v.ox, v.oy, v.s].every(Number.isFinite) && v.s > 0) { view.ox = v.ox; view.oy = v.oy; view.s = Math.min(5000, Math.max(0.01, v.s)); }
      const okName = n => /^[A-Za-z][A-Za-z0-9_]*$/.test(n || '');
      const mk = s => {
        let o;
        if (findObj(s.name)) throw new Error('duplicate');
        if (s.num !== undefined) { if (!Number.isFinite(s.num)) throw new Error('num'); env.vars[s.name] = s.num; o = { kind: 'number', text: s.name + ' = ' + fmt(s.num) }; }
        else if (s.fdef) {
          const m = /^([A-Za-z][A-Za-z0-9_]*)\s*\(\s*x\s*\)\s*=(.+)$/.exec(s.src || ''); if (!m) throw new Error('fdef');
          const fn = compile(m[2], env); env.funcs[m[1]] = x => fn(x, 0, 0);
          o = { kind: 'func', f: x => fn(x, 0, 0), text: s.text, src: s.src, fdef: true };
        } else if (Array.isArray(s.fixed) && s.fixed.length === 2 && s.fixed.every(Number.isFinite)) {
          const p = s.fixed.slice(); o = { kind: 'point', get: () => p, text: s.text, src: s.src, idx: s.idx || 0, fixed: p };
        } else {
          o = build(String(s.src || ''))[s.idx || 0]; if (!o) throw new Error('build');
          o.text = s.text || o.text; o.src = s.src; o.idx = s.idx || 0;
        }
        o.name = s.name; o.auto = !!s.auto; o.visible = s.visible !== false;
        o.color = /^#[0-9a-f]{3,8}$/i.test(s.color || '') ? s.color : COLORS[0];
        return o;
      };
      const all = (Array.isArray(sp.objects) ? sp.objects : []).slice(0, 500).map((s, i) => Object.assign({}, s, { _i: i }));
      let pending = all.filter(s => s && okName(s.name)), failed = all.length - pending.length, progress = true;
      while (pending.length && progress) { // 有先後相依的物件：多跑幾輪直到不再有進展
        progress = false; const next = [];
        for (const s of pending) { try { const o = mk(s); o._ord = s._i; objs.push(o); progress = true; } catch (e) { next.push(s); } }
        pending = next;
      }
      failed += pending.length;
      objs.sort((a, b) => a._ord - b._ord); objs.forEach(o => { delete o._ord; });
      colorIdx = all.length; env.version++; redraw();
      return failed;
    };
    sys.size = () => ({ w: cfg.w, h: cfg.h + fh });
    sys.setActive = on => el.classList.toggle('active', on);
    sys.setTitle = t => { el.querySelector('.gp-title').textContent = t; };
    sys.setCfg = function (part) {
      const ow = cfg.w, oh = cfg.h;
      for (const k in part) { if (!(k in DEF)) continue; const v = clampCfg(k, part[k]); if (v !== null) cfg[k] = v; }
      if (cfg.w !== ow) view.ox *= cfg.w / ow;
      if (cfg.h !== oh) view.oy *= cfg.h / oh;
      redraw();
    };

    /* ---------- 互動：拖曳平移、滾輪/雙指縮放、四角調整大小 ---------- */
    const ptrs = new Map(); let lastDist = 0, viewDirty = false;
    const local = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    function zoomAt(px, py, f) {
      const ns = Math.min(5000, Math.max(0.01, view.s * f)); f = ns / view.s;
      view.ox = px - (px - view.ox) * f; view.oy = py - (py - view.oy) * f; view.s = ns; redraw();
    }
    el.addEventListener('pointerdown', () => notify.activate(sys), true);
    canvas.addEventListener('pointerdown', e => { const p = local(e); if (p[1] > cfg.h) return; canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, p); canvas.style.cursor = 'grabbing'; lastDist = 0; });
    canvas.addEventListener('pointermove', e => {
      const p = local(e), [mx, my] = toMath(p[0], p[1]);
      coordEl.textContent = p[1] <= cfg.h ? '(' + fmt(mx) + ', ' + fmt(my) + ')' : '';
      if (!ptrs.has(e.pointerId)) return;
      const old = ptrs.get(e.pointerId); ptrs.set(e.pointerId, p);
      if (ptrs.size === 1) { view.ox += p[0] - old[0]; view.oy += p[1] - old[1]; viewDirty = true; redraw(); }
      else if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (lastDist) { zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / lastDist); viewDirty = true; }
        lastDist = d;
      }
    });
    const up = e => { ptrs.delete(e.pointerId); lastDist = 0; canvas.style.cursor = 'grab'; if (!ptrs.size && viewDirty) { viewDirty = false; notify.commit(); } };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    sys.zoomBy = f => zoomAt(cfg.w / 2, cfg.h / 2, f); // 鍵盤 +/- 以坐標系中心縮放（不使用滾輪）
    ['tl', 'tr', 'bl', 'br'].forEach(k => {
      const h = el.querySelector('.gp-h.' + k);
      h.addEventListener('pointerdown', e => {
        e.preventDefault(); e.stopPropagation(); h.setPointerCapture(e.pointerId); notify.activate(sys);
        const sx = e.clientX, sy = e.clientY, w0 = cfg.w, h0 = cfg.h;
        const mv = ev => { const dx = ev.clientX - sx, dy = ev.clientY - sy; sys.setCfg({ w: w0 + (k[1] === 'r' ? dx : -dx), h: h0 + (k[0] === 'b' ? dy : -dy) }); notify.cfgChanged(sys); };
        const end = () => { notify.commit(); h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', end); h.removeEventListener('pointercancel', end); };
        h.addEventListener('pointermove', mv); h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
      });
    });
    el.querySelector('.gp-sync input').addEventListener('change', e => { sys.sync = e.target.checked; });
    sys.setSync = v => { sys.sync = v; el.querySelector('.gp-sync input').checked = v; };
    el.querySelector('.gp-pdel').onclick = () => notify.remove(sys);

    redraw();
    return sys;
  }

  /* ================= 主程式：工具列＋多坐標系 ================= */
  function mount(target, opts) {
    opts = opts || {};
    const root = typeof target === 'string' ? document.querySelector(target) : target;
    if (!root) throw new Error('GeoPlotter: 找不到掛載元素');
    injectCSS();
    root.classList.add('gp-root');
    root.innerHTML = `
<div class="gp-bar">
  <input class="gp-input" placeholder="輸入列（作用於激活的坐標系）：y=x^2　x^2+y^2=4　A=(1,2)　（也可直接貼上 LaTeX）" autocomplete="off" spellcheck="false">
  <button class="gp-btn primary" data-a="go">繪製</button>
  <button class="gp-btn" data-a="undo" title="Ctrl+Z">↶ 復原</button><button class="gp-btn" data-a="redo" title="Ctrl+Y">↷ 重做</button>
  <select class="gp-sel"><option value="">範例…</option></select>
  <button class="gp-btn" data-a="reset">重設視圖</button>
  <button class="gp-btn" data-a="clear">清除(激活者)</button>
</div>
<div class="gp-sec"><button class="gp-fold" data-fold="set">▾ 設定區</button><button class="gp-fold" data-fold="file">▾ 檔案區</button><span>點一下坐標系，再按 + / − 縮放（每次 ×1.25）</span></div>
<div class="gp-tools" data-sec="set"></div>
<div class="gp-tools gp-files" data-sec="file">
  <label>檔名<input type="text" class="gp-name" value="figure1" spellcheck="false"></label>
  <label>輸出倍率<select class="gp-sel" data-scale><option value="1">1×</option><option value="2" selected>2×</option><option value="3">3×</option><option value="4">4×</option></select></label>
  <label>範圍<select class="gp-sel" data-scope><option value="all">全部坐標系</option><option value="one">激活者</option></select></label>
  <label><input type="checkbox" data-embed checked>PNG 內嵌專案資料</label>
  <label><input type="checkbox" data-json checked>存檔時另存 .geoplot.json</label>
  <span class="gp-sep"></span>
  <button class="gp-btn" data-a="png">下載 PNG</button><button class="gp-btn" data-a="expjson">匯出專案檔</button><button class="gp-btn" data-a="import">匯入專案／圖…</button>
  <span class="gp-sep"></span>
  <button class="gp-btn" data-a="pickdir" title="Chrome／Edge 電腦版">選擇專案資料夾</button><button class="gp-btn primary" data-a="save" title="Ctrl+S">儲存到資料夾</button><button class="gp-btn" data-a="openf">從資料夾開啟…</button>
  <span class="gp-folder">（未選資料夾）</span>
  <input type="file" class="gp-file" accept=".json,.png,application/json,image/png" style="display:none">
</div>
<div class="gp-msg"></div>
<div class="gp-body"><div class="gp-stagewrap"><div class="gp-stage"></div></div><div class="gp-list"></div></div>`;
    const $ = s => root.querySelector(s);
    const input = $('.gp-input'), msgEl = $('.gp-msg'), listEl = $('.gp-list'), stage = $('.gp-stage'), stageWrap = $('.gp-stagewrap'), tools = $('.gp-tools'), sel = $('.gp-sel');
    (opts.examples || EXAMPLES).forEach(e => { const o = document.createElement('option'); o.value = o.textContent = e; sel.appendChild(o); });
    if (opts.showList === false) listEl.style.display = 'none';

    // 工具列
    tools.innerHTML = '' +
      FIELDS.map(([k, t]) => `<label>${t}<input type="number" data-k="${k}" min="${LIM[k][0]}" max="${LIM[k][1]}" step="${k === 'font' ? 4 : 1}"></label>`).join('') +
      '<span class="gp-sep"></span>' + TOGGLES.map(([k, t]) => `<label><input type="checkbox" data-k="${k}">${t}</label>`).join('') +
      '<span class="gp-sep"></span><label>排列<select class="gp-sel" data-layout><option value="row">橫排(單列)</option><option value="col">直排(單欄)</option><option value="2">2 欄</option><option value="3">3 欄</option></select></label>' +
      '<button class="gp-btn" data-a="add">＋新增坐標系</button><button class="gp-btn" data-a="syncall" title="勾選／取消所有坐標系的「同步」">同步全選</button>' +
      '';
    const layoutSel = $('[data-layout]'), addBtn = $('[data-a=add]');

    const systems = []; let active = null;
    const setMsg = (t, err) => { msgEl.textContent = t || ''; msgEl.classList.toggle('err', !!err); };
    const notify = {
      msg: setMsg,
      activate: s => { if (s !== active) setActive(s); },
      cfgChanged: s => { if (s === active) syncToolbar(); },
      remove: s => removeSystem(s),
      commit: k => commit(k)
    };

    function getCols() { const v = layoutSel.value; return v === 'row' ? Math.max(1, systems.length) : v === 'col' ? 1 : parseInt(v, 10); }
    function relayout() { stage.style.gridTemplateColumns = 'repeat(' + getCols() + ', max-content)'; }
    function retitle() { systems.forEach((s, i) => s.setTitle('座標系 ' + (i + 1) + (s === active ? '（激活）' : ''))); addBtn.disabled = systems.length >= MAX_SYS; }
    function syncToolbar() {
      if (!active) return;
      stageWrap.style.flexBasis = active.cfg.w + 'px'; stageWrap.style.minWidth = 'min(' + active.cfg.w + 'px,100%)';   // 編輯框寬 = 寬(px)
      tools.querySelectorAll('[data-k]').forEach(i => { const v = active.cfg[i.dataset.k]; if (i.type === 'checkbox') i.checked = !!v; else i.value = v; });
    }
    function setActive(s) {
      active = s; systems.forEach(x => x.setActive(x === s));
      s.renderList(listEl); syncToolbar(); retitle();
    }
    function addSystem() {
      if (systems.length >= MAX_SYS) { setMsg('⚠ 最多只能有 ' + MAX_SYS + ' 個坐標系', true); return null; }
      const s = createSystem(active ? Object.assign({}, active.cfg) : { w: opts.width || DEF.w, h: opts.height || DEF.h }, notify);
      systems.push(s); stage.appendChild(s.el); relayout(); setActive(s); commit(); return s;
    }
    function removeSystem(s) {
      if (systems.length <= 1) { setMsg('⚠ 至少要保留一個坐標系', true); return; }
      const i = systems.indexOf(s); systems.splice(i, 1); s.el.remove();
      relayout(); setActive(systems[Math.min(i, systems.length - 1)]); commit();
    }
    // ---- 編輯歷史（Ctrl+Z 復原 / Ctrl+Y 重做）：每步存整體快照 ----
    const undoSt = [], redoSt = []; let cur = null;
    const snap = () => ({ systems: systems.map(s => ({ s, st: s.snapshot() })), active: systems.indexOf(active), layout: layoutSel.value });
    function updHist() { $('[data-a=undo]').disabled = !undoSt.length; $('[data-a=redo]').disabled = !redoSt.length; }
    let lastKey = null, lastT = 0;
    function commit(key) { // key：連續相同操作(如按住 + 鍵)在 0.6 秒內合併成一步
      if (!cur) return;
      const now = Date.now();
      if (key && key === lastKey && now - lastT < 600 && undoSt.length) { cur = snap(); lastT = now; updHist(); return; }
      undoSt.push(cur); if (undoSt.length > 100) undoSt.shift();
      redoSt.length = 0; cur = snap(); lastKey = key || null; lastT = now; updHist();
    }
    function applySnap(h) {
      systems.length = 0; h.systems.forEach(x => systems.push(x.s));
      stage.innerHTML = ''; systems.forEach(s => stage.appendChild(s.el));
      h.systems.forEach(x => x.s.restore(x.st));
      layoutSel.value = h.layout; relayout(); setActive(systems[Math.max(0, h.active)]); updHist();
    }
    function undo() { if (!undoSt.length) return; redoSt.push(cur); cur = undoSt.pop(); applySnap(cur); setMsg('已復原'); }
    function redo() { if (!redoSt.length) return; undoSt.push(cur); cur = redoSt.pop(); applySnap(cur); setMsg('已重做'); }
    const onKey = e => {
      const t = e.target;
      if (!(root.contains(t) || t === document.body)) return;
      if (!(e.ctrlKey || e.metaKey)) {
        const editable = t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
        if (e.altKey || editable || !active) return;
        const zin = e.key === '+' || e.key === '=' || e.key === 'Add', zout = e.key === '-' || e.key === '_' || e.key === 'Subtract';
        if (zin || zout) { active.zoomBy(zin ? 1.25 : 1 / 1.25); commit('zoom'); e.preventDefault(); }
        return;
      }
      const k = e.key.toLowerCase();
      if (t !== input && t.tagName === 'INPUT' && t.type === 'text') return; // 其他文字框：用瀏覽器內建的文字復原
      if (t === input && input.value) return; // 輸入列有字時，讓瀏覽器自己的文字復原運作
      if (k === 'z' && !e.shiftKey) { undo(); e.preventDefault(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { redo(); e.preventDefault(); }
      else if (k === 's' && root.contains(t)) { e.preventDefault(); run(saveToFolder()); }
    };
    document.addEventListener('keydown', onKey);

    const targets = () => [active, ...systems.filter(s => s.sync && s !== active)];

    // 工具列變更 → 套用到激活者＋已勾選「同步」者
    tools.addEventListener('change', e => {
      const k = e.target.dataset && e.target.dataset.k; if (!k || !active) return;
      const v = e.target.type === 'checkbox' ? e.target.checked : clampCfg(k, e.target.value);
      if (v === null) { syncToolbar(); return; }
      targets().forEach(s => s.setCfg({ [k]: v })); syncToolbar(); commit();
    });
    tools.addEventListener('input', e => {
      const k = e.target.dataset && e.target.dataset.k;
      if (!k || !LIVE.includes(k) || !active) return;
      const v = clampCfg(k, e.target.value); if (v === null) return;
      targets().forEach(s => s.setCfg({ [k]: v }));
    });
    layoutSel.onchange = () => { relayout(); commit(); };

    // ---- 輸出 PNG（可內嵌專案資料）／專案存取／寫入資料夾 ----
    const nameIn = $('.gp-name'), scaleSel = $('[data-scale]'), scopeSel = $('[data-scope]'), embedChk = $('[data-embed]'), jsonChk = $('[data-json]'), folderLbl = $('.gp-folder'), fileInput = $('.gp-file');
    const baseName = () => nameIn.value.trim().replace(/[\\/:*?"<>|\s]+/g, '_').replace(/^\.+/, '') || 'figure1';
    const scopeList = () => (scopeSel.value === 'one' ? [active] : systems);
    const run = p => Promise.resolve(p).catch(e => { if (e && e.name === 'AbortError') return; setMsg('⚠ ' + ((e && e.message) || e), true); });
    const jsonBlob = () => new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' });
    function serialize() {
      return { format: 'geo-plotter-project', version: 1, app: '3.1.0', layout: layoutSel.value, active: systems.indexOf(active), systems: systems.map(s => s.toSpec()) };
    }
    function loadProject(pj) {
      if (!pj || pj.format !== 'geo-plotter-project' || !Array.isArray(pj.systems) || !pj.systems.length) throw new Error('不是有效的 GeoPlotter 專案資料');
      let failed = 0;
      const list = pj.systems.slice(0, MAX_SYS).map(sp => { const s = createSystem({}, notify); failed += s.loadSpec(sp || {}); s.setSync(!!(sp && sp.sync)); return s; });
      systems.length = 0; stage.innerHTML = ''; list.forEach(s => { systems.push(s); stage.appendChild(s.el); });
      layoutSel.value = ['row', 'col', '2', '3'].includes(pj.layout) ? pj.layout : 'row'; relayout();
      const ai = Number.isInteger(pj.active) && pj.active >= 0 && pj.active < systems.length ? pj.active : 0;
      setActive(systems[ai]); commit();
      return failed;
    }
    async function importFile(file) {
      const buf = new Uint8Array(await file.arrayBuffer()); let txt;
      if (buf[0] === 137 && buf[1] === 80) {
        txt = pngReadText(buf, 'GeoPlotter');
        if (txt === null) throw new Error('這張 PNG 沒有內嵌專案資料（只有本 APP 輸出、且未被截圖／壓縮／轉檔處理過的 PNG 才能回讀；請改用 .geoplot.json）');
      } else txt = new TextDecoder().decode(buf);
      let pj; try { pj = JSON.parse(txt); } catch (e) { throw new Error('檔案內容不是有效的專案資料'); }
      const failed = loadProject(pj);
      nameIn.value = file.name.replace(/\.(geoplot\.json|json|png)$/i, '') || nameIn.value;
      setMsg('已載入「' + file.name + '」' + (failed ? '，有 ' + failed + ' 個物件無法還原' : ''), !!failed);
    }
    // 依目前排列把坐標系（含下方式子）合成 PNG；ratio 為輸出倍率
    async function renderPNG(list, ratio, embed) {
      const gap = 12, pad = 12, c = Math.max(1, Math.min(getCols(), list.length));
      const prep = r => { list.forEach(s => s.redraw(r)); return list.map(s => s.size()); };
      let sz = prep(1); const rows = Math.ceil(list.length / c);
      const cw = Array(c).fill(0), rh = Array(rows).fill(0);
      sz.forEach((z, i) => { cw[i % c] = Math.max(cw[i % c], z.w); rh[Math.floor(i / c)] = Math.max(rh[Math.floor(i / c)], z.h); });
      const TW = pad * 2 + cw.reduce((a, b) => a + b, 0) + gap * (c - 1), TH = pad * 2 + rh.reduce((a, b) => a + b, 0) + gap * (rows - 1);
      const r = Math.max(1, Math.min(ratio, 16000 / Math.max(TW, TH), Math.sqrt(120e6 / (TW * TH))));
      if (r < ratio - 1e-9) setMsg('圖太大，輸出倍率已自動降為 ' + r.toFixed(2) + '×');
      sz = prep(r);
      const out = document.createElement('canvas'); out.width = Math.round(TW * r); out.height = Math.round(TH * r);
      const o = out.getContext('2d'); o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
      list.forEach((s, i) => {
        const col = i % c, row = Math.floor(i / c);
        const x = pad + cw.slice(0, col).reduce((a, b) => a + b, 0) + gap * col, y = pad + rh.slice(0, row).reduce((a, b) => a + b, 0) + gap * row;
        o.drawImage(s.canvas, x * r, y * r, sz[i].w * r, sz[i].h * r);
      });
      list.forEach(s => s.redraw()); // 還原成螢幕解析度
      let blob = await new Promise(res => out.toBlob(res, 'image/png'));
      if (embed && blob) {
        const pj = serialize(); pj.exported = list.length === systems.length ? 'all' : 'active';
        blob = new Blob([pngAddText(new Uint8Array(await blob.arrayBuffer()), 'GeoPlotter', JSON.stringify(pj))], { type: 'image/png' });
      }
      return blob;
    }
    function download(blob, name) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    async function exportPNG(list) {
      const b = await renderPNG(list || scopeList(), +scaleSel.value, embedChk.checked);
      download(b, baseName() + '.png'); return b;
    }
    // 直接寫入專案資料夾（File System Access API，Chrome／Edge 電腦版）
    let dirHandle = null; const fsOk = !!window.showDirectoryPicker;
    const setFolder = h => { dirHandle = h; folderLbl.textContent = h ? '📁 ' + h.name : '（未選資料夾）'; };
    async function pickDir() { const h = await window.showDirectoryPicker({ mode: 'readwrite' }); setFolder(h); try { await idb(st => st.put(h, 'dir')); } catch (e) { /* 無法記住也沒關係 */ } }
    async function ensurePerm(h) {
      if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
      return (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
    }
    async function writeFile(name, data) { const fh = await dirHandle.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(data); await w.close(); }
    async function saveToFolder() {
      const name = baseName();
      if (!fsOk) {
        await exportPNG(); if (jsonChk.checked) download(jsonBlob(), name + '.geoplot.json');
        setMsg('此瀏覽器無法直接寫入資料夾，已改為下載檔案（要直接覆蓋同名檔請用 Chrome／Edge 電腦版）'); return;
      }
      if (!dirHandle) await pickDir();
      if (!dirHandle) return;
      if (!(await ensurePerm(dirHandle))) throw new Error('沒有取得資料夾的寫入權限');
      const png = await renderPNG(scopeList(), +scaleSel.value, embedChk.checked);
      await writeFile(name + '.png', png);
      if (jsonChk.checked) await writeFile(name + '.geoplot.json', jsonBlob());
      setMsg('已存入資料夾「' + dirHandle.name + '」：' + name + '.png' + (jsonChk.checked ? '、' + name + '.geoplot.json' : '') + (!embedChk.checked && !jsonChk.checked ? '（注意：沒有內嵌資料也沒有 .json，之後無法回讀）' : ''));
    }
    async function openFromFolder() {
      if (!window.showOpenFilePicker) { fileInput.click(); return; }
      const opt = { types: [{ description: 'GeoPlotter 專案或 PNG', accept: { 'image/png': ['.png'], 'application/json': ['.json'] } }] };
      if (dirHandle) opt.startIn = dirHandle;
      const [fh] = await window.showOpenFilePicker(opt);
      await importFile(await fh.getFile());
    }
    if (!fsOk) { $('[data-a=pickdir]').disabled = true; $('[data-a=pickdir]').title = '需要 Chrome／Edge 電腦版'; folderLbl.textContent = '（此瀏覽器不支援直接寫入資料夾）'; }
    else idb(st => st.get('dir')).then(h => { if (h && h.kind === 'directory') { setFolder(h); folderLbl.textContent += '（儲存時可能需再次授權）'; } }).catch(() => {});
    fileInput.onchange = () => { const f = fileInput.files[0]; fileInput.value = ''; if (f) run(importFile(f)); };
    root.addEventListener('dragover', e => { e.preventDefault(); });
    root.addEventListener('drop', e => { e.preventDefault(); const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) run(importFile(f)); });

    const history = []; let hIdx = 0;
    const go = () => {
      let v = input.value; if (!v.trim()) return;
      history.push(v); hIdx = history.length;
      if (/[\\$]/.test(v)) { try { v = fromLatex(v); } catch (e) { setMsg('⚠ ' + e.message, true); return; } }   // 貼上 LaTeX 也能畫
      if (active.execute(v)) input.value = '';
    };
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') go();
      else if (e.key === 'ArrowUp' && history.length) { hIdx = Math.max(0, hIdx - 1); input.value = history[hIdx]; e.preventDefault(); }
      else if (e.key === 'ArrowDown' && history.length) { hIdx = Math.min(history.length, hIdx + 1); input.value = history[hIdx] || ''; e.preventDefault(); }
    });
    root.addEventListener('click', e => {
      const fold = e.target.dataset && e.target.dataset.fold;
      if (fold) { // 收攏／展開 設定區、檔案區
        const row = root.querySelector('[data-sec=' + fold + ']'), hide = row.style.display !== 'none';
        row.style.display = hide ? 'none' : ''; e.target.textContent = (hide ? '▸ ' : '▾ ') + (fold === 'set' ? '設定區' : '檔案區'); return;
      }
      const a = e.target.dataset && e.target.dataset.a; if (!a) return;
      if (a === 'go') go();
      else if (a === 'undo') undo();
      else if (a === 'redo') redo();
      else if (a === 'reset') { targets().forEach(s => s.resetView()); commit(); }
      else if (a === 'clear') active.clear();
      else if (a === 'add') addSystem();
      else if (a === 'syncall') { const on = !systems.every(s => s.sync); systems.forEach(s => s.setSync(on)); }
      else if (a === 'png') run(exportPNG());
      else if (a === 'expjson') download(jsonBlob(), baseName() + '.geoplot.json');
      else if (a === 'import') fileInput.click();
      else if (a === 'pickdir') run(pickDir());
      else if (a === 'save') run(saveToFolder());
      else if (a === 'openf') run(openFromFolder());
    });
    sel.onchange = () => { if (sel.value) { input.value = sel.value; input.focus(); sel.value = ''; } };

    addSystem();
    (opts.initial || []).forEach(c => active.execute(c));
    cur = snap(); updHist(); // 歷史從此刻開始

    return {
      execute: c => active.execute(c),
      executeLatex: src => { try { return active.execute(fromLatex(src)); } catch (e) { setMsg('⚠ ' + e.message, true); return false; } },
      latex: () => active.latexAll(),
      clear: () => active.clear(),
      remove: n => active.remove(n),
      resetView: () => active.resetView(),
      objects: () => active.objects(),
      addSystem, setActive: i => { if (systems[i]) setActive(systems[i]); },
      systemCount: () => systems.length,
      setCfg: part => targets().forEach(s => s.setCfg(part)),
      serialize, load: pj => loadProject(typeof pj === 'string' ? JSON.parse(pj) : pj),
      exportPNG: all => renderPNG(all === false ? [active] : systems, +scaleSel.value, embedChk.checked),
      importFile, saveToFolder,
      undo, redo,
      destroy() { document.removeEventListener('keydown', onKey); root.innerHTML = ''; root.classList.remove('gp-root'); }
    };
  }

  /* ================= LaTeX → 輸入列寫法（與網站的 LaTeX 工具箱相容） =================
     把 \frac{a}{b}、x^{2}、\sqrt[n]{x}、\left(…\right)、\sin x、\cdot 等轉成輸入列看得懂的寫法；
     遇到不支援的指令（例如 \sum、\int、下標）會丟出「不支援」的錯誤，而不是畫出錯的圖。 */
  const FL_FN = /^(sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|ln|log|exp|arcsin|arccos|arctan)$/;
  const FL_GR = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'theta', 'lambda', 'mu', 'rho', 'sigma', 'phi', 'omega'];
  function fromLatex(src) {
    const pre = String(src).replace(/\$/g, ' ').replace(/\\(?:left|right|displaystyle|quad|qquad)(?![A-Za-z])/g, ' ')
      .replace(/\\[,;:! ]/g, ' ').replace(/\\[lr][Vv]ert/g, '|').trim();
    function braces(t, i) {                         // t[i] === '{'
      let d = 0;
      for (let j = i; j < t.length; j++) { if (t[j] === '{') d++; else if (t[j] === '}' && --d === 0) return [t.slice(i + 1, j), j]; }
      throw new Error('LaTeX 的大括號不成對');
    }
    function arg(t, i) {                            // 讀一個參數：{…} 或單一字元
      while (t[i] === ' ') i++;
      if (t[i] === '{') { const [c, j] = braces(t, i); return [conv(c), j + 1]; }
      return [t[i] || '', i + 1];
    }
    function conv(t) {
      let out = '', i = 0, absOpen = false;
      while (i < t.length) {
        const c = t[i];
        if (c === '\\') {
          const m = /^\\([A-Za-z]+)/.exec(t.slice(i));
          if (!m) { i += 2; continue; }
          const name = m[1]; i += m[0].length;
          if (name === 'frac' || name === 'dfrac' || name === 'tfrac') { let a, b; [a, i] = arg(t, i); [b, i] = arg(t, i); out += '((' + a + ')/(' + b + '))'; }
          else if (name === 'sqrt') {
            let n = null; while (t[i] === ' ') i++;
            if (t[i] === '[') { const j = t.indexOf(']', i); if (j < 0) throw new Error('\\sqrt[ ] 缺少 ]'); n = conv(t.slice(i + 1, j)); i = j + 1; }
            let a; [a, i] = arg(t, i);
            out += n ? '((' + a + ')^(1/(' + n + ')))' : 'sqrt(' + a + ')';
          }
          else if (name === 'cdot' || name === 'times') out += '*';
          else if (name === 'div') out += '/';
          else if (name === 'pi') out += 'pi';
          else if (name === 'operatorname' || name === 'mathrm' || name === 'text') { let a; [a, i] = arg(t, i); out += a; }
          else if (FL_FN.test(name)) {                // \sin x → sin(x)
            const fn = { arcsin: 'asin', arccos: 'acos', arctan: 'atan' }[name] || name;
            while (t[i] === ' ') i++;
            if (t[i] === '(') out += fn;
            else if (t[i] === '{') { let a; [a, i] = arg(t, i); out += fn + '(' + a + ')'; }
            else { const mm = /^-?[A-Za-z0-9.]+/.exec(t.slice(i)); if (!mm) throw new Error('\\' + name + ' 後面缺少引數'); out += fn + '(' + mm[0] + ')'; i += mm[0].length; }
          }
          else if (FL_GR.includes(name)) out += name;
          else throw new Error('不支援的 LaTeX 指令：\\' + name);
        }
        else if (c === '{') { const [c2, j] = braces(t, i); out += '(' + conv(c2) + ')'; i = j + 1; }
        else if (c === '_') throw new Error('不支援下標（_）');
        else if (c === '|') { out += absOpen ? ')' : 'abs('; absOpen = !absOpen; i++; }
        else if (c === '&') i++;
        else { out += c; i++; }
      }
      if (absOpen) throw new Error('絕對值符號 | 不成對');
      return out;
    }
    return conv(pre).replace(/\s*([+\-*/^=(),<>])\s*/g, '$1').trim();      // 清掉轉換留下的多餘空白
  }

  global.GeoPlotter = { mount, version: '3.3.0', fromLatex, _compile: compile, _png: { add: pngAddText, read: pngReadText } };
})(typeof window !== 'undefined' ? window : this);
