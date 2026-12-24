/* Warcraft 單機版(免伺服器、免登入)。瀏覽器：<script src=warcraft.js></script> 後呼叫 Warcraft.start()
 * const game = Warcraft.start({ container, genomes, name, onLog, onGameOver })  // 參數皆可省略
 *   container  掛載的元素(預設 document.body)；遊戲畫面固定佔滿整個視窗
 *   genomes    train.js 產出的 genomes.json 陣列(觀戰AI隨機取用)
 *   name       顯示在自己單位下方的名稱
 *   onLog(log)     每場紀錄(格式同原 logs/*.json)
 *   onGameOver(r)  r={mode,winner,byTime,ticks}；winner 為陣營編號(單人戰 0=玩家、1=AI)
 * game.play({mode:'solo'|'watch'|'replay',nt:2~4,dn:0|1|2,esc:false,log})  直接開局(log 僅 replay 用)
 * game.menu() 回選單；game.getLastLog() 上一場紀錄；game.destroy() 移除遊戲
 * Node：require('./warcraft.js') 可取得 {Game,GD,SIMV,WATCH_TK} 供 train.js 使用
 */
(function(glob){
const makeSim=()=>{
let cur=Math.random;const GN=80,CR=1280,R=()=>cur(),PI=Math.PI,D=(a,b,c,d)=>Math.hypot(a-c,b-d),SHL=8,SHR=14,
 segD=(x,y,a,px,py)=>{const c=Math.cos(a),n=Math.sin(a),t=Math.max(-SHL,Math.min(SHL,(px-x)*c+(py-y)*n));return D(px,py,x+c*t,y+n*t)}, // 點到艦體中軸線段的距離
 hullD=(o,px,py)=>o.type=='ship'?segD(o.x,o.y,o.a,px,py):D(o.x,o.y,px,py), // 艦艇膠囊形判定：長44、寬28(對應32x48圖標)
 shipGap=(x,y,a,o)=>Math.min(...[-SHL,SHL].flatMap(k=>[segD(o.x,o.y,o.a,x+Math.cos(a)*k,y+Math.sin(a)*k),segD(x,y,a,o.x+Math.cos(o.a)*k,o.y+Math.sin(o.a)*k)])); // 80x80格(每格32px)，圓形地圖直徑2560
const DEF={plane:{hp:2,sp:3,L:'a'},heli:{hp:2,sp:2,L:'a'},ship:{hp:5,sp:.75,L:'s'},tank:{hp:2,sp:1,L:'l'},aa:{hp:2,sp:0,L:'l'},base:{hp:10,sp:0,L:'l'},bridge:{hp:1,sp:0,L:'l'}};
// 武器(rg=最大射程；飛彈m/r實際射程為最大射程減0~32px亂數): h可命中圖層(a空 l陸 s海) lk鎖定 rg射程 sp速度 cd冷卻tick k彈種圖標(m飛彈 r空對地飛彈 g對陸炮彈 t魚雷)
const WP={aam:{h:'a',lk:96,rg:480,sp:4,cd:16,k:'m'},aa:{h:'a',lk:144,rg:480,sp:5,cd:12,k:'m'},agm:{h:'ls',lk:96,rg:480,sp:4,cd:16,k:'r'},
 gun:{h:'l',lk:96,rg:416,sp:4,cd:32,k:'g'},tk:{h:'ls',lk:96,rg:240,sp:4,cd:16,k:'g'},torp:{h:'s',lk:48,rg:240,sp:2,cd:32,k:'t'}};
const WATCH_TK=7200; // 觀戰最長時間：7200tick=6分鐘(20tick/秒)，到時以剩餘空軍+基地HP判定
const SUP_FAR=750,SUP_NEAR=480; // 護航直升機馳援：距艦艇超過750px才啟動(並增派戰鬥機隨扈)，縮短到480px內視為完成
const EVENT_TK=100; // 營救/掩護事件持續5秒(20tick/秒)，之後恢復常態並重新判斷
const LAP_TK=3600,curveX=(y,s)=>CR+CR*s*Math.sqrt(Math.max(0,1-((y-CR)/CR)**2)); // 換日線掃過一次=180秒(20tick/秒)，須與index.html的LAP一致
const PLANE_AGM_MISS=.5;
const TRK={plane:2/3,heli:.75,ship:.5},tr=(e,r)=>r*(TRK[e.type]||1),MTR=.12*TRK.plane,TTR=.07*TRK.ship; // 所有單位(玩家與AI一律)的轉向半徑：直升機×4/3、戰鬥機×3/2、艦艇×2(速度不變，轉速反比)；坦克不變。改動後AI基因需重新訓練
 // AI戰鬥機空對地飛彈偏離率50%(命中率50%)；AI直升機沿用基因miss(20%)
const PLANE_UP=5; // 玩家戰鬥機UP；AI陣營依原比例連動：觀戰AI=玩家x4、單人戰AI軍團=玩家x3
// 艦艇主砲(對陸炮)砲塔：gr=相對艦尾的角度，限±120°(總240°，艦首側120°為死角)；轉速比照戰鬥機持續轉速
const GARC=Math.PI*2/3,GW=.12*(2/3)*.65,GPV=12,wrapA=a=>Math.atan2(Math.sin(a),Math.cos(a)),gunA=e=>e.a+Math.PI+(e.gr||0),mainW=e=>['gun','aa'].find(x=>e.w&&e.w.includes(x)),hasGun=e=>e.type=='ship'&&!!mainW(e); // 主砲武器優先序：對陸炮>對空炮>魚雷(每艦三選二，必有前兩者之一)
const WPRI=['gun','aa','torp'],byMain=(a,b)=>WPRI.indexOf(a)-WPRI.indexOf(b); // w[0]=主砲[SPACE]、w[1]=副砲[F]
const PROJ=['m','r','g','t'],BASE_UP=1; // BASE_UP: 基地可被摧毀幾次才輸(規格3UP可改3)
const adif=(a,b)=>Math.abs((((a-b+PI)%(2*PI))+2*PI)%(2*PI)-PI);
const turn=(a,t,r)=>{const d=(((t-a+PI)%(2*PI))+2*PI)%(2*PI)-PI;return a+Math.max(-r,Math.min(r,d))};
const wrap=(x,y)=>{const d=Math.hypot(x-CR,y-CR);if(d<=CR)return[x,y];const k=(CR-6)/d;return[CR-(x-CR)*k,CR-(y-CR)*k]}; // 出圓周→直徑另一端
// ---- 可重現亂數 / AI基因(genome) / 紀錄檔 ----
const TURN_DLY={plane:10,heli:5,ship:20}; // 玩家操控的「轉向延遲」(tick，20tick=1秒)：戰鬥機0.5秒、直升機0.25秒、艦艇1秒
const TURN_K={plane:[.2,.65,.2],heli:[.35,.65,.35],ship:[.3,.75,.3]}; // 各單位[前轉速倍率(剛按住的延遲期間),中間轉速倍率(持續按住),後轉速倍率(放開後的延遲期間)]，皆乘以原本轉向速度。戰鬥機/直升機持續.65，艦艇持續.75；前/後倍率對稱
const SPD_TK=20; // 戰鬥機加減速每級所需tick數(20tick=1秒；玩家/AI/回航共用)
const SIMV=1; // 模擬版本：依使用者指示固定為1，除非使用者說明否則不更動
const mb=a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}; // mulberry32：每個房間自己的種子
// AI基因預設值＝調整前的硬編碼數值。st/scoutN為null時沿用隨機戰略；miss(命中偏離率)為難度旋鈕，不參與訓練
const GD={st:null,scoutN:null,give:300,ret:100,aaBuf:70,look:64,callShip:520,callGround:300,opp:720,guardR:560,leash:640,tkBuf:48,hold:391,stMin:265,stMax:365,spawn:160,fSepMin:34,fSepMax:128,fStart:600,fHold:110,escR:120,pHome:200,pBuf:170,pDef:270,eng:240,dis:120,miss:.2};
let POOL=[]; // train.js 產出的基因池，由 Warcraft.start 的 genomes 選項帶入
function setPool(a){POOL=(a||[]).map(g=>{g={...g};g.hold=Math.min(g.hold??GD.hold,395);g.stMax=Math.min(g.stMax??GD.stMax,g.hold-15);g.stMin=Math.min(g.stMin??GD.stMin,g.stMax-30);g.callShip=Math.min(g.callShip??GD.callShip,600);return g})}
const LOGCOLS=['air','baseHP','tank','aa','ship','plane','heli','out'];
const logOf=g=>JSON.parse(JSON.stringify({v:SIMV,mode:g.mode,el:g.mode=='solo'?g.el:undefined,seed:g.seed,nt:g.nt,esc:g.esc,dn:g.dn,genomes:g.team.map(T=>T.G),ci:g.ci,cols:LOGCOLS,smp:g.smp,end:{over:g.over,tk:g.tk,byTime:g.byTime|0}}));
const saveLog=g=>{if(g.onLog&&!g.replay)g.onLog(logOf(g))};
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
 constructor(mode,key,nt,o){o=o||{};this.seed=o.seed!=null?o.seed>>>0:Math.random()*4294967296>>>0;const _c=cur;cur=this.rng=mb(this.seed);this.rec=!!o.rec;this.el=[];this.esc=!!o.esc;this.dn=o.dn==1||o.dn==2?o.dn:0; // dn：0日夜輪替/1日戰/2夜戰(開房者決定)
 // esc：「艦艇開啟護航」開關(預設關)；啟用單艦護航/馳援隨扈/掩護事件，艦隊戰不受影響
 this.smp=[];this.mode=mode;this.key=key;this.nt=mode=='watch'?nt||2:2;this.ds=R()<2/3?0:1; // 開場日:夜=2:1
 this.ci=o.ci&&o.ci.length==this.nt?[...o.ci]:(a=>{for(let i=3;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}a.length=this.nt;return a})([0,1,2,3]); // ds：0由白天開始/1由黑夜開始(隨種子，可重播)；ci：陣營→顏色編號(隨機洗牌，不用遊戲亂數)
 this.far=mode=='watch'?5000:700;this.settled=0;this.g=[];this.aiOn=0;this.ents=[];this.nid=1;this.ev=[];this.players=new Map();this.tk=0;this.over=0;this.started=mode=='solo'||mode=='watch';this.air=[];
  const T=()=>({lives:{tank:3,aa:3,base:BASE_UP,plane:0,heli:0,ship:0},cap:{tank:2,aa:2,base:1,plane:0,heli:0,ship:0}});
  this.team=mode=='watch'?[...Array(this.nt)].map(()=>({lives:{tank:6,aa:6,base:BASE_UP,plane:PLANE_UP*6,heli:18,ship:6},cap:{tank:2,aa:2,base:1,plane:3,heli:3,ship:3}})):[T(),T()];this.out=this.team.map(()=>0);
  if(mode=='solo')this.team[1]={lives:{tank:9,aa:9,base:BASE_UP,plane:PLANE_UP*3,heli:9,ship:9},cap:{tank:2,aa:2,base:1,plane:3,heli:3,ship:3}}; // AI大型軍團
  this.team.forEach((T,i)=>{if(mode=='watch'||(mode=='solo'&&i==1)){T.st=R()*3|0;T.scoutN=1+(R()*2|0)}}); // AI戰略：0積極混戰 1艦隊戰 2消極巡弋
  const pk=mode=='watch'&&!o.genomes&&POOL.length?this.team.map(()=>Math.random()<.7?POOL[Math.random()*POOL.length|0]:null):o.genomes||[]; // 挑基因不消耗遊戲亂數，才能由種子+基因重現
  this.team.forEach((T,i)=>{T.G={...GD,...(pk[i]||{})};if(T.G.st!=null)T.st=T.G.st;else T.G.st=T.st;if(T.G.scoutN!=null)T.scoutN=T.G.scoutN;else T.G.scoutN=T.scoutN});
  const okb=(v,x,y)=>(v==2||v==5)&&this.coast(x,y); // 基地: 沿海96px內的陸地
  for(let n=0;n<80&&!this.home;n++){this.g=genMap(R()*1e4|0);const q=wr(this.g);if(q<.5||q>.7)continue;
   if(this.nt>2){const a0=R()*6.283,rr=this.nt==3?700:780,hs=[]; // 3~4個陣營：基地繞圓分布，彼此至少1024px
    for(let k=0;k<this.nt;k++){const an=a0+k*6.283/this.nt,p=this.near(CR+Math.cos(an)*rr,CR+Math.sin(an)*rr,okb);if(!p)break;hs.push(p)}
    if(hs.length==this.nt&&hs.every((p,i)=>hs.every((p2,j)=>i==j||D(p[0],p[1],p2[0],p2[1])>=1024)))this.home=hs;continue}
   const a=this.near(22*32,24*32,okb);if(!a)continue;
   const dx=CR-a[0],dy=CR-a[1],dl=Math.hypot(dx,dy)||1; // 兩基地距離需在1024~1440px
   const b=this.near(a[0]+dx/dl*1232,a[1]+dy/dl*1232,(v,x,y)=>{const d=D(x*32+16,y*32+16,a[0],a[1]);return okb(v,x,y)&&d>=1024&&d<=1440});
   if(b)this.home=[a,b]}
  if(!this.home)this.home=[...Array(this.nt)].map((_,k)=>[CR+Math.cos(k*6.283/this.nt)*700,CR+Math.sin(k*6.283/this.nt)*700]);
  this.g.forEach((v,i)=>{if(v==6){const x=i%GN,y=i/GN|0,hz=this.g[i-1]>=2&&this.g[i-1]<=5;this.add('bridge',-1,x*32+16,y*32+16,{a:hz?0:PI/2,ti:i})}});cur=_c} // 橋：中立實體，可被對地飛彈/炸彈炸毀
 coast(x,y){for(let j=y-3;j<=y+3;j++)for(let i=x-3;i<=x+3;i++){if(i<0||j<0||i>=GN||j>=GN)continue;const v=this.g[j*GN+i];if((v==0||v==1)&&Math.hypot(i-x,j-y)<=3)return true}return false} // 基地離水面直線距離<=96px
 tile(x,y){if(Math.hypot(x-CR,y-CR)>CR)return -1;const a=x/32|0,b=y/32|0;if(a<0||b<0||a>=GN||b>=GN)return -1;const t=this.g[b*GN+a];return t==7?0:t}
 near(px,py,f){const tx=px/32|0,ty=py/32|0;for(let r=0;r<GN;r++){const c=[];for(let y=ty-r;y<=ty+r;y++)for(let x=tx-r;x<=tx+r;x++)if(Math.max(Math.abs(x-tx),Math.abs(y-ty))==r&&x>=0&&y>=0&&x<GN&&y<GN&&f(this.g[y*GN+x],x,y))c.push([x*32+16,y*32+16]);if(c.length)return c[R()*c.length|0]}return null}
 addP(p,team){p.game=this;p.team=team;p.lives={plane:PLANE_UP,heli:3,ship:3};p.unit=0;p.in={};p.rs=0;p.kills=0;p.dc=0;this.players.set(p.id,p);this.lg(['j',p.id,team,p.name]);if(!p.fake)this.hello()}
 hello(){if(this.emit)this.emit({t:'room',map:this.g.join(''),mode:this.replay&&this.mode=='solo'?'watch':this.mode,nt:this.nt,ci:this.ci,ds:this.ds,dn:this.dn})}
 add(type,team,x,y,o){const d=DEF[type]||{};const e={id:this.nid++,type,team,x,y,a:0,hp:d.hp||1,cd:0,L:d.L,...o};this.ents.push(e);return e}
 spawnFor(ty,t){const h=this.home[t],j=s=>(R()-.5)*s,sh=ty=='ship';let p;
  if(ty=='base')p=h;else if(ty=='plane'||ty=='heli')p=[h[0]+j(48),h[1]+j(48)];
  else for(let k=0;k<30;k++){p=this.near(h[0]+j(sh?640:320),h[1]+j(sh?640:320),sh?v=>v==0||v==1:v=>v==2||v==4||v==5)||[h[0],h[1]];if(this.free(p[0],p[1],sh?40:44))break} // 避開基地(48px)與其他地面/海面單位
  const e=this.add(ty,t,p[0],p[1],{a:Math.atan2(CR-p[1],CR-p[0])});
  e.w={plane:['aam','agm'],heli:['bomb','agm'],tank:['tk'],aa:['aa'],ship:['torp','aa','gun'].sort(()=>R()-.5).slice(0,2)}[ty]||[];if(ty=='ship')e.w.sort(byMain);
  if(ty=='plane'){e.spd=1;e.sc=0}if(ty=='ship'){e.ss=0;e.sk=0} // 艦艇玩家航速檔位ss(-2~3，每檔15px/秒)、sk=加減速計時
  if(ty=='plane'||ty=='heli')e.ammo=10;
  e.cd=Math.max(0,...e.w.map(w=>w=='bomb'?24:WP[w].cd)); // 新生單位武器冷卻=發射後冷卻(按Space開始不會立刻發射)
  if(e.type=='ship'&&e.w.includes('torp'))e.cdt=WP.torp.cd;
  return e}
 // ---- 單人戰(coop)操作紀錄：同種子+同基因+玩家操作(加入/離開/輸入變化/佈署/返航)依tick重放，即可重現整場 ----
 lg(a){if(this.rec&&this.mode=='solo'&&!this.over)this.el.push([this.tk,...a])}
 gunTog(p){for(const e of this.ents)if(!e.dead&&e.owner==p.id&&hasGun(e))e.gl=!e.gl}
 gunMode(p){this.lg(['g',p.id]);this.gunTog(p)}
 gunStep(e){let r=e.gr||0;if(e.owner){if(!e.gl){e.gd=e.gd||1;r+=e.gd*GW;if(Math.abs(r)>=GARC)e.gd=r>0?-1:1}}
  else{const t=this.nr(e,WP[mainW(e)].h,WP[mainW(e)].rg),w=t?wrapA(Math.atan2(t.y-e.y,t.x-e.x)-e.a-Math.PI):0;r+=Math.max(-GW,Math.min(GW,Math.max(-GARC,Math.min(GARC,w))-r))}
  e.gr=Math.max(-GARC,Math.min(GARC,r))}
 setIn(p,i){const o=p.in||{};if(o.tn!=i.tn||o.th!=i.th||!!o.f1!=i.f1||!!o.f2!=i.f2)this.lg(['i',p.id,i.tn,i.th,+i.f1,+i.f2]);p.in=i}
 rtbOf(p){this.lg(['r',p.id]);const u=this.ents.find(e=>e.id==p.unit&&!e.dead);if(u)u.rtb=1}
 drop(p){this.lg(['l',p.id]);this.players.delete(p.id);for(const e of this.ents)if(e.owner==p.id)e.dead=1}
 finish(){if(this.rec&&this.mode=='solo'&&!this.logged&&this.aiOn){this.logged=1;saveLog(this)}} // 玩家全離開但戰鬥未結束：只要曾佈署過也存檔
 rapply(v){const[,k,id,a,b,c,d]=v;let p=this.fp.get(id);
  if(k=='j'){p={id,name:b,fake:1};this.fp.set(id,p);this.addP(p,a);return}
  if(!p)return;if(k=='l'){this.drop(p)}else if(k=='i')p.in={tn:a,th:b,f1:!!c,f2:!!d};else if(k=='d')this.deploy(p,a,b);else if(k=='r')this.rtbOf(p);else if(k=='g')this.gunTog(p)}
 deploy(p,ty,ld){this.lg(['d',p.id,ty,ld]);const c=cur;cur=this.rng;try{this._dep(p,ty,ld)}finally{cur=c}}
 _dep(p,ty,ld){if(this.mode=='watch'||!this.started||this.over||!(ty in p.lives)||p.lives[ty]<1)return;
  const cur=this.ents.find(e=>e.owner==p.id&&!e.dead),h=this.home[p.team];
  if(cur){if(D(cur.x,cur.y,h[0],h[1])>(cur.type=='ship'?128:96))return;cur.dead=1} // 基地96px(艦艇128px)內可回收並更換佈署(補給)
  const e=this.spawnFor(ty,p.team);e.owner=p.id;e.ai=0;
  if(ty=='ship'){const w=[...new Set(ld)].filter(x=>['torp','aa','gun'].includes(x)).slice(0,2);e.w=(w.length==2?w:['torp','aa']).sort(byMain)}
  p.unit=e.id;this.aiOn=1}
 tick(){
  if(this.rl)while(this.ri<this.rl.length&&this.rl[this.ri][0]<=this.tk)this.rapply(this.rl[this.ri++]); // 重播：本tick開始前套用已記錄的玩家操作
  if(this.started&&!this.over&&!(this.stopAt!=null&&this.tk>=this.stopAt)){const c=cur;cur=this.rng;try{this.tk++;this.step();if(this.rec)this.sample()}finally{cur=c}}
  if(this.over&&this.rec&&!this.logged){this.logged=1;saveLog(this)}this.snap()}
 sim(max){const c=cur;cur=this.rng;try{while(!this.over&&this.tk<(max||12000)){this.tk++;this.step();this.ev.length=0}}finally{cur=c}return this} // 無頭快速模擬(訓練用)
 sample(){if(this.tk%100)return;this.smp.push([this.tk,this.team.map((T,t)=>{const c={},b=this.ents.find(e=>e.team==t&&e.type=='base');for(const e of this.ents)if(e.team==t)c[e.type]=(c[e.type]||0)+1;
  return[this.air[t]|0,b?b.hp:0,c.tank|0,c.aa|0,c.ship|0,c.plane|0,c.heli|0,this.out[t]]})])} // 每5秒一筆戰況摘要
 step(){
  if(this.mode=='watch'&&!this.allAggr&&this.team.every((T,t)=>this.out[t]||T.lives.ship<=0)&&!this.ents.some(e=>e.type=='ship'&&!e.dead)){this.allAggr=1;this.team.forEach(T=>{T.st=0})} // 所有陣營艦艇庫存與場上皆已耗盡→全體改為積極混戰(不可逆)
  this.team.forEach((T,ti)=>{if(this.tk%(this.mode=='watch'&&this.tk>100?T.G.spawn:20)==1&&!this.out[ti])for(const ty in T.cap){const n=this.ents.filter(e=>e.team==ti&&e.type==ty).length;if(ty=='heli'&&T.hq&&T.hq.length)continue;
   if(n<T.cap[ty]&&T.lives[ty]>n){const e=this.spawnFor(ty,ti);e.ai=1;e.ammo=ty=='heli'||ty=='plane'?10:1e9}}}); // AI戰鬥機與直升機各帶10發空對地飛彈(戰鬥機保留aam+agm兩種武器)
  this.team.forEach((T,ti)=>{while(T.hq&&T.hq.length&&T.hq[0]<=this.tk){T.hq.shift();if(!this.out[ti]&&T.lives.heli>this.ents.filter(x=>x.team==ti&&x.type=='heli').length){const e=this.spawnFor('heli',ti);e.ai=1;e.ammo=10}}}); // 補給：返航消失2秒後以新機出發
  this.sc=this.team.map((T,t)=>T.st==2?this.ents.filter(x=>x.team==t&&x.type=='plane'&&!x.dead).map(x=>x.id).sort((a,b)=>a-b).slice(0,T.scoutN):null); // 消極型：偵查機名單
  this.fl=this.team.map((T,t)=>T.st==1&&!this.out[t]?this.fleetOf(t):null); // 艦隊戰：艦隊資訊
  this.sth=this.team.map((T,t)=>this.out[t]?null:this.shipThreat(t));this.autoHeli(); // 基地遭敵艦轟擊→庫存直升機自動出動
  this.cu=this.team.map((T,t)=>{if(this.out[t])return null; // 營救事件：基地受襲→名單鎖定5秒，期滿清除並重新判斷
   if(T.rs&&this.tk<T.rs.until)return T.rs.m;T.rs=null;const m=this.callups(t);if(m&&m.size)T.rs={until:this.tk+EVENT_TK,m};return m});
  this.assignEscorts();this.playerEscort(); // 艦艇常設護航：直升機1架+50%機率鄰近戰鬥機1架
  for(const e of this.ents.slice())this.upd(e);
  this.ents=this.ents.filter(e=>!e.dead);this.check()}
 upd(e){if(e.dead||e.type=='bridge')return;if(e.type=='ship'){e.trn=e.pa!=null&&e.a!=e.pa;e.pa=e.a;if(hasGun(e))this.gunStep(e)} // trn：艦艇上一tick有轉向
   // 橋為靜態中立實體，不需更新
  if(e.ai&&e.team==1&&this.mode=='solo'&&!this.aiOn)return;if(e.cd>0)e.cd--;if(e.cda>0)e.cda--;if(e.cdt>0)e.cdt--;e.sv=0;
  if(PROJ.includes(e.type))return this.proj(e);
  if(e.type=='b')return this.bomb(e);
  if(e.owner){const p=this.players.get(e.owner);if(p)this.ctl(e,p.in)}else this.ai(e)}
 free(x,y,r){return!this.ents.some(o=>!o.dead&&(o.L=='l'||o.L=='s')&&DEF[o.type]&&o.type!='bridge'&&D(x,y,o.x,o.y)<r)}
 others(e){return[...this.players.values()].some(q=>q.id!=e.owner&&q.unit>0)} // 房內是否有其他正在操控單位的玩家
 shipPath(e,h){ // 艦艇回航：在水域格上以BFS找出通往基地88px內的路線
  const N=GN,par=new Int32Array(N*N).fill(-2),s0=(e.y/32|0)*N+(e.x/32|0),q=[s0];par[s0]=-1;let end=-1;
  for(let k=0;k<q.length;k++){const c=q[k],x=c%N,y=c/N|0;if(D(x*32+16,y*32+16,h[0],h[1])<=96){end=c;break}
   for(const[dx,dy]of[[1,0],[-1,0],[0,1],[0,-1]]){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=N||Y>=N)continue;const j=Y*N+X,v=this.g[j];if(par[j]!=-2||!(v==0||v==1||v==6))continue;par[j]=c;q.push(j)}}
  if(end<0)return null;const path=[];for(let c=end;c>=0;c=par[c])path.push([c%N*32+16,(c/N|0)*32+16]);return path.reverse()}
 goHome(e){const h=this.home[e.team];if(D(e.x,e.y,h[0],h[1])<=(e.type=='ship'?128:24)){e.dead=1;const q=this.players.get(e.owner);if(q)q.unit=0;if(e.ai&&e.type=='heli'&&!e.auto&&!e.pe){const Tm=this.team[e.team];(Tm.hq=Tm.hq||[]).push(this.tk+40)}return} // 回到基地→收回(不扣UP)
  let tx=h[0],ty=h[1];
  if(e.type=='ship'){if(!e.path||--e.pc<=0){e.path=this.shipPath(e,h);e.pc=60}
   if(e.path){while(e.path.length>1&&D(e.x,e.y,e.path[0][0],e.path[0][1])<20)e.path.shift();tx=e.path[0][0];ty=e.path[0][1]}}
  let ta=Math.atan2(ty-e.y,tx-e.x);const s=DEF[e.type].sp*3;
  if(e.ai&&e.L=='a'){const av=this.aaAvoid(e);if(av!=null)ta=av} // AI返航也繞開敵方對空炮
  e.a=turn(e.a,ta,tr(e,.12));
  if(!this.move(e,s))for(const o of[.7,-.7,1.4,-1.4]){const a0=e.a;e.a=ta+o;if(this.move(e,s))break;e.a=a0}}
 deepBow(e){const c=Math.cos(e.a),s=Math.sin(e.a);let n=0; // 船頭32×32px四角全在深海→進入深海；全不在→進入淺海；跨界時維持原狀態
  for(const[f,l]of[[-8,-16],[-8,16],[24,-16],[24,16]])if(this.tile(e.x+c*f-s*l,e.y+s*f+c*l)===0)n++;
  if(n==4)e.dp=1;else if(!n)e.dp=0;return e.dp}
 shipSpd(e,th){ // 艦艇航速非即時：每滿1/3秒航速+/-15px/秒；淺海上限45、深海60px/秒，超速進入淺海會自動減速
  const cap=this.deepBow(e)?4:3;let d=th;if(e.ss>cap)d=-1;else if(d>0&&e.ss>=cap)d=0;
  if(d!=e.sq){e.sq=d;e.sk=0}if(d){e.sk+=3;if(e.sk>=20){e.sk-=20;e.ss=Math.max(-2,Math.min(4,e.ss+d))}}
  if(e.ss)this.move(e,e.ss*.75)} // 每檔.75px/tick=15px/秒
 slowTurn(e,mv,base){ // 緩慢轉向(玩家)：按住→前延遲×1/6，之後×2/3；放開→延遲內續轉×1/6，然後回正(停止轉向)。換方向視為重新按下
  const D=TURN_DLY[e.type]||0,K=TURN_K[e.type]||[1,1,1],r=tr(e,base);const sg=e.type=='ship'&&e.ss<0?-1:1; // 倒車時水流反向作用於舵：左舵→艦首右偏、艦尾往左後方
  if(!D){if(mv)e.a+=sg*mv*r;return}
  if(mv&&!(e.type=='ship'&&e.td&&mv!=e.td)){ // 艦艇反向打舵：必須先經過「回正」(走下方放開舵的分支)才會轉向另一側
   if(mv!=e.td){e.td=mv;e.th=0}e.th=(e.th||0)+1;e.tt=0;e.a+=sg*mv*r*(e.th<=D?K[0]:K[1])}
  else if(e.td){if((e.tt=(e.tt||0)+1)<=D)e.a+=sg*e.td*r*K[2];else{e.td=0;e.th=0;e.tt=0}}}
 ctl(e,i){const mv=i.tn;if(i.th)e.mv=i.th>0?1:0;
  if(e.type=='ship'&&e.w.includes('aa')&&!((i.f1&&e.w[0]=='aa')||(i.f2&&e.w[1]=='aa'))&&this.nr(e,'a',144))this.fire(e,'aa',1); // 艦艇對空炮：144px內偵測到敵機自動發射；與手控共用同一個冷卻(e.cda)，手控時由玩家發射
  if(e.type!='plane'&&e.rtb){if(mv)e.rtb=0;else{e.td=e.th=e.tt=0;this.goHome(e);return}}
  if(e.type=='plane'){ // 起飛速度1；按住W/↑每1秒+1(最高3)、按住S/↓每1秒-1(最低1)，放開則維持現速；回航中自動每1秒-1(最低1)
   if(mv)e.rtb=0;
   if(e.rtb){const h=this.home[e.team];e.a=turn(e.a,Math.atan2(h[1]-e.y,h[0]-e.x),tr(e,.12));if(D(e.x,e.y,h[0],h[1])<=24){e.dead=1;const q=this.players.get(e.owner);if(q)q.unit=0;return}}
   else this.slowTurn(e,mv,.12);
   const th=e.rtb?0:i.th,ab=th>0,np=ab&&!e.pw;e.pw=ab; // np：本tick剛按下W/↑
   if(e.bt>0){if(!ab||--e.bt<=0){e.bt=0;e.bc=80}}else if(e.bc>0)e.bc--;else if(np&&e.spd>=3)e.bt=160; // 加力燃燒：速度3且冷卻完成時按下W/↑才觸發；持續8秒(160tick)(需持續按住)，冷卻4秒(80tick)
   const cap=e.bt>0?4:3;if(e.spd>cap)e.spd=cap;
   const dir=e.rtb?-1:th;if(dir){if(++e.sc>=SPD_TK){e.sc=0;e.spd=Math.max(1,Math.min(cap,e.spd+dir))}}else e.sc=0; // 加減速非即時：持續按住滿1秒才變動1級(回航自動減速同)
   this.move(e,e.spd*3)}
  else{if(e.type=='tank'){if(mv)e.a+=mv*tr(e,.06)}else this.slowTurn(e,mv,e.type=='ship'?.07:.12);if(e.type=='ship')this.shipSpd(e,i.th);else if(e.mv)this.move(e,DEF[e.type].sp*3)}
  if(i.f1)this.fire(e,e.w[0]);if(i.f2&&e.w[1])this.fire(e,e.w[1])}
 move(e,s){if(e.type=='ship'&&!e.owner&&!e.rtb&&s>=2.25&&this.deepBow(e))s=3; // AI艦艇深海60px/秒(無加減速延遲)；返航維持原速
  let nx=e.x+Math.cos(e.a)*s,ny=e.y+Math.sin(e.a)*s;const q=wrap(nx,ny);nx=q[0];ny=q[1];const t=this.tile(nx,ny);
  if(e.L=='s'){if(!(t==0||t==1||t==6))return false;
   const k=s<0?-20:20,u=this.tile(nx+Math.cos(e.a)*k,ny+Math.sin(e.a)*k);if(u>=2&&u!=6)return false} // 前進查艦首、倒船查艦尾，不可插入陸地
  if(e.L=='l')for(const[a,b]of[[0,0],[14,0],[-14,0],[0,14],[0,-14]]){const u=this.tile(nx+a,ny+b);if(!(u==2||u==4||u==5||u==6))return false}
  if(e.L!='a')for(const o of this.ents){if(o===e||o.dead||o.L!=e.L||!DEF[o.type]||o.type=='bridge')continue;const sh=e.type=='ship'&&o.type=='ship',r=o.type=='base'?40:34,dn=sh?shipGap(nx,ny,e.a,o):D(nx,ny,o.x,o.y);if(dn<r&&dn<(sh?shipGap(e.x,e.y,e.a,o):D(e.x,e.y,o.x,o.y)))return false} // 地面/海面單位彼此不可重疊
  e.x=nx;e.y=ny;e.sv=s;return true} // 坦克不進山區(並保持距離)：上方檢查中心與四方向14px
 nr(e,h,m,arc){let b=null,bd=m;for(const x of this.ents)if(!x.dead&&DEF[x.type]&&x.team>=0&&x.team!=e.team&&h.includes(x.L)){const d=D(x.x,x.y,e.x,e.y);if(d<bd&&(!arc||adif(Math.atan2(x.y-e.y,x.x-e.x),e.a)<=arc)){bd=d;b=x}}return b}
 fire(e,w,au,ft){const ck=e.type=='ship'&&w=='aa'?'cda':e.type=='ship'&&w=='torp'?'cdt':'cd';if(e[ck]>0)return; // 艦艇對空炮用獨立冷卻cda(自動/手控共用)；ft=指定目標(自衛反擊)
 
  if(w=='bomb'){e.cd=24;const s=e.sv||0;this.add('b',e.team,e.x,e.y,{vx:Math.cos(e.a)*s,vy:Math.sin(e.a)*s,life:12,L:'a',ow:e.owner});this.ev.push([1,e.x,e.y]);return}
  const pl=w=='agm'&&(e.type=='plane'||e.type=='heli');if(pl&&!(e.ammo>0))return;
  const P=WP[w],tg=ft||this.nr(e,P.h,P.lk,e.type=='plane'||e.type=='heli'?PI/3:0);if(e.ai&&!tg)return;
   const sh=e.type=='ship',gun=sh&&w==mainW(e),brg=tg?Math.atan2(tg.y-e.y,tg.x-e.x):null;
   e[ck]=P.cd*(e.ai&&this.mode=='watch'?2:1);if(pl){e.ammo--;e.lf=tg&&tg.id}if(e.ai)e.ct=0; // 已追上並開火→重置追擊計時
  if(e.ai&&e.type=='ship'&&w!='aa'&&tg){if(e.lt!=tg.id){e.lt=tg.id;e.sf=0}e.lw=w;if(++e.sf>=5&&!e.rp)this.rePos(e,tg)} // 連續鎖定同一目標5發未命中→換方位
   const aim=sh&&w=='aa'&&(au||e.ai)&&brg!=null; // 自動對空飛彈：直接朝敵機發射，360°無死角
   if(gun&&!aim)e.ff=this.tk;
   const a=aim?brg:gun?gunA(e):sh?e.a:(e.ai||au)&&tg?brg:e.a,mx=gun&&!aim?e.x-Math.cos(e.a)*GPV:e.x,my=gun&&!aim?e.y-Math.sin(e.a)*GPV:e.y,ml=gun?16:sh?24:16;if(e.ai&&e.type=='aa')e.a=a;
  {let a2=a,t2=tg&&tg.id;if(e.ai&&tg&&R()<this.missOf(e,w,P)){t2=null;a2+=(R()<.5?-1:1)*(.3+R()*.4)} // AI命中率約80%：20%機率偏離且不追蹤
  this.add(P.k,e.team,mx+Math.cos(a)*ml,my+Math.sin(a)*ml,{a:a2,P,rg:P.rg-(P.k=='m'||P.k=='r'?R()*32:0),tg:t2,L:P.k=='t'?'s':'a',ow:e.owner,sid:e.id})};this.ev.push([1,e.x,e.y])}
 proj(e){const P=e.P,t=this.ents.find(x=>x.id==e.tg&&!x.dead);
  if(t&&(e.type=='m'||e.type=='t'))e.a=turn(e.a,Math.atan2(t.y-e.y,t.x-e.x),e.type=='t'?TTR:MTR); // 只有對空飛彈(m，轉向效率=戰鬥機)與魚雷(t，=艦艇)會追蹤；坦克炮/對陸炮(g)與對地飛彈(r)為直線發射
  const s=P.sp*3;e.x+=Math.cos(e.a)*s;e.y+=Math.sin(e.a)*s;e.rg-=s;const q=wrap(e.x,e.y);e.x=q[0];e.y=q[1];
  const h=this.ents.find(x=>!x.dead&&DEF[x.type]&&x.team!=e.team&&P.h.includes(x.L)&&hullD(x,e.x,e.y)<(x.type=='base'?24:SHR));
  if(h){if(e.sid){const sh=this.ents.find(x=>x.id==e.sid);if(sh&&sh.lt==h.id)sh.sf=0}this.hit(h,1,e.ow);e.dead=1;this.ev.push([0,e.x,e.y]);return}
  const tl=this.tile(e.x,e.y);
  if(e.rg<=0||(e.type=='t'&&tl>=2&&tl!=6)||(tl==3&&P.h.includes('l'))){e.dead=1;this.ev.push([0,e.x,e.y])}} // 魚雷碰陸地爆炸，橋下通過
 bomb(e){e.x+=e.vx;e.y+=e.vy;e.vx*=.88;e.vy*=.88;const q=wrap(e.x,e.y);e.x=q[0];e.y=q[1];
  if(--e.life<=0){e.dead=1;this.ev.push([0,e.x,e.y]);for(const x of this.ents)if(!x.dead&&DEF[x.type]&&x.team!=e.team&&x.L!='a'&&hullD(x,e.x,e.y)<(x.type=='base'?58:48))this.hit(x,2,e.ow)}} // 炸彈一發2HP
 hit(e,d,ow){if(e.dead)return;if(e.type=='ship'&&e.trn&&R()<.4){this.ev.push([3,e.x,e.y]);return} // 艦艇轉彎中中彈：40%機率判定閃避，不扣HP
  e.hp-=d;this.ev.push([2,e.x,e.y]);if(e.hp>0){if(this.esc&&e.type=='ship'&&e.ai&&!(this.fl&&this.fl[e.team])&&!(e.cv>this.tk))e.cv=this.tk+EVENT_TK;return} // AI艦艇受攻擊(未沉)→啟動掩護事件5秒：後撤，護航空軍趕來掩護
 e.dead=1;this.ev.push([0,e.x,e.y,1]);if(e.type=='bridge'){this.g[e.ti]=1;return} // 橋被炸毀→變回淺海
  const o=e.owner&&this.players.get(e.owner),pl=o||(e.ps&&this.players.get(e.ps));(pl?pl.lives:this.team[e.team].lives)[e.type]--;if(o){o.unit=0;o.dc=(o.dc||0)+1} // e.ps：自動出動的直升機，損失算在出動的玩家庫存
  const k=ow&&this.players.get(ow);if(k)k.kills++}
 ai(e){const T=e.type;if(T=='base')return;
  for(const w of e.w){if(w=='bomb'){if(this.nr(e,'ls',24))this.fire(e,w)}else if(T=='aa'||T=='plane'||T=='heli'||w=='aa')this.fire(e,w)} // 坦克/艦艇的主炮、魚雷改由defend()先轉向再開火
  if(T=='aa')return;
  if(e.pe&&!this.ents.some(x=>x.id==e.pe&&!x.dead))e.rtb=1; // 玩家護航機：被護航的艦艇不在了→返航
   if(T=='heli'&&e.ammo<=0)e.rtb=1; // AI直升機對地飛彈打完(10發)→返航補給
  if(e.rtb){if(e.sup)this.endSupport(e);this.goHome(e);return}
  if(T=='heli'&&e.auto){const th=this.sth&&this.sth[e.team];if(!th){e.rtb=1;this.goHome(e);return} // 敵艦退出/被擊沉→返航
   e.a=turn(e.a,Math.atan2(th.y-e.y,th.x-e.x),tr(e,.3));if(!this.move(e,DEF.heli.sp*3))e.a+=1;return} // 直撲轟擊基地的敵艦(同隊共同鎖定最接近基地者)，進入空對地飛彈射程即開火
  const stg=this.team[e.team].st||0;
  if(T=='plane'||T=='heli')return this.aiAir(e,stg);
  if(T=='ship'&&e.cv>this.tk&&this.retreat(e))return; // 掩護事件：受攻擊的艦艇後撤
  const th=this.rescueOf(e); // 營救事件：基地受襲被派遣的單位，不受敵方砲火(坦克射程)限制
  if(T=='ship'&&e.rp&&this.reposition(e))return; // 連續5次未命中→移動換攻擊方位
  if(!th&&T=='ship'&&e.w.includes('gun')&&this.siege(e,true,stg==2?this.gn(e).opp:0))return; // 對陸炮艦艇：避開坦克射程；積極/艦隊型遠距猛攻基地
  if(this.defend(e))return; // 射程內有敵人→自衛反擊
  if(th){if(T=='tank')this.steer(e,th.x,th.y);else{const w=this.pathTo(e,[th.x,th.y]);this.steer(e,w[0],w[1])}return}
  if(T=='tank'&&this.guard(e))return; // 敵艦逼近基地→坦克主動前出防守
  if(T=='ship'&&stg==1&&this.fl&&this.fl[e.team])return this.aiFleet(e);
  if(this.tk%30==e.id%30||e.ta==null)e.ta=R()*6.283; // 坦克/其他艦艇：隨機巡行
  e.a=turn(e.a,e.ta,tr(e,.3));if(!this.move(e,DEF[T].sp*3))e.ta=R()*6.283}
 // 自衛反擊：坦克/艦艇(主炮、魚雷)射程rg內有敵人→停止移動並轉向，砲口對準(誤差<.2rad)後才開火。同一目標纏鬥超過12秒(可能被山擋住)則暫停6秒
 defend(e,nt){if(e.type!='tank'&&e.type!='ship')return false;if(e.dis>this.tk)return false;
  let b=null,bw=null,bd=1e9;
  for(const w of e.w){if(w=='aa')continue;const P=WP[w],t=this.nr(e,P.h,P.rg);if(t){const d=D(t.x,t.y,e.x,e.y);if(d<bd){bd=d;b=t;bw=w}}}
  if(!b){e.eng=0;return false}
  e.eng=(e.eng||0)+1;if(!nt&&e.eng>this.gn(e).eng){e.eng=0;e.dis=this.tk+this.gn(e).dis;return false}
  const br=Math.atan2(b.y-e.y,b.x-e.x),gn=bw=='gun'&&e.type=='ship',ta=gn?br+(wrapA(e.a-br)>=0?1:-1)*Math.PI/2:br;e.a=turn(e.a,ta,tr(e,e.type=='ship'?.07:.12));
  if(gn||adif(e.a,ta)<.2)this.fire(e,bw,0,b);
  return true}
 // 對陸炮艦艇：1.絕不進入敵方坦克射程(+48px緩衝)，已在範圍內則立刻退出 2.(atk)尋找敵基地並停在「對陸炮射程內的最遠安全水域」猛攻
 siege(e,atk,opp){const G=this.gn(e),rt=WP.tk.rg+G.tkBuf,tn=this.ents.filter(x=>!x.dead&&x.type=='tank'&&x.team>=0&&x.team!=e.team);
  let dg=null,dd=rt;for(const t of tn){const d=D(t.x,t.y,e.x,e.y);if(d<dd){dd=d;dg=t}}
  if(dg){this.steer(e,e.x*2-dg.x,e.y*2-dg.y);return true}
  if(!atk)return false;
  let b=null,bd=1e9;for(const x of this.ents)if(!x.dead&&x.type=='base'&&x.team>=0&&x.team!=e.team){const d=D(x.x,x.y,e.x,e.y);if(d<bd){bd=d;b=x}}
  if(!b||(opp&&bd>opp))return false; // opp：消極型只在敵基地720px內「有機會」時才出手
  if(bd<=G.hold){if(!this.defend(e,1))e.a=turn(e.a,Math.atan2(b.y-e.y,b.x-e.x),tr(e,.07));return true} // 已在射程內：停船、轉向、開火
  const bad=!e.stn||e.sb!=b.id||tn.some(t=>D(t.x,t.y,e.stn[0],e.stn[1])<rt);
  if(bad&&!(e.stt>this.tk)){e.stn=this.station(e,b,tn,rt);e.sb=b.id;e.stt=this.tk+(e.stn?0:60)}
  if(!e.stn)return false;
  if(D(e.x,e.y,e.stn[0],e.stn[1])<=110){this.steer(e,e.stn[0],e.stn[1]);return true}
  const w=this.pathTo(e,e.stn);this.steer(e,w[0],w[1]);return true}
 // 攻擊陣位：距敵基地300~425px的水域格(對陸炮射程480)，避開敵坦克射程與友艦，越遠越好
 station(e,b,tn,rt){const G=this.gn(e),bx=b.x/32|0,by=b.y/32|0,al=this.ents.filter(x=>x!==e&&!x.dead&&x.type=='ship');let best=null,bs=-1e9;
  for(let y=Math.max(0,by-15);y<=Math.min(GN-1,by+15);y++)for(let x=Math.max(0,bx-15);x<=Math.min(GN-1,bx+15);x++){const v=this.g[y*GN+x];if(v!=0&&v!=1)continue;
   const px=x*32+16,py=y*32+16,db=D(px,py,b.x,b.y);if(db<G.stMin||db>G.stMax)continue;
   if(tn.some(t=>D(px,py,t.x,t.y)<rt)||al.some(q=>D(px,py,q.x,q.y)<56))continue;
   const sc=db-.05*D(px,py,e.x,e.y);if(sc>bs){bs=sc;best=[px,py]}}
  return best}
 // 坦克積極防守：敵艦進入己方基地560px內，坦克(距基地640px內)主動向其靠近，進入240px射程後由defend()轉向開火
 guard(e){const G=this.gn(e),h=this.home[e.team];if(D(e.x,e.y,h[0],h[1])>G.leash)return false;let th=null,bd=G.guardR;
  for(const x of this.ents)if(!x.dead&&x.type=='ship'&&x.team>=0&&x.team!=e.team&&!this.out[x.team]){const d=D(x.x,x.y,h[0],h[1]);if(d<bd){bd=d;th=x}}
  if(!th)return false;this.steer(e,th.x,th.y);return true}
 // 消極型基地防衛：敵人進入打擊距離(艦炮520/坦克、飛機300px)→最多派4個「相剋優勢或同兵種」單位，優先序依co排列
 callups(t){const G=this.team[t].G,b=this.ents.find(x=>!x.dead&&x.type=='base'&&x.team==t);if(!b)return null;let th=null,bd=1e9;
  for(const x of this.ents){if(x.dead||x.team<0||x.team==t||this.out[x.team])continue;
   const r={ship:x.w&&x.w.includes('gun')?G.callShip:0,tank:G.callGround,plane:G.callGround,heli:G.callGround}[x.type];if(!r)continue;
   const d=D(x.x,x.y,b.x,b.y);if(d<=r&&d<bd){bd=d;th=x}}
  const T0=this.team[t];if(!th){T0.cth=null;return null}
  if(T0.cth!=th.id){T0.cth=th.id;T0.cn=1+(R()*2|0)} // 每次新的來犯敵軍，隨機決定調派1~2個單位
  const co={ship:['heli','plane','ship','tank'],tank:['heli','plane','tank','ship'],plane:['plane'],heli:['plane']}[th.type]; // 直升機/飛機對艦、坦克有優勢；戰鬥機剋飛機與直升機
  const ok=u=>u.type=='tank'?th.L!='a':u.type=='ship'?(th.type=='ship'?u.w.includes('torp'):th.type=='tank'&&u.w.includes('gun')):u.type=='heli'?th.L!='a'&&u.ammo>0:th.L=='a'||u.ammo>0;
  const c=this.ents.filter(u=>!u.dead&&u.ai&&!u.owner&&!u.auto&&u.team==t&&!u.rtb&&co.includes(u.type)&&ok(u)).sort((p,q)=>D(p.x,p.y,th.x,th.y)-D(q.x,q.y,th.x,th.y)).slice(0,T0.cn); // 玩家操控中的單位(owner)不調派；相剋或同兵種中就近優先
  const m=new Map();for(const u of c)m.set(u.id,th);return m}
 // 基地遭敵艦轟擊：敵方有對陸炮的艦艇進入己方基地「對陸砲射程+30px」內，回傳最接近基地者
 shipThreat(t){const b=this.ents.find(x=>!x.dead&&x.type=='base'&&x.team==t);if(!b)return null;let th=null,bd=WP.gun.rg+30;
  for(const x of this.ents)if(!x.dead&&x.type=='ship'&&x.team>=0&&x.team!=t&&!this.out[x.team]&&x.w&&x.w.includes('gun')){const d=D(x.x,x.y,b.x,b.y);if(d<bd){bd=d;th=x}}
  return th}
 // 自動出動：有敵艦轟擊基地、且尚有未佈署的直升機庫存(AI陣營=陣營庫存；玩家陣營=玩家個人庫存)→每秒出動1架，同隊最多2架
 autoHeli(){if(this.tk%20!=2)return;this.team.forEach((T,t)=>{if(!this.sth[t])return;
  const hs=this.ents.filter(x=>!x.dead&&x.team==t&&x.type=='heli');if(hs.filter(x=>x.auto).length>=2)return;
  const pl=[...this.players.values()].filter(p=>p.team==t&&p.lives);let ps=null,st=0;
  if(pl.length){for(const p of pl){const n=p.lives.heli-hs.filter(x=>x.owner==p.id||x.ps==p.id).length;if(n>0){ps=p;st=n;break}}}
  else st=T.lives.heli-hs.filter(x=>!x.owner&&!x.ps).length;
  if(st<=0)return;const e=this.spawnFor('heli',t);e.ai=1;e.auto=1;e.ammo=10;if(ps)e.ps=ps.id})}
 // 艦艇換位：以目標為圓心、維持原距離(不超過武器射程)，將攻擊方位至少轉45°(45~180°擇可行水域、避開敵坦克射程)
 rePos(e,t){const d=Math.max(90,Math.min(D(e.x,e.y,t.x,t.y),WP[e.lw].rg-40)),th=Math.atan2(e.y-t.y,e.x-t.x),rt=WP.tk.rg+this.gn(e).tkBuf,
   tn=this.ents.filter(x=>!x.dead&&x.type=='tank'&&x.team>=0&&x.team!=e.team),s0=R()<.5?1:-1;e.sf=0;
  for(const dg of[45,60,75,90,120,150,180])for(const sg of[s0,-s0]){const a=th+sg*dg*PI/180,px=t.x+Math.cos(a)*d,py=t.y+Math.sin(a)*d,v=this.tile(px,py);
   if(v!=0&&v!=1)continue;if(tn.some(k=>D(px,py,k.x,k.y)<rt))continue;
   e.rp={x:px,y:py,tid:t.id,until:this.tk+200};return}}
 reposition(e){const r=e.rp,rt=WP.tk.rg+this.gn(e).tkBuf;
  if(this.tk>r.until||D(e.x,e.y,r.x,r.y)<=60||!this.ents.some(x=>x.id==r.tid&&!x.dead)||this.ents.some(x=>!x.dead&&x.type=='tank'&&x.team>=0&&x.team!=e.team&&D(x.x,x.y,e.x,e.y)<rt)){e.rp=null;return false}
  if(D(e.x,e.y,r.x,r.y)<=110)this.steer(e,r.x,r.y);else{const w=this.pathTo(e,[r.x,r.y]);this.steer(e,w[0],w[1])}return true}
 // 營救事件：本單位是否在基地受襲的調派名單中(目標已死則無效)
 rescueOf(e){const m=this.cu&&this.cu[e.team],th=m&&m.get(e.id);return th&&!th.dead?th:null}
 // 艦艇常設護航(非艦隊戰)：每艘AI艦艇綁定最近的閒置己方AI直升機1架；出動時25%機率另綁定700px內最近的戰鬥機1架(護航中的空軍不被其他邏輯收編，艦艇沉沒/空軍損毀則重新配置)
 assignEscorts(){if(!this.esc||this.tk%20!=7)return;
  for(const sh of this.ents){if(sh.dead||sh.type!='ship'||!sh.ai||sh.owner||(this.fl&&this.fl[sh.team]))continue; // 艦隊戰中沿用原本的艦隊護航，不做單艦綁定
   const ok=id=>{const u=id&&this.ents.find(x=>x.id==id&&!x.dead);return!!u&&u.esc==sh.id},pick=(ty,mx)=>{let b=null,bd=mx;for(const u of this.ents)if(!u.dead&&u.type==ty&&u.ai&&!u.owner&&!u.auto&&!u.esc&&!u.cmp&&!(u.nx>this.tk)&&!u.rtb&&u.team==sh.team){const d=D(u.x,u.y,sh.x,sh.y);if(d<bd){bd=d;b=u}}return b};
   if(!ok(sh.eh)){const u=pick('heli',1e9);if(u){u.esc=sh.id;sh.eh=u.id}}
   if(sh.cf==null)sh.cf=R()<.25?1:0;
   if(sh.cf&&!ok(sh.ep)){const u=pick('plane',700);if(u){u.esc=sh.id;sh.ep=u.id}}}}
 // 夜間度(0白天~1黑夜；換日線兩側各90px漸層，公式與index.html的nightK相同)
 nightK(x,y){if(this.dn)return this.dn-1;const t=this.tk/LAP_TK+this.ds,n=Math.floor(t),s=Math.sin(-PI/2+PI*(t-n));return Math.max(0,Math.min(1,.5+(n%2==0?-1:1)*(x-curveX(y,s))/90))}
 // AI偏離率：對空飛彈(aa/aam，P.k=='m')在黑夜區命中率再×0.8(日間80%→夜間64%)，以射手所在位置判定
 missOf(e,w,P){const m=w=='agm'&&e.type=='plane'?PLANE_AGM_MISS:this.gn(e).miss;return P.k=='m'?1-(1-m)*(1-.2*this.nightK(e.x,e.y)):m}
 // 玩家護航：護航模式開啟時，玩家操控艦艇且個人庫存仍有未出動的直升機UP→自動從基地調派1架直升機護航(每艘艦艇最多1架；護航機被擊落/彈藥用盡返航後，庫存仍有UP則再調派；艦艇不在則護航機自動返航；不派戰鬥機隨扈)
 playerEscort(){if(!this.esc||this.mode=='watch'||this.tk%20!=9)return;
  for(const p of this.players.values()){const sh=this.ents.find(x=>!x.dead&&x.owner==p.id&&x.type=='ship');if(!sh||!p.lives)continue;
   if(this.ents.some(x=>!x.dead&&x.type=='heli'&&x.pe==sh.id))continue;
   const out=this.ents.filter(x=>!x.dead&&x.type=='heli'&&(x.owner==p.id||x.ps==p.id)).length;if(p.lives.heli-out<1)continue;
   const e=this.spawnFor('heli',p.team);e.ai=1;e.ammo=10;e.ps=p.id;e.pe=sh.id;e.esc=sh.id;e.nx=1e9;sh.eh=e.id}} // e.ps：損失算玩家庫存；e.nx=1e9：不觸發馳援戰鬥機隨扈
 // 馳援：為護航直升機(e)增派最近的閒置戰鬥機(1000px內)隨扈
 seekCompanion(e){let b=null,bd=1000;for(const u of this.ents)if(!u.dead&&u.type=='plane'&&u.ai&&!u.owner&&!u.auto&&!u.esc&&!u.cmp&&!u.rtb&&u.team==e.team){const d=D(u.x,u.y,e.x,e.y);if(d<bd){bd=d;b=u}}
  if(b){b.cmp=e.id;e.cp=b.id}}
 // 結束馳援(完成/護航對象消失)：解除戰鬥機隨扈
 endSupport(e){e.sup=0;const p=e.cp&&this.ents.find(x=>x.id==e.cp);if(p)p.cmp=0;e.cp=0}
 // 取消馳援：解除隨扈並解除對艦艇的護航綁定，400tick(20秒)內不再被指派，艦艇另找護航
 cancelSupport(e){this.endSupport(e);const s=e.esc&&this.ents.find(x=>x.id==e.esc);if(s&&s.eh==e.id)s.eh=0;e.esc=0;e.nx=this.tk+400}
 // 隨扈戰鬥機：伴飛馳援中的直升機，途中遇敵地面單位同樣先開火再繞行；繞不過則取消馳援
 follow(e,hc){const d=D(e.x,e.y,hc.x,hc.y),to=Math.atan2(hc.y-e.y,hc.x-e.x);
  if(this.transit(e,[hc.x,hc.y],()=>this.cancelSupport(hc)))return;
  e.ta=d>110?to:to+(d>70?PI/3:PI/2)}
 // 行進中遇敵(200px內的敵方地面/海面單位)：有空對地飛彈→先逼近開火(最多40tick)，之後沿切線(±90°/±60°)繞過，落點160px處120px內有其他敵軍則該方向不通；四個方向皆不通(繞不過)→onBlock()取消。回傳true=已設定航向
 transit(e,dest,onBlock){const hs=this.nr(e,'ls',200);if(!hs){e.tf=0;return false}
  if(e.ammo>0&&e.lf!=hs.id&&(e.tf=(e.tf||0)+1)<=40){e.ta=Math.atan2(hs.y-e.y,hs.x-e.x);return true}
  const bo=Math.atan2(hs.y-e.y,hs.x-e.x),bd=this.navAng(e,dest[0],dest[1]),foes=this.ents.filter(x=>!x.dead&&DEF[x.type]&&x.type!='bridge'&&x.team>=0&&x.team!=e.team&&(x.L=='l'||x.L=='s'));
  let best=null,bb=9;for(const a of[bo+PI/2,bo-PI/2,bo+PI/3,bo-PI/3]){const px=e.x+Math.cos(a)*160,py=e.y+Math.sin(a)*160;if(foes.some(x=>D(px,py,x.x,x.y)<120))continue;const k=adif(a,bd);if(k<bb){bb=k;best=a}}
  if(best==null){onBlock();return false}e.ta=best;return true}
  // 世界圈捷徑：飛行單位到目的地直線距離>1280px(世界圈半徑)時，改飛向「穿越圓周再由對側出現」總路程最短的出口點(24個候選方向)，比直飛快才採用
 wrapNav(e,x,y){const d=D(e.x,e.y,x,y);if(d<=CR)return null;let best=null,bl=d;
  for(let k=0;k<24;k++){const a=k*PI/12,px=CR+Math.cos(a)*(CR-6),py=CR+Math.sin(a)*(CR-6),l=D(e.x,e.y,px,py)+D(2*CR-px,2*CR-py,x,y);if(l<bl){bl=l;best=[px,py]}}
  return best?{p:best,len:bl}:null}
 navAng(e,x,y){const w=this.wrapNav(e,x,y),t=w?w.p:[x,y];return Math.atan2(t[1]-e.y,t[0]-e.x)} // 前往(x,y)應朝的航向(含世界圈捷徑)
 effDist(e,x,y){const w=this.wrapNav(e,x,y);return w?w.len:D(e.x,e.y,x,y)} // 有效距離=直飛與穿越圓周中較短者
 // 護航行為：直升機在艦艇100px、戰鬥機在400px範圍內巡弋並攔截附近敵人；艦艇受攻擊(掩護事件)時直撲攻擊者
 guardShip(e,sh){const pl=e.type=='plane',R0=pl?400:100,d=D(e.x,e.y,sh.x,sh.y),to=Math.atan2(sh.y-e.y,sh.x-e.x);
  if(e.sup&&this.transit(e,[sh.x,sh.y],()=>this.cancelSupport(e)))return; // 馳援途中遇敵地面單位：開火→繞行，繞不過取消馳援
  if(sh.cv>this.tk){const f=(pl&&this.nr(sh,'a',600))||this.nr(sh,'ls',600);if(f){e.ta=this.navAng(e,f.x,f.y);return}}
  if(d>R0){e.ta=this.navAng(e,sh.x,sh.y);return}
  const f=this.nr(e,pl?'a':'ls',pl?300:160);
  e.ta=f&&D(f.x,f.y,sh.x,sh.y)<=R0+100?Math.atan2(f.y-e.y,f.x-e.x):to+(d>R0*.6?PI/3:PI/2)}
 // 艦艇後撤：背向560px內最近的敵軍(含空中)
 retreat(e){const f=this.nr(e,'als',560);if(!f)return false;this.steer(e,e.x*2-f.x,e.y*2-f.y);return true}
 gn(e){return this.team[e.team].G} // 該單位所屬陣營的AI基因
 steer(e,tx,ty){const ta=Math.atan2(ty-e.y,tx-e.x),s=DEF[e.type].sp*3;e.a=turn(e.a,ta,tr(e,.12));
  if(!this.move(e,s))for(const o of[.7,-.7,1.4,-1.4]){const a0=e.a;e.a=ta+o;if(this.move(e,s))break;e.a=a0}}
 pathTo(e,h){if(!e.path||--e.pc<=0||!e.ph||D(h[0],h[1],e.ph[0],e.ph[1])>64){e.path=this.shipPath(e,h);e.pc=60;e.ph=[h[0],h[1]]}
  if(e.path){while(e.path.length>1&&D(e.x,e.y,e.path[0][0],e.path[0][1])<20)e.path.shift();return e.path[0]}return h}
 // 地帶判斷：敵陣營領空(基地240px)與敵艦艇對空炮範圍(144px)，m=外加緩衝
 zoneAt(x,y,t,m){for(let k=0;k<this.team.length;k++){if(k==t||this.out[k])continue;const h=this.home[k];if(D(x,y,h[0],h[1])<240+m)return h}
  return this.aaZone(x,y,t,m)}
 // 敵方對空炮範圍：敵陸上對空炮與敵艦艇對空炮的鎖定半徑(144px)+緩衝m，回傳最近的炮位
 aaZone(x,y,t,m){let b=null,bd=WP.aa.lk+m;for(const s of this.ents){if(s.dead||s.team<0||s.team==t||this.out[s.team])continue;if(!(s.type=='aa'||(s.type=='ship'&&s.w&&s.w.includes('aa'))))continue;const d=D(x,y,s.x,s.y);if(d<bd){bd=d;b=[s.x,s.y]}}return b}
 // AI飛機避開敵方對空炮：已在範圍內→直接遠離；前方64px將進入範圍→沿範圍邊緣切線繞開。回傳新航向或null
 aaAvoid(e){const G=this.gn(e),m=G.aaBuf;let z=this.aaZone(e.x,e.y,e.team,m),ins=!!z;
  if(!z)z=this.aaZone(e.x+Math.cos(e.a)*G.look,e.y+Math.sin(e.a)*G.look,e.team,m);
  if(!z)return null;const aw=Math.atan2(e.y-z[1],e.x-z[0]);if(ins)return aw;
  const t1=aw+PI/2,t2=aw-PI/2;return adif(t1,e.a)<adif(t2,e.a)?t1:t2}
 fleetOf(t){const sh=this.ents.filter(x=>x.team==t&&x.type=='ship'&&!x.dead);if(!sh.length)return null;
  let cx=0,cy=0;for(const s of sh){cx+=s.x;cy+=s.y}cx/=sh.length;cy/=sh.length;let r=48;for(const s of sh)r=Math.max(r,D(s.x,s.y,cx,cy)+16); // 外接圓(含艦艇半寬16)
  const h=this.home[t];let tg=null,bd=1e9;for(const b of this.ents)if(!b.dead&&b.type=='base'&&b.team>=0&&b.team!=t){const d=D(b.x,b.y,h[0],h[1]);if(d<bd){bd=d;tg=b}}
  return{ships:sh,cx,cy,r,tg}}
 // 艦隊戰(艦艇)：開局先集結，艦距維持32~128px，沿水路攻向最近的敵基地
 aiFleet(e){const G=this.gn(e),f=this.fl[e.team];let nf=null,nd=1e9;for(const s of f.ships){if(s===e)continue;const d=D(e.x,e.y,s.x,s.y);if(d<nd){nd=d;nf=s}}
  if(nf&&nd<G.fSepMin){this.steer(e,e.x*2-nf.x,e.y*2-nf.y);return}
  if(nf&&nd>G.fSepMax){const w=this.pathTo(e,[nf.x,nf.y]);this.steer(e,w[0],w[1]);return} // 距離過遠→沿水路靠攏
  if(this.tk<G.fStart||!f.tg)return;
  if(D(e.x,e.y,f.tg.x,f.tg.y)<=G.fHold)return; // 抵達敵基地外海：停止並以艦炮/魚雷攻擊
  const w=this.pathTo(e,[f.tg.x,f.tg.y]);this.steer(e,w[0],w[1])}
 // AI戰鬥機速度控制：與玩家相同規則(速度1~3每1秒±1；加力燃燒需速度3且冷卻完成，持續8秒、冷卻4秒)。want=想要的速度(1~3)，ab=是否要加力
 airSpd(e,want,ab){if(!e.sd){e.sd=1;e.spd=3;e.sc=0} // 巡航預設速度3(與改版前AI固定速度相同)
  if(e.bt>0){if(!ab||--e.bt<=0){e.bt=0;e.bc=80}}else if(e.bc>0)e.bc--;else if(ab&&e.spd>=3)e.bt=160;
  const cap=e.bt>0?4:3;if(e.spd>cap)e.spd=cap;
  const dir=Math.sign((e.bt>0?4:want)-e.spd);if(dir){if(++e.sc>=SPD_TK){e.sc=0;e.spd+=dir}}else e.sc=0}
 aiAir(e,stg){const T=e.type,h=this.home[e.team],fl=this.fl&&this.fl[e.team],th=this.rescueOf(e);let sh=this.esc&&e.esc&&!fl?this.ents.find(x=>x.id==e.esc&&!x.dead):null;if(e.esc&&!sh)e.esc=0;
  if(e.sup&&!sh)this.endSupport(e);
  if(T=='heli'&&sh){const d=this.effDist(e,sh.x,sh.y);if(!e.sup&&d>SUP_FAR&&!(e.nx>this.tk)){e.sup=1;this.seekCompanion(e)}else if(e.sup&&d<SUP_NEAR)this.endSupport(e)} // 需從750px以上馳援→增派戰鬥機隨扈；<480px解除
  const hc=e.cmp?this.ents.find(x=>x.id==e.cmp&&!x.dead&&x.sup):null;if(e.cmp&&!hc)e.cmp=0;
  let man=-1; // man>=0：正在做護航/隨扈機動(非追擊)，值=與護航對象的距離
  if(th)e.ta=this.navAng(e,th.x,th.y); // 營救事件：被派遣的飛機直撲敵軍(優先於一切，不受敵對空炮範圍限制)
  else if(hc){this.follow(e,hc);man=D(e.x,e.y,hc.x,hc.y)} // 隨扈：伴飛馳援中的護航直升機
  else if(e.wd>0){e.wd--;const c=fl?[fl.cx,fl.cy]:h;e.ta=Math.atan2(c[1]-e.y,c[0]-e.x)} // 追不到→返航5秒(艦隊戰則回艦隊)
  else if(sh){this.guardShip(e,sh);if(!(sh.cv>this.tk))man=D(e.x,e.y,sh.x,sh.y)} // 艦艇護航(掩護事件中直撲攻擊者)
  else if(stg==1&&fl)this.escort(e,fl);
  else if(stg==2)this.passive(e);
  else if(this.tk%30==e.id%30||e.ta==null){ // 積極混戰：追最近目標，15秒追不到就返航5秒
   const f=this.nr(e,T=='plane'?'a':'ls',this.far);
   if(f){e.ct=(e.ct||0)+30;if(e.ct>this.gn(e).give){e.ct=0;e.wd=this.gn(e).ret}e.ta=Math.atan2(f.y-e.y,f.x-e.x)}else{e.ct=0;e.ta=R()*6.283}}
  const av=th||(sh&&sh.cv>this.tk)?null:this.aaAvoid(e);if(av!=null)e.ta=av; // 不論AI模式：有選擇就絕不主動飛進敵方對空炮範圍；營救/掩護事件中例外
  let want=3,ab=false,s=DEF[T].sp*3;
  if(T=='plane'){ // 需迅速轉彎(躲避敵方對空炮飛彈範圍、隨扈/護航機動)時斟酌加減速；追擊敵人不在此列。滿HP不使用加力燃燒
   const err=adif(e.a,e.ta);
   if(av!=null){if(this.aaZone(e.x,e.y,e.team,this.gn(e).aaBuf)){want=3;ab=e.hp<DEF.plane.hp} // 已在射程內：全速脫離，受傷時開加力
    else want=err>PI/3?2:3} // 沿範圍邊緣繞開：大角度轉彎先降一級縮小轉彎半徑
   else if(man>=0)want=err>PI/2?1:man<110?2:3; // 護航機動：大角度轉彎降速、貼近護航對象時配合其速度
   this.airSpd(e,want,ab);s=e.spd*3}
  e.a=turn(e.a,e.ta,tr(e,T=='plane'?(stg?.17:.1):.3));
  if(!this.move(e,s))e.ta=R()*6.283}
 // 艦隊戰護航：直升機在艦隊外接圓內；戰鬥機在同心圓(直徑+240px，即半徑+120px)內
 escort(e,fl){const T=e.type,R0=T=='plane'?fl.r+this.gn(e).escR:fl.r;
  if(D(e.x,e.y,fl.cx,fl.cy)>R0-(T=='plane'?50:12)){e.ta=Math.atan2(fl.cy-e.y,fl.cx-e.x);return}
  if(this.tk%30==e.id%30||e.ta==null){const f=this.nr(e,T=='plane'?'a':'ls',T=='plane'?450:200);
   if(f&&D(f.x,f.y,fl.cx,fl.cy)<=R0+20){e.ct=(e.ct||0)+30;if(e.ct>this.gn(e).give){e.ct=0;e.wd=this.gn(e).ret}e.ta=Math.atan2(f.y-e.y,f.x-e.x)}else{e.ct=0;e.ta=R()*6.283}}}
 // 消極型：多數盤旋於己方領空(基地240px)，每次只派1~2架戰鬥機偵查；偵查機不入敵領空/艦艇對空炮範圍
 passive(e){const T=e.type,h=this.home[e.team],tk=this.tk,sc=T=='plane'&&this.sc&&this.sc[e.team]&&this.sc[e.team].includes(e.id);
  const fz=sc&&this.zoneAt(e.x,e.y,e.team,this.gn(e).pBuf);if(fz){e.ta=Math.atan2(e.y-fz[1],e.x-fz[0]);return}
  if(!sc&&D(e.x,e.y,h[0],h[1])>this.gn(e).pHome){e.ta=Math.atan2(h[1]-e.y,h[0]-e.x);return}
  if(!(tk%30==e.id%30||e.ta==null))return;
  const foe=this.nr(e,'a',450),ok=foe&&(sc?!this.zoneAt(foe.x,foe.y,e.team,0):D(foe.x,foe.y,h[0],h[1])<=this.gn(e).pDef);
  if(ok){const toF=Math.atan2(foe.y-e.y,foe.x-e.x);
   if(foe.type=='heli'){e.ta=toF;return} // 遇到直升機則追打
   if(D(foe.x,foe.y,e.x,e.y)<250&&adif(toF,e.a+PI)<=PI/3){e.ta=Math.atan2(h[1]-e.y,h[0]-e.x);e.wd=40;return} // 被尾隨→跑
   if(adif(Math.atan2(e.y-foe.y,e.x-foe.x),foe.a+PI)<=PI/3){e.ta=toF;e.ct=(e.ct||0)+30;if(e.ct>this.gn(e).give){e.ct=0;e.wd=this.gn(e).ret}return} // 從背後趕上→打
   if((e.hoCd||0)<tk){if(!e.hoT)e.hoT=tk;e.ta=toF;if(tk-e.hoT>=30){e.wd=80;e.hoCd=tk+240;e.hoT=0}return}} // 正面交鋒僅一次，之後不戀戰
  if(sc){if(!e.wp||D(e.x,e.y,e.wp[0],e.wp[1])<150||R()<.05){const a=R()*6.283,d=R()*1000;e.wp=[CR+Math.cos(a)*d,CR+Math.sin(a)*d];if(this.zoneAt(e.wp[0],e.wp[1],e.team,60))e.wp=null}
   e.ta=e.wp?Math.atan2(e.wp[1]-e.y,e.wp[0]-e.x):R()*6.283}
  else e.ta=R()*6.283}
 check(){const air=t=>{let n=this.team[t].lives.plane+this.team[t].lives.heli;for(const p of this.players.values())if(p.team==t)n+=p.lives.plane+p.lives.heli;return n};
  this.air=this.team.map((_,t)=>air(t));if(this.over)return;
  const lost=[];this.team.forEach((T,t)=>{if(!this.out[t]&&((T.lives.base<=0&&!this.ents.some(e=>e.team==t&&e.type=='base'))||this.air[t]<=0))lost.push(t)});
  for(const t of lost){this.out[t]=1;for(const e of this.ents)if(e.team==t){e.dead=1;this.ev.push([0,e.x,e.y,1])}} // 淘汰陣營的單位全部撤除
  this.ents=this.ents.filter(e=>!e.dead);
  const alive=this.team.map((_,t)=>t).filter(t=>!this.out[t]);
  if(alive.length<=1)this.over=(alive.length?alive[0]:lost[0])+1; // over-1=獲勝陣營
  else if(this.mode=='watch'&&this.tk>WATCH_TK){this.byTime=1; // 觀賞模式6分鐘仍未分勝負：以剩餘空軍+基地HP判定
   const sc=t=>this.air[t]+(this.ents.find(e=>e.team==t&&e.type=='base')||{hp:0}).hp;this.over=alive.sort((x,y)=>sc(y)-sc(x))[0]+1}}
 snap(){const o=this.ents.map(e=>[e.id,e.type,e.team,e.x|0,e.y|0,+e.a.toFixed(2),e.hp,e.bt>0?1:0,hasGun(e)?+gunA(e).toFixed(2):null,e.ff!=null&&this.tk-e.ff<3?1:0,e.owner&&this.players.get(e.owner)?.name||0]),P=[...this.players.values()];
  const sb=P.map(p=>[p.name,p.team,p.kills]);
  const st={tk:this.tk,lim:this.mode=='watch'?Math.max(0,WATCH_TK-this.tk):null,air:this.air,over:this.over,aiw:this.mode=='solo'&&!this.aiOn,out:this.out,stg:this.team.map(t=>t.st)};
  if(!this.emit)return;
  if(this.replay&&this.mode=='solo')this.emit({t:'s',o,e:this.ev,sb,me:{dc:0,u:0,l:{plane:0,heli:0,ship:0},tm:-1},st}); // 單人戰紀錄重播：旁觀，不參與模擬
  for(const p of P)if(!p.fake){const u=this.ents.find(e=>e.id==p.unit&&!e.dead);
   this.emit({t:'s',o,e:this.ev,sb,me:{dc:p.dc||0,u:p.unit,l:p.lives,tm:p.team,am:u&&u.ammo,sp:u&&u.spd,rtb:u&&u.rtb,mv:u&&u.mv,bt:u&&u.bt,bc:u&&u.bc,ks:u&&u.type=='ship'?(u.ss||0)*15:undefined,gl:u&&hasGun(u)?(u.gl?1:0):undefined},st})}
  this.ev=[]}
}
return{Game,GD,SIMV,WATCH_TK,setPool,logOf}};
const Sim=makeSim();

