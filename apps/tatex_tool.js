/* LaTeX 工具箱（快捷鍵仿 Equation Editor 3.0）。由 index.html 抽出，行為不變。
   使用方式：index.html 在主程式之前載入本檔；發文／回覆／私訊／公告的編輯框用 ${lxBox('文字框id')} 放出「🧰 LaTeX 工具箱」按鈕與面板。
   依賴（由 index.html 提供）：$（document.querySelector 的簡寫）、KOPT（KaTeX 設定）；以及 CDN 載入的 katex。
   相容模式：lxBox(目標框id, { apply, label }) 會把「插入 $…$」按鈕換成「套用」按鈕，交給 window[apply](latex) 處理（數學繪圖使用）。
   注意：本檔的函式維持全域名稱（lxToggle、lxKey…），因為工具箱的 HTML 用 onclick / onkeydown 直接呼叫它們。 */
// ===== LaTeX 工具箱（快捷鍵仿 Equation Editor 3.0；▢ 是待填空格，Tab 跳下一格）=====
const GN = 'alpha beta chi delta epsilon phi gamma eta iota varphi kappa lambda mu nu omicron pi theta rho sigma tau upsilon varpi omega xi psi zeta'.split(' ');
const ABC = 'abcdefghijklmnopqrstuvwxyz';
const UPL = { alpha: 'A', beta: 'B', chi: 'X', epsilon: 'E', eta: 'H', iota: 'I', kappa: 'K', mu: 'M', nu: 'N', omicron: 'O', rho: 'P', tau: 'T', zeta: 'Z' };
const greek = (i, up) => { const n = GN[i]; if (!up) return n === 'omicron' ? 'o' : '\\' + n + ' '; const b = n.replace('var', ''); return UPL[b] || '\\' + b[0].toUpperCase() + b.slice(1) + ' '; };
const SYM = { ' ': '\\; ', i: '\\infty ', d: '^\\circ ', a: '\\forall ', e: '\\exists ', t: '\\therefore ', n: '\\nabla ', s: '\\in ', x: '\\times ', m: '\\pm ', l: '\\le ', g: '\\ge ', q: '\\ne ', p: '\\propto ', o: '\\emptyset ', r: '\\partial ', u: '\\cup ', c: '\\cap ', b: '\\subset ', v: '\\vee ', w: '\\wedge ', z: '\\cdot ', f: '\\approx ', y: '\\to ', '=': '\\equiv ' };
const FEN = { p: '\\left(▢\\right)', b: '\\left[▢\\right]', B: '\\left\\{▢\\right\\}', v: '\\left|▢\\right|', V: '\\left\\|▢\\right\\|', a: '\\left\\langle ▢\\right\\rangle', f: '\\left\\lfloor ▢\\right\\rfloor', C: '\\left\\lceil ▢\\right\\rceil' };
const DEC = { o: '\\overline{▢}', u: '\\underline{▢}', t: '\\widetilde{▢}', a: '\\widehat{▢}', d: '\\dot{▢}', D: '\\ddot{▢}', v: '\\vec{▢}', l: '\\overleftarrow{▢}', b: '\\overleftrightarrow{▢}', h: '\\overset{\\rightharpoonup}{▢}', g: '\\overset{\\leftharpoonup}{▢}', j: '\\overset{\\rightharpoondown}{▢}', k: '\\overset{\\leftharpoondown}{▢}', m: '\\lim_{▢}' };
const ENV = { p: 'pmatrix', b: 'bmatrix', B: 'Bmatrix', v: 'vmatrix', V: 'Vmatrix', n: 'matrix', c: 'cases' };
const mx = (k, R, C) => `\\begin{${ENV[k]}}` + Array.from({ length: R }, () => Array(C).fill('▢').join(' & ')).join(' \\\\ ') + `\\end{${ENV[k]}}`;
const HELP = ['【樣板】Ctrl+F 分數  Ctrl+/ 斜線分數  Ctrl+R 根號  Ctrl+T,N n次根',
  'Ctrl+H 上標  Ctrl+L 下標  Ctrl+J 上下標  Ctrl+9 ( )  Ctrl+[ [ ]  Ctrl+Shift+[ { }  Ctrl+\\ | |  Ctrl+Shift+\\ ‖ ‖  Ctrl+, ⟨ ⟩',
  'Ctrl+M 矩陣（輸入 3x3p；p ( ) b [ ] B { } v | | V ‖ ‖ n 無 c cases）  Ctrl+I ∫  Ctrl+Shift+I 含上下限  Ctrl+S ∑  Ctrl+P ∏  Ctrl+Shift+O ∮  Ctrl+Space 細空白',
  '【裝飾】Ctrl+E 後按：o 上橫線 u 下橫線 t ~ a ^ d 點 Shift+D 雙點 v → l ← b ↔ h g j k 半箭頭 m lim',
  '【希臘】Ctrl+G 後按字母（Shift 為大寫）　【符號】Ctrl+K 後按字母（i∞ d° a∀ e∃ t∴ n∇ s∈ x× m± l≤ g≥ q≠ p∝ o∅ r∂ u∪ c∩ b⊂ v∨ w∧ z· f≈ y→ =≡）',
  'Tab / Shift+Tab 跳到下一個／上一個 ▢；先選取文字再按樣板，會把選取內容放進第一格。',
  '瀏覽器自己保留的組合（例如 Ctrl+T、Ctrl+N）無法使用，請改點上方按鈕。Mac 用 Cmd 代替 Ctrl。'].join('\n');
