/* 夜市套圈圈：遊戲室模組（代幣由資料庫 ring_toss_buy 扣款） */
(function(){
'use strict';
let raf=0,host=null,alive=null;
function mount(el,api){
const me={};alive=me;let buying=false;
host=document.createElement('div');el.append(host);
host.tabIndex=0;
const root=host.attachShadow({mode:'open'});
root.innerHTML="<style>\n:host{display:block;container-type:inline-size;outline:none;--bg:#f3f0f8;--ink:#221a3a;--panel:#fff;--red:#c92f3d}\n@media(prefers-color-scheme:dark){:host{--bg:#120e24;--ink:#f6efff;--panel:#241d42}}\nmain{box-sizing:border-box;background:var(--bg);color:var(--ink);font-family:\"Noto Sans TC\",\"PingFang TC\",\"Microsoft JhengHei\",sans-serif;user-select:none;-webkit-user-select:none}\nmain{max-width:1020px;margin:auto;padding:8px;display:grid;grid-template-columns:minmax(0,1fr) 290px;gap:12px;align-items:start}\n@container (max-width:620px){main{grid-template-columns:minmax(0,1fr)}}\naside input[type=file]{max-width:100%}\n.bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin:6px 0}\nb{font-size:1.25em;font-variant-numeric:tabular-nums}\ncanvas{display:block;width:100%;border-radius:10px}\nbutton,select{font:inherit;color:var(--ink);background:var(--panel);border:2px solid var(--red);border-radius:8px;padding:8px 14px;touch-action:none}\n#go{background:var(--red);color:#fff;flex:1}\nbutton:disabled{opacity:.45}\np{font-size:.9em;margin:6px 0}\ninput{font:inherit}#rec{border:3px solid var(--red);border-radius:10px;padding:0 10px}table{width:100%;border-collapse:collapse}td,th{padding:4px;border-bottom:1px solid #8886;text-align:left;overflow-wrap:anywhere}h2{font-size:1.1em}\n</style><main>\n<div class=\"play\">\n<canvas id=\"c\" width=\"700\" height=\"680\" aria-label=\"套圈圈遊戲畫面\"></canvas>\n<div class=\"bar\"><button id=\"L\">◀ 左移</button><button id=\"go\">按住蓄力，放開拋出</button><button id=\"R\">右移 ▶</button></div>\n</div>\n<aside>\n<div class=\"bar\"><span>分數 <b id=\"score\">0</b></span><span>代幣 <b id=\"coin\">10</b></span><span>剩餘圈圈 <b id=\"ring\">0</b></span>\n<label>仰角 <select id=\"ang\"><option value=\"0\">平拋</option><option value=\"15\" selected>仰 15°</option><option value=\"30\">仰 30°</option></select></label><button id=\"reset\">重新開始</button></div>\n<div class=\"bar\"><button id=\"buy1\">1 代幣 15 環</button><button id=\"buy5\">5 代幣 100 環</button><label><input type=\"checkbox\" id=\"tri\" disabled> 同時拋 3 環</label></div>\n<div id=\"rec\" hidden><p><strong>破紀錄了！</strong>留下暱稱：</p><div class=\"bar\"><input id=\"name\" maxlength=\"12\" placeholder=\"暱稱\"><button id=\"save\">儲存紀錄</button><button id=\"skip\">不記錄</button></div></div>\n<h2>排行榜</h2><table><thead><tr><th>暱稱</th><th>分數</th><th>時間</th></tr></thead><tbody id=\"board\"></tbody></table>\n<div class=\"bar\"><button id=\"exp\">匯出 JSON</button><label>匯入 JSON <input type=\"file\" id=\"imp\" accept=\".json,application/json\"></label></div>\n<p id=\"note\"></p>\n<p>鍵盤：← → 移動，按住空白鍵蓄力、放開拋出。沒有圈圈時，按空白鍵投 1 代幣。一場結束後按 Enter 回到開場（分數歸零，代幣不退）。</p>\n</aside></main>";

const $=id=>root.getElementById(id),g=$('c').getContext('2d');
const F=850,CAMZ=-300,CAMH=200,HOR=40,TIP=30,RR=16,H0=110,VMAX={0:1350,15:920,30:735};
let score,coin,rings,px,cones,landed,flies=[],mode100=false,gid,pending=null,charge,power,sweepT=0,throwT=9,msg,msgT=0,keys={};
const TABLE={5:15,7:15,9:37.5};
function reset(){score=0;rings=0;px=0;landed=[];flies=[];mode100=false;gid=Date.now();charge=false;power=0;$('rec').hidden=true;newCones();say('投入代幣開始');ui()}
function newCones(){cones=[];for(let r=0;r<10;r++){if(r==6||r==8)continue;const bot=r>6;
 for(let c=0;c<7;c++)cones.push({x:(c-3)*40,z:160+r*40,r,bot,y:TABLE[r]||0,h:bot?37.5:r<2?15:r<4?22.5:30,rad:r<2?5:10,v:(r+1)*2+Math.abs(c-3),hit:false})}}
function say(t){msg=t;msgT=2}
function ui(){coin=api.me().coins??0;$('score').textContent=score;$('coin').textContent=coin;$('ring').textContent=rings;
 const busy=buying||rings>0||flies.length>0||!$('rec').hidden;$('buy1').disabled=busy||coin<1;$('buy5').disabled=busy||coin<5;
 $('tri').disabled=!mode100;if(!mode100)$('tri').checked=false}
async function buy(cost){if(buying||rings>0||flies.length||!$('rec').hidden)return;
 if(coin<cost){say('代幣不足');return}
 buying=true;ui();say('投幣中…');
 let res;try{res=await api.sb.rpc('ring_toss_buy',{p_pack:cost})}catch(e){res={error:e}}
 if(!res.error)api.setCoins(res.data.coins);
 if(alive!==me)return;
 buying=false;
 if(res.error){say('投幣失敗');api.fail(res.error);ui();return}
 score=0;gid=Date.now();mode100=cost==5;rings=mode100?100:15;newCones();landed=[];say('拿到 '+rings+' 個圈圈！');ui()}
const P=(x,y,z)=>{const s=F/(z-CAMZ);return{x:350+x*s,y:HOR+(CAMH-y)*s,s}};
const sweep=()=>Math.sin(sweepT*1.7)*18*Math.PI/180;
let chargeT=0;
function press(){if(buying||flies.length||charge||!$('rec').hidden)return;if(!rings){buy(1);return}charge=true;power=0;chargeT=0}
const rnd=k=>(Math.random()+Math.random()-1)*k;
function release(){if(!charge)return;charge=false;
 const e0=+$('ang').value*Math.PI/180,a0=sweep(),v0=200+power*(VMAX[$('ang').value]-200),n=$('tri').checked?Math.min(3,rings):1;
 for(let i=0;i<n;i++){const m=n>1?1:0,o=i-(n-1)/2,a=a0+m*(o*.04+rnd(.025)),e=e0+m*rnd(.03),v=v0*(1+m*rnd(.05));
  flies.push({x:px+o*9,x0:px+o*9,y:H0,z:0,vx:v*Math.cos(e)*Math.sin(a),vz:v*Math.cos(e)*Math.cos(a),vy:v*Math.sin(e),t:0,cone:null,bounced:false,done:false})}
 rings-=n;throwT=0;ui()}
function land(f){f.done=true;landed.push(f)}
function move(f,d){
 f.t+=d;
 if(f.cone){f.y-=90*d;if(f.y<=f.cone.y+3){f.y=f.cone.y+3;land(f)}return}
 for(let i=0;i<8;i++){const h=d/8,py=f.y;f.vy-=980*h;f.x+=f.vx*h;f.y+=f.vy*h;f.z+=f.vz*h;
  if(f.vy<0){for(const c of cones){const top=c.y+c.h;if(!(py>top&&f.y<=top))continue;const q=Math.hypot(c.x-f.x,c.z-f.z);
    if(!c.hit&&q<(c.bot?11:12)){c.hit=true;f.cone=c;f.x=c.x;f.z=c.z;f.y=top;score+=c.v;say('套中！+'+c.v+' 分');ui();return}
    if(q<22&&!f.bounced){f.bounced=true;f.vx*=.3;f.vz*=.3;f.vy=60;say(c.bot?'敲到瓶口，彈開了':'碰到錐尖，彈開了');break}}}
  for(const r in TABLE){const tz=160+r*40,ty=TABLE[r];if(Math.abs(f.x)>140||Math.abs(f.z-tz)>18)continue;
   if(py>=ty&&f.y<=ty){f.y=ty+2;land(f);return}
   if(py<ty){f.z=tz-19;f.vz=-Math.abs(f.vz)*.2}}
  if(f.y<=2){f.y=2;land(f);return}}
}
function step(d){
 if(!charge)sweepT+=d;
 if(!flies.length&&!charge){const m=(keys.ArrowRight?1:0)-(keys.ArrowLeft?1:0);px=Math.max(-120,Math.min(120,px+m*130*d))}
 if(charge){chargeT+=d;const k=chargeT/1.4%2;power=k<1?k:2-k}
 throwT+=d;msgT-=d;
 if(!flies.length)return;
 flies.forEach(f=>{if(!f.done)move(f,d)});
 if(flies.every(f=>f.done)){flies=[];if(msgT<.5)say('沒套中');
  if(!rings){say(coin?'這一輪結束，請投幣':'代幣用完！總分 '+score);checkRecord()}ui()}
}
function line(a,b,col,w){g.strokeStyle=col;g.lineWidth=w;g.beginPath();g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);g.stroke()}
function ringAt(x,y,rx,ry,from=0,to=Math.PI*2){for(const[col,w]of[['#4a2710',.3],['#a5622a',.18]]){g.strokeStyle=col;g.lineWidth=Math.max(2,rx*w);g.beginPath();g.ellipse(x,y,rx,ry,0,from,to);g.stroke()}}
function worldRing(o,from,to,off){const p=P(o.x,o.y,o.z),rx=RR*p.s,t=Math.max(.2,Math.min(.6,(CAMH-o.y)/(o.z-CAMZ)));
 ringAt(p.x+(off?off.x:0),p.y+(off?off.y:0),rx,rx*t,from,to)}
function cone(c){const b=P(c.x,c.y,c.z),t=P(c.x,c.y+c.h,c.z),w=c.rad*b.s,H=b.y-t.y;let ty=b.y-2;
 if(c.bot){g.fillStyle='#5c0f24';g.beginPath();g.moveTo(b.x-w,b.y);
  [[-1,.6],[-.3,.75],[-.3,1],[.3,1],[.3,.75],[1,.6],[1,0]].forEach(([i,j])=>g.lineTo(b.x+i*w,b.y-j*H));g.fill();
  g.fillStyle='#d8a93c';g.fillRect(b.x-w*.34,t.y,w*.68,H*.12);g.fillStyle='#f6ead0';g.fillRect(b.x-w*.9,b.y-H*.45,w*1.8,H*.33);
  g.fillStyle='#ffffff55';g.fillRect(b.x-w*.7,b.y-H*.6,w*.18,H*.55);ty=b.y-H*.18}
 else{const gr=g.createLinearGradient(b.x-w,0,b.x+w,0),hue=[48,190,130][c.r>>1];
  gr.addColorStop(0,`hsl(${hue} 85% 72%)`);gr.addColorStop(1,`hsl(${hue} 75% 34%)`);
  g.fillStyle=gr;g.beginPath();g.moveTo(t.x,t.y);g.lineTo(b.x+w,b.y);g.ellipse(b.x,b.y,w,w*.35,0,0,Math.PI);g.closePath();g.fill()}
 g.font=`700 ${Math.round(5+b.s*5)}px sans-serif`;g.textAlign='center';g.lineWidth=3;g.strokeStyle='#1a1030';
 g.strokeText(c.v,b.x,ty);g.fillStyle=c.hit?'#ffe45c':'#fff';g.fillText(c.v,b.x,ty)}
function table(z,y){const q=(x,h,dz)=>P(x,h,z+dz),fill=(col,a)=>{g.fillStyle=col;g.beginPath();a.forEach(p=>g.lineTo(p.x,p.y));g.fill()};
 fill('#8e2433',[q(-140,y,-18),q(140,y,-18),q(140,0,-18),q(-140,0,-18)]);
 fill('#c9975a',[q(-140,y,18),q(140,y,18),q(140,y,-18),q(-140,y,-18)])}
function hand(){const x=P(px,0,0).x,k=Math.min(1,throwT/.45),s=Math.sin(k*Math.PI);
 g.save();g.translate(x+28,665-s*75);g.rotate(-s*.35+(charge?power*.3:0));
 g.lineCap='round';line({x:45,y:90},{x:5,y:5},'#2f6f8f',48);line({x:12,y:22},{x:0,y:-8},'#e9ad82',32);
 g.fillStyle='#f2bd92';g.beginPath();g.ellipse(-2,-20,27,23,-.4,0,7);g.fill();
 const open=throwT<.45;
 for(let i=0;i<3;i++)line({x:-6+i*11,y:-28+i*5},{x:-30+i*11-(open?5:0),y:-44+i*5-(open?16:0)},'#f2bd92',11);
 if(!open&&rings&&!flies.length)for(let i=$('tri').checked?Math.min(3,rings):1;i--;)ringAt(-42,-38-i*9,36,15);
 line({x:-18,y:-8},{x:-38,y:open?-18:-36},'#f2bd92',13);g.restore()}
const SHOUTS=['來喔來喔！套中算你厲害！','一個代幣十五環，俗擱大碗啦！','帥哥美女，試一下手氣嘛！'];
function bubble(){const t=SHOUTS[Math.floor(performance.now()/2500)%3];
 g.fillStyle='#fff';g.strokeStyle='#17102e';g.lineWidth=5;g.lineJoin='round';
 g.beginPath();g.ellipse(350,590,240,55,0,0,7);g.stroke();g.fill();
 g.beginPath();g.moveTo(190,628);g.lineTo(130,672);g.lineTo(245,639);g.stroke();g.fill();
 g.fillStyle='#17102e';g.font='900 26px sans-serif';g.textAlign='center';g.fillText(t,350,599)}
function draw(){
 g.fillStyle='#17102e';g.fillRect(0,0,700,680);g.lineCap='butt';
 const q=[P(-165,0,135),P(165,0,135),P(165,0,545),P(-165,0,545)];
 g.fillStyle='#3b2a5c';g.fillRect(0,180,700,500);g.fillStyle='#225c58';g.beginPath();q.forEach(p=>g.lineTo(p.x,p.y));g.fill();
 line(P(-170,0,0),P(170,0,0),'#ffd66b',6);
 g.fillStyle='#ffd66b';g.font='700 14px sans-serif';g.textAlign='left';g.fillText('投擲線',12,P(0,0,0).y-10);
 if(rings){if(!flies.length){const a=sweep();g.setLineDash([9,7]);line(P(px,0,0),P(px+Math.sin(a)*330,0,Math.cos(a)*330),'#7dffea',4);g.setLineDash([])}}
 const items=[];
 for(const r in TABLE)items.push({z:160+r*40+1,f:()=>table(160+r*40,TABLE[r])});
 for(const c of cones){const l=landed.find(o=>o.cone===c)||flies.find(o=>o.cone===c&&!o.done);
  items.push({z:c.z,f:()=>{if(l)worldRing(l,Math.PI,Math.PI*2);cone(c);if(l)worldRing(l,0,Math.PI)}})}
 for(const o of landed)if(!o.cone)items.push({z:o.z-1,f:()=>worldRing(o)});
 for(const f of flies)if(!f.cone&&!f.done){const h=P(f.x0,H0,0),k=Math.max(0,1-f.t/.3),off={x:(P(px,0,0).x-14-h.x)*k,y:(627-h.y)*k};
  items.push({z:f.z,f:()=>worldRing(f,0,Math.PI*2,off)})}
 items.sort((a,b)=>b.z-a.z).forEach(i=>i.f());
 if(rings||flies.length)hand();else bubble();
 g.fillStyle='#0008';g.fillRect(664,400,22,240);g.fillStyle=`hsl(${110-power*110} 85% 55%)`;g.fillRect(664,640-power*240,22,power*240);
 g.fillStyle='#fff';g.font='700 14px sans-serif';g.textAlign='center';g.fillText('力道',675,660);
 if(msgT>0){g.font='900 28px sans-serif';g.lineWidth=6;g.strokeStyle='#17102e';g.strokeText(msg,350,155);g.fillStyle='#ffe45c';g.fillText(msg,350,155)}
}
host.addEventListener('keydown',e=>{if(e.composedPath()[0].tagName=='INPUT'&&e.composedPath()[0].type!='checkbox')return;if(e.code==='Space'){e.preventDefault();if(!e.repeat)press()}else if(e.code.startsWith('Arrow')){e.preventDefault();keys[e.code]=true}});
host.addEventListener('keyup',e=>{if(e.composedPath()[0].id=='name')return;if(e.code==='Space'){e.preventDefault();release()}keys[e.code]=false});
host.addEventListener('focusout',()=>{keys={};charge=false;power=0});
function hold(id,on,off){const b=$(id);b.onpointerdown=e=>{e.preventDefault();host.focus({preventScroll:true});b.setPointerCapture(e.pointerId);on()};b.onpointerup=b.onpointercancel=off}
hold('go',press,release);
hold('L',()=>keys.ArrowLeft=true,()=>keys.ArrowLeft=false);
hold('R',()=>keys.ArrowRight=true,()=>keys.ArrowRight=false);
const KEY='ringToss.records';let records=[],after=false;
const clean=a=>a.filter(r=>r&&Number.isFinite(r.score)).map(r=>({id:r.id,nickname:String(r.nickname).slice(0,12),score:r.score,time:String(r.time).slice(0,16)})).sort((a,b)=>b.score-a.score).slice(0,10);
try{records=clean(JSON.parse(localStorage.getItem(KEY))||[])}catch(e){}
function board(){$('board').replaceChildren(...records.map(r=>{const tr=document.createElement('tr');for(const v of[r.nickname,r.score,r.time]){const td=document.createElement('td');td.textContent=v;tr.append(td)}return tr}))}
function store(){board();try{localStorage.setItem(KEY,JSON.stringify(records))}catch(e){$('note').textContent='此瀏覽器無法保存紀錄，請用「匯出 JSON」備份。'}}
function checkRecord(){if(score<=(records[0]?.score||0))return false;$('rec').hidden=false;$('name').focus();ui();return true}
function close(){$('rec').hidden=true;host.focus({preventScroll:true});if(after){after=false;reset()}ui()}
$('save').onclick=()=>{const d=new Date(),z=n=>String(n).padStart(2,'0');
 records=clean([{id:gid,nickname:$('name').value.trim()||'無名高手',score,time:`${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`},...records.filter(r=>r.id!==gid)]);store();close()};
$('skip').onclick=close;
let dl=null;window.claude?.use('downloads').then(x=>dl=x);
$('exp').onclick=async()=>{const data=JSON.stringify(records,null,2),filename='ring-toss-records.json';
 try{if(dl)await dl.save({filename,data});else{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));a.download=filename;a.click()}}catch(e){$('note').textContent='沒有匯出檔案。'}};