// ---- 瀏覽器內AI訓練(移植自 train.js)：結果只留在記憶體，重新整理網頁即消失 ----
let trained=[],trainedInfo=''; // 基因池與說明；離開遊戲再進來仍保留
const LEVELS=[['快速',2,10,1],['基礎',5,9,2]]; // [名稱,代數,族群,對手數]；總場數(含終選)＝50、200
function workers(){ // 多個背景執行緒平行對戰，畫面不會卡住
 const code=`const S=(${makeSim.toString()})();onmessage=e=>{const[id,seed,g0,g1,esc]=e.data,g=new S.Game('watch','train',2,{seed,genomes:[g0,g1],esc}).sim();postMessage([id,{over:g.over,tk:g.tk,byTime:!!g.byTime}])}`;
 const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
 const n=Math.max(1,Math.min(8,(navigator.hardwareConcurrency||2)-1)),all=[],idle=[],queue=[],wait=new Map();let id=0,dead=0;
 const pump=()=>{while(idle.length&&queue.length){const w=idle.pop(),j=queue.shift();wait.set(j.id,j);w.postMessage([j.id,...j.args])}};
 const stop=err=>{if(dead)return;dead=err||new Error('stopped');all.forEach(w=>w.terminate());URL.revokeObjectURL(url);[...wait.values(),...queue].forEach(j=>j.no(dead))};
 for(let i=0;i<n;i++){const w=new Worker(url);all.push(w);idle.push(w);
  w.onmessage=e=>{const[k,r]=e.data,j=wait.get(k);wait.delete(k);idle.push(w);j.ok(r);pump()};
  w.onerror=e=>stop(new Error(e.message||'背景執行緒發生錯誤'))}
 return{stop,play:(...args)=>new Promise((ok,no)=>{if(dead)return no(dead);queue.push({id:++id,args,ok,no});pump()})}}
