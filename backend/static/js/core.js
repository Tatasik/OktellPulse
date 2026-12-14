/* Oktell Pulse · core: утилиты, иконки, домен, состояние, UI-база */
"use strict";
/* ---------- utils ---------- */
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const esc=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const ea=s=>esc(s).replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const pad=n=>String(n).padStart(2,'0');
const fmtInt=n=>new Intl.NumberFormat('ru-RU').format(Math.round(n));
const pct=(a,b)=>b>0?(a/b*100):0;
const fmtPct=v=>v.toFixed(1).replace('.',',')+'%';
const fmtSec=s=>{s=Math.round(s);if(s<60)return s+' с';const m=Math.floor(s/60);return m+' мин '+pad(s%60)+' с';};
const fmtMMSS=s=>{s=Math.max(0,Math.round(s));return pad(Math.floor(s/60))+':'+pad(s%60);};
const fmtMin=m=>{if(m<1)return 'меньше минуты';const h=Math.floor(m/60),mm=Math.round(m%60);return (h>0?h+' ч ':'')+mm+' мин';};
const dayKey=t=>{const d=new Date(t);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());};
const dShort=t=>{const d=new Date(t);return pad(d.getDate())+'.'+pad(d.getMonth()+1);};
const dFull=t=>{const d=new Date(t);return pad(d.getDate())+'.'+pad(d.getMonth()+1)+'.'+d.getFullYear();};
const tTime=t=>{const d=new Date(t);return pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());};
const tHM=t=>{const d=new Date(t);return pad(d.getHours())+':'+pad(d.getMinutes());};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const A=(n,extra)=>' data-action="'+n+'"'+(extra?' '+extra:'');
const TT=s=>' data-tt="'+ea(s)+'"';
const initials=n=>String(n||'').split(/\s+/).map(w=>w[0]||'').slice(0,2).join('').toUpperCase();
const debounce=(fn,ms)=>{let t;return function(){clearTimeout(t);const a=arguments;t=setTimeout(()=>fn.apply(null,a),ms);};};
const download=(name,text,mime)=>{const b=new Blob(['\ufeff'+text],{type:(mime||'text/csv')+';charset=utf-8'});const u=URL.createObjectURL(b);const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),800);};
/* копирование в буфер: secure context -> navigator.clipboard, иначе fallback
   execCommand (работает и на http). silent=true — тосты выводит вызывающий. */