$('imp').onchange=async e=>{try{const a=clean(JSON.parse(await e.target.files[0].text()));
 const seen=new Set();records=clean([...records,...a]).filter(r=>{const k=r.nickname+r.score+r.time;return!seen.has(k)&&seen.add(k)});store();$('note').textContent='紀錄已匯入。'}catch(x){$('note').textContent='匯入失敗，請選擇本遊戲匯出的 JSON 檔。'}e.target.value=''};
$('buy1').onclick=()=>{buy(1);host.focus({preventScroll:true})};
$('buy5').onclick=()=>{buy(5);host.focus({preventScroll:true})};
$('tri').onchange=()=>host.focus({preventScroll:true});
$('reset').onclick=()=>{host.focus({preventScroll:true});if(buying||(rings&&!confirm('剩下的圈圈會作廢，代幣不退，確定重新開始？')))return;if(!flies.length&&checkRecord()){after=true;return}reset()};
$('ang').onchange=()=>host.focus({preventScroll:true});
board();
host.addEventListener('keydown',e=>{if(e.key!=='Enter'||e.repeat||e.isComposing||rings||flies.length||!landed.length)return;
 e.preventDefault();if(!$('rec').hidden){after=false;$('save').onclick()}
 score=0;px=0;landed=[];mode100=false;gid=Date.now();msgT=0;newCones();host.focus({preventScroll:true});ui()});
let last=0;
function loop(t){const d=Math.min(.033,(t-last)/1000);last=t;step(d);draw();raf=requestAnimationFrame(loop)}
reset();raf=requestAnimationFrame(loop);host.focus({preventScroll:true});

}
function unmount(){alive=null;cancelAnimationFrame(raf);host&&host.remove();host=null}
(window.Games=window.Games||{})['ring-toss']={name:'夜市套圈圈',icon:'⭕',desc:'1 代幣 15 環，5 代幣 100 環',mount,unmount};
})();
