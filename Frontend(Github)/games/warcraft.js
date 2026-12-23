/* Warcraft 夜戰（多人連線）— 網站遊戲室用的前端。由你的 test_craft.html 整合而來：
   畫面、地圖、音效、操作都沿用原版；登入改用網站帳號，進入要投 1 枚代幣，開打前可以退幣。
   需要另外架設 warcraft-server（見該資料夾的 README），並在 index.html 設定 WC_SERVER。
   介面：Games.warcraft.mount(container, api) / unmount()。 */
window.Games = window.Games || {};
(function () {

  const WD=2560;
  let api, root, wrap, cv, cx, mmc, mx, hud, sbEl, bx, topLv, ws, authed=false, alive=false, raf=0, tmr=0, ro=null, lobbyErr='', lobbyShown=false, stats=null;
  let me={}, st={}, mapC, objs=new Map(), fx=[], inG=0, cam={x:1280,y:1280}, K={}, last='', ac, OX=0, OY=0, showP=0, msg='', msgT=0;
  const $=id=>({mm:mmc,sb:sbEl,hud,bx})[id];            // 原版程式用 $('mm')、$('sb') 取元素
  const send=o=>{if(ws&&ws.readyState===1)ws.send(JSON.stringify(o))};
  const esc=s=>api.esc(s);

  /* ===== 以下為原版 test_craft.html 的程式（畫面、地圖、音效、佈署面板），僅做必要的最小修改 ===== */
const MX={plane:2,heli:2,ship:5,tank:2,aa:2,base:10},SURF=['tank','aa','base','ship','t'],PJ=['m','r','g','t','b'];
const mkCloud=()=>{const n=4+Math.random()*3|0;return{x:Math.random()*WD,y:Math.random()*WD,s:1+Math.random()*1.5,p:[...Array(n)].map((_,i)=>[i*13+Math.random()*6,Math.random()*8-4,7+Math.sin(i/(n-1)*Math.PI)*9+Math.random()*4])}};
const clouds=[...Array(30)].map(mkCloud);
// ---- 像素圖 (8x8 放大4倍=32px，朝右；T=陣營色) ----
const PAL={k:'#111',g:'#889',w:'#eee',o:'#fa2',r:'#d33',R:'#800',y:'#fd4'},TC=['#38f','#f44'];
const SP={
plane:["...T....","...TT...","T..TTT..","TTTTTTTw","TTTTTTTw","T..TTT..","...TT...","...T...."],
heli:["........","..g..g..","...gg...","kkkTTTw.","kkkTTTw.","...gg...","..g..g..","........"],
ship:["........","..kkkkk.",".kggTTkk","kggTkkgw","kggTkkgw",".kggTTkk","..kkkkk.","........"],
tank:[".kkkkkk.",".kTTTTk.",".kTggTkk",".kTggTww",".kTggTww",".kTTTTk.",".kkkkkk.","........"],
aa:["..kkkk..",".kggggk.","kgTTTTgk","kgTkkTww","kgTkkTww","kgTTTTgk",".kggggk.","..kkkk.."],
base:["kkkkkkkk","kggggggk","kgTTTTgk","kgTwwTgk","kgTwwTgk","kgTTTTgk","kggggggk","kkkkkkkk"],
m:["........","........","...g....","oggggTTT","oggggTTT","...g....","........","........"],   // 飛彈(含對空炮)
r:["........","........","...g....","oggggRRR","oggggRRR","...g....","........","........"],   // 空對地飛彈:暗紅彈頭
g:["........","........","........","..yyyyw.","..yyyyw.","........","........","........"],   // 對陸炮彈:黃色短彈
t:["........","........","........",".kkkkkT.",".kkkkkT.","........","........","........"],
b:["........","...kk...","..kkkk..",".kkrrkk.",".kkrrkk.","..kkkk..","...kk...","........"]};
const spr={};for(const t in SP)spr[t]=TC.map(c=>{const k=document.createElement('canvas');k.width=k.height=32;const x=k.getContext('2d');
 SP[t].forEach((r,j)=>[...r].forEach((h,i)=>{if(h!='.'){x.fillStyle=h=='T'?c:PAL[h];x.fillRect(i*4,j*4,4,4)}}));return k});
// ---- 平滑地形：格資料雙線性混合+噪聲，邊緣有機不生硬 ----
function mkMap(s){mapC=document.createElement('canvas');mapC.width=mapC.height=WD;const x=mapC.getContext('2d');
 const G=[...s].map(Number),cl=v=>v==7?0:v==6?1:v,N=80;
 const C=['#1c4fa8','#4fb8e8','#8fbf7a','#2c6b3a','#b4b8b4','#d8ceb0'],L=['#2a63c4','#7bd0f4','#a7d492','#3f8a4f','#cfd3cf','#eee6cc'];
 const hs=(a,b,c)=>{let h=Math.imul(a*374761393+b*668265263+c*1274126177,1103515245);h^=h>>>13;return((h>>>0)%1000)/1000};
 const vn=(X,Y,c)=>{const i=Math.floor(X),j=Math.floor(Y),fx=X-i,fy=Y-j,u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy),a=hs(i,j,c),b=hs(i+1,j,c),d=hs(i,j+1,c),e=hs(i+1,j+1,c);return a+(b-a)*u+(d-a)*v+(a-b-d+e)*u*v};
 const at=(i,j)=>G[Math.max(0,Math.min(N-1,j))*N+Math.max(0,Math.min(N-1,i))];
 for(let py=0;py<640;py++)for(let px=0;px<640;px++){const X=px*4+2,Y=py*4+2;if(Math.hypot(X-1280,Y-1280)>1279)continue;
  const u=X/32-.5,v=Y/32-.5,i=Math.floor(u),j=Math.floor(v),fu=u-i,fv=v-j,w=[0,0,0,0,0,0];
  w[cl(at(i,j))]+=(1-fu)*(1-fv);w[cl(at(i+1,j))]+=fu*(1-fv);w[cl(at(i,j+1))]+=(1-fu)*fv;w[cl(at(i+1,j+1))]+=fu*fv;
  let b=0,bw=-9;for(let c=0;c<6;c++){const q=w[c]+(vn(X/18+c*13,Y/18+c*7,5)-.5)*.7;if(q>bw){bw=q;b=c}}
  x.fillStyle=hs(px,py,9)<.18?L[b]:C[b];x.fillRect(px*4,py*4,4,4)}
 for(let i=0;i<N*N;i++)if(G[i]==6){const X=i%N*32+16,Y=(i/N|0)*32+16,hz=G[i-1]>=2&&G[i-1]<=5; // 橋
  x.fillStyle='#666';hz?x.fillRect(X-22,Y-9,44,18):x.fillRect(X-9,Y-22,18,44);x.fillStyle='#c9cdc9';hz?x.fillRect(X-22,Y-6,44,12):x.fillRect(X-6,Y-22,12,44)}
 x.strokeStyle='#4cf';x.lineWidth=3;x.beginPath();x.arc(1280,1280,1278,0,6.283);x.stroke()}
// ---- 音效 ----
function snd(f,d,ty,v,sl){try{ac=ac||new AudioContext();const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime;o.type=ty||'square';o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(Math.max(30,f+(sl||0)),t+d);g.gain.setValueAtTime(v||.04,t);g.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(g).connect(ac.destination);o.start();o.stop(t+d)}catch{}}
function dep(t){showP=0;ws.send(JSON.stringify({t:'dep',type:t,load:ldOf()}))}
function rst(){ws.send(JSON.stringify({t:'restart'}))}
function cancel(){showP=0;last='';bx.style.display='none'}
const WL=[['torp','魚雷'],['aa','對空炮'],['gun','對陸炮']],UT=[['plane','戰鬥機(空對空＋空對地×10)'],['heli','直升機(空對地飛彈＋炸彈)'],['ship','艦艇']];let pi=0,wsel=2; // wsel=被取消核取(放棄)的艦艇武器
const ldOf=()=>WL.map(w=>w[0]).filter((_,i)=>i!=wsel);
function pick(i){pi=i;panel()}function wpick(i){wsel=i;panel()}
function panel0(){const l=me.l||{},ok=!st.wait,sw=me.u>0;bx.style.display='';
 bx.innerHTML=`<b>${ok?(sw?'更換佈署（回收現有單位並補給）':'部署單位（一次一個，♥=UP）'):'等待對方陣營玩家加入…'}</b>`+
 UT.map(([t,n],i)=>`<button style="${i==pi?'background:#4cf;color:#000':''}" ${l[t]>0&&ok?'':'disabled'} onclick="WC.pick(${i});dep('${t}')">${i==pi?'▶ ':''}${n} ${'♥'.repeat(Math.max(0,l[t]||0))}</button>`).join('')+
 `<div>艦艇武器(3選2，←→選要放棄的)：</div>`+WL.map(([k,n],i)=>`<span onclick="WC.wpick(${i})" style="cursor:pointer;margin-right:8px;${i==wsel?'opacity:.5':''}">${i==wsel?'☐':'☑'}${n}</span>`).join('')+
 (sw?'<button onclick=WC.cancel()>取消</button>':'')+`<div style=font-size:12px>↑↓選單位　Enter開始　←→選艦艇武器<br>戰鬥中：A/D或←/→轉向　W/↑前進　S/↓停止　空白=主武器　F=副武器<br>按 R：戰鬥機回航補給；在基地96px內按 R 更換佈署</div>`}
const myBase=()=>[...objs.values()].find(o=>o.k=='base'&&o.tm==me.tm),flash=t=>{msg=t;msgT=Date.now()+2500};
function cvClick(e){if(!inG||!me.l||st.over)return;const b=myBase(),wx=(e.clientX-cv.getBoundingClientRect().left)/Z+OX,wy=(e.clientY-cv.getBoundingClientRect().top)/Z+OY;if(!b||Math.hypot(wx-b.x,wy-b.y)>30)return;
 const u=objs.get(me.u);if(!u)return;
 if(Math.hypot(u.x-b.x,u.y-b.y)<=96){showP=1;last='';panel()}
 else if(u.k=='plane'){ws.send(JSON.stringify({t:'rtb'}));flash('回航中：碰到基地自動收回並開啟佈署（轉向鍵可取消）')}
 else flash('需在基地96px內才能更換佈署')}
// ---- 繪製：地形 → 地面/海面單位 → 天空層(青色霧+雲) → 空中單位 ----
// ---- 繪製：地形 → 地面/海面單位 → 天空層(青色霧+雲) → 空中單位 ----
function baseKey(){if(st.over||!me.l)return;if(showP&&me.u)return cancel();const u=objs.get(me.u),b=myBase();if(!u||!b)return;
 if(Math.hypot(u.x-b.x,u.y-b.y)<=96){showP=1;last='';panel()}
 else if(u.k=='plane'){ws.send(JSON.stringify({t:'rtb'}));flash('回航中：碰到基地自動收回並開啟佈署（轉向鍵可取消）')}
 else flash('需在基地96px內才能更換佈署')}
let Z=1,VW=1,VH=1,smoke=[]; // Z=顯示倍率(1~3)，只影響世界與物件繪製；VW/VH=目前可見的世界範圍(px)
const stars=[...Array(90)].map(()=>{const r=3+Math.random()**2*46,a=Math.random()*6.283,d=1280+r+40+Math.random()**1.5*1500;return{x:1280+Math.cos(a)*d,y:1280+Math.sin(a)*d,r,c:Math.random()<.5}}); // 太空裝飾光體(圓外)
function sp(o){const X=o.x-OX,Y=o.y-OY;if(X<-32||Y<-32||X>VW+32||Y>VH+32)return;
 cx.save();cx.translate(X|0,Y|0);if(o.k!='base')cx.rotate(o.a);cx.drawImage(spr[o.k][o.tm],-16,-16);cx.restore();
 const m=MX[o.k];if(m&&o.hp<m){cx.fillStyle='#000';cx.fillRect(X-12,Y-22,24,4);cx.fillStyle='#4f4';cx.fillRect(X-11,Y-21,22*o.hp/m,2)}}
function cloud(c){c.x=(c.x+.25)%(WD+150);const X=c.x-OX-100,Y=c.y-OY;if(X<-260||Y<-160||X>VW||Y>VH)return;
 cx.beginPath();for(const[a,b,r]of c.p){cx.moveTo(X+(a+r)*c.s,Y+b*c.s);cx.arc(X+a*c.s,Y+b*c.s,r*c.s,0,6.283)}cx.fill()} // 多個圓合成平滑輪廓，一次填色避免疊色
function draw(){if(!alive)return;raf=requestAnimationFrame(draw);if(!inG||!me.l)return;
 for(const o of objs.values()){if(Math.abs(o.X-o.x)>150||Math.abs(o.Y-o.y)>150){o.x=o.X;o.y=o.Y}else{o.x+=(o.X-o.x)*.4;o.y+=(o.Y-o.y)*.4}}
 const u=objs.get(me.u),b=myBase();if(u){cam.x=u.x;cam.y=u.y}
 VW=cv.width/Z;VH=cv.height/Z;
 OX=VW>=WD?Math.round((WD-VW)/2):Math.round(Math.max(0,Math.min(WD-VW,cam.x-VW/2)));
 OY=VH>=WD?Math.round((WD-VH)/2):Math.round(Math.max(0,Math.min(WD-VH,cam.y-VH/2)));
 cx.setTransform(1,0,0,1,0,0);cx.fillStyle='#03060c';cx.fillRect(0,0,cv.width,cv.height); // 太空
 cx.setTransform(Z,0,0,Z,0,0);cx.imageSmoothingEnabled=false;
 for(const s of stars){const X=s.x-OX,Y=s.y-OY;if(X<-s.r*2||Y<-s.r*2||X>VW+s.r*2||Y>VH+s.r*2)continue;
  if(s.c){cx.fillStyle='rgba(255,255,255,.14)';cx.beginPath();cx.arc(X,Y,s.r*1.8,0,6.283);cx.fill();cx.fillStyle='#f4f6ff'}else cx.fillStyle='#363b46';
  cx.beginPath();cx.arc(X,Y,s.r,0,6.283);cx.fill();if(!s.c){cx.strokeStyle='#4a5160';cx.lineWidth=1;cx.stroke()}}
 cx.drawImage(mapC,-OX,-OY);
 if(b){cx.strokeStyle='rgba(120,200,255,.5)';cx.lineWidth=1;cx.setLineDash([6,6]);cx.beginPath();cx.arc(b.x-OX,b.y-OY,96,0,6.283);cx.stroke();cx.setLineDash([])}
 for(const o of objs.values())if(SURF.includes(o.k))sp(o);
 cx.save();cx.beginPath();cx.arc(1280-OX,1280-OY,1279,0,6.283);cx.clip(); // 天空層只顯示在世界圓內，雲不進入太空
 cx.fillStyle='rgba(0,210,210,.10)';cx.fillRect(0,0,VW,VH);cx.fillStyle='rgba(255,251,230,.72)';clouds.forEach(cloud);cx.restore();
 for(const o of objs.values())if(o.fl&&o.k=='plane'&&smoke.length<700)smoke.push({x:o.x-Math.cos(o.a)*14+(Math.random()-.5)*3,y:o.y-Math.sin(o.a)*14+(Math.random()-.5)*3,t:0}); // 加力燃燒尾煙
 smoke=smoke.filter(p=>p.t<100);for(const p of smoke){const k=p.t/100;cx.fillStyle=`rgba(255,255,255,${.55*(1-k)})`;cx.beginPath();cx.arc(p.x-OX,p.y-OY,2.5+k*7,0,6.283);cx.fill();p.t++}
 for(const o of objs.values())if(!SURF.includes(o.k))sp(o);
 fx=fx.filter(f=>f.t<14);for(const f of fx){const r=f.t*(f.b?2.2:1.2)+3;cx.fillStyle=f.t<6?'#ff6':'#f62';for(let i=0;i<8;i++)cx.fillRect(f.x-OX+Math.cos(i*.785)*r-2|0,f.y-OY+Math.sin(i*.785)*r-2|0,4,4);f.t++}
 cx.setTransform(1,0,0,1,0,0); // 以下(小地圖、字幕)不受縮放影響
 mx.clearRect(0,0,128,128);mx.drawImage(mapC,0,0,128,128);
 for(const o of objs.values()){if(PJ.includes(o.k))continue;mx.fillStyle=o.id==me.u?'#fff':o.tm?'#f44':'#4af';const s=o.k=='base'?4:2;mx.fillRect(o.x/20-s/2,o.y/20-s/2,s,s)}
 const near=u&&b&&Math.hypot(u.x-b.x,u.y-b.y)<=96,pl=u&&me.am!=null;
 const ab=st.solo&&pl?`  加力:${me.bt>0?'燃燒中 '+Math.ceil(me.bt/20)+'s':me.bc>0?'冷卻 '+Math.ceil(me.bc/20)+'s':'按住W'}`:'';
 hud.textContent=`${me.tm?'紅':'藍'}隊  HP:${u?u.hp:'-'}  基地:${b?b.hp:0}/10  UP 機${me.l.plane} 直${me.l.heli} 艦${me.l.ship}  敵方飛機UP:${st.air?st.air[1-me.tm]:'?'}  縮放:${Z}x`+
  (pl?`\n速度:${me.sp}${me.rtb?'(回航)':''}  空對地飛彈:${me.am}/10${ab}`:'')+(near?'\n▶ 按 R 可更換佈署':'')+(st.aiw?'\nAI待命中：我方部署後開始行動':'')+(Date.now()<msgT?'\n'+msg:'')}
  /* ===== 原版程式結束 ===== */

  const COIN=()=>api.COIN;
  function css(){ if(document.getElementById('wc-css'))return; const s=document.createElement('style'); s.id='wc-css'; s.textContent=`
  .wc-wrap{position:relative;width:100%;height:min(80vh,640px);background:#03060c;border-radius:8px;overflow:hidden;color:#cfe;font:14px/1.5 "Noto Sans TC","Microsoft JhengHei",sans-serif}
  .wc-wrap:fullscreen{height:100vh;border-radius:0}
  .wc-cv{position:absolute;inset:0;width:100%;height:100%;display:block}
  .wc-mm{position:absolute;right:8px;bottom:8px;width:128px;height:128px;border:1px solid #4cf8;background:#0008;display:none}
  .wc-hud{position:absolute;left:10px;top:8px;white-space:pre;font:13px monospace;color:#9fd;text-shadow:0 0 3px #000;pointer-events:none}
  .wc-sb{position:absolute;left:10px;bottom:8px;white-space:pre;font:12px monospace;color:#bcd;text-shadow:0 0 3px #000;pointer-events:none}
  .wc-top{position:absolute;right:8px;top:8px;display:flex;gap:6px}
  .wc-top button{padding:4px 10px;background:#124c;color:#cfe;border:1px solid #4cf;border-radius:4px;cursor:pointer;font:inherit;font-size:12px}
  .wc-ui{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none}
  .wc-box{pointer-events:auto;background:#000d;border:2px solid #4cf;padding:14px;width:min(310px,92%);max-height:92%;overflow:auto;color:#cfe;border-radius:6px}
  .wc-box button{display:block;width:100%;margin:6px 0;padding:8px;background:#124;color:#cfe;border:1px solid #4cf;border-radius:4px;cursor:pointer;font:inherit;text-align:left}
  .wc-box button:disabled{opacity:.4;cursor:not-allowed}
  .wc-box input,.wc-box select{width:100%;box-sizing:border-box;margin:4px 0;padding:6px;background:#123;color:#fff;border:1px solid #4cf;border-radius:4px;font:inherit}
  .wc-box .e{color:#f88;margin:6px 0}.wc-box .s{font-size:12px;opacity:.85;margin:6px 0}`; document.head.appendChild(s); }

  // ---------- 大廳：投幣進入 ----------
  function lobby(e){
    inG=0; lobbyShown=true; mmc.style.display='none'; topLv.style.display='none'; last=''; bx.style.display=''; showP=0;
    const w=stats?`${stats.wins} / ${stats.games}`:'-- / --', k=stats?stats.kills:'--';
    bx.innerHTML=`<b>Warcraft 夜戰</b>
      <div class="s">A/D 或 ←/→ 轉向　W/S 或 ↑/↓ 前進／減速　空白鍵 主武器　F 副武器　R 戰機回航／開關佈署面板　+/- 縮放</div>
      <select data-md><option value="coop">合作：夥伴一起對抗 AI 軍團</option><option value="pvp">對戰：分兩陣營互打（雙方都有人才開打）</option></select>
      <input data-rm value="lobby" maxlength="16" placeholder="房間名稱（和朋友輸入相同名稱就會同房）">
      <button onclick="WC.join()">${COIN()} 投 1 枚代幣進入伺服器</button>
      <div class="s">開打前（等不到人、或不想自己和 AI 玩）可以按「退幣」離開，代幣會退回。</div>
      <div class="s">我的戰績：勝場／場次 ${w}　總擊毀 ${k}</div>
      ${'ontouchstart' in window?'<div class="e">此遊戲需要鍵盤，手機無法操作。</div>':''}
      <div class="e">${esc(e||'')}</div>`;
  }
  async function fetchStats(){
    try{const{data}=await api.sb.from('wc_stats').select('games,wins,kills').eq('user_id',api.me().id).maybeSingle();stats=data||{games:0,wins:0,kills:0}}catch(x){}
    if(alive&&!inG&&lobbyShown)lobby(lobbyErr);
  }
  function closeWs(){if(ws){ws.onclose=null;try{ws.close()}catch(x){}ws=null}authed=false}
  async function connect(){
    if(ws&&ws.readyState===1&&authed)return true;
    closeWs();
    const{data:{session}}=await api.sb.auth.getSession();
    if(!session){lobbyErr='登入已失效，請重新整理網頁';return false}
    return new Promise(res=>{
      let done=false;const fin=v=>{if(!done){done=true;clearTimeout(to);res(v)}};
      const w=ws=new WebSocket(api.wcServer),to=setTimeout(()=>{if(!authed){try{w.close()}catch(x){}fin(false)}},12000);
      w.onopen=()=>w.send(JSON.stringify({t:'auth',token:session.access_token}));
      w.onmessage=e=>{const m=JSON.parse(e.data);
        if(m.t==='ok'&&!authed){authed=true;return fin(true)}
        if(m.t==='err'&&!authed){lobbyErr=m.m;return fin(false)}
        onMsg(m)};
      w.onclose=()=>{fin(false);onClose()};
    });
  }
  function onClose(){if(!alive)return;const was=inG;authed=false;ws=null;inG=0;lobbyErr=was?'與伺服器的連線中斷了':lobbyErr;lobby(lobbyErr)}
  async function join(){
    if(!api.wcServer)return lobby('遊戲伺服器尚未設定（管理員請設定 index.html 裡的 WC_SERVER）');
    const md=bx.querySelector('[data-md]').value,rm=bx.querySelector('[data-rm]').value.trim()||'lobby';
    lobbyShown=false;lobbyErr='';bx.innerHTML='連線中…';
    if(!(await connect()))return lobby(lobbyErr||'無法連線到遊戲伺服器，請稍後再試');
    send({t:'join',room:rm,mode:md});
  }
  function leaveGame(){
    if(st.rf){if(!confirm('離開並退回 1 枚代幣？'))return;send({t:'refund'})}
    else{if(inG&&!st.over&&!confirm('遊戲進行中離開不會退幣，並且會記為一場未獲勝的遊戲。確定離開嗎？'))return;send({t:'leave'})}
  }
  window.WC={pick,wpick,dep,cancel,rst,join,leave:leaveGame,refund:()=>send({t:'refund'})};
  function panel(){panel0();if(st.rf)bx.innerHTML+=`<button onclick="WC.refund()">退幣離開（退回 1 枚代幣）</button>`}

  function onMsg(m){
    if(m.t=='err'){if(inG)alert(m.m);else lobby(m.m);return}
    if(m.t=='paid'||m.t=='coins'){if(m.coins!=null)api.setCoins(m.coins);return}
    if(m.t=='left'){if(m.coins!=null)api.setCoins(m.coins);inG=0;fetchStats();lobby(m.refunded?'已退回 1 枚代幣':'');return}
    if(m.t=='room'){mkMap(m.map);mmc.style.display='block';topLv.style.display='';lobbyShown=false;objs.clear();inG=1;last='';me={};showP=0;return}
    if(m.t!='s')return;
    const seen=new Set();
    for(const[id,k,tm,x,y,a,hp,fl]of m.o){seen.add(id);let o=objs.get(id);if(!o)objs.set(id,o={id,x,y});Object.assign(o,{k,tm,X:x,Y:y,a,hp,fl})}
    for(const id of objs.keys())if(!seen.has(id))objs.delete(id);
    me=m.me;st=m.st;
    const sbh=t=>m.sb.filter(p=>p[1]==t).map(p=>`${p[0]}  ${p[2]}`).join('\n');
    sbEl.textContent=`【擊毀數】\n藍隊\n${sbh(0)}\n紅隊\n${sbh(1)}`;
    for(const[k,x,y,b]of m.e){if(k==0)fx.push({x,y,t:0,b});if(Math.hypot(x-cam.x,y-cam.y)<700)k==1?snd(900,.08,'square',.03,-500):k==0?snd(b?120:200,.3,'sawtooth',.06,-100):snd(320,.06,'square',.04)}
    const key=JSON.stringify([me.l,me.u>0,st.over,st.wait,showP,st.rs,me.rs,st.rf]);
    if(key!=last){const o=last&&JSON.parse(last)[2];last=key;
      if(st.over){const w=st.over-1==me.tm;bx.style.display='';
        bx.innerHTML=`<b>${w?'勝利！':'戰敗'}</b><div>已準備重新開始：${st.rs[0]}/${st.rs[1]}</div><button onclick="WC.rst()" ${me.rs?'disabled':''}>${me.rs?'等待其他玩家…':COIN()+' 再投 1 枚代幣重新開始'}</button><button onclick="WC.leave()">離開</button>`;
        if(!o)[0,1,2].forEach(i=>setTimeout(()=>snd(w?440+i*220:440-i*110,.2,'triangle',.06),i*200))}
      else if(!me.u||showP)panel();else bx.style.display='none'}
  }

  // ---------- 輸入 ----------
  function onKey(e){
    if(/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))return;
    K[e.code]=e.type=='keydown';if(e.type=='keydown'&&e.code=='KeyR'&&!e.repeat&&inG)baseKey();
    if(e.type=='keydown'&&inG){if(e.key=='+'||e.key=='='||e.code=='NumpadAdd')Z=Math.min(3,Z+.25);if(e.key=='-'||e.code=='Minus'||e.code=='NumpadSubtract')Z=Math.max(1,Z-.25)}
    if(e.type=='keydown'&&!e.repeat&&inG&&me.l&&!st.over&&(!me.u||showP)){const c=e.code;let h=1;
      if(c=='ArrowUp'||c=='KeyW')pi=(pi+2)%3;else if(c=='ArrowDown'||c=='KeyS')pi=(pi+1)%3;
      else if(c=='ArrowLeft'||c=='KeyA')wsel=(wsel+2)%3;else if(c=='ArrowRight'||c=='KeyD')wsel=(wsel+1)%3;
      else{h=0;if(c=='Enter'){const t=UT[pi][0];if(me.l[t]>0&&!st.wait)dep(t)}}
      if(h)panel()}
    if(inG&&(e.code=='Space'||e.code.startsWith('Arrow')))e.preventDefault()}
  function inputTick(){if(inG&&ws&&ws.readyState==1){const Z=(!me.u||showP||st.over)?{}:K;ws.send(JSON.stringify({t:'in',tn:(Z.KeyD||Z.ArrowRight?1:0)-(Z.KeyA||Z.ArrowLeft?1:0),th:(Z.KeyW||Z.ArrowUp?1:0)-(Z.KeyS||Z.ArrowDown?1:0),f1:!!Z.Space,f2:!!Z.KeyF}))}}

  function mount(el,a){
    api=a;root=el;alive=true;me={};st={};objs=new Map();fx=[];inG=0;K={};last='';showP=0;ws=null;authed=false;lobbyErr='';lobbyShown=false;
    css();
    root.innerHTML=`<div class="wc-wrap"><canvas class="wc-cv"></canvas><canvas class="wc-mm" width="128" height="128"></canvas><div class="wc-hud"></div><div class="wc-sb"></div>
      <div class="wc-top"><button type="button" data-fs>全螢幕</button><button type="button" data-lv style="display:none">離開</button></div>
      <div class="wc-ui"><div class="wc-box"></div></div></div>`;
    wrap=root.querySelector('.wc-wrap');cv=wrap.querySelector('.wc-cv');mmc=wrap.querySelector('.wc-mm');hud=wrap.querySelector('.wc-hud');sbEl=wrap.querySelector('.wc-sb');bx=wrap.querySelector('.wc-box');topLv=wrap.querySelector('[data-lv]');
    cx=cv.getContext('2d');mx=mmc.getContext('2d');
    const rs=()=>{cv.width=Math.max(300,wrap.clientWidth);cv.height=Math.max(240,wrap.clientHeight);cx.imageSmoothingEnabled=false};rs();
    ro=new ResizeObserver(rs);ro.observe(wrap);
    cv.onclick=cvClick;wrap.querySelector('[data-fs]').onclick=()=>{if(wrap.requestFullscreen)wrap.requestFullscreen()};topLv.onclick=leaveGame;
    addEventListener('keydown',onKey);addEventListener('keyup',onKey);tmr=setInterval(inputTick,50);
    draw();lobby('');fetchStats();
  }
  function unmount(){alive=false;cancelAnimationFrame(raf);clearInterval(tmr);removeEventListener('keydown',onKey);removeEventListener('keyup',onKey);if(ro)ro.disconnect();closeWs();window.WC=null;root=null}

  Games.warcraft={name:'Warcraft 夜戰',icon:'✈️',desc:'多人連線空戰：夥伴合作對抗 AI，或分兩陣營對戰。投 1 枚代幣進入，開打前可退幣。',mount,unmount};
})();