const copyText=async(s,silent)=>{if(!s)return false;let ok=false;
try{if(navigator.clipboard&&window.isSecureContext){await navigator.clipboard.writeText(s);ok=true;}}catch(e){}
if(!ok){try{const ta=document.createElement('textarea');ta.value=s;ta.setAttribute('readonly','');ta.style.cssText='position:fixed;left:-9999px;top:0';document.body.appendChild(ta);ta.select();ta.setSelectionRange(0,s.length);ok=document.execCommand('copy');document.body.removeChild(ta);}catch(e2){ok=false;}}
if(ok&&!silent)toast('Скопировано в буфер обмена','ok');
if(!ok)toast('Не удалось скопировать','warn');
return ok;};
/* ---------- icons ---------- */
const I={
grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l6-6.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
rows:'<path d="M4 6h16M4 12h16M4 18h10"/>',
upload:'<path d="M12 16V4m0 0l-4 4m4-4l4 4"/><path d="M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3"/>',
users:'<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><circle cx="16.8" cy="9" r="2.5"/><path d="M15.5 14.6c2.4.2 4.2 1.6 4.9 4"/>',
user:'<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.6 3.5-5.4 7-5.4s6.2 1.8 7 5.4"/>',
vol:'<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>',
mute:'<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M17 9l5 6m0-6l-5 6"/>',
x:'<path d="M6 6l12 12M18 6L6 18"/>',
chevR:'<path d="M9 5l7 7-7 7"/>',chevL:'<path d="M15 5l-7 7 7 7"/>',
search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
plus:'<path d="M12 5v14M5 12h14"/>',
trash:'<path d="M4 7h16M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m3 0l-.8 12a2 2 0 01-2 1.9H8.8a2 2 0 01-2-1.9L6 7"/><path d="M10 11v6M14 11v6"/>',
edit:'<path d="M4 20l4.5-1L20 7.5a2.1 2.1 0 00-3-3L5.5 16 4 20z"/><path d="M14.5 6.5l3 3"/>',
dl:'<path d="M12 4v12m0 0l-4-4m4 4l4-4"/><path d="M4 19h16"/>',
copy:'<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>',
eye:'<path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
eyeOff:'<path d="M3 3l18 18"/><path d="M10.5 5.8A9.8 9.8 0 0112 5.5c6.5 0 10 6.5 10 6.5a17.5 17.5 0 01-3 3.9M6.6 6.6A16.8 16.8 0 002 12s3.5 6.5 10 6.5a9.9 9.9 0 004.3-1"/><path d="M9.9 9.9a2.8 2.8 0 003.9 3.9"/>',
cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
bolt:'<path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12L13 2z"/>',
timer:'<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2h6"/>',
chain:'<path d="M9 15l6-6"/><path d="M10.5 6.5l1.8-1.8a4 4 0 015.7 5.7l-1.8 1.8M13.5 17.5l-1.8 1.8a4 4 0 01-5.7-5.7l1.8-1.8"/>',
broom:'<path d="M19 3l-7.5 7.5"/><path d="M11 9.5l3.5 3.5-5 6.5c-2.5 1-6 .5-7.5-1 1.5-1.5 2-5 3-7.5l6-1.5z"/>',
check:'<path d="M4 12.5l5 5L20 6.5"/>',
alert:'<path d="M12 3L2 20h20L12 3z"/><path d="M12 10v4.5M12 17.5v.5"/>',
info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.5"/>',
undo:'<path d="M8 5L3 10l5 5"/><path d="M3 10h11a6 6 0 016 6v1"/>',
grip:'<circle cx="9" cy="6" r="1.2" fill="currentColor"/><circle cx="15" cy="6" r="1.2" fill="currentColor"/><circle cx="9" cy="12" r="1.2" fill="currentColor"/><circle cx="15" cy="12" r="1.2" fill="currentColor"/><circle cx="9" cy="18" r="1.2" fill="currentColor"/><circle cx="15" cy="18" r="1.2" fill="currentColor"/>',
filter:'<path d="M3 5h18l-7 8v6l-4-2v-4L3 5z"/>',
star:'<path d="M12 3l2.7 5.6 6.3.8-4.6 4.3 1.2 6.1L12 17l-5.6 2.8 1.2-6.1L3 9.4l6.3-.8L12 3z"/>',
menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>',
db:'<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
phone:'<path d="M5 4h4l2 5-2.5 1.5a12 12 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/>',
logout:'<path d="M15 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
save:'<path d="M5 3h11l5 5v11a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
file:'<path d="M6 2h8l5 5v13a2 2 0 01-2 2H6a2 2 0 01-2-2V4a2 2 0 012-2z"/><path d="M14 2v6h6"/>',
refresh:'<path d="M20 12a8 8 0 11-2.3-5.6"/><path d="M20 3v5h-5"/>',
lock:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
key:'<circle cx="8" cy="14" r="4"/><path d="M11 11l8-8M16 6l3 3M13 9l2 2"/>',
userPlus:'<circle cx="10" cy="8" r="3.4"/><path d="M3.5 20c.7-3.4 3.2-5.2 6.5-5.2 1.4 0 2.7.3 3.8 1"/><path d="M18 14v6M15 17h6"/>',
server:'<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.5M7 16.5h.5"/>',
wave:'<path d="M3 12h2l2-5 3 10 3-14 3 12 2-3h3"/>',
sun:'<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12h2.5M19 12h2.5M5 5l1.8 1.8M17.2 17.2L19 19M19 5l-1.8 1.8M6.8 17.2L5 19"/>',
moon:'<path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"/>'
};
const ico=(n,sz)=>'<svg class="ic" width="'+(sz||18)+'" height="'+(sz||18)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+I[n]+'</svg>';
/* ---------- domain constants ---------- */
const RES={U:'Успех',P:'Пропуск оператором',D:'Удален оператором',X:'Не отвечает',B:'Занято',O:'Оператор отсутствует',F:'Отбой из дозванивающихся',N:'Неопределен'};
const RMETA={};
RMETA[RES.U]={c:'var(--green)'};RMETA[RES.P]={c:'var(--red)'};RMETA[RES.D]={c:'var(--orange)'};
RMETA[RES.X]={c:'var(--violet)'};RMETA[RES.B]={c:'var(--amber)'};RMETA[RES.O]={c:'var(--slate)'};
RMETA[RES.F]={c:'var(--cyan)'};RMETA[RES.N]={c:'var(--magenta)'};
const RORDER=[RES.U,RES.P,RES.D,RES.X,RES.B,RES.O,RES.F,RES.N];
const isBad=r=>r===RES.P||r===RES.D;
const RTYPES={out:{n:'Исходящие · удержание',ic:'phone',c:'var(--cyan)'},missed:{n:'Пропущенные вызовы',ic:'alert',c:'var(--red)'},hourly:{n:'Почасовая по проекту',ic:'clock',c:'var(--violet)'},ops:{n:'Работа операторов',ic:'users',c:'var(--green)'},status:{n:'Состояния в КЦ / вне КЦ',ic:'wave',c:'var(--amber)'},manual:{n:'Ручные записи',ic:'edit',c:'var(--magenta)'}};
const SEV={critical:{n:'Критический',c:'var(--red)',r:3},high:{n:'Высокий',c:'var(--orange)',r:2},medium:{n:'Средний',c:'var(--amber)',r:1}};
const RULES={burst:{n:'«Пулемёт» — массовый сброс',ic:'bolt',d:'Плотность пропусков и удалений в скользящем окне'},rapid:{n:'«Мгновенный сброс»',ic:'timer',d:'Аномально быстрая реакция на сбросах за день'},chain:{n:'«Цепочка удалений»',ic:'chain',d:'3+ удаления задач в течение 10 минут'},purge:{n:'«Чистка»',ic:'broom',d:'Доля удалений от всех действий за день'}};
const maskPhone=p=>{const s=String(p==null?'':p).replace(/\D/g,'');return s.length>=4?'*'.repeat(s.length-4)+s.slice(-4):(s||'—');};
const projOfTask=task=>{const t=String(task||'').trim();if(t.indexOf(':')>0)return t.split(':')[0].trim();if(/ИСКРА-ВЭКТ/i.test(t))return 'ИСКРА-ВЭКТ';if(/ТЕЛИНКОМ/i.test(t))return 'Telincom';return t.split(' ')[0]||'—';};
/* ---------- пустое состояние: все данные приходят с сервера (FastAPI + PostgreSQL) ---------- */
function emptyState(){
const today=dayKey(Date.now());
return {v:3,nextId:1,reports:[],calls:[],hourly:[],ops:[],status:[],users:[],audit:[],
settings:{window:60,burst:10,critical:20,rapid:5,purge:30,minAct:5,exclude:true,rules:{burst:true,rapid:true,chain:true,purge:true}},
views:[],
ui:{route:'overview',preset:'all',from:today,to:today,hidden:[],sound:true,theme:'night',viewForm:false,preview:null,unmask:false,adminTab:'staff',staffQ:'',staffRole:'',staffNoAccess:false,auditFilter:'all',
reg:{q:'',emp:'',proj:'',res:[],report:null,day:null,sort:'t',dir:-1,page:1,per:25,sel:[]}}};
}
/* ---------- state ---------- */
const LS='oktell-pulse-v3';
let S=null,D=null,TQ={queue:[],cur:null};
/* В localStorage живут только настройки интерфейса: бизнес-данные, сотрудники
   и журнал больше не кешируются в браузере (см. переопределение save в data.js). */
