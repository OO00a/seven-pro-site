/* 訂便當（由「訂便當.py」移植）。資料與規則都在伺服器端（Supabase 函式），這裡只負責畫面。
   介面：Apps.lunch.mount(container, api, opts) / unmount()；api 由 index.html 提供（sb、fail、esc、dl）。
   角色：負責人 = 可操作；管理員 = 只能看（按鈕反白）＋更換負責人；名單內使用者 = 訂自己的。 */
window.Apps = window.Apps || {};
(function () {
  let api, root, S, scene, tab, sel, VR, timer, srv, reloading, fromLink;
  const E = s => api.esc(s);
  const ROSTER = /^U107(0[1-9]|[12][0-9]|3[0-4])$/;
  const sc = c => ROSTER.test(c) ? c.slice(-2) : (c || '');                 // U10711 → 11
  const lastCh = n => { const a = Array.from(n || ''); return a.length ? a[a.length - 1] : ''; };   // 暱稱只留最後一字
  const vk = k => S.vendors.find(v => v.key === k);
  const counts = () => { const c = {}; S.vendors.forEach(v => c[v.key] = 0); S.roster.forEach(r => { if (r.order in c) c[r.order]++; }); return c; };
  const total = c => S.vendors.reduce((a, v) => a + c[v.key] * v.price, 0);
  const tmStr = iso => iso ? new Date(iso).toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Taipei' }) : '--';
  const pad = n => String(n).padStart(2, '0');
  const nowSecs = () => srv.secs + (Date.now() - srv.at) / 1000;
  const dlSecs = () => { const m = /^(\d+):(\d+)$/.exec(S.deadline); return m ? +m[1] * 3600 + +m[2] * 60 : null; };
  const isToday = () => S.day === S.today;

  function statusText() {
    if (S.locked) return isToday() ? `今日已結算（${tmStr(S.settled_at)}），不可改單` : `${S.day} 的訂單已結算（${tmStr(S.settled_at)}），尚未開新的一天`;
    const d = dlSecs(); if (d == null) return `結算時間 ${S.deadline}`;
    const left = Math.max(0, Math.floor(d - nowSecs()));
    return `結算時間 ${S.deadline}　剩餘 ${pad(Math.floor(left / 3600))}:${pad(Math.floor(left % 3600 / 60))}:${pad(left % 60)}`;
  }
  function tick() {
    if (!root || !S) return;
    root.querySelectorAll('.l-stat').forEach(e => { e.textContent = statusText(); e.style.color = S.locked ? '#d32f2f' : ''; });
    if (S.deputy_until && Date.now() >= Date.parse(S.deputy_until) && !reloading) { reloading = true; reload().then(() => { reloading = false; }); return; }
    const d = dlSecs();
    if (!S.locked && d != null && d - nowSecs() <= 0 && !reloading) { reloading = true; reload().then(() => { reloading = false; }); }
  }
  async function call(name, args) {
    const { error } = await api.sb.rpc(name, args || {});
    if (error) { api.fail(error); return false; }
    return true;
  }
  async function reload() {
    const { data, error } = await api.sb.rpc('lunch_state');
    if (!root) return false;
    if (error) { root.innerHTML = `<div class="mut">${E(error.message)}</div>`; return false; }
    S = data; const p = S.now.split(':').map(Number); srv = { secs: p[0] * 3600 + p[1] * 60 + p[2], at: Date.now() };
    if (!VR) VR = S.vendors.map(v => ({ ...v }));
    render(); return true;
  }
  async function act(name, args, then) { if (await call(name, args)) { if (then) then(); await reload(); } }

  // ---------- 畫面 ----------
  const CSS = '<style>.l-wrap button:disabled,.l-wrap input:disabled,.l-wrap textarea:disabled{opacity:.45;cursor:not-allowed}</style>';
  const menuBox = () => `<pre style="white-space:pre-wrap;word-break:break-word;margin:6px 0;padding:10px;border:1px solid var(--line);border-radius:8px;max-height:320px;overflow:auto;font:inherit">${E(S.menu) || '今日尚未上傳菜單'}</pre>`;
  const head = () => `<div class="mut">${S.day}　${E(sc(S.me))}${S.is_deputy ? '（代理人）' : S.manage ? '（負責人）' : S.admin ? '（管理員：僅供檢視）' : ''}　負責人：${E(sc(S.owner))}${S.deputy ? `　代理人：${E(sc(S.deputy))}（至 ${tmStr(S.deputy_until)}）` : ''}</div>
    ${S.is_deputy ? '<div style="margin:0 0 10px;padding:8px;border:1px solid var(--line);border-radius:8px">你目前是代理人，權限與負責人相同，到 ' + tmStr(S.deputy_until) + ' 為止。</div>' : ''}
    <div class="l-stat" style="font-weight:700;margin:4px 0 10px"></div>
    ${isToday() ? '' : `<div style="margin:0 0 10px;color:#d32f2f">目前顯示的是 ${S.day} 的訂單，負責人尚未開新的一天。</div>`}`;
  const vbtn = (label, on, onclick, dis) => `<button class="${on ? 'p' : 's'}" style="display:block;width:100%;margin:6px 0;padding:12px;text-align:left" ${dis ? 'disabled' : ''} onclick="${onclick}">${label}</button>`;

  function userView() {
    const me = S.roster.find(r => r.code === S.me), cur = me && me.order, v = vk(cur), off = S.locked || !me;
    return `${head()}<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px">
      <div><b>今日菜單</b>${menuBox()}</div>
      <div><b>各家便當單價　請選擇要訂購的廠商</b>
        ${S.vendors.map(x => vbtn(`${E(x.id)}　${E(x.name)}　$${x.price}${cur === x.key ? '　【已訂購】' : ''}`, cur === x.key, `LUNCH.order('${x.key}')`, off)).join('')}
        ${vbtn('不訂購' + (cur === 'none' ? '　【目前選擇】' : ''), cur === 'none', "LUNCH.order('none')", off)}
        <p>目前訂購：${v ? `${E(v.id)} ${E(v.name)}　$${v.price}（1個）` : cur === 'none' ? '不訂' : '尚未選擇'}</p>
        ${me ? '' : '<p class="mut">你不在訂購名單內，只能查看。</p>'}
        ${S.locked ? '<p class="mut">如需修改請洽負責人</p><button class="s" onclick="LUNCH.report()">查看訂購單</button>' : ''}
      </div></div>`;
  }
  function summary() {
    const c = counts(), n = Object.values(c).reduce((a, b) => a + b, 0), skip = S.roster.filter(r => r.order === 'none').length, ro = !S.manage;
    return `<div style="border:1px solid var(--line);border-radius:8px;padding:12px">
      <b>各家下單數量合計</b>
      ${S.vendors.map(v => `<div style="display:flex;justify-content:space-between"><span>${E(v.id)} ${E(v.name)}　$${v.price}</span><b>${c[v.key]} 個</b></div>`).join('')}
      <hr style="border:0;border-top:1px solid var(--line)">
      <div>已訂購 ${n} 人　不訂 ${skip} 人</div><div class="mut">尚未選擇 ${S.roster.length - n - skip} 人</div>
      <div style="color:#c0392b;font-weight:700;margin:8px 0">應付總金額：$${total(c)}</div>
      ${S.locked ? '<button class="s" style="width:100%" onclick="LUNCH.report()">查看訂購單</button>'
        : `<button class="p" style="width:100%;margin:0;background:#c0392b" ${ro ? 'disabled' : ''} onclick="LUNCH.settle()">立即結算並輸出訂購單</button>`}</div>`;
  }
  function tabStatus() {
    const ro = !S.manage;
    const cell = r => {
      const v = vk(r.order), skip = r.order === 'none';
      const bg = v ? 'rgba(46,160,90,.25)' : skip ? 'rgba(60,120,220,.2)' : 'rgba(128,128,128,.15)';
      const bd = sel === r.code ? '2px solid #2878dc' : r.edited ? '2px solid #e68c1e' : '1px solid var(--line)';
      return `<button type="button" style="background:${bg};border:${bd};border-radius:8px;padding:6px;color:var(--ink);font:inherit;font-size:.9rem;cursor:pointer" onclick="LUNCH.pick('${r.code}')">${sc(r.code)} ${r.exists ? E(lastCh(r.nick)) : '（未開通）'}<br>${v ? E(v.id + ' ' + v.name) : skip ? '不訂' : '尚未選擇'}${r.edited ? ' ＊' : ''}</button>`;
    };
    const s = sel && S.roster.find(r => r.code === sel);
    return `<div style="margin:8px 0">結算時間 <input id="l-dl" value="${E(S.deadline)}" style="width:90px;display:inline-block" ${ro ? 'disabled' : ''}> <button class="s" ${ro ? 'disabled' : ''} onclick="LUNCH.deadline()">套用</button>
      ${S.locked ? `<button class="s" ${ro ? 'disabled' : ''} onclick="LUNCH.reopen()">重新開放訂購</button>` : ''}</div>
      <p class="mut" style="margin:4px 0">點選任一格可查看${ro ? '' : '／修改'}該使用者的訂單${S.locked ? '（今日已結算：修改會標記為負責人修改）' : ''}</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:6px">${S.roster.map(cell).join('')}</div>
      ${s ? `<div style="margin-top:10px"><b>${ro ? '查看' : '修改'} ${sc(s.code)} ${E(lastCh(s.nick))} 的訂單</b><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
        ${S.vendors.map(v => `<button class="${s.order === v.key ? 'p' : 's'}" style="margin:0" ${ro || !s.exists ? 'disabled' : ''} onclick="LUNCH.setOrder('${v.key}')">${E(v.id)} ${E(v.name)}</button>`).join('')}
        <button class="${s.order === 'none' ? 'p' : 's'}" style="margin:0" ${ro || !s.exists ? 'disabled' : ''} onclick="LUNCH.setOrder('none')">不訂</button></div></div>` : ''}
      <p class="mut">＊ = 結算後由負責人修改　綠色 = 已訂購　藍色 = 已按「不訂」　灰色 = 尚未選擇</p>`;
  }
  function tabMenu() {
    const ro = !S.manage;
    return `<b>今日菜單</b>（純文字；可直接貼上，或載入 .txt 檔。隨時可以修改）
      <textarea id="l-menu" rows="7" maxlength="4000" style="margin-top:6px" ${ro ? 'disabled' : ''}>${E(S.menu)}</textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0"><button class="p" style="margin:0" ${ro ? 'disabled' : ''} onclick="LUNCH.saveMenu()">儲存菜單</button>
        <input type="file" accept=".txt,text/plain" style="width:auto" ${ro ? 'disabled' : ''} onchange="LUNCH.loadTxt(this.files[0])"></div>
      <b>廠商設定</b><span class="mut">（編號、名稱、單價皆不可為空，單價須為正整數，最多 6 家）</span>
      ${VR.map((r, i) => `<div style="display:flex;gap:6px;margin:6px 0"><input style="width:80px" placeholder="編號" value="${E(r.id)}" ${ro ? 'disabled' : ''} oninput="LUNCH.vedit(${i},'id',this.value)">
        <input style="flex:1" placeholder="名稱" value="${E(r.name)}" ${ro ? 'disabled' : ''} oninput="LUNCH.vedit(${i},'name',this.value)">
        <input style="width:90px" inputmode="numeric" placeholder="單價" value="${E(r.price)}" ${ro ? 'disabled' : ''} oninput="LUNCH.vedit(${i},'price',this.value.replace(/\\D/g,''))">
        <button class="s" ${ro ? 'disabled' : ''} onclick="LUNCH.vdel(${i})">刪除</button></div>`).join('')}
      <button class="s" onclick="LUNCH.vadd()" ${ro || VR.length >= 6 ? 'disabled' : ''}>＋新增廠商</button>
      <button class="p" style="margin:0 6px" ${ro ? 'disabled' : ''} onclick="LUNCH.vsave()">儲存廠商設定</button><button class="s" ${ro ? 'disabled' : ''} onclick="LUNCH.vreset()">還原</button>`;
  }
  function tabSettings() {
    const ro = !S.manage;
    return `${fromLink && S.manage ? '<div style="border:2px solid #d32f2f;border-radius:8px;padding:10px;margin-bottom:10px">要開始新的一天嗎？按下面的「開新的一天」會清空舊訂單（菜單會保留）。</div>' : ''}
      <button class="${fromLink && S.manage ? 'p' : 's'}" style="${fromLink && S.manage ? 'margin:0;background:#d32f2f' : ''}" ${ro ? 'disabled' : ''} onclick="LUNCH.newDay()">開新的一天（清空舊訂單）</button>
      <div style="margin:12px 0"><b>代理人</b><span class="mut">（只到今天 14:00；代理期間權限與負責人相同。負責人指定代理人後仍保有權限；代理人若再指定他人，等於把權限移交，他自己會立即失去所有權限）</span>
        <div style="margin:6px 0">${S.deputy ? `目前代理人：${E(sc(S.deputy))}${(() => { const r = S.roster.find(x => x.code === S.deputy); return r && r.nick ? ' ' + E(lastCh(r.nick)) : ''; })()}（至 ${tmStr(S.deputy_until)} 止）` : '<span class="mut">目前沒有代理人</span>'}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap"><input id="l-dep" style="width:100px" placeholder="例如 12" ${ro ? 'disabled' : ''}>
          <button class="p" style="margin:0" ${ro ? 'disabled' : ''} onclick="LUNCH.deputy()">指定代理人</button>
          <button class="s" ${ro || !S.deputy ? 'disabled' : ''} onclick="LUNCH.noDeputy()">取消代理</button></div></div>
      ${S.admin ? `<div style="margin:12px 0"><b>負責人</b>（只有管理員可以更改，須為 01～34 號）<div style="display:flex;gap:6px;margin-top:6px">
        <input id="l-owner" value="${E(sc(S.owner))}" style="width:100px" placeholder="例如 11"><button class="p" style="margin:0" onclick="LUNCH.owner()">儲存負責人</button></div></div>` : ''}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px"><b>訂購單文字${S.locked ? '' : '（尚未結算，為目前預覽）'}</b>
        <span><button class="s" onclick="LUNCH.copy()">複製全部文字</button> <button class="s" onclick="LUNCH.download()">下載 TXT</button></span></div>
      <pre style="white-space:pre-wrap;margin:6px 0;padding:10px;border:1px solid var(--line);border-radius:8px;max-height:360px;overflow:auto;font:inherit;font-size:.9rem">${E(reportText().replace(/\t/g, ' | '))}</pre>`;
  }
  function managerView() {
    const tabs = [['status', '訂購狀態與結算'], ['menu', '菜單與廠商'], ['settings', '其他設定']];
    return `${head()}${S.manage ? '' : '<div style="margin:0 0 10px;padding:8px;border:1px solid var(--line);border-radius:8px" class="mut">你是管理員：可以查看所有內容（操作按鈕為反白），只有負責人能操作訂單、菜單與結算；你可以在「其他設定」更換負責人。</div>'}
      <div style="display:flex;gap:6px;flex-wrap:wrap">${tabs.map(([k, n]) => `<button class="${tab === k ? 'p' : 's'}" style="margin:0" onclick="LUNCH.tab('${k}')">${n}</button>`).join('')}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px;margin-top:12px">
        <div style="grid-column:span 2;min-width:0">${{ status: tabStatus, menu: tabMenu, settings: tabSettings }[tab]()}</div>${summary()}</div>`;
  }
  function reportText() {
    const L = ['便當訂購單', `日期：${S.day}　結算時間：${S.settled_at ? tmStr(S.settled_at) : '--'}`, ''];
    for (let r = 0; r < 4; r++) L.push(S.roster.slice(r * 10, r * 10 + 10).map(u => { const v = vk(u.order); return sc(u.code) + (v ? ' ' + v.name : '') + (u.edited ? '*' : ''); }).join(' | '));
    const c = counts(), vs = S.vendors;
    L.push('', '(* 表示結算後由負責人修改)', '', ['項目', ...vs.map(v => `${v.id} ${v.name}`), '總計'].join('\t'),
      ['單價', ...vs.map(v => v.price), ''].join('\t'),
      ['訂購數量', ...vs.map(v => c[v.key]), Object.values(c).reduce((a, b) => a + b, 0)].join('\t'),
      ['小計', ...vs.map(v => c[v.key] * v.price), total(c)].join('\t'), `應付總金額：${total(c)}`);
    return L.join('\n');
  }
  function reportView() {
    const c = counts(), vs = S.vendors;
    const cell = r => { const v = vk(r.order); return `<td style="border:1px solid var(--line);padding:4px;text-align:center;background:${v ? 'rgba(46,160,90,.2)' : 'transparent'}">${sc(r.code)}${r.edited ? '＊' : ''}<br><b>${v ? E(v.name) : ''}</b></td>`; };
    const rows = [0, 1, 2, 3].map(r => `<tr>${S.roster.slice(r * 10, r * 10 + 10).map(cell).join('')}</tr>`).join('');
    return `<button class="s" onclick="LUNCH.back()">返回</button> ${S.locked ? '' : '<span style="color:#c0392b">（尚未結算，以下為目前訂購預覽）</span>'}
      <h3 style="text-align:center;margin:10px 0 2px">便當訂購單</h3><div style="text-align:center" class="mut">日期：${S.day}　結算時間：${S.settled_at ? tmStr(S.settled_at) : '--'}</div>
      <div style="overflow-x:auto"><table style="margin-top:8px;font-size:.8rem;min-width:620px">${rows}</table>
      <div class="mut">＊ 表示結算後由負責人修改</div>
      <table style="margin-top:10px"><tr><th>項目</th>${vs.map(v => `<th>${E(v.id)} ${E(v.name)}</th>`).join('')}<th>總計</th></tr>
        <tr><td>單價</td>${vs.map(v => `<td>$${v.price}</td>`).join('')}<td></td></tr>
        <tr><td>訂購數量</td>${vs.map(v => `<td>${c[v.key]}</td>`).join('')}<td>${Object.values(c).reduce((a, b) => a + b, 0)}</td></tr>
        <tr><td>小計</td>${vs.map(v => `<td>$${c[v.key] * v.price}</td>`).join('')}<td><b>$${total(c)}</b></td></tr></table></div>
      <p style="text-align:right;color:#c0392b;font-weight:700">應付總金額：$${total(c)}</p>
      <button class="s" onclick="LUNCH.copy()">複製全部文字</button> <button class="s" onclick="LUNCH.download()">下載 TXT</button>`;
  }
  function render() {
    root.innerHTML = CSS + '<div class="l-wrap">' + (scene === 'report' ? reportView() : (S.manage || S.admin) ? managerView() : userView()) + '</div>';
    tick();
  }

  // ---------- 操作 ----------
  const L = {
    order: k => act('lunch_order', { p_vendor: k }),
    pick: code => { sel = code; render(); },
    setOrder: k => act('lunch_owner_set_order', { p_code: sel, p_vendor: k }),
    tab: k => { tab = k; render(); },
    deadline: () => {
      const m = /^\s*(\d{1,2}):(\d{1,2})\s*$/.exec(document.getElementById('l-dl').value);
      if (!m || +m[1] > 23 || +m[2] > 59) return api.fail('時間格式錯誤，請輸入 HH:MM，例如 09:05');
      act('lunch_set_deadline', { p_hhmm: pad(+m[1]) + ':' + pad(+m[2]) });
    },
    settle: () => { if (confirm('確定立即結算？結算後一般使用者不能再改單。')) act('lunch_settle'); },
    reopen: () => act('lunch_reopen'),
    newDay: () => { if (confirm('開新的一天會清空舊訂單（菜單會保留），確定嗎？')) act('lunch_new_day', {}, () => { fromLink = false; scene = 'main'; }); },
    saveMenu: () => act('lunch_set_menu', { p_text: document.getElementById('l-menu').value }),
    loadTxt: async f => {
      if (!f) return; const buf = await f.arrayBuffer(); let t;
      try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('big5').decode(buf); }
      document.getElementById('l-menu').value = t.replace(/^\uFEFF/, '');
    },
    vedit: (i, f, v) => { VR[i][f] = v; },
    vadd: () => { VR.push({ key: null, id: '', name: '', price: '70' }); render(); },
    vdel: i => { VR.splice(i, 1); render(); },
    vreset: () => { VR = S.vendors.map(v => ({ ...v })); render(); },
    vsave: () => act('lunch_save_vendors', { p_vendors: VR.map(r => ({ key: r.key, id: r.id, name: r.name, price: String(r.price) })) }, () => { VR = null; }),
    owner: () => {
      let v = document.getElementById('l-owner').value.trim().toUpperCase();
      if (/^\d{2}$/.test(v)) v = 'U107' + v;
      act('lunch_set_owner', { p_code: v });
    },
    deputy: () => {
      let v = document.getElementById('l-dep').value.trim().toUpperCase();
      if (/^\d{2}$/.test(v)) v = 'U107' + v;
      if (!/^U107(0[1-9]|[12][0-9]|3[0-4])$/.test(v)) return api.fail('請輸入 01～34 的兩碼編號，例如 12');
      const msg = S.is_deputy ? `你將把代理權移交給 ${sc(v)}，你自己會立即失去所有權限，確定嗎？`
        : S.deputy && S.deputy !== v ? `將以 ${sc(v)} 取代目前的代理人 ${sc(S.deputy)}（只到今天 14:00），確定嗎？`
        : `指定 ${sc(v)} 為代理人（只到今天 14:00，期間權限與你相同），確定嗎？`;
      if (confirm(msg)) act('lunch_set_deputy', { p_code: v });
    },
    noDeputy: () => { if (confirm(S.is_deputy ? '結束代理後你將失去所有權限，確定嗎？' : '確定取消代理人嗎？')) act('lunch_set_deputy', { p_code: '' }); },
    report: () => { scene = 'report'; render(); },
    back: () => { scene = 'main'; render(); },
    copy: async () => { try { await navigator.clipboard.writeText(reportText()); alert('已複製到剪貼簿'); } catch (e) { api.fail('複製失敗，請改用「下載 TXT」'); } },
    download: () => api.dl(`訂購單_${S.day}.txt`, '\uFEFF' + reportText().replace(/\n/g, '\r\n'), 'text/plain;charset=utf-8')
  };

  function mount(el, a, opts) {
    api = a; root = el; S = null; VR = null; scene = 'main'; sel = null; reloading = false;
    fromLink = !!(opts && opts.tab === 'settings'); tab = fromLink ? 'settings' : 'status';
    window.LUNCH = L; root.innerHTML = '<div class="mut">載入中…</div>'; reload(); timer = setInterval(tick, 1000);
  }
  function unmount() { clearInterval(timer); root = null; window.LUNCH = null; }
  Apps.lunch = { name: '訂便當', icon: '🍱', mount, unmount };
})();
