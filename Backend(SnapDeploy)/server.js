// Warcraft 遊戲伺服器（整合網站帳號／代幣／戰績版）
// 用法: npm i && SUPABASE_URL=… SUPABASE_SERVICE_KEY=… ALLOWED_ORIGINS=https://你的網站 node server.js
// 遊戲規則與物理與原版完全相同；這裡只改「連線／帳號／代幣／戰績」的部分。
const http=require('http'),{WebSocketServer}=require('ws'),{createClient}=require('@supabase/supabase-js');
const GN=80,CR=1280,R=Math.random,PI=Math.PI,D=(a,b,c,d)=>Math.hypot(a-c,b-d); // 80x80格(每格32px)，圓形地圖直徑2560
const DEF={plane:{hp:2,sp:3,L:'a'},heli:{hp:2,sp:2,L:'a'},ship:{hp:5,sp:1,L:'s'},tank:{hp:2,sp:1,L:'l'},aa:{hp:2,sp:0,L:'l'},base:{hp:10,sp:0,L:'l'}};
// 武器: h可命中圖層(a空 l陸 s海) lk鎖定 rg射程 sp速度 cd冷卻tick k彈種圖標(m飛彈 r空對地飛彈 g對陸炮彈 t魚雷)
const WP={aam:{h:'a',lk:96,rg:480,sp:4,cd:16,k:'m'},aa:{h:'a',lk:96,rg:480,sp:4,cd:16,k:'m'},saa:{h:'a',lk:144,rg:480,sp:5,cd:12,k:'m'},agm:{h:'ls',lk:96,rg:480,sp:4,cd:16,k:'r'},
 gun:{h:'l',lk:96,rg:480,sp:4,cd:16,k:'g'},tk:{h:'ls',lk:96,rg:480,sp:4,cd:16,k:'g'},torp:{h:'s',lk:48,rg:240,sp:2,cd:30,k:'t'}};