function train({level,esc},onProgress){
 const[,GEN,POP,OPP]=LEVELS[level],{GD,WATCH_TK}=Sim,W=workers();
 const rnd=Math.random;
 // 可進化的基因與範圍 [min,max]。miss(難度旋鈕)與far等不參與訓練。
 const RG={give:[150,600],ret:[40,200],aaBuf:[40,120],look:[40,110],callShip:[400,600],callGround:[200,400],opp:[400,1200],guardR:[400,700],leash:[400,900],tkBuf:[20,100],hold:[350,405],stMin:[240,330],stMax:[300,380],spawn:[60,300],fSepMin:[28,60],fSepMax:[96,220],fStart:[200,1500],fHold:[100,300],escR:[60,200],pHome:[120,300],pBuf:[100,260],pDef:[200,400],eng:[120,500],dis:[40,200]};
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 function fix(g){for(const k in RG)g[k]=Math.round(clamp(g[k],RG[k][0],RG[k][1]));
  g.stMax=Math.min(g.stMax,g.hold-15);g.stMin=Math.min(g.stMin,g.stMax-30);return g} // 陣位必須落在艦炮射程內
 const base=st=>({...GD,st,scoutN:1+(st==2?1:0)}); // 基準對手：原版三種戰略
 const rand=()=>{const g={...GD,st:rnd()*3|0,scoutN:1+(rnd()*2|0)};for(const k in RG)g[k]=RG[k][0]+rnd()*(RG[k][1]-RG[k][0]);return fix(g)};
 const cross=(a,b)=>{const g={...a};for(const k in RG)if(rnd()<.5)g[k]=b[k];if(rnd()<.5){g.st=b.st;g.scoutN=b.scoutN}return g};
 const mutate=g=>{g={...g};for(const k in RG)if(rnd()<.25)g[k]+=(rnd()+rnd()-1)*.3*(RG[k][1]-RG[k][0]);if(rnd()<.08)g.st=rnd()*3|0;if(rnd()<.08)g.scoutN=1+(rnd()*2|0);return fix(g)};
 const score=(g,side)=>{const win=g.over-1==side,tm=g.byTime;return win?(tm?.55:1+.3*(1-g.tk/WATCH_TK)):(tm?.15:0)}; // 決勝贏最高(越快越好)，判定贏次之，判定輸有安慰分，決勝輸0
 let done=0,gen=1;const total=GEN*POP*OPP*2+Math.min(5,POP)*OPP*2,t0=Date.now();
 const report=()=>onProgress({done,total,gen,GEN,sec:(Date.now()-t0)/1000});
 async function evalPop(pop,opps){
  const sc=pop.map(()=>0),jobs=[];
  const run=(i,side,seed,a,b)=>jobs.push(W.play(seed,a,b,esc).then(g=>{sc[i]+=score(g,side);done++;report()}));
  for(let i=0;i<pop.length;i++)for(let j=0;j<OPP;j++){
   const o=opps[rnd()*opps.length|0],seed=rnd()*4294967296>>>0;
   run(i,0,seed,pop[i],o);run(i,1,seed,o,pop[i])}
  await Promise.all(jobs);
  return sc.map(s=>s/(OPP*2))}
 const promise=(async()=>{
  const pool=trained.slice(); // 再次訓練時，沿用上次的成果繼續進化
  let pop=pool.slice(0,4).map(g=>fix({...GD,...g}));
  while(pop.length<POP)pop.push(rand());
  let best=[];
  report();
  for(;gen<=GEN;gen++){
   const fit=await evalPop(pop,[base(0),base(1),base(2),...pool.slice(0,3),...pop.slice(0,3)]);
   const idx=pop.map((_,i)=>i).sort((a,b)=>fit[b]-fit[a]);
   best=idx.map(i=>pop[i]);
   trained=best.slice(0,5);trainedInfo=`已訓練 ${gen} 代`; // 中途停止也保留到這一代
   const keep=idx.slice(0,Math.max(2,POP*.4|0)).map(i=>pop[i]),next=keep.slice(0,2); // 菁英保留
   while(next.length<POP)next.push(mutate(rnd()<.7?cross(keep[rnd()*keep.length|0],keep[rnd()*keep.length|0]):keep[rnd()*keep.length|0]));
   pop=next}
  gen=GEN;
  // 終選：最佳幾組再用全新種子對基準對手複測
  const fin=best.slice(0,5),f=await evalPop(fin,[base(0),base(1),base(2)]);
  trained=fin.map((g,i)=>({g,f:f[i]})).sort((a,b)=>b.f-a.f).map(x=>x.g);
  trainedInfo=`已訓練 ${GEN} 代`})().finally(()=>W.stop());
 return{promise,stop:()=>W.stop()}}