function load(){
try{
const raw=localStorage.getItem(LS);
if(raw){
const p=JSON.parse(raw);
if(p&&p.v===3&&p.ui&&p.settings){
const fresh=emptyState();
S=fresh;
S.settings=Object.assign(fresh.settings,p.settings||{});
S.settings.rules=Object.assign({burst:true,rapid:true,chain:true,purge:true},(p.settings&&p.settings.rules)||{});
S.ui=Object.assign(fresh.ui,p.ui||{});
S.ui.reg=Object.assign(emptyState().ui.reg,(p.ui&&p.ui.reg)||{});
S.views=Array.isArray(p.views)?p.views:[];
return;
}
}
}catch(e){}
S=emptyState();
}
function save(){try{localStorage.setItem(LS,JSON.stringify(S));}catch(e){}}
const nid=()=>S.nextId++;
const empByName=n=>S.users.find(e=>e.name===n);
const excludedSet=()=>{const s={};if(S.settings.exclude)S.users.forEach(e=>{if(e.excluded)s[e.name]=1;});return s;};
const inRange=(t,from,to)=>{const k=dayKey(t);return k>=from&&k<=to;};
/* ---------- derived (эпизоды детектора — с сервера, см. data.js) ---------- */
function computeDerived(){
const ex=excludedSet(),from=S.ui.from,to=S.ui.to;
const calls=S.calls.filter(c=>inRange(c.t,from,to)&&!ex[c.emp]).sort((a,b)=>a.t-b.t);
const byRes={},byEmp={},byProj={},byDay={},heat={};
let bad=0,succ=0,del=0,reaSum=0;
calls.forEach(c=>{
byRes[c.res]=(byRes[c.res]||0)+1;
const e=byEmp[c.emp]=byEmp[c.emp]||{total:0,bad:0,succ:0,del:0,rea:0,res:{}};
e.total++;e.rea+=c.rea;e.res[c.res]=(e.res[c.res]||0)+1;
if(isBad(c.res)){e.bad++;bad++;heat[c.emp]=heat[c.emp]||{};const h=new Date(c.t).getHours();heat[c.emp][h]=(heat[c.emp][h]||0)+1;}
if(c.res===RES.D){e.del++;del++;}
if(c.res===RES.U){e.succ++;succ++;}
reaSum+=c.rea;
const p=byProj[c.proj]=byProj[c.proj]||{total:0,bad:0};p.total++;if(isBad(c.res))p.bad++;
const dk=dayKey(c.t);const dd=byDay[dk]=byDay[dk]||{total:0,bad:0,succ:0};dd.total++;if(isBad(c.res))dd.bad++;if(c.res===RES.U)dd.succ++;
});
const days=Object.keys(byDay).sort();
const hourly=S.hourly.filter(h=>h.day>=from&&h.day<=to);
const ops=S.ops.filter(o=>o.day>=from&&o.day<=to&&!ex[o.name]);
const status=S.status.filter(s=>inRange(s.t,from,to)&&!ex[s.name]);
const episodes=Array.isArray(window.SRV_EPISODES)?window.SRV_EPISODES:[];
D={calls:calls,byRes:byRes,byEmp:byEmp,byProj:byProj,byDay:byDay,days:days,heat:heat,hourly:hourly,ops:ops,status:status,episodes:episodes,
total:calls.length,bad:bad,succ:succ,del:del,skip:bad-del,avgRea:calls.length?reaSum/calls.length:0,
crit:episodes.filter(e=>e.sev==='critical').length};
}
/* ---------- theme ---------- */
function applyTheme(){
const t=S&&S.ui.theme==='light'?'light':'night';
document.documentElement.setAttribute('data-theme',t);
const m=document.querySelector('meta[name="theme-color"]');
if(m)m.setAttribute('content',t==='light'?'#eef2f8':'#05070f');
}
/* ---------- sound ---------- */
let AC=null;
function ac(){if(!AC){try{AC=new (window.AudioContext||window.webkitAudioContext)();}catch(e){AC=null;}}if(AC&&AC.state==='suspended')AC.resume();return AC;}
function tone(f,d,type,v,at,f2){const c=ac();if(!c)return;const t=c.currentTime+(at||0);const o=c.createOscillator(),g=c.createGain();o.type=type||'sine';o.frequency.setValueAtTime(f,t);if(f2)o.frequency.exponentialRampToValueAtTime(f2,t+d);g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(v||0.05,t+0.012);g.gain.exponentialRampToValueAtTime(0.0001,t+d);o.connect(g);g.connect(c.destination);o.start(t);o.stop(t+d+0.05);}
function snd(n){if(!S||!S.ui.sound)return;
if(n==='click')tone(950,0.05,'sine',0.028,0,700);
else if(n==='ok'){tone(523,0.09,'sine',0.05);tone(784,0.14,'sine',0.05,0.09);}
else if(n==='del')tone(320,0.16,'triangle',0.05,0,140);
else if(n==='warn')tone(440,0.1,'square',0.03,0,330);
else if(n==='alert'){tone(220,0.1,'square',0.05);tone(220,0.1,'square',0.05,0.16);tone(165,0.22,'sawtooth',0.045,0.32);}
}
/* ---------- toasts ---------- */
function toast(msg,type,action){
const wrap=$('#toasts');const el=document.createElement('div');
const t=type||'info';const icn=t==='ok'?'check':t==='warn'?'alert':t==='bad'?'alert':'info';
el.className='toast t-'+t;
el.innerHTML='<span class="t-ic">'+ico(icn,16)+'</span><div class="t-msg">'+esc(msg)+'</div>'+
(action?'<button class="t-act">'+esc(action.label)+'</button>':'')+
'<button class="t-x" aria-label="Закрыть">'+ico('x',13)+'</button><i class="t-bar"></i>';
wrap.appendChild(el);
requestAnimationFrame(()=>el.classList.add('in'));
let life=6500,start=Date.now(),timer=setTimeout(kill,life);
function kill(){clearTimeout(timer);el.classList.remove('in');el.classList.add('out');setTimeout(()=>el.remove(),300);}
el.querySelector('.t-x').addEventListener('click',()=>kill());
if(action)el.querySelector('.t-act').addEventListener('click',()=>{kill();action.fn();});
el.addEventListener('mouseenter',()=>{clearTimeout(timer);life-=Date.now()-start;el.querySelector('.t-bar').style.animationPlayState='paused';});
el.addEventListener('mouseleave',()=>{start=Date.now();timer=setTimeout(kill,Math.max(800,life));el.querySelector('.t-bar').style.animationPlayState='running';});
while(wrap.children.length>4)wrap.firstChild.remove();
}
function pushUndo(label,fn){toast(label,'warn',{label:'Отменить',fn:function(){fn();snd('ok');toast('Восстановлено','ok');}});}
/* ---------- tooltip ---------- */
const tip=()=>$('#tip');
document.addEventListener('mouseover',e=>{const t=e.target&&e.target.closest?e.target.closest('[data-tt]'):null;if(!t)return;const lines=t.getAttribute('data-tt').split('|');tip().innerHTML=lines.map((l,i)=>i===0?'<b>'+esc(l)+'</b>':esc(l)).join('<br>');tip().classList.add('show');});
document.addEventListener('mousemove',e=>{const el=tip();if(!el.classList.contains('show'))return;const w=el.offsetWidth,h=el.offsetHeight;let x=e.clientX+14,y=e.clientY+14;if(x+w>innerWidth-8)x=e.clientX-w-12;if(y+h>innerHeight-8)y=e.clientY-h-12;el.style.left=Math.max(4,x)+'px';el.style.top=Math.max(4,y)+'px';});
document.addEventListener('mouseout',e=>{const t=e.target&&e.target.closest?e.target.closest('[data-tt]'):null;if(t)tip().classList.remove('show');});
/* ---------- drawer ---------- */
function openDrawer(title,body,foot,wide){
const d=$('#drawer');d.className='drawer open'+(wide?' wide':'');
d.innerHTML='<div class="dr-head"><div class="dr-title">'+title+'</div><button class="btn-ic"'+A('drawer-close')+' aria-label="Закрыть">'+ico('x',18)+'</button></div><div class="dr-body">'+body+'</div>'+(foot?'<div class="dr-foot">'+foot+'</div>':'');
$('#scrim').classList.add('show');document.body.classList.add('lock');
const f=d.querySelector('.dr-body input,.dr-body select,.dr-foot button');if(f)setTimeout(()=>f.focus(),140);
}
function closeDrawer(){$('#drawer').className='drawer';$('#scrim').classList.remove('show');document.body.classList.remove('lock');TQ.cur=null;}
/* ---------- range ---------- */
function dataBounds(){
let mn=null,mx=null;
const eat=k=>{if(!k)return;if(mn===null||k<mn)mn=k;if(mx===null||k>mx)mx=k;};
S.calls.forEach(c=>eat(dayKey(c.t)));S.hourly.forEach(h=>eat(h.day));S.ops.forEach(o=>eat(o.day));S.status.forEach(s=>eat(dayKey(s.t)));
if(mn===null){const t=dayKey(Date.now());mn=t;mx=t;}
return {min:mn,max:mx};
}
function applyPreset(p){
const b=dataBounds();
if(p==='all'){S.ui.from=b.min;S.ui.to=b.max;}
else if(p==='last7'){const d=new Date(b.max+'T12:00:00');d.setDate(d.getDate()-6);S.ui.from=dayKey(d.getTime());S.ui.to=b.max;}
S.ui.preset=p;save();render();
}
function tickClock(){const el=$('#clock');if(el){const d=new Date();el.textContent=pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());}}
setInterval(tickClock,1000);
function commit(){save();render();}
function afterRender(){
$$('.rv').forEach((el,i)=>{el.style.animationDelay=Math.min(i*45,400)+'ms';});
const reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
$$('[data-cnt]').forEach(el=>{
const target=parseFloat(el.getAttribute('data-cnt'))||0;
if(reduce||target===0){el.textContent=fmtInt(target);return;}
const t0=performance.now(),dur=560;
const step=t=>{const p=Math.min(1,(t-t0)/dur),e=1-Math.pow(1-p,3);el.textContent=fmtInt(target*e);if(p<1)requestAnimationFrame(step);};
requestAnimationFrame(step);
});
}
function go(r){S.ui.route=r;S.ui.reg.sel=[];save();render();window.scrollTo({top:0,behavior:'smooth'});}
const hueOf=s=>{let h=0;const str=String(s||'');for(let i=0;i<str.length;i++)h=(h*31+str.charCodeAt(i))%360;return h;};