const PROJ=['m','r','g','t'],BASE_UP=1; // BASE_UP: 基地可被摧毀幾次才輸(規格3UP可改3)
const turn=(a,t,r)=>{const d=(((t-a+PI)%(2*PI))+2*PI)%(2*PI)-PI;return a+Math.max(-r,Math.min(r,d))};
const wrap=(x,y)=>{const d=Math.hypot(x-CR,y-CR);if(d<=CR)return[x,y];const k=(CR-6)/d;return[CR-(x-CR)*k,CR-(y-CR)*k]}; // 出圓周→直徑另一端
// ---- 地圖 0深海 1淺海 2平原 3山 4已開發道路 5未開發地 6橋(水道上,船/魚雷從下方過) 7圓外 ----
function hash(x,y,s){let h=Math.imul(x*374761393+y*668265263+s*1274126177,1103515245);h^=h>>>13;return((h>>>0)%1000)/1000}
function vn(x,y,s){const i=Math.floor(x),j=Math.floor(y),fx=x-i,fy=y-j,u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy),a=hash(i,j,s),b=hash(i+1,j,s),c=hash(i,j+1,s),d=hash(i+1,j+1,s);return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v}
const BL=[[22,22,13,10],[16,48,11,10],[42,35,11,8],[50,58,10,10],[61,24,13,10],[64,48,10,8],[35,11,8,5],[38,69,11,5],[11,32,6,8],[70,37,6,6]];
function genMap(s){const g=[],es=[],N=GN*GN;
 for(let y=0;y<GN;y++)for(let x=0;x<GN;x++){const i=y*GN+x;if(Math.hypot(x*32+16-CR,y*32+16-CR)>CR){g[i]=7;continue}
  let m=0;for(const[b,c,rx,ry]of BL)m=Math.max(m,1-Math.hypot((x-b)/rx,(y-c)/ry));
  es[i]=m+vn(x/4,y/4,s)*.5+vn(x/2,y/2,s+1)*.2-.35;g[i]=0}
 // 依高度排序取分位數，讓水域約佔57~65%(之後填湖會略減，建構時再驗證50~70%)
 const ins=[];for(let i=0;i<N;i++)if(g[i]!=7)ins.push(es[i]);ins.sort((a,b)=>a-b);const th=ins[ins.length*(.57+R()*.08)|0];
 for(let i=0;i<N;i++)if(g[i]!=7){const e=es[i],x=i%GN,y=i/GN|0;g[i]=e>th?(e>th+.4?3:(vn(x/3,y/3,s+2)>.62?5:2)):0}
 // 海域連通：只保留最大的一片水域，其餘小水域填成陸地
 const lb=new Array(N).fill(0),comp=[];let c=0;
 for(let i=0;i<N;i++)if(g[i]==0&&!lb[i]){c++;const st=[i],cells=[];lb[i]=c;
  while(st.length){const k=st.pop();cells.push(k);const x=k%GN,y=k/GN|0;for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=GN||Y>=GN)continue;const j=Y*GN+X;if(g[j]==0&&!lb[j]){lb[j]=c;st.push(j)}}}
  comp.push(cells)}
 comp.sort((a,b)=>b.length-a.length);for(const cl of comp.slice(1))for(const k of cl)g[k]=2;
 // 狹道(寬1格、兩側皆陸)部分改為橋
 const w=(x,y)=>x>=0&&y>=0&&x<GN&&y<GN?g[y*GN+x]:-1,ld=v=>v>=2&&v<=5,o1=g.slice();
 for(let y=0;y<GN;y++)for(let x=0;x<GN;x++){const at=(i,j)=>y+j>=0&&x+i>=0&&y+j<GN&&x+i<GN?o1[(y+j)*GN+x+i]:-1;
  if(o1[y*GN+x]==0&&((ld(at(-1,0))&&ld(at(1,0)))||(ld(at(0,-1))&&ld(at(0,1))))&&R()<.7)g[y*GN+x]=6}
 // 道路
 const L=[];g.forEach((v,i)=>(v==2||v==5)&&L.push(i));
 for(let k=0;k<14;k++){const a=L[R()*L.length|0],b=L[R()*L.length|0];let x=a%GN,y=a/GN|0;const bx=b%GN,by=b/GN|0;
  while(x!=bx){x+=Math.sign(bx-x);const i=y*GN+x;if(g[i]==2||g[i]==5)g[i]=4}
  while(y!=by){y+=Math.sign(by-y);const i=y*GN+x;if(g[i]==2||g[i]==5)g[i]=4}}
 // 淺海
 const o=g.slice();
 for(let y=0;y<GN;y++)for(let x=0;x<GN;x++)if(o[y*GN+x]==0)for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){const X=x+i,Y=y+j;if(X>=0&&Y>=0&&X<GN&&Y<GN&&ld(o[Y*GN+X]))g[y*GN+x]=1}
 return g}