// ---- 單機控制器：取代原伺服器的房間與連線 ----
function session(recv,opt){
 const{Game,SIMV}=Sim,KEY='warcraft-last-log';let g=null,p=null,cfg=null,done=0,last=null;
 try{last=JSON.parse(localStorage.getItem(KEY))}catch{}
 const onLog=log=>{last=log;try{localStorage.setItem(KEY,JSON.stringify(log))}catch{}opt.onLog&&opt.onLog(log)};
 function leave(){if(g&&p){g.drop(p);g.finish()}g=p=null}
 function join(m){leave();done=0;cfg=m;
  if(m.mode=='replay'){const o=m.log||last;if(!o)return recv({t:'err',m:'沒有可重播的紀錄'});if(o.v!=SIMV)return recv({t:'err',m:'紀錄版本與目前程式不符，無法重播'});
   g=new Game(o.mode=='watch'?'watch':'solo','replay',o.nt,{seed:o.seed,genomes:o.genomes,esc:o.esc,dn:o.dn,ci:o.ci});g.replay=1;g.emit=recv;
   if(g.mode=='solo'){g.rl=o.el||[];g.ri=0;g.fp=new Map();g.stopAt=o.end.over?null:o.end.tk;g.hello();return}}
  else{const watch=m.mode=='watch',nt=[2,3,4].includes(+m.nt)?+m.nt:2;g=new Game(watch?'watch':'solo','local',watch?nt:2,{rec:1,esc:!!m.esc,dn:+m.dn});g.emit=recv;g.onLog=onLog}
  p={id:1,name:opt.name||''};g.addP(p,g.mode=='watch'?-1:0)}
 function send(m){
  if(m.t=='join')return join(m);if(m.t=='leave')return leave();if(!g)return;
  if(m.t=='restart'){if(g.over)join(cfg);return}
  if(!p||g.replay)return;
  if(m.t=='gm')g.gunMode(p);else if(m.t=='in')g.setIn(p,{tn:m.tn,th:m.th,f1:!!m.f1,f2:!!m.f2});else if(m.t=='dep')g.deploy(p,m.type,m.load||[]);else if(m.t=='rtb')g.rtbOf(p)}
 function tick(){if(!g)return;const c=g;c.tick();if(c===g&&c.over&&!done){done=1;opt.onGameOver&&opt.onGameOver({mode:c.replay?'replay':c.mode,winner:c.over-1,byTime:!!c.byTime,ticks:c.tk})}}
 return{send,tick,leave,getLastLog:()=>last}}