const LXC = [
  ['符號', Object.entries(SYM).map(([k, v]) => [v, 'Ctrl+K, ' + (k === ' ' ? '空白鍵' : k)])],
  ['括號', Object.entries(FEN).map(([k, v]) => [v, ({ p: 'Ctrl+9', b: 'Ctrl+[', B: 'Ctrl+Shift+[', v: 'Ctrl+\\', V: 'Ctrl+Shift+\\', a: 'Ctrl+,' })[k] || '僅點選'])],
  ['分數根號', [['\\frac{▢}{▢}', 'Ctrl+F'], ['{▢}/{▢}', 'Ctrl+/'], ['\\sqrt{▢}', 'Ctrl+R'], ['\\sqrt[▢]{▢}', 'Ctrl+T, N']]],
  ['上下標', [['^{▢}', 'Ctrl+H', 'x^{▢}'], ['_{▢}', 'Ctrl+L', 'x_{▢}'], ['_{▢}^{▢}', 'Ctrl+J', 'x_{▢}^{▢}']]],
  ['運算子', [['\\int ', 'Ctrl+I'], ['\\int_{▢}^{▢}', 'Ctrl+Shift+I'], ['\\sum_{▢}^{▢}', 'Ctrl+S'], ['\\prod_{▢}^{▢}', 'Ctrl+P'], ['\\oint_{▢}^{▢}', 'Ctrl+Shift+O'], ['\\lim_{▢}', 'Ctrl+E, M']]],
  ['裝飾', Object.entries(DEC).filter(([k]) => k !== 'm').map(([k, v]) => [v, 'Ctrl+E, ' + (k === 'D' ? 'Shift+D' : k), v.replace('▢', 'x')])],
  ['矩陣', [['', 'Ctrl+M 自訂大小'], ...[['p', 2, 2], ['p', 3, 3], ['b', 2, 2], ['b', 3, 3], ['v', 2, 2], ['c', 2, 2]].map(a => [mx(...a), a[0] + ' ' + a[1] + '×' + a[2]])]],
  ['希臘小寫', [...ABC].map((c, i) => [greek(i, 0), 'Ctrl+G, ' + c])],
  ['希臘大寫', [...ABC].map((c, i) => [greek(i, 1), 'Ctrl+Shift+G, ' + c])],
  ['說明', null]];
let lxPre = null, lxUp = false;
const lxBox = (ta, o) => `<div style="margin-top:10px"><button class="s" type="button" onclick="lxToggle()">🧰 LaTeX 工具箱</button></div>
  <div id="lxbox" data-ta="${ta}" style="display:none;margin-top:10px;border:1px solid var(--line);border-radius:8px;padding:10px">
    <div id="lxtabs" style="display:flex;flex-wrap:wrap;gap:4px"></div>
    <div id="lxpanel" style="display:flex;flex-wrap:wrap;gap:4px;margin:8px 0;max-height:160px;overflow:auto"></div>
    <textarea id="lx" rows="3" onkeydown="lxKey(event)" oninput="lxPrev()" placeholder="在此輸入 LaTeX。Ctrl+F 分數、Ctrl+R 根號⋯（完整快捷鍵見「說明」分頁）"></textarea>
    <div id="lxs" class="mut"></div><div id="lxprev" style="min-height:48px;padding:6px;overflow-x:auto"></div>
    ${o && o.apply
      ? `<button class="p" type="button" onclick="lxApply('${o.apply}')">${o.label || '▶ 套用'}</button>`
      : `<button class="p" type="button" onclick="lxOut('$')">插入行內 $…$</button> <button class="s" type="button" onclick="lxOut('$$')">插入區塊 $$…$$</button>`}</div>`;