const wr=g=>{let w=0,t=0;for(const v of g){if(v==7)continue;t++;if(v==0||v==1||v==6)w++}return w/t}; // 水域比例
// ---- 遊戲房間 ----
class Game{
 constructor(mode,key){this.mode=mode;this.key=key;this.g=[];this.aiOn=0;this.ents=[];this.nid=1;this.ev=[];this.players=new Map();this.tk=0;this.over=0;this.started=mode=='coop';this.air=[0,0];
  const T=()=>({lives:{tank:3,aa:3,base:BASE_UP,plane:0,heli:0,ship:0},cap:{tank:1,aa:1,base:1,plane:0,heli:0,ship:0}});
  this.team=[T(),T()];
  if(mode=='coop')this.team[1]={lives:{tank:9,aa:9,base:BASE_UP,plane:9,heli:9,ship:9},cap:{tank:3,aa:3,base:1,plane:3,heli:3,ship:3}}; // AI大型軍團
  const okb=(v,x,y)=>(v==2||v==5)&&this.coast(x,y); // 基地: 沿海96px內的陸地
  for(let n=0;n<40&&!this.home;n++){this.g=genMap(R()*1e4|0);const q=wr(this.g);if(q<.5||q>.7)continue;const a=this.near(22*32,24*32,okb);if(!a)continue;
   const dx=CR-a[0],dy=CR-a[1],dl=Math.hypot(dx,dy)||1; // 兩基地距離需在1024~1440px
   const b=this.near(a[0]+dx/dl*1232,a[1]+dy/dl*1232,(v,x,y)=>{const d=D(x*32+16,y*32+16,a[0],a[1]);return okb(v,x,y)&&d>=1024&&d<=1440});
   if(b)this.home=[a,b]}
  if(!this.home)this.home=[[CR-600,CR],[CR+600,CR]]}
 get live(){return this.mode=='pvp'?this.started:!!this.aiOn} // 已開打：對戰=雙方到齊；合戰=有人佈署後AI開始行動。開打前可以退幣
 coast(x,y){for(let j=y-3;j<=y+3;j++)for(let i=x-3;i<=x+3;i++){if(i<0||j<0||i>=GN||j>=GN)continue;const v=this.g[j*GN+i];if(v==0||v==1)return true}return false}
 tile(x,y){if(Math.hypot(x-CR,y-CR)>CR)return -1;const a=x/32|0,b=y/32|0;if(a<0||b<0||a>=GN||b>=GN)return -1;const t=this.g[b*GN+a];return t==7?0:t}
 near(px,py,f){const tx=px/32|0,ty=py/32|0;for(let r=0;r<GN;r++){const c=[];for(let y=ty-r;y<=ty+r;y++)for(let x=tx-r;x<=tx+r;x++)if(Math.max(Math.abs(x-tx),Math.abs(y-ty))==r&&x>=0&&y>=0&&x<GN&&y<GN&&f(this.g[y*GN+x],x,y))c.push([x*32+16,y*32+16]);if(c.length)return c[R()*c.length|0]}return null}
 addP(p,team){p.game=this;p.team=team;p.lives={plane:3,heli:3,ship:3};p.unit=0;p.in={};p.rs=0;p.kills=0;p.cons=this.live;p.rec=0;this.players.set(p.id,p);p.ws.send(JSON.stringify({t:'room',map:this.g.join(''),mode:this.mode}))}
 add(type,team,x,y,o){const d=DEF[type]||{};const e={id:this.nid++,type,team,x,y,a:0,hp:d.hp||1,cd:0,L:d.L,...o};this.ents.push(e);return e}
 spawnFor(ty,t){const h=this.home[t],j=s=>(R()-.5)*s,sh=ty=='ship';let p;
  if(ty=='base')p=h;else if(ty=='plane'||ty=='heli')p=[h[0]+j(48),h[1]+j(48)];
  else p=this.near(h[0]+j(sh?640:320),h[1]+j(sh?640:320),sh?v=>v==0||v==1:v=>v==2||v==4||v==5)||[h[0],h[1]];
  const e=this.add(ty,t,p[0],p[1],{a:t?PI:0});
  e.w={plane:['aam','agm'],heli:['agm','bomb'],tank:['tk'],aa:['saa'],ship:['torp','aa','gun'].sort(()=>R()-.5).slice(0,2)}[ty]||[];
  if(ty=='plane'){e.spd=1;e.sc=0;e.ammo=10}return e}
 deploy(p,ty,ld){if(!this.started||this.over||!(ty in p.lives)||p.lives[ty]<1)return;
  const cur=this.ents.find(e=>e.owner==p.id&&!e.dead),h=this.home[p.team];
  if(cur){if(D(cur.x,cur.y,h[0],h[1])>96)return;cur.dead=1} // 基地96px內可回收並更換佈署(補給)
  const e=this.spawnFor(ty,p.team);e.owner=p.id;e.ai=0;
  if(ty=='ship'){const w=[...new Set(ld)].filter(x=>['torp','aa','gun'].includes(x)).slice(0,2);e.w=w.length==2?w:['torp','aa']}
  p.unit=e.id;this.aiOn=1}
 tick(){if(this.mode=='pvp'&&!this.started&&[0,1].every(t=>[...this.players.values()].some(p=>p.team==t)))this.started=true;
  if(this.live)for(const p of this.players.values())p.cons=true;
  if(this.started&&!this.over){this.tk++;this.step()}this.snap()}
 step(){
  this.team.forEach((T,ti)=>{if(this.tk%20==1)for(const ty in T.cap){const n=this.ents.filter(e=>e.team==ti&&e.type==ty).length;
   if(n<T.cap[ty]&&T.lives[ty]>n){const e=this.spawnFor(ty,ti);e.ai=1;if(ty=='plane')e.w=['aam']}}});
  for(const e of this.ents.slice())this.upd(e);
  this.ents=this.ents.filter(e=>!e.dead);this.check()}
 upd(e){if(e.dead)return;if(e.ai&&e.team==1&&this.mode=='coop'&&!this.aiOn)return;if(e.cd>0)e.cd--;e.sv=0;
  if(PROJ.includes(e.type))return this.proj(e);
  if(e.type=='b')return this.bomb(e);
  if(e.owner){const p=this.players.get(e.owner);if(p)this.ctl(e,p.in)}else this.ai(e)}
 ctl(e,i){const mv=i.tn;if(i.th)e.mv=i.th>0?1:0;
  if(e.type=='plane'){ // 起飛速度1，每2秒+1(最高3)；回航中每2秒-1(最低1)
   if(mv)e.rtb=0;
   if(e.rtb){const h=this.home[e.team];e.a=turn(e.a,Math.atan2(h[1]-e.y,h[0]-e.x),.12);if(D(e.x,e.y,h[0],h[1])<=24){e.dead=1;const q=this.players.get(e.owner);if(q)q.unit=0;return}}
   else if(mv)e.a+=mv*.12;
   const ab=!e.rtb&&i.th>0&&this.mode=='coop'&&this.players.size==1; // 單人合戰AI: 按住W/↑加力燃燒
   if(e.bt>0){if(!ab||--e.bt<=0){e.bt=0;e.bc=80}}else if(e.bc>0)e.bc--;else if(ab)e.bt=160; // 持續8秒(160tick)，冷卻4秒(80tick)
   const cap=e.bt>0?4:3;if(e.spd>cap)e.spd=cap;
   if(++e.sc>=40){e.sc=0;e.spd=Math.max(1,Math.min(cap,e.spd+(e.rtb?-1:1)))}
   this.move(e,e.spd*3)}
  else{if(mv)e.a+=mv*(e.type=='ship'?.07:.12);if(e.mv)this.move(e,DEF[e.type].sp*3)}
  if(i.f1)this.fire(e,e.w[0]);if(i.f2&&e.w[1])this.fire(e,e.w[1])}
 move(e,s){let nx=e.x+Math.cos(e.a)*s,ny=e.y+Math.sin(e.a)*s;const q=wrap(nx,ny);nx=q[0];ny=q[1];const t=this.tile(nx,ny);
  if(e.L=='s'&&!(t==0||t==1||t==6))return false;
  if(e.L=='l')for(const[a,b]of[[0,0],[14,0],[-14,0],[0,14],[0,-14]]){const u=this.tile(nx+a,ny+b);if(!(u==2||u==4||u==5||u==6))return false}
  e.x=nx;e.y=ny;e.sv=s;return true} // 坦克不進山區(並保持距離)：上方檢查中心與四方向14px
 nr(e,h,m){let b=null,bd=m;for(const x of this.ents)if(!x.dead&&DEF[x.type]&&x.team!=e.team&&h.includes(x.L)){const d=D(x.x,x.y,e.x,e.y);if(d<bd){bd=d;b=x}}return b}
 fire(e,w){if(e.cd>0)return;
  if(w=='bomb'){e.cd=24;const s=e.sv||0;this.add('b',e.team,e.x,e.y,{vx:Math.cos(e.a)*s,vy:Math.sin(e.a)*s,life:12,L:'a',ow:e.owner});this.ev.push([1,e.x,e.y]);return}
  const pl=w=='agm'&&e.type=='plane';if(pl&&!(e.ammo>0))return;
  const P=WP[w],tg=this.nr(e,P.h,P.lk);if(e.ai&&!tg)return;e.cd=P.cd;if(pl)e.ammo--;
  const a=e.ai?Math.atan2(tg.y-e.y,tg.x-e.x):e.a;if(e.ai&&(e.type=='tank'||e.type=='aa'))e.a=a;
  this.add(P.k,e.team,e.x+Math.cos(a)*16,e.y+Math.sin(a)*16,{a,P,rg:P.rg,tg:tg&&tg.id,L:P.k=='t'?'s':'a',ow:e.owner});this.ev.push([1,e.x,e.y])}
 proj(e){const P=e.P,t=this.ents.find(x=>x.id==e.tg&&!x.dead);
  if(t)e.a=turn(e.a,Math.atan2(t.y-e.y,t.x-e.x),e.type=='t'?.15:.3);
  const s=P.sp*3;e.x+=Math.cos(e.a)*s;e.y+=Math.sin(e.a)*s;e.rg-=s;const q=wrap(e.x,e.y);e.x=q[0];e.y=q[1];
  const h=this.ents.find(x=>!x.dead&&DEF[x.type]&&x.team!=e.team&&P.h.includes(x.L)&&D(x.x,x.y,e.x,e.y)<14);
  if(h){this.hit(h,1,e.ow);e.dead=1;this.ev.push([0,e.x,e.y]);return}
  const tl=this.tile(e.x,e.y);
  if(e.rg<=0||(e.type=='t'&&tl>=2&&tl!=6)){e.dead=1;this.ev.push([0,e.x,e.y])}} // 魚雷碰陸地爆炸，橋下通過
 bomb(e){e.x+=e.vx;e.y+=e.vy;e.vx*=.88;e.vy*=.88;const q=wrap(e.x,e.y);e.x=q[0];e.y=q[1];
  if(--e.life<=0){e.dead=1;this.ev.push([0,e.x,e.y]);for(const x of this.ents)if(!x.dead&&DEF[x.type]&&x.team!=e.team&&x.L!='a'&&D(x.x,x.y,e.x,e.y)<24)this.hit(x,2,e.ow)}} // 炸彈一發2HP
 hit(e,d,ow){if(e.dead)return;e.hp-=d;this.ev.push([2,e.x,e.y]);if(e.hp>0)return;e.dead=1;this.ev.push([0,e.x,e.y,1]);
  const o=e.owner&&this.players.get(e.owner);(o?o.lives:this.team[e.team].lives)[e.type]--;if(o)o.unit=0;
  const k=ow&&this.players.get(ow);if(k)k.kills++}
 ai(e){const T=e.type;if(T=='base')return;
  for(const w of e.w){if(w=='bomb'){if(this.nr(e,'ls',24))this.fire(e,w)}else this.fire(e,w)}
  if(T=='aa')return;
  if(this.tk%30==e.id%30||e.ta==null){const f=(T=='plane'||T=='heli')&&this.nr(e,T=='plane'?'a':'ls',700);e.ta=f?Math.atan2(f.y-e.y,f.x-e.x):R()*6.283}
  e.a=turn(e.a,e.ta,T=='plane'?.1:.3);
  if(!this.move(e,DEF[T].sp*3))e.ta=R()*6.283}
 check(){const air=t=>{let n=this.team[t].lives.plane+this.team[t].lives.heli;for(const p of this.players.values())if(p.team==t)n+=p.lives.plane+p.lives.heli;return n};
  this.air=[air(0),air(1)];if(this.over)return;
  for(let t=0;t<2;t++)if((this.team[t].lives.base<=0&&!this.ents.some(e=>e.team==t&&e.type=='base'))||this.air[t]<=0){this.over=2-t;this.settle();return}} // over-1=獲勝陣營
 settle(){for(const p of this.players.values())if(p.ticket&&!p.rec){p.rec=1;recordTicket(p,p.team==this.over-1)}} // 戰績由伺服器寫入資料庫，玩家端無法偽造
 snap(){const o=this.ents.map(e=>[e.id,e.type,e.team,e.x|0,e.y|0,+e.a.toFixed(2),e.hp,e.bt>0?1:0]),P=[...this.players.values()];
  const sb=P.map(p=>[p.name,p.team,p.kills]),rs=[P.filter(p=>p.rs).length,P.length];
  for(const p of P)if(p.ws.readyState==1){const u=this.ents.find(e=>e.id==p.unit&&!e.dead);
   p.ws.send(JSON.stringify({t:'s',o,e:this.ev,sb,me:{u:p.unit,l:p.lives,tm:p.team,rs:p.rs,am:u&&u.ammo,sp:u&&u.spd,rtb:u&&u.rtb,mv:u&&u.mv,bt:u&&u.bt,bc:u&&u.bc},st:{air:this.air,over:this.over,wait:!this.started,rs,aiw:this.mode=='coop'&&!this.aiOn,solo:this.mode=='coop'&&P.length==1,rf:!!(p.ticket&&!p.cons&&!this.live&&!this.over)}}))}
  this.ev=[]}
}
// ---- 連線（網站帳號 / 代幣 / 戰績）----
const sb=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_KEY,{auth:{persistSession:false}}); // service_role 金鑰只放在這台伺服器的環境變數，絕對不要放進網頁或 GitHub
const rpc=async(n,a)=>{const{data,error}=await sb.rpc(n,a);if(error)throw new Error(error.message);return data};
const ORIG=(process.env.ALLOWED_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean);
const rooms=new Map(),byUid=new Map();let pid=0;
function tryReset(g){if(g.over&&g.players.size&&[...g.players.values()].every(p=>p.rs)){const n=new Game(g.mode,g.key);for(const p of g.players.values())n.addP(p,p.team);rooms.set(g.key,n)}}
const recordTicket=async(p,win)=>{const t=p.ticket;if(!t)return;p.ticket=null;try{await rpc('wc_record',{p_ticket:t,p_win:win,p_kills:p.kills|0})}catch(e){console.error('record',e.message)}};
const refundTicket=async p=>{const t=p.ticket;if(!t)return null;p.ticket=null;try{return await rpc('wc_refund',{p_ticket:t})}catch(e){console.error('refund',e.message);return null}};
// 離開房間。回傳退幣後的代幣數（沒退幣回 null）：還沒開打 → 退幣；已開打 → 記為一場未獲勝
async function leave(p){const g=p.game;if(!g)return null;
 g.players.delete(p.id);for(const e of g.ents)if(e.owner==p.id)e.dead=1;p.game=0;
 if(!g.players.size)rooms.delete(g.key);else tryReset(g);
 if(!p.ticket)return null;
 if(!p.cons&&!g.live)return refundTicket(p);
 await recordTicket(p,false);return null}