const CSS="#wc-root{position:fixed;inset:0;margin:0;background:#000;color:#fff;font:14px monospace;overflow:hidden}#wc-root canvas{display:block}\n#wc-vp{display:none;position:fixed;inset:0;pointer-events:none;z-index:5;user-select:none;-webkit-user-select:none;touch-action:none}#wc-vp b{position:absolute;pointer-events:auto;display:flex;align-items:center;justify-content:center;border-radius:50%;background:#0a2a4acc;border:2px solid #4cf;color:#cfeaff;font:bold 22px sans-serif;opacity:.6;touch-action:none;-webkit-tap-highlight-color:transparent}#wc-vp b.on{background:#4cf;color:#012;opacity:.95}#wc-root.touch #wc-mm{width:110px;height:110px;right:auto;left:10px;bottom:150px}#wc-root.touch #wc-rd{left:50%;transform:translateX(-50%)}\n#wc-mm{display:none;position:fixed;right:248px;bottom:8px;width:160px;height:160px;border:2px solid #4cf;border-radius:50%;image-rendering:pixelated}\n#wc-rd{display:none;position:fixed;left:244px;bottom:4px;width:168px;height:168px;pointer-events:none}\n#wc-ui{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none}#wc-bx :focus{outline:2px solid #fc2}.box{background:#000d;border:2px solid #4cf;padding:14px;width:270px;pointer-events:auto}\n#wc-root input,#wc-root select,#wc-root button{font:inherit;margin:3px 0;width:100%;box-sizing:border-box}#wc-hud{font-size:24px;line-height:1.2;color:#9fdcff;position:fixed;left:8px;top:8px;text-shadow:1px 1px #000;white-space:pre}\n#wc-sb{color:#9fdcff;position:fixed;right:8px;top:8px;text-align:right;font-size:24px;line-height:1.2;white-space:pre;text-shadow:1px 1px #000}#wc-tb{display:none;position:fixed;right:10px;bottom:10px;z-index:7;user-select:none;-webkit-user-select:none;touch-action:none}#wc-tb>b,#wc-tbM i{display:flex;align-items:center;justify-content:center;box-sizing:border-box;border-radius:50%;background:#0a2a4acc;border:2px solid #4cf;color:#cfeaff;font:bold 15px/1.1 sans-serif;text-align:center;cursor:pointer;touch-action:none;-webkit-tap-highlight-color:transparent;opacity:.75}#wc-tb>b{width:62px;height:62px;font-size:26px}\n#wc-tbM{display:none;position:absolute;right:0;bottom:72px;grid-template-columns:repeat(4,64px);gap:8px}#wc-tbM i{width:64px;height:64px;font-style:normal;opacity:.85}#wc-tb>b:active,#wc-tbM i:active,#wc-tbM i.on{background:#4cf;color:#012;opacity:.95}\n#wc-dmsg{display:none;position:fixed;left:0;right:0;top:calc(50% - 250px);text-align:center;font-size:28px;color:#ffd27a;text-shadow:1px 1px 3px #000;pointer-events:none;z-index:5}";
const HTML="<canvas id=wc-c></canvas><canvas id=wc-mm width=128 height=128></canvas><canvas id=wc-rd width=168 height=168></canvas><div id=wc-hud></div><div id=wc-sb></div><button id=wc-lv onclick=Warcraft._.leaveWatch() style=\"display:none;position:fixed;left:8px;bottom:8px;width:auto;padding:4px 8px\">離開觀賞</button><div id=wc-dmsg></div><div id=wc-ui><div class=box id=wc-bx></div></div>";
let active=null;
function start(opt={}){
 if(active)active.destroy();
 Sim.setPool(opt.genomes||trained);
 const style=document.createElement('style');style.textContent=CSS+'#wc-root{z-index:1000}#wc-root label{color:inherit;font-size:13px;margin:0}#wc-root select{width:100%;padding:2px;border:1px solid #4cf;border-radius:0;background:#012;color:#fff}#wc-root input{width:auto;padding:0}#wc-bx{max-height:100%;overflow:auto}';document.head.appendChild(style);
 const root=document.createElement('div');root.id='wc-root';root.innerHTML=HTML;(opt.container||document.body).appendChild(root);
 const off=[],timers=[];let raf=0;
 const on=(t,n,f)=>{t.addEventListener(n,f);off.push(()=>t.removeEventListener(n,f))},every=(f,ms)=>timers.push(setInterval(f,ms));
 const link=session(m=>recv(m),opt),send=m=>link.send(m),DNN=['日夜輪替','日戰','夜戰'];let escOn=false,dnSel=0;
 every(link.tick,50);

const $=i=>document.getElementById('wc-'+i),cv=$('c'),cx=cv.getContext('2d'),mx=$('mm').getContext('2d'),rd=$('rd'),rx=rd.getContext('2d'),bx=$('bx'),hud=$('hud'),WD=2560;
let gm='',nt=2,fol=0,drag=0,dm=0,wcls,wpat,wC,wPh=[-1,-1],cap=1,dc0=null,dieUntil=0,pu=0,CK=0,ckA=null,ckV=null,ckT=null,dg=[],ckL=null,DV=(()=>{try{return+localStorage.getItem('dv')||0}catch{return 0}})(),ckF=0,ckBo=0,ckBT=0,ckId=0,ckM={on:0},CI=[0,1,2,3],DS=0,DN=0,mapN,wN,SS={s:-1,left:true},tkRef=0,tAt=Date.now(),T0=Date.now(); // wcls/wpat/wC=水流點層 cap=字幕顯示
 // gm=遊戲模式 nt=AI陣營數 fol=觀賞時跟隨的單位
let me={},st={},mapC,objs=new Map(),fx=[],ld=['torp','aa'],inG=0,cam={x:1280,y:1280},K={},last='',ac,OX=0,OY=0,showP=0,msg='',msgT=0,ex=0;
const MX={plane:2,heli:2,ship:5,tank:2,aa:2,base:10},SURF=['tank','aa','base','ship','t','bridge'],PJ=['m','r','g','t','b','bridge'];
const mkCloud=()=>{const n=4+Math.random()*3|0;return{x:Math.random()*WD,y:Math.random()*WD,s:1+Math.random()*1.5,p:[...Array(n)].map((_,i)=>[i*13+Math.random()*6,Math.random()*8-4,7+Math.sin(i/(n-1)*Math.PI)*9+Math.random()*4])}};
const clouds=[...Array(30)].map(mkCloud);
function rs(){cv.width=innerWidth;cv.height=innerHeight;cx.imageSmoothingEnabled=false}on(window,'resize',rs);rs();
// ---- 像素圖 (8x8 放大4倍=32px，朝右；T=陣營色) ----
const PAL={k:'#111',g:'#889',w:'#eee',o:'#fa2',r:'#d33',R:'#800',y:'#fd4'},TC=['#38f','#f44','#3c4','#fc2'],TN=['藍','紅','綠','黃'],NM={plane:'戰鬥機',heli:'直升機',ship:'艦艇',tank:'坦克',aa:'對空炮',base:'基地'};
const SP={
aa:["..kkkk..",".kggggk.","kgTTTTgk","kgTkkTww","kgTkkTww","kgTTTTgk",".kggggk.","..kkkk.."],
base:["kkkkkkkk","kggggggk","kgTTTTgk","kgTwwTgk","kgTwwTgk","kgTTTTgk","kggggggk","kkkkkkkk"],
m:["........","........","...g....","oggggTTT","oggggTTT","...g....","........","........"],   // 飛彈(含對空炮)
r:["........","........","...g....","oggggRRR","oggggRRR","...g....","........","........"],   // 空對地飛彈:暗紅彈頭
g:["........","........","........","..yyyyw.","..yyyyw.","........","........","........"],   // 對陸炮彈:黃色短彈
t:["........","........","........",".kkkkkT.",".kkkkkT.","........","........","........"],
b:["........","...kk...","..kkkk..",".kkrrkk.",".kkrrkk.","..kkkk..","...kk...","........"]};
const HD={ // 左半邊8欄(右半邊鏡射)，圖面朝上繪製
ship:["........",".......k","......kT",".....kTg","....kTgg","...kTggg","..kTggkk",".kTggkww",".kTgggkk",".kTgkkkk",".kTgkwww",".kTgkkkk",".kTgggkk",".kTggggg",".kTggggg",".kTggggg",".kTggggg",".kTggggg",".kTggggg",".kTggggg",".kTTTTTT",".kTTTTTT",".kkkkkkk","........"]};
for(const t in HD)SP[t]=HD[t].map(r=>r+[...r].reverse().join(''));
Object.assign(SP,{plane:["...T....","...TT...","T..TTT..","TTTTTTTw","TTTTTTTw","T..TTT..","...TT...","...T...."],heli:["........","........","...gg...","kkkTTTw.","kkkTTTw.","...gg...","........","........"],tank:[".kkkkkk.",".kTTTTk.",".kTggTkk",".kTggTww",".kTggTww",".kTTTTk.",".kkkkkk.","........"],}); // 戰鬥機/直升機/坦克：8×8
const TUR=TC.map(c=>{const k=document.createElement("canvas");k.width=16;k.height=24;const x=k.getContext("2d");["..kk","..kw","..kg","..kg",".kkg","kggg","kgTT","kgTw","kgTT","kggg",".kgg","..kk"].forEach((r,j)=>[...r+[...r].reverse().join("")].forEach((h,i)=>{if(h!="."){x.fillStyle=h=="T"?c:PAL[h];x.fillRect(i*2,j*2,2,2)}}));return k}); // 主砲塔8×12(左半邊鏡射)
const spr={};for(const t in SP)spr[t]=TC.map(c=>{const up=t in HD,q=t=='base'?6:up?2:4,R=SP[t].length,k=document.createElement('canvas');k.width=(up?R:8)*q;k.height=(up?16:8)*q;const x=k.getContext('2d');
 SP[t].forEach((r,j)=>[...r].forEach((h,i)=>{if(h!='.'){x.fillStyle=h=='T'?c:PAL[h];x.fillRect((up?R-1-j:i)*q,(up?i:j)*q,q,q) // up:轉90°使艦首/機首朝右(航向0)
}}));return k});
// ---- 平滑地形：格資料雙線性混合+噪聲，邊緣有機不生硬 ----
function mkMap(s){mapC=document.createElement('canvas');mapC.width=mapC.height=WD;const x=mapC.getContext('2d');
 mapN=document.createElement('canvas');mapN.width=mapN.height=WD;const xN=mapN.getContext('2d');
 const CN=['#08183a','#16507a','#2e4a3a','#123420','#4a4f60','#5e5a4a'],LN=['#0d2a5c','#2a7aa8','#3c5c48','#1b4a2c','#626878','#767060']; // 夜間色調：深海/淺海/陸地/森林/山岩/沙地
 const G=[...s].map(Number),cl=v=>v==7?0:v==6?1:v,N=80;
 const C=['#1c4fa8','#4fb8e8','#8fbf7a','#2c6b3a','#b4b8b4','#d8ceb0'],L=['#2a63c4','#7bd0f4','#a7d492','#3f8a4f','#cfd3cf','#eee6cc'];
 const hs=(a,b,c)=>{let h=Math.imul(a*374761393+b*668265263+c*1274126177,1103515245);h^=h>>>13;return((h>>>0)%1000)/1000};
 const vn=(X,Y,c)=>{const i=Math.floor(X),j=Math.floor(Y),fx=X-i,fy=Y-j,u=fx*fx*(3-2*fx),v=fy*fy*(3-2*fy),a=hs(i,j,c),b=hs(i+1,j,c),d=hs(i,j+1,c),e=hs(i+1,j+1,c);return a+(b-a)*u+(d-a)*v+(a-b-d+e)*u*v};
 const at=(i,j)=>G[Math.max(0,Math.min(N-1,j))*N+Math.max(0,Math.min(N-1,i))];
 wcls=new Uint8Array(640*640);wpat=new Uint8Array(640*640);
 for(let py=0;py<640;py++)for(let px=0;px<640;px++){const X=px*4+2,Y=py*4+2;if(Math.hypot(X-1280,Y-1280)>1279)continue;
  const u=X/32-.5,v=Y/32-.5,i=Math.floor(u),j=Math.floor(v),fu=u-i,fv=v-j,w=[0,0,0,0,0,0];
  w[cl(at(i,j))]+=(1-fu)*(1-fv);w[cl(at(i+1,j))]+=fu*(1-fv);w[cl(at(i,j+1))]+=(1-fu)*fv;w[cl(at(i+1,j+1))]+=fu*fv;
  let b=0,bw=-9;for(let c=0;c<6;c++){const q=w[c]+(vn(X/18+c*13,Y/18+c*7,5)-.5)*.7;if(q>bw){bw=q;b=c}}
  const sp0=hs(px,py,9)<.18;wpat[py*640+px]=sp0?1:0;if(b<2){wcls[py*640+px]=b+1;x.fillStyle=C[b]}else x.fillStyle=sp0?L[b]:C[b];x.fillRect(px*4,py*4,4,4);xN.fillStyle=b<2?CN[b]:sp0?LN[b]:CN[b];xN.fillRect(px*4,py*4,4,4)}
 wC=document.createElement('canvas');wC.width=wC.height=WD;wN=document.createElement('canvas');wN.width=wN.height=WD;wPh=[-1,-1];xN.strokeStyle='#2a86b8';xN.lineWidth=3;xN.beginPath();xN.arc(1280,1280,1278,0,6.283);xN.stroke();
 x.strokeStyle='#4cf';x.lineWidth=3;x.beginPath();x.arc(1280,1280,1278,0,6.283);x.stroke()}
// ---- 音效 ----
function snd(f,d,ty,v,sl){try{ac=ac||new AudioContext();const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime;o.type=ty||'square';o.frequency.setValueAtTime(f,t);o.frequency.exponentialRampToValueAtTime(Math.max(30,f+(sl||0)),t+d);g.gain.setValueAtTime(v||.04,t);g.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(g).connect(ac.destination);o.start();o.stop(t+d)}catch{}}
// ---- 介面 / 連線 ----
function menu(){K={};inG=0;ex=0;$('mm').style.display='none';$('lv').style.display='none';$('dmsg').style.display='none';$('sb').textContent='';hud.textContent='';bx.style.display='';
 bx.innerHTML=`<b>Warcraft</b>　${opt.coins?`代幣：${opt.coins()}<br>`:''}選擇模式<select id=wc-md onchange=Warcraft._.mOpt()><option value=solo>單人對戰AI軍團<option value=watch>AI對戰觀賞<option value=replay>重播上一場紀錄</select><div id=wc-eo style=font-size:13px><label><input type=checkbox id=wc-esc style=width:auto;margin-right:6px ${escOn?'checked':''} onchange=Warcraft._.setEsc(this.checked)>艦艇開啟護航</label></div><div id=wc-dw style=font-size:13px>日夜：<select id=wc-dn onchange=Warcraft._.setDn(this.value)>${DNN.map((n,i)=>`<option value=${i} ${dnSel==i?'selected':''}>${n}`).join('')}</select></div><div id=wc-wo style=display:none>AI陣營數：<select id=wc-wn><option>2<option>3<option>4</select></div><div style=font-size:13px>預設視角：<select id=wc-dv onchange=Warcraft._.setDV(this.value)><option value=0>鳥瞰<option value=1 ${DV?'selected':''}>駕駛艙</select>　<span style=font-size:12px>戰鬥中按 V 可暫時切換</span></div><button onclick=Warcraft._.trainMenu()>訓練AI</button><button id=wc-go onclick=Warcraft._.join()>進入（1代幣，重播免費）</button>${opt.onExit?'<button onclick=Warcraft._.exit()>返回遊戲室</button>':''}<div style=font-size:12px>${trainedInfo?trainedInfo+'，用於「AI對戰觀賞」':''}</div>`}
 // ---- 訓練畫面 ----
 let job=null;
 let pick0=null; // 進入訓練畫面前選好的模式與設定
 function trainMenu(){pick0={t:'join',mode:$('md').value,nt:+$('wn').value,dn:+$('dn').value,esc:$('esc').checked};
  bx.style.display='';bx.innerHTML=`<b>訓練選項</b>${opt.coins?`<div>代幣：${opt.coins()}</div>`:''}<div style=font-size:13px>訓練成果用於「AI對戰觀賞」，重新整理網頁後就會消失。中途停止不退代幣，進入遊戲另扣1代幣。</div><button onclick=Warcraft._.direct()>直接開始（不訓練，1代幣）</button>${LEVELS.map(([n,g,p,o],i)=>`<button onclick=Warcraft._.trainStart(${i})>${n}（${g*p*o*2+Math.min(5,p)*o*2}場，${i+1}代幣）</button>`).join('')}${trainedInfo?`<div style=font-size:13px>${trainedInfo}，再次訓練會接著改良。</div>`:''}<button onclick=Warcraft._.back()>返回</button>`}
 function direct(){enter(pick0)}
 async function trainStart(level){const esc=pick0.esc; // 護航規則沿用選單勾選
  if(typeof Worker=='undefined')return alert('此瀏覽器不支援訓練');
  if(job||!await pay(level?'warcraft_train2':'warcraft_train'))return;
  bx.innerHTML='<b>訓練中</b><progress id=wc-tp max=1 value=0 style=width:100%></progress><div id=wc-tt style=font-size:13px>準備中…</div><button onclick=Warcraft._.trainStop()>停止訓練</button>';
  const fail=e=>{bx.innerHTML='<b>無法訓練</b><div id=wc-te2 style=font-size:13px></div><button onclick=Warcraft._.back()>返回選單</button>';$('te2').textContent=e.message};
  let j;try{j=job=train({level,esc},p=>{if(job!==j||!$('tp'))return;$('tp').value=p.done/p.total;const left=p.done?Math.ceil(p.sec/p.done*(p.total-p.done)):0;
   $('tt').textContent=`第 ${p.gen}/${p.GEN} 代，${p.done}/${p.total} 場`+(p.done?`，約剩 ${left<60?left+' 秒':Math.ceil(left/60)+' 分鐘'}`:'')})}catch(e){return fail(e)}
  j.promise.then(()=>{if(job!==j)return;job=null;Sim.setPool(trained);bx.innerHTML='<b>訓練完成</b><div style=font-size:13px>選擇「AI對戰觀賞」即可看到訓練成果。</div><button onclick=Warcraft._.back()>返回選單</button>'},e=>{if(job!==j)return;job=null;fail(e)})}
 function trainStop(){if(job){job.stop();job=null}Sim.setPool(trained);menu()}
function mOpt(){const v=$('md').value;$('wo').style.display=v=='watch'?'':'none';$('eo').style.display=$('dw').style.display=v=='replay'?'none':''}
// ---- 代幣：價格由資料庫的 insert_coin 決定，這裡只傳項目名稱 ----
let paying=0,gone=0,lastMode='';
async function pay(item){if(!opt.charge)return true;if(paying)return false;paying=1;let ok=false;
 try{ok=await opt.charge(item)}catch(e){alert(e.message||e)}paying=0;return ok&&!gone}
async function enter(c){lastMode=c.mode;if(c.mode=='replay'||await pay('warcraft'))send(c)} // 重播免費
function join(){enter({t:'join',mode:$('md').value,nt:+$('wn').value,dn:+$('dn').value,esc:$('esc').checked})}
function leaveWatch(){send({t:'leave'});menu()}
function dep(t){showP=0;send({t:'dep',type:t,load:ldOf()})}
function toggleCap(){cap=!cap;hud.style.display=$('sb').style.display=cap?'':'none'} // F1：字幕(HUD/計分)顯示切換
let exi=0;function escOpen(){ex=1;exi=0;document.activeElement.blur();exDraw()}
function exDraw(){const hl=i=>exi==i?'style="background:#4cf;color:#000"':'';bx.style.display='';bx.innerHTML=`<b>確定離開戰場嗎？</b><button ${hl(0)} onclick=Warcraft._.escClose()>繼續遊戲</button><button ${hl(1)} onclick=Warcraft._.escLeave()>離開</button>`}
function escClose(){ex=0;last='';bx.style.display='none'} // 關閉後由繪製迴圈依目前狀態重建對話框
function escLeave(){ex=0;send({t:'leave'});menu()}
async function rst(){if(lastMode=='replay'||await pay('warcraft'))send({t:'restart'})}
function cancel(){showP=0;last='';bx.style.display='none'}
const WL=[['torp','魚雷'],['aa','對空炮'],['gun','對陸炮']],UT=[['plane','戰鬥機(空對空＋空對地×10)'],['heli','直升機(炸彈+空對地×10)'],['ship','艦艇']];let pi=0,wsel=2; // wsel=被取消核取(放棄)的艦艇武器
const ldOf=()=>WL.map(w=>w[0]).filter((_,i)=>i!=wsel);
function pick(i){pi=i;panel()}function wpick(i){wsel=i;panel()}
function panel(){const l=me.l||{},sw=me.u>0;bx.style.display='';
 bx.innerHTML=`<b>${sw?'更換佈署（回收現有單位並補給）':'佈署單位（一次一個，♥=UP）'}</b>`+
 UT.map(([t,n],i)=>`<button style="${i==pi?'background:#4cf;color:#000':''}" ${l[t]>0?'':'disabled'} onclick="Warcraft._.pick(${i});Warcraft._.dep('${t}')">${i==pi?'▶ ':''}${n} ${'♥'.repeat(Math.max(0,l[t]||0))}</button>`).join('')+
 `<div>艦艇武器(3選2，←→選要放棄的)：</div>`+WL.map(([k,n],i)=>`<span onclick="Warcraft._.wpick(${i})" style="cursor:pointer;margin-right:8px;${i==wsel?'opacity:.5':''}">${i==wsel?'☐':'☑'}${n}</span>`).join('')+
 (sw?'<button onclick=Warcraft._.cancel()>取消</button>':'')+`<div style=font-size:12px>↑↓選單位　Space開始　←→選艦艇武器<br>戰鬥中：A/D或←/→轉向　W/↑前進(戰鬥機：加速)　S/↓停止(戰鬥機：減速)　空白=主武器　F=副武器<br>按 R：戰鬥機回航補給；在基地96px(艦艇128px)內按 R 更換佈署<br>M：小地圖<br>V：切換駕駛艙/鳥瞰視角(手機有虛擬按鍵)<br>手柄：左搖桿/十字鍵=轉向與進退　RT/LT=進/退<br>A/RB=主武器　X/LB=副武器　B=返航　Y=主砲鎖定<br>Back=小地圖　Start=離開　R3=視角　右搖桿=縮放</div>`}
function recv(m){
 if(m.t=='err')return alert(m.m);
 if(m.t=='room'){mkMap(m.map);$('mm').style.display=mmOn?'block':'none';objs.clear();inG=1;last='';me={};showP=0;gm=m.mode;nt=m.nt;fol=0;dc0=null;dieUntil=0;pu=0;CI=m.ci||[0,1,2,3];DS=m.ds|0;DN=m.dn|0;CK=m.mode=='watch'?0:DV;ckA=null;ckId=0;$('dmsg').style.display='none';$('lv').style.display=gm=='watch'?'block':'none';if(gm=='watch')cam.x=cam.y=1280;return}
 const seen=new Set();
 for(const[id,k,tm,x,y,a,hp,fl,ga,rc,nm]of m.o){seen.add(id);let o=objs.get(id);if(!o)objs.set(id,o={id,x,y});o.hv=o.X===x&&o.Y===y?(o.hv||0)+1:0;Object.assign(o,{k,tm,X:x,Y:y,a,hp,fl,ga,rc,nm})}
 for(const id of objs.keys())if(!seen.has(id))objs.delete(id);
 me=m.me;st=m.st;if(st.tk!=null){tkRef=st.tk;tAt=Date.now()}
 $('sb').style.color=gm=='watch'?'#a81818':'';const ls=st.lim==null?0:Math.ceil(st.lim/20);$('sb').textContent=gm=='watch'?(st.lim==null?'':`最長觀戰時間\n${Math.floor(ls/60)}:${String(ls%60).padStart(2,'0')}`):'';
 if(gm!='watch')$('sb').textContent=`擊毀數：${m.sb[0]?m.sb[0][2]:0}`;
 for(const[k,x,y,b]of m.e){if(k==0)fx.push({x,y,t:0,b});if(k==3)dg.push({x,y,t:0});if(Math.hypot(x-cam.x,y-cam.y)<700)k==1?snd(900,.08,'square',.03,-500):k==0?snd(b?120:200,.3,'sawtooth',.06,-100):k==3?snd(700,.1,'triangle',.04,300):snd(320,.06,'square',.04)}
 if(dc0==null)dc0=me.dc||0;
 if((me.dc||0)>dc0&&gm!='watch'){ // 被擊毀：先顯示訊息(框的上方)，等3秒(已無作戰單位/戰敗則1秒)才出現對話框
  const df=st.over||!(me.l.plane>0||me.l.heli>0||me.l.ship>0),ms=df?1000:3000;dieUntil=Date.now()+ms;
  $('dmsg').textContent=df?'被擊毀，已無作戰單位...':'被擊毀，重新整備中...';$('dmsg').style.display='block';last='';
  setTimeout(()=>{$('dmsg').style.display='none';last=''},ms)}
 else if(pu&&!me.u&&gm!='watch'&&!st.over){dieUntil=Date.now()+1000;last='';setTimeout(()=>{last=''},1000)} // 回航/收回(非被擊毀)：等1秒才出現重新整備視窗
 pu=me.u;dc0=me.dc||0;
 const hold=Date.now()<dieUntil;
 const key=JSON.stringify([me.l,me.u>0,st.over,showP]);
 if(ex)bx.style.display='';
 else if(hold)bx.style.display='none';
 else if(key!=last){const o=last&&JSON.parse(last)[2];last=key;
  if(st.over&&gm=='watch'){bx.style.display='';bx.innerHTML=`<b>${tnm(st.over-1)}隊獲勝！</b><button onclick=Warcraft._.leaveWatch()>返回選單</button>`;if(!o)[0,1,2].forEach(i=>setTimeout(()=>snd(440+i*220,.2,'triangle',.06),i*200))}
  else if(st.over){const w=st.over-1==me.tm;bx.style.display='';
   bx.innerHTML=`<b>${w?'勝利！':'戰敗'}</b><button onclick=Warcraft._.rst()>重新開始${lastMode=='replay'?'':'（1代幣）'}</button><button onclick=Warcraft._.escLeave()>返回選單</button>`;
if(!o)[0,1,2].forEach(i=>setTimeout(()=>snd(w?440+i*220:440-i*110,.2,'triangle',.06),i*200))}
  else if(gm=='watch')bx.style.display='none';else if(!me.u||showP)panel();else bx.style.display='none'}};
// ---- 輸入 ----
function onKey(e){const dn=e.type=='keydown',ent=e.code=='Enter'||e.code=='NumpadEnter';
 if(!inG)return;
 if(dn&&ex&&(ent||['ArrowUp','ArrowDown','Tab'].includes(e.code))){e.preventDefault();if(e.code.startsWith('Arrow')){exi^=1;exDraw()}else if(ent&&!e.repeat)exi?escLeave():escClose();return}
K[e.code]=e.type=='keydown';if(dn&&e.code=='KeyM'&&!e.repeat)toggleMM();
 if(e.code=='F1'){e.preventDefault();if(e.type=='keydown'&&!e.repeat)toggleCap()}
 if(e.type=='keydown'&&e.code=='Escape'&&!e.repeat&&inG&&me.l){ex?escClose():escOpen()}if(e.type=='keydown'&&e.code=='KeyR'&&!e.repeat&&inG&&!ex)baseKey();if(e.type=='keydown'&&e.code=='KeyP'&&!e.repeat&&inG&&!ex&&me.gl!=null)send({t:'gm'});if(e.type=='keydown'&&e.code=='KeyV'&&!e.repeat)toggleCK();
 if(e.type=='keydown'&&inG){if(e.key=='+'||e.key=='='||e.code=='NumpadAdd')Z=Math.min(3,Z+.25);if(e.key=='-'||e.code=='Minus'||e.code=='NumpadSubtract')Z=Math.max(.75,Z-.25)} // 顯示比例0.75~3倍(預設1)
 if(e.type=='keydown'&&!e.repeat&&inG&&!ex&&me.l&&!st.over&&gm!='watch'&&(!me.u||showP))depKey(e.code);if(e.code=='Space'||e.code.startsWith('Arrow'))e.preventDefault()}
on(window,'keydown',onKey);on(window,'keyup',onKey);on(window,'blur',()=>{K={}});
function depKey(c){let h=1; // 佈署面板操作(鍵盤與手柄共用)
 if(c=='ArrowUp'||c=='KeyW')pi=(pi+2)%3;else if(c=='ArrowDown'||c=='KeyS')pi=(pi+1)%3;
 else if(c=='ArrowLeft'||c=='KeyA')wsel=(wsel+2)%3;else if(c=='ArrowRight'||c=='KeyD')wsel=(wsel+1)%3;
 else{h=0;if(c=='Space'){const t=UT[pi][0];if(me.l[t]>0)dep(t)}}
 if(h)panel()}
let GP={},gpPrev={}; // GP=手柄目前按住的虛擬按鍵
const held=()=>{const h={...K};for(const k in GP)if(GP[k])h[k]=true;return h};
every(()=>{if(inG){const Z=(!me.u||showP||st.over||ex)?{}:held();send({t:'in',tn:(Z.KeyD||Z.ArrowRight?1:0)-(Z.KeyA||Z.ArrowLeft?1:0),th:(Z.KeyW||Z.ArrowUp?1:0)-(Z.KeyS||Z.ArrowDown?1:0),f1:!!Z.Space,f2:!!Z.KeyF})}},50);
const myBase=()=>[...objs.values()].find(o=>o.k=='base'&&o.tm==me.tm),flash=t=>{msg=t;msgT=Date.now()+2500};
$('mm').onclick=e=>{if(gm!='watch')return;const r=$('mm').getBoundingClientRect(),x=(e.clientX-r.left)/r.width*WD,y=(e.clientY-r.top)/r.height*WD;if(Math.hypot(x-1280,y-1280)>1280)return;fol=0;cam.x=x;cam.y=y;flash('視角移至小地圖位置')};
cv.onmousedown=()=>{drag=1;dm=0};on(window,'mouseup',()=>{drag=0});
cv.onmousemove=e=>{if(drag&&gm=='watch'&&!ckM.on){dm+=Math.abs(e.movementX)+Math.abs(e.movementY);if(dm>4){fol=0;cam.x-=e.movementX/Z;cam.y-=e.movementY/Z}}};
cv.onclick=e=>{if(!inG||!me.l||ex)return;const[wx,wy]=s2w(e.clientX,e.clientY);
 if(gm=='watch'){if(dm>4)return;let o2=null,bd=26;for(const o of objs.values()){if(PJ.includes(o.k))continue;const d=Math.hypot(o.x-wx,o.y-wy);if(d<bd){bd=d;o2=o}}if(o2){fol=o2.id;flash(`切換視角：${tnm(o2.tm)}隊${NM[o2.k]}`)}return}
 if(st.over)return;const b=myBase();if(!b||Math.hypot(wx-b.x,wy-b.y)>30)return;const u=objs.get(me.u);if(!u)return;
 if(Math.hypot(u.x-b.x,u.y-b.y)<=baseR(u)){showP=1;last='';panel()}else baseKey()};
// ---- 繪製：地形 → 地面/海面單位 → 天空層(青色霧+雲) → 空中單位 ----
function baseKey(){if(gm=='watch'||st.over||!me.l)return;if(showP&&me.u)return cancel();if(!objs.get(me.u))return;
 send({t:'rtb'});flash('自動返航中：碰到基地會自動收回並開啟佈署（按轉向鍵可取消）')} // R：任意位置都可回航
const tnm=t=>TN[CI[t]],baseR=u=>u&&u.k=='ship'?128:96;
let Z=1,VW=1,VH=1,smoke=[]; // Z=顯示倍率(0.75~3，預設1)，只影響世界與物件繪製；VW/VH=目前可見的世界範圍(px)
const stars=[];while(stars.length<60){const r=3+Math.random()**2*46,x=-300+Math.random()*3160,y=-300+Math.random()*3160;if(Math.hypot(x-1280,y-1280)>1280+r+20)stars.push({x,y,r,c:Math.random()<.5})} // 太空裝飾光體60顆
for(let n=0;n<3;){const x=Math.random()*2560,y=Math.random()*2560;if(Math.hypot(x-1280,y-1280)>1320){stars.push({x,y,r:8,c:2,ph:Math.random()*6.283,w:1.1+Math.random()*1.8});n++}} // 3顆直徑16px白色不同步閃爍光體
function sp(o){const X=o.x-OX,Y=o.y-OY;if(X<-32||Y<-32||X>VW+32||Y>VH+32)return;
 cx.save();cx.translate(X|0,Y|0);if(o.k!='base')cx.rotate(o.a);const sc=spr[o.k][CI[o.tm]],hh=sc.width/2;cx.drawImage(sc,-hh,-sc.height/2);if(o.k=='ship'&&o.ga!=null){cx.translate(-12,0);cx.rotate(o.ga-o.a+Math.PI/2);const rc=o.rc?3:0;cx.drawImage(TUR[CI[o.tm]],-8,-16+rc);if(o.rc){cx.fillStyle='#fd4';cx.fillRect(-4,-21,8,6);cx.fillStyle='#fa2';cx.fillRect(-2,-25,4,6)}} /* 主砲塔(開火時後座+砲口焰) */ if(o.k=='heli'){cx.rotate(Date.now()/45%6.283);cx.fillStyle='#ccc';cx.fillRect(-15,-1.5,30,3);cx.fillRect(-1.5,-15,3,30)} // 螺旋槳旋轉動畫
 cx.restore();
 const m=MX[o.k];if(m&&o.hp<m){const by=o.k=='base'||o.k=='ship'?30:22;cx.save();cx.translate(X,Y);if(ckM.on)cx.rotate(-ckM.th);cx.fillStyle='#000';cx.fillRect(-12,-by,24,4);cx.fillStyle='#4f4';cx.fillRect(-11,-by+1,22*o.hp/m,2);cx.restore()}} // 血條：駕駛艙視角時反向旋轉維持水平
// ---- 日夜：換日線 = 世界圈上一條「經線」(正射投影的半橢圓弧)，由左緣緩緩掃向右緣；到最右緣後由左緣重來，且左右兩側日/夜互換，故換圈瞬間畫面完全連續 ----
// 線與日夜皆以「世界座標」計算：玩家穿越圓周從對側出現時，只是換到該位置當下的日/夜，換日線本身不會位移或跳變
const LAP=180; // 換日線由左緣掃到右緣的秒數(日落或日出一次)，整個晝夜循環=2×LAP
const dayT=()=>st.tk!=null?tkRef/20+Math.min(.3,(Date.now()-tAt)/1000):(Date.now()-T0)/1000;
function sunState(){const t=dayT()/LAP+DS,n=Math.floor(t);return{s:Math.sin(-Math.PI/2+Math.PI*(t-n)),left:n%2==0}} // s=-1(左緣)…+1(右緣)；left=夜在線左側(日落掃過)，否則日在線左側(日出掃過)
const curveX=(y,s)=>1280+1280*s*Math.sqrt(Math.max(0,1-((y-1280)/1280)**2));
const nightK=(x,y)=>DN?DN-1:Math.max(0,Math.min(1,.5+(SS.left?-1:1)*(x-curveX(y,SS.s))/90)); // 0=白天 1=夜晚(換日線兩側各約90px漸層)
function nightPath(c,S,k,ox,oy,off,night){if(DN){c.beginPath();if(night==(DN==2))c.rect(-ox*k-5000,-oy*k-5000,WD*k+10000,WD*k+10000);return} // 日戰/夜戰：整張圖固定，無換日線
 const toL=S.left==night,N=64;c.beginPath();
 for(let i=0;i<=N;i++){const y=i/N*WD,X=(curveX(y,S.s)+(toL?off:-off)-ox)*k,Y=(y-oy)*k;i?c.lineTo(X,Y):c.moveTo(X,Y)}
 const bx=((toL?-5000:WD+5000)-ox)*k;c.lineTo(bx,(WD-oy)*k);c.lineTo(bx,(0-oy)*k);c.closePath()} // night=true：夜側區域；false：日側區域
const TW=S=>DN?1:Math.min(1,(1-Math.abs(S.s))*6); // 緣起/緣盡時黃昏帶收斂，避免左緣出現殘影
function termLine(c,S,k,ox,oy,w,glow){if(DN)return;c.beginPath();for(let i=0;i<=64;i++){const y=i/64*WD,X=(curveX(y,S.s)-ox)*k,Y=(y-oy)*k;i?c.lineTo(X,Y):c.moveTo(X,Y)}
 const col=S.left?'255,150,70':'255,215,130';if(glow){c.strokeStyle=`rgba(${col},.18)`;c.lineWidth=w*7;c.stroke()}c.strokeStyle=`rgba(${col},.85)`;c.lineWidth=w;c.stroke()}
function drawNight(){if(!mapN)return;const tw=TW(SS);
 for(const[off,al]of[[44,.3],[22,.5],[0,1]]){cx.save();nightPath(cx,SS,1,OX,OY,off*tw,true);cx.clip();cx.globalAlpha=al;cx.drawImage(mapN,-OX,-OY);if(wN)cx.drawImage(wN,-OX,-OY);cx.restore()} // 夜側地形(含水流)：三層由淡到實，形成黃昏漸層
 termLine(cx,SS,1,OX,OY,2,1)}
function nightSky(){const tw=TW(SS);for(const[off,al]of[[44,.3],[22,.5],[0,1]]){cx.save();nightPath(cx,SS,1,OX,OY,off*tw,true);cx.clip();cx.globalAlpha=al;cx.fillStyle='rgba(4,10,48,.30)';cx.fillRect(0,0,VW,VH);cx.restore()}}
function drawWater(){const t=Date.now()/1000,p0=Math.floor(t/1.5),p1=Math.floor(t); // 深海細點每1.5秒、淺海每1秒整體左移1格(4px)，營造水流
 if(!wC||(p0==wPh[0]&&p1==wPh[1]))return;wPh=[p0,p1];const w=wC.getContext('2d'),w2=wN.getContext('2d');w.clearRect(0,0,WD,WD);w2.clearRect(0,0,WD,WD);
 for(let py=0;py<640;py++){const r=py*640;for(let px=0;px<640;px++){const c=wcls[r+px];if(!c)continue;if(wpat[r+(px+(c==1?p0:p1))%640]){w.fillStyle=c==1?'#2a63c4':'#7bd0f4';w.fillRect(px*4,py*4,4,4);w2.fillStyle=c==1?'#0d2a5c':'#2a7aa8';w2.fillRect(px*4,py*4,4,4)}}}}
function bridge(o){const X=o.x-OX,Y=o.y-OY;if(X<-40||Y<-40||X>VW+40||Y>VH+40)return;cx.save();cx.translate(X|0,Y|0);cx.rotate(o.a);cx.fillStyle='#666';cx.fillRect(-22,-9,44,18);cx.fillStyle='#c9cdc9';cx.fillRect(-22,-6,44,12);cx.restore()} // 橋(無血條)
function cloud(c){const X=c.x-OX-100,Y=c.y-OY;if(X<-260||Y<-160||X>VW||Y>VH)return;
 const k=nightK(c.x-100,c.y),L=(a,b)=>Math.round(a+(b-a)*k);cx.fillStyle=`rgba(${L(255,62)},${L(251,72)},${L(230,110)},${.72-.02*k})`; // 雲隨日夜漸變(夜間偏暗藍)
 cx.beginPath();for(const[a,b,r]of c.p){cx.moveTo(X+(a+r)*c.s,Y+b*c.s);cx.arc(X+a*c.s,Y+b*c.s,r*c.s,0,6.283)}cx.fill()} // 多個圓合成平滑輪廓，一次填色避免疊色
// ---- 駕駛艙雷達：比例尺1:12(偵測範圍=儀表半徑80px=世界960px)，上方=控制單位航向，±60°為瞄準區(半徑40px內為黑底)；各區底色半透明；空軍(圓點)每1秒隱藏0.25秒(全體同步)，滯空直升機與其他單位恆亮 ----
// 瞄準線：圓心朝正上方的1px白色半徑；與可見的敵方圖標相交時，該圖標轉橘色，且40px圈改為1px橘色圈
function radar(u){const C=84,R=80,RI=40,S=Math.PI/3,P=-Math.PI/2,A=6.283185,pt=(r,a)=>[C+r*Math.cos(a),C+r*Math.sin(a)];rx.clearRect(0,0,168,168);if(!u)return;
 const on=Date.now()%1000<750,ca=Math.cos(u.a),sa=Math.sin(u.a),ph=u.k=='ship'&&u.ga!=null?u.ga-u.a:0,cp=Math.cos(ph),sp2=Math.sin(ph),K=['plane','heli','ship','tank','aa','base'],L=[];let hit=false;
 for(const o of objs.values()){if(o===u||!K.includes(o.k))continue;const dx=o.x-u.x,dy=o.y-u.y;if(dx*dx+dy*dy>960*960)continue;
  const air=o.k=='plane'||o.k=='heli';if(air&&!on&&!(o.k=='heli'&&o.hv>=2))continue;
  const f=dx*ca+dy*sa,r=-dx*sa+dy*ca,X=C+r/12,Y=C-f/12,en=o.tm!=u.tm,h=o.k=='base'?3.5:2.5; // f=前方分量、r=右方分量
  const hi=en&&Math.abs((X-C)*cp+(Y-C)*sp2)<=h+.5&&(Y-C)*cp-(X-C)*sp2-h<=0&&(Y-C)*cp-(X-C)*sp2+h>=-R; // 圖標外框與瞄準線(x=C，y由C-R到C)相交
  if(hi)hit=true;L.push({o,X,Y,en,hi})}
 const reg=(f,a0,a1)=>{rx.fillStyle=f;rx.beginPath();rx.moveTo(...pt(RI,a0));rx.lineTo(...pt(R,a0));rx.arc(C,C,R,a0,a1);rx.lineTo(...pt(RI,a1));rx.arc(C,C,RI,a1,a0,true);rx.closePath();rx.fill()}; // 環形扇區(互不重疊，半透明才不會疊色)
 reg('rgba(32,32,32,.5)',P+ph+S,P+ph-S+A); // 瞄準區以外
 reg('rgba(120,120,120,.5)',P+ph-S,P+ph+S); // 瞄準區
 rx.fillStyle='rgba(0,0,0,.5)';rx.beginPath();rx.arc(C,C,RI,0,A);rx.fill();
 for(const[r,w]of[[20,1],[40,2],[80,2]]){const o4=r==40&&hit;rx.strokeStyle=o4?'#f80':'#fff';rx.lineWidth=o4?1:w;rx.beginPath();rx.arc(C,C,r,0,A);rx.stroke()}
 rx.strokeStyle='#fff';rx.lineWidth=3;for(const k of[-1,1]){rx.beginPath();rx.moveTo(C,C);rx.lineTo(C+Math.sin(k*S+ph)*R,C-Math.cos(k*S+ph)*R);rx.stroke()}
 rx.lineWidth=1;rx.beginPath();rx.moveTo(C,C);rx.lineTo(...pt(R,P+ph));rx.stroke(); // 瞄準線
 for(const{o,X,Y,en,hi}of L){const c=en?(hi?'#f80':'#f00'):'#0f0';rx.fillStyle=rx.strokeStyle=c;rx.beginPath();
  if(o.k=='base'){rx.fillRect(X-3.5,Y-3.5,7,7);continue}
  if(o.k=='aa'){rx.lineWidth=1.5;rx.moveTo(X-2.5,Y-2.5);rx.lineTo(X+2.5,Y+2.5);rx.moveTo(X+2.5,Y-2.5);rx.lineTo(X-2.5,Y+2.5);rx.stroke()}
  else if(o.k=='ship'){rx.moveTo(X,Y-2.5);rx.lineTo(X+2.5,Y+2.5);rx.lineTo(X-2.5,Y+2.5);rx.closePath();rx.fill()}
  else{rx.arc(X,Y,2.5,0,A);rx.fill()}} // 戰鬥機/直升機/坦克：直徑5px圓點
 rx.fillStyle='#fff';rx.beginPath();rx.arc(C,C,2.5,0,A);rx.fill()}
function draw(){(raf=requestAnimationFrame(draw));{const rv=inG&&ckM.on?'block':'none';if(rd.style.display!=rv)rd.style.display=rv;}const vv=TOUCH&&inG&&me.l&&gm!='watch'&&me.u&&!showP&&!st.over?'block':'none';if(vp.style.display!=vv)vp.style.display=vv;{const bp=vp.querySelector('[data-k=KeyP]'),d=me.gl!=null?'flex':'none';if(bp.style.display!=d)bp.style.display=d} // P鍵僅艦艇模式顯示
{const tv=TOUCH&&inG&&me.l?'block':'none';if(tb.style.display!=tv){tb.style.display=tv;if(tv=='none')tbM.style.display='none'}}if(!inG||!me.l)return;
 for(const o of objs.values()){if(Math.abs(o.X-o.x)>150||Math.abs(o.Y-o.y)>150){o.x=o.X;o.y=o.Y}else{o.x+=(o.X-o.x)*.4;o.y+=(o.Y-o.y)*.4}}
 const wf=gm=='watch'&&fol?objs.get(fol):null,u=gm=='watch'?(wf&&CTRL.includes(wf.k)?wf:undefined):objs.get(me.u),b=myBase(); // 觀戰：被跟隨的戰鬥機/直升機/艦艇可進入駕駛艙視角
 if(gm=='watch'){const K=held(),fo=objs.get(fol),dx=(K.KeyD||K.ArrowRight?1:0)-(K.KeyA||K.ArrowLeft?1:0),dy=(K.KeyS||K.ArrowDown?1:0)-(K.KeyW||K.ArrowUp?1:0);
  if(dx||dy)fol=0;if(fo&&fol){cam.x=fo.x;cam.y=fo.y}else{fol=0;cam.x=Math.max(0,Math.min(WD,cam.x+dx*12/Z));cam.y=Math.max(0,Math.min(WD,cam.y+dy*12/Z))}}
 else if(u){cam.x=u.x;cam.y=u.y}
 const ck=CK&&u,Rz=ck?Math.hypot(cv.width,cv.height)/Z+40:0;let th=0;
 if(ck){ // 駕駛艙視角：2D偽第一人稱。以自己單位為中心、航向朝上；剔除範圍放大成外接方塊(2*Rz)，單位位於區域座標(Rz,Rz)
  const sd=(a,b)=>((a-b+Math.PI)%6.283185307+6.283185307)%6.283185307-Math.PI,nw=performance.now(),f=Math.min(3,ckT?(nw-ckT)/16.667:1);ckT=nw; // f：以時間正規化，與螢幕更新率無關
  if(ckId!=u.id){ckId=u.id;ckA=null;ckL=null}if(ckA==null){ckA=u.a;ckV=u.a}const pa=ckA;ckA+=sd(u.a,ckA)*(1-Math.pow(.75,f)); // 航向平滑
  ckV+=sd(ckA,pa)*CK_FOLLOW; // 畫面只跟隨CK_FOLLOW比例的轉角
  {const of=sd(u.a,ckV),a=Math.abs(of);ckV+=Math.sign(of)*Math.min(a,Math.max(a*CK_REC*f,CK_FLOOR*f))} // 回正：指數+最低速度，直線飛行約2.5秒回到正上
  {const of=sd(u.a,ckV);if(Math.abs(of)>CK_MAX)ckV=u.a-Math.sign(of)*CK_MAX} // 單位在畫面上的傾斜上限15°
  th=-Math.PI/2-ckV;
  if(ckL&&Math.hypot(u.x-ckL.x,u.y-ckL.y)>400)ckF=1; // 穿越世界圓周瞬間：畫面淡入
  ckL={x:u.x,y:u.y};{const nb=performance.now(),dt=Math.min(100,nb-(ckBT||nb));ckBT=nb;ckBo=Math.max(0,Math.min(1,ckBo+((gm=='watch'?u.fl:me.bt>0)?1:-1)*dt/2000))} // 加力燃燒：機體在畫面上緩緩上移1格(32px)，2秒完成；結束後2秒緩緩退回
  VW=VH=2*Rz;OX=u.x-Rz;OY=u.y-Rz;ckM={on:1,th,ux:u.x,uy:u.y,sx:cv.width/2,sy:cv.height*.76-32*Z*ckBo*ckBo*(3-2*ckBo)}}
 else{ckA=null;ckT=null;ckL=null;ckId=0;ckBo=0;ckBT=0;ckM={on:0};VW=cv.width/Z;VH=cv.height/Z;
  OX=VW>=WD?Math.round((WD-VW)/2):Math.round(Math.max(0,Math.min(WD-VW,cam.x-VW/2)));
  OY=VH>=WD?Math.round((WD-VH)/2):Math.round(Math.max(0,Math.min(WD-VH,cam.y-VH/2)))}
 cx.setTransform(1,0,0,1,0,0);cx.fillStyle='#03060c';cx.fillRect(0,0,cv.width,cv.height); // 太空
 if(ck){const c=Math.cos(th),s=Math.sin(th);cx.setTransform(Z*c,Z*s,-Z*s,Z*c,ckM.sx-Z*Rz*(c-s),ckM.sy-Z*Rz*(s+c))}else cx.setTransform(Z,0,0,Z,0,0);cx.imageSmoothingEnabled=false;
 for(const s of stars){const X=s.x-OX,Y=s.y-OY;if(X<-s.r*2||Y<-s.r*2||X>VW+s.r*2||Y>VH+s.r*2)continue;
  if(s.c==2){cx.fillStyle=`rgba(255,255,255,${.2+.8*(.5+.5*Math.sin(Date.now()/1000*s.w+s.ph))})`}else if(s.c){cx.fillStyle='rgba(255,255,255,.14)';cx.beginPath();cx.arc(X,Y,s.r*1.8,0,6.283);cx.fill();cx.fillStyle='#f4f6ff'}else cx.fillStyle='#363b46';
  cx.beginPath();cx.arc(X,Y,s.r,0,6.283);cx.fill();if(!s.c){cx.strokeStyle='#4a5160';cx.lineWidth=1;cx.stroke()}}
 drawWater();cx.drawImage(mapC,-OX,-OY);if(wC)cx.drawImage(wC,-OX,-OY);SS=sunState();drawNight();
 if(b){cx.strokeStyle='rgba(120,200,255,.5)';cx.lineWidth=1;cx.setLineDash([6,6]);cx.beginPath();cx.arc(b.x-OX,b.y-OY,baseR(u),0,6.283);cx.stroke();cx.setLineDash([])}
 for(const o of objs.values())if(o.k=='ship'||o.k=='t')sp(o); // 艦艇、魚雷在橋的下層
 for(const o of objs.values())if(o.k=='bridge')bridge(o);
 for(const o of objs.values())if(o.k=='tank'||o.k=='aa'||o.k=='base')sp(o); // 坦克、砲台、基地在橋的上層
 cx.save();cx.beginPath();cx.arc(1280-OX,1280-OY,1279,0,6.283);cx.clip(); // 天空層只顯示在世界圓內，雲不進入太空
 cx.fillStyle='rgba(0,210,210,.10)';cx.fillRect(0,0,VW,VH);nightSky();clouds.forEach(c=>c.x=(c.x+.25)%(WD+150));clouds.forEach(cloud);cx.restore();
 for(const o of objs.values())if(o.fl&&o.k=='plane'&&smoke.length<700)smoke.push({x:o.x-Math.cos(o.a)*14+(Math.random()-.5)*3,y:o.y-Math.sin(o.a)*14+(Math.random()-.5)*3,t:0}); // 加力燃燒尾煙
 smoke=smoke.filter(p=>p.t<100);for(const p of smoke){const k=p.t/100;cx.fillStyle=`rgba(255,255,255,${.55*(1-k)})`;cx.beginPath();cx.arc(p.x-OX,p.y-OY,2.5+k*7,0,6.283);cx.fill();p.t++}
 for(const o of objs.values())if(!SURF.includes(o.k))sp(o);
 for(const o of objs.values())if(o.nm){cx.save();cx.translate(o.x-OX,o.y-OY);if(ckM.on)cx.rotate(-ckM.th);cx.font=`${16/Z}px sans-serif`;cx.textAlign='center';cx.textBaseline='top';cx.lineWidth=3/Z;cx.strokeStyle='#000';const Y=o.k=='ship'?28:20;cx.strokeText(o.nm,0,Y);cx.fillStyle=TC[CI[o.tm]];cx.fillText(o.nm,0,Y);cx.restore()} // 玩家帳號
 fx=fx.filter(f=>f.t<14);for(const f of fx){const r=f.t*(f.b?2.2:1.2)+3;cx.fillStyle=f.t<6?'#ff6':'#f62';for(let i=0;i<8;i++)cx.fillRect(f.x-OX+Math.cos(i*.785)*r-2|0,f.y-OY+Math.sin(i*.785)*r-2|0,4,4);f.t++}
 if(fol){const fo=objs.get(fol);if(fo){cx.strokeStyle='#fff';cx.lineWidth=1;cx.beginPath();cx.arc(fo.x-OX,fo.y-OY,22,0,6.283);cx.stroke()}}
 for(const d of dg){const X=d.x-OX,Y=d.y-OY;cx.save();cx.translate(X,Y);if(ckM.on)cx.rotate(-ckM.th);cx.fillStyle=`rgba(130,225,255,${1-d.t/40})`;cx.font='bold 13px sans-serif';cx.textAlign='center';cx.fillText('閃避',0,-18-d.t*.5);cx.restore();d.t++}dg=dg.filter(d=>d.t<40); // 艦艇閃避提示
cx.setTransform(1,0,0,1,0,0);if(ck&&ckF>0){cx.fillStyle=`rgba(0,0,0,${ckF})`;cx.fillRect(0,0,cv.width,cv.height);ckF=Math.max(0,ckF-.08)} // 以下(小地圖、字幕)不受縮放影響
 mx.clearRect(0,0,128,128);mx.drawImage(mapC,0,0,128,128);mx.save();nightPath(mx,SS,128/WD,0,0,0,true);mx.clip();mx.drawImage(mapN,0,0,128,128);mx.restore();termLine(mx,SS,128/WD,0,0,1.5,0);
 for(const o of objs.values()){if(PJ.includes(o.k))continue;mx.fillStyle=o.id==me.u||o.id==fol?'#fff':TC[CI[o.tm]]||'#fff';const s=o.k=='base'?4:2;mx.fillRect(o.x/20-s/2,o.y/20-s/2,s,s)}
 if(ck)radar(u);
 if(gm=='watch'){const bs=[...objs.values()].filter(o=>o.k=='base');
  hud.textContent=TN.slice(0,nt).map((_,i)=>{const n=tnm(i),bb=bs.find(o=>o.tm==i);return `${n}隊  基地${bb?bb.hp:'✗'}/10  空軍UP${st.air?st.air[i]:'?'}  [${['積極混戰','艦隊戰','消極巡弋'][st.stg&&st.stg[i]]||'-'}]${st.out&&st.out[i]?'  (淘汰)':''}`}).join('\n')+`\n縮放:${Z}x  ${DNN[DN]}\n點單位=切換視角　V=駕駛艙(戰鬥機/直升機/艦艇)　WASD/方向鍵/拖曳=移動視角`+(ckM.on?'\n視角：駕駛艙':'')+(Date.now()<msgT?'\n'+msg:'');return}
 const near=u&&b&&Math.hypot(u.x-b.x,u.y-b.y)<=baseR(u),pl=u&&me.am!=null;
 const ab=me.sp!=null?`  加力:${me.bt>0?'燃燒中 '+Math.ceil(me.bt/20)+'s':me.bc>0?'冷卻 '+Math.ceil(me.bc/20)+'s':me.sp>=3?'按W啟動':'速度3時按W'}`:'';
 hud.textContent=`${tnm(me.tm)}隊  HP:${u?u.hp:'-'}  基地:${b?b.hp:0}/10  UP 機${me.l.plane} 直${me.l.heli} 艦${me.l.ship}  敵方飛機UP:${st.air?st.air[1-me.tm]:'?'}  縮放:${Z}x  ${DNN[DN]}`+
  (pl?`\n${me.sp!=null?'速度:'+me.sp+(me.rtb?'(回航)':'')+'  ':''}空對地飛彈:${me.am}/10${ab}`:'')+(me.ks!=null?`\n航速:${me.ks} px/秒${me.rtb?'(回航)':''}`:'')+(me.gl!=null?`\n主砲[P]:${me.gl?'鎖定':'擺動掃瞄'}`:'')+(near?'\n▶ 按 R 可更換佈署':'')+(st.aiw?'\nAI待命中：我方佈署後開始行動':'')+(Date.now()<msgT?'\n'+msg:'')}
// ---- 駕駛艙視角切換與手機虛擬按鍵 ----
const CTRL=['plane','heli','ship'],CK_FOLLOW=.6,CK_REC=.014,CK_FLOOR=.001,CK_MAX=15/57.2958; // 駕駛艙鏡頭：旋轉跟隨比例/回正係數(每幀@60fps)/最低回正速度(rad/幀)/最大傾斜
function setDV(v){DV=+v?1:0;try{localStorage.setItem('dv',DV)}catch{}}
function toggleCK(){if(!inG)return;CK=!CK;ckA=null;const w=gm=='watch',k=TOUCH?'工具箱「視角」':'V';flash(CK?(w?`駕駛艙視角（點選戰鬥機/直升機/艦艇後生效，${k}切換）`:`駕駛艙視角（${k}切換）`):`鳥瞰視角（${k}切換）`)}
function s2w(px,py){if(!ckM.on)return[px/Z+OX,py/Z+OY];const dx=(px-ckM.sx)/Z,dy=(py-ckM.sy)/Z,c=Math.cos(ckM.th),s=Math.sin(ckM.th);return[ckM.ux+c*dx+s*dy,ckM.uy-s*dx+c*dy]} // 螢幕座標→世界座標(含駕駛艙旋轉)
const TOUCH=matchMedia('(pointer:coarse)').matches||'ontouchstart' in window;root.classList.toggle('touch',TOUCH);let mmOn=!TOUCH; // 手機：小地圖預設收起；工具箱或[M]開關
function toggleMM(){mmOn=!mmOn;$('mm').style.display=mmOn?'block':'none'}
const vp=document.createElement('div');vp.id='wc-vp';
vp.innerHTML=[['ArrowUp','▲','left:80px;bottom:80px;width:62px;height:62px'],['ArrowLeft','◀','left:10px;bottom:10px;width:62px;height:62px'],['ArrowDown','■','left:80px;bottom:10px;width:62px;height:62px'],['ArrowRight','▶','left:150px;bottom:10px;width:62px;height:62px'],
 ['Space','主','right:10px;bottom:134px;width:80px;height:80px;font-size:26px'],['KeyF','副','right:100px;bottom:134px;width:62px;height:62px'],['KeyP','P','right:10px;bottom:226px;width:62px;height:62px']]
 .map(([k,t,c])=>`<b data-k="${k}" style="${c}">${t}</b>`).join('');
root.appendChild(vp);
// ---- 手機「工具箱」：收納手機沒有對應按鍵的鍵盤快捷鍵(Esc/F1/+/-/Enter/Tab) ----
const tb=document.createElement('div');tb.id='wc-tb';tb.innerHTML='<b id=wc-tbI>🧰</b><div id=wc-tbM></div>';root.appendChild(tb);
const tbM=$('tbM'),inP=()=>inG&&gm!='watch'&&me.l,
 TBI=[['返航',baseKey,0,inP],['視角',toggleCK,0,()=>inG,()=>CK],['地圖',toggleMM,0,()=>inG,()=>mmOn],
  ['離開',()=>ex?escClose():escOpen()],['字幕',toggleCap],['放大',()=>{Z=Math.min(3,Z+.25)},1],['縮小',()=>{Z=Math.max(.75,Z-.25)},1]];  // [名稱,動作,點選後是否保持開啟,顯示條件,是否亮起(切換狀態)]；每項都是虛擬按鍵
function tbBuild(){tbM.textContent='';for(const[n,f,keep,ok,on]of TBI){if(ok&&!ok())continue;const i=document.createElement('i');i.textContent=n;if(on&&on())i.className='on';i.onclick=()=>{f();if(!keep)tbM.style.display='none'};tbM.appendChild(i)}}
$('tbI').onclick=()=>{if(tbM.style.display=='grid'){tbM.style.display='none'}else{tbBuild();tbM.style.display='grid'}};

vp.querySelectorAll('b').forEach(b=>{const k=b.dataset.k;
 b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture&&b.setPointerCapture(e.pointerId);b.classList.add('on');if(k=='KeyP'){if(inG&&me.gl!=null)send({t:'gm'})}else K[k]=true};
 b.onpointerup=b.onpointercancel=()=>{b.classList.remove('on');K[k]=false};b.oncontextmenu=e=>e.preventDefault()}); // 方向=ArrowKeys、主=Space、副=F；▲前進(按住=加力)、■停止