function lxToggle() {
  const b = $('#lxbox'); b.style.display = b.style.display === 'none' ? '' : 'none';
  if (!$('#lxtabs').children.length) {
    LXC.forEach((c, i) => { const t = document.createElement('button'); t.type = 'button'; t.className = 's'; t.textContent = c[0]; t.onclick = () => lxTab(i); $('#lxtabs').append(t); });
    lxTab(0); lxPrev();
  }
  $('#lx').focus();
}
function lxTab(i) {
  const box = $('#lxpanel'), items = LXC[i][1]; box.innerHTML = '';
  if (!items) { box.style.display = 'block'; box.style.whiteSpace = 'pre-wrap'; box.className = 'mut'; box.textContent = HELP; return; }
  box.style.display = 'flex'; box.style.whiteSpace = ''; box.className = '';
  items.forEach(it => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 's'; b.title = it[1]; b.style.cssText = 'min-width:44px;padding:4px 8px';
    b.innerHTML = katex.renderToString((it[2] || it[0] || 'n\\times m').replace(/▢/g, '\\square'), KOPT);
    b.onclick = () => it[0] ? lxIns(it[0]) : lxMat(); box.append(b);
  });
}
function lxIns(t) {
  const a = $('#lx'), s = a.selectionStart, e = a.selectionEnd, sel = a.value.slice(s, e);
  if (sel && t.includes('▢')) t = t.replace('▢', sel);
  a.setRangeText(t, s, e, 'end');
  const i = t.indexOf('▢'); if (i >= 0) a.setSelectionRange(s + i, s + i + 1);
  lxPrev(); a.focus();
}
function lxMat() {
  const g = (prompt('矩陣大小與括號，例如 3x3p（p ( ) b [ ] B { } v | | V ‖ ‖ n 無 c cases）', '3x3p') || '').match(/(\d+)\s*[x*,]\s*(\d+)\s*([pbBvVnc]?)/);
  if (g) lxIns(mx(g[3] || 'p', Math.min(8, +g[1]), Math.min(8, +g[2])));
}
const lxSt = m => { $('#lxs').textContent = m; };
function lxKey(e) {
  const a = e.target, k = e.key;
  if (['Shift', 'Control', 'Alt', 'Meta'].includes(k)) return;
  if (k === 'Tab' && a.value.includes('▢')) {
    e.preventDefault();
    const i = e.shiftKey ? a.value.lastIndexOf('▢', a.selectionStart - 1) : a.value.indexOf('▢', a.selectionEnd);
    if (i >= 0) a.setSelectionRange(i, i + 1); return;
  }
  if (lxPre) {
    const m = lxPre; lxPre = null; let t = null;
    if (m === 'g') { const i = ABC.indexOf(k.toLowerCase()); if (k.length === 1 && i >= 0) t = greek(i, lxUp || e.shiftKey); }
    else if (m === 'k') t = SYM[k];
    else if (m === 't') t = k.toLowerCase() === 'n' ? '\\sqrt[▢]{▢}' : null;
    else if (m === 'e') t = DEC[k] || DEC[k.toLowerCase()];
    e.preventDefault(); lxSt(t ? '' : '無此組合'); if (t) lxIns(t); return;
  }
  if (!(e.ctrlKey || e.metaKey)) return;
  const L = k.toLowerCase(), S = e.shiftKey; let t = null;
  if (['g', 'k', 't', 'e'].includes(L)) {
    lxPre = L; lxUp = S; e.preventDefault();
    lxSt({ g: '希臘字母：請按字母', k: '符號：請按字母', t: '根號：請按 N', e: '裝飾：o u t a d(Shift+D) v l b h g j k m' }[L]); return;
  }
  if (L === 'f') t = '\\frac{▢}{▢}'; else if (L === '/') t = '{▢}/{▢}'; else if (L === 'r') t = '\\sqrt{▢}';
  else if (L === 'h') t = '^{▢}'; else if (L === 'l') t = '_{▢}'; else if (L === 'j') t = '_{▢}^{▢}';
  else if ('90()'.includes(k) && k.length === 1) t = FEN.p;
  else if (k === '[') t = FEN.b; else if (k === '{') t = FEN.B; else if (k === '\\') t = FEN.v; else if (k === '|') t = FEN.V;
  else if (k === ',' || k === '<') t = FEN.a;
  else if (L === 'i') t = S ? '\\int_{▢}^{▢}' : '\\int ';
  else if (L === 's') t = '\\sum_{▢}^{▢}'; else if (L === 'p') t = '\\prod_{▢}^{▢}'; else if (L === 'o' && S) t = '\\oint_{▢}^{▢}';
  else if (k === ' ') t = '\\, ';
  else if (L === 'm') { e.preventDefault(); return lxMat(); }
  if (t) { e.preventDefault(); lxIns(t); }
}
function lxPrev() {
  const v = $('#lx').value.replace(/▢/g, '{\\color{#999}\\square}'), p = $('#lxprev'); p.textContent = '';
  if (!v.trim()) { p.innerHTML = '<span class="mut">（即時預覽）</span>'; return; }
  try { katex.render(v, p, { ...KOPT, displayMode: true }); } catch (e) { p.textContent = v; }
}
function lxOut(d) {
  const src = $('#lx').value.replace(/▢/g, '').trim(); if (!src) return;
  const t = $('#' + $('#lxbox').dataset.ta), s = t.selectionStart;
  t.setRangeText(d === '$$' ? '\n$$\n' + src + '\n$$\n' : '$' + src + '$', s, t.selectionEnd, 'end'); t.focus();
}
// 「套用」模式（相容模式）：把工具箱裡的 LaTeX 交給指定的全域函式處理，例如數學繪圖把它轉成函數並畫出來。
// 用法：lxBox('', { apply: 'gpApplyLatex', label: '▶ 繪製到激活的坐標系' })；window.gpApplyLatex = src => …
function lxApply(fn) {
  const src = $('#lx').value.replace(/▢/g, '').trim(); if (!src) return;
  const f = window[fn]; if (typeof f === 'function') f(src);
}