const srv=http.createServer((q,r)=>{r.writeHead(200,{'content-type':'text/plain'});r.end('warcraft server ok')});
new WebSocketServer({server:srv,maxPayload:2048,verifyClient:i=>!ORIG.length||ORIG.includes(i.origin)}).on('connection',ws=>{
 const p={id:++pid,ws,uid:null,name:null,q:Promise.resolve(),n:0,t0:Date.now()};
 const send=o=>{if(ws.readyState==1)ws.send(JSON.stringify(o))},err=m=>send({t:'err',m});
 async function handle(m){
  if(m.t=='auth'){if(p.uid)return;
   const r=await sb.auth.getUser(String(m.token||'')),u=r.data&&r.data.user;
   if(r.error||!u)return err('登入已失效，請重新整理網頁');
   const{data:pr}=await sb.from('profiles').select('nickname,is_active').eq('id',u.id).single();
   if(!pr||!pr.is_active)return err('帳號未開通');
   const old=byUid.get(u.id);if(old&&old!=p){old.ws.close();await leave(old)} // 同一帳號只保留最新的連線
   p.uid=u.id;p.name=String(pr.nickname||'玩家').slice(0,16);byUid.set(u.id,p);return send({t:'ok',name:p.name})}
  if(!p.uid)return;
  if(m.t=='join'){if(p.game||p.joining)return;p.joining=1;
   try{const mode=m.mode=='pvp'?'pvp':'coop',key=String(m.room||'lobby').slice(0,16)+':'+mode;
    if((rooms.get(key)||{players:{size:0}}).players.size>=8)return err('房間已滿');
    const r=await rpc('wc_enter',{p_user:p.uid,p_mode:mode});p.ticket=r.ticket;p.cons=false; // 投幣：扣 1 枚代幣
    let g=rooms.get(key);if(!g)rooms.set(key,g=new Game(mode,key));
    if(g.players.size>=8){const c=await refundTicket(p);send({t:'coins',coins:c});return err('房間已滿')}
    send({t:'paid',coins:r.coins});
    const n=[...g.players.values()].filter(q=>q.team==0).length;g.addP(p,mode=='coop'?0:(n<=g.players.size-n?0:1))
   }catch(e){err(e.message)}finally{p.joining=0}return}
  if(!p.game)return;
  if(m.t=='dep')p.game.deploy(p,m.type,Array.isArray(m.load)?m.load:[]);
  if(m.t=='rtb'){const u=p.game.ents.find(e=>e.id==p.unit&&!e.dead&&e.type=='plane');if(u)u.rtb=1} // 戰鬥機回航補給
  if(m.t=='leave'){const c=await leave(p);return send({t:'left',coins:c,refunded:c!==null})}
  if(m.t=='refund'){if(!p.ticket||p.cons||p.game.live||p.game.over)return err('遊戲已經開始，無法退幣');
   const c=await leave(p);return send({t:'left',coins:c,refunded:c!==null})}
  if(m.t=='restart'&&p.game.over){if(p.rs)return;
   if(!p.ticket){try{const r=await rpc('wc_enter',{p_user:p.uid,p_mode:p.game.mode});p.ticket=r.ticket;p.cons=false;send({t:'paid',coins:r.coins})}catch(e){return err(e.message)}} // 再玩一場要再投 1 枚
   if(!p.game){const c=await refundTicket(p);return send({t:'coins',coins:c})}
   p.rs=1;tryReset(p.game)}}
 ws.on('message',d=>{
  const now=Date.now();if(now-p.t0>1000){p.t0=now;p.n=0}if(++p.n>200)return ws.close(); // 每秒最多 200 則訊息
  let m;try{m=JSON.parse(d)}catch{return}
  if(m.t=='in'){if(p.game){const c=v=>Math.max(-1,Math.min(1,+v||0));p.in={tn:c(m.tn),th:c(m.th),f1:!!m.f1,f2:!!m.f2}}return}
  p.q=p.q.then(()=>handle(m)).catch(e=>{console.error(e);err('伺服器錯誤')})});
 ws.on('close',()=>{if(p.uid&&byUid.get(p.uid)==p)byUid.delete(p.uid);p.q=p.q.then(()=>leave(p)).catch(console.error)})});
setInterval(()=>{for(const g of rooms.values())g.tick()},50);
srv.listen(process.env.PORT||3000,()=>console.log('warcraft server on :'+(process.env.PORT||3000)));