// ---- 遊戲手柄(標準配置，Xbox 按鍵名；PS：A=✕ B=○ X=□ Y=△) ----
function gpPoll(){const all=navigator.getGamepads?[...navigator.getGamepads()].filter(p=>p&&p.connected):[],p=all.find(p=>p.mapping=='standard')||all[0];
 if(!p||!document.hasFocus()){GP={};return}
 const b=i=>!!p.buttons[i]&&(p.buttons[i].pressed||p.buttons[i].value>.3),ax=i=>p.axes[i]||0; // 搖桿死區：轉向.35，進退.6(避免轉向時誤變速)
 const v={L:b(14)||ax(0)<-.35,R:b(15)||ax(0)>.35,U:b(12)||ax(1)<-.6,D:b(13)||ax(1)>.6,A:b(0),B:b(1),X:b(2),Y:b(3),LB:b(4),RB:b(5),LT:b(6),RT:b(7),BK:b(8),ST:b(9),R3:b(11),ZI:ax(3)<-.7,ZO:ax(3)>.7},old=gpPrev,hit=k=>v[k]&&!old[k];
 gpPrev=v;GP={};
 if(!inG){if(hit('A')&&$('go'))join();return} // 選單：A=進入
 if(hit('ST')&&me.l){ex?escClose():escOpen();return}
 if(ex){if(hit('U')||hit('D')){exi^=1;exDraw()}if(hit('A'))exi?escLeave():escClose();else if(hit('B'))escClose();return}
 if(hit('BK'))toggleMM();if(hit('R3'))toggleCK();if(hit('ZI'))Z=Math.min(3,Z+.25);if(hit('ZO'))Z=Math.max(.75,Z-.25);
 if(st.over){if(hit('A'))gm=='watch'?leaveWatch():rst();return}
 if(gm=='watch'){GP={KeyA:v.L,KeyD:v.R,KeyW:v.U,KeyS:v.D}; // A=跟隨下一個單位，B=自由視角
  if(hit('A')){const l=[...objs.values()].filter(o=>CTRL.includes(o.k));if(l.length){const o=l[(l.findIndex(o=>o.id==fol)+1)%l.length];fol=o.id;flash(`切換視角：${tnm(o.tm)}隊${NM[o.k]}`)}}
  if(hit('B'))fol=0;return}
 if(!me.l)return;
 if(!me.u||showP){if(Date.now()<dieUntil)return; // 佈署面板
  if(hit('U'))depKey('ArrowUp');else if(hit('D'))depKey('ArrowDown');else if(hit('L'))depKey('ArrowLeft');else if(hit('R'))depKey('ArrowRight');else if(hit('A'))depKey('Space');else if(hit('B')&&showP)cancel();return}
 if(hit('B'))baseKey();if(hit('Y')&&me.gl!=null)send({t:'gm'});
 GP={KeyA:v.L,KeyD:v.R,KeyW:v.U||v.RT,KeyS:v.D||v.LT,Space:v.A||v.RB,KeyF:v.X||v.LB}}
every(gpPoll,30);
menu();draw();

 setDV(1);menu();
 glob.Warcraft._={direct,trainMenu,trainStart,trainStop,back:menu,exit:()=>opt.onExit&&opt.onExit(),join,leaveWatch,mOpt,pick,dep,wpick,cancel,escClose,escLeave,rst,setDV,setEsc:v=>{escOn=v},setDn:v=>{dnSel=+v}};
 const api={play(c={}){send({mode:'solo',nt:2,dn:0,esc:false,...c,t:'join'});if(inG)bx.style.display='none',last=''},
  menu(){link.leave();menu()},getLastLog:link.getLastLog,
  destroy(){gone=1;if(job){job.stop();job=null}link.leave();timers.forEach(clearInterval);cancelAnimationFrame(raf);off.forEach(f=>f());ac&&ac.close();root.remove();style.remove();active=null}};
 return active=api}
const Warcraft={start,Game:Sim.Game,GD:Sim.GD,SIMV:Sim.SIMV,WATCH_TK:Sim.WATCH_TK,_:{}};
glob.Warcraft=Warcraft;
if(typeof window!='undefined'){let game=null,ov='';
 (glob.Games=glob.Games||{}).warcraft={name:'WarCraft',icon:'⚔️',desc:'海陸空對戰AI軍團，或觀賞AI互打。',
  mount(el,api){ov=document.body.style.overflow;document.body.style.overflow='hidden';
   game=start({container:el,coins:()=>api.me()?.coins??0,charge:async item=>!!await api.insertCoin(item),name:api.me()?.nickname||'',onExit:()=>{location.hash='#game'}})},
  unmount(){if(!game)return;game.destroy();game=null;document.body.style.overflow=ov}}}
if(typeof module!='undefined'&&module.exports)module.exports=Warcraft;
})(typeof window!='undefined'?window:globalThis);
