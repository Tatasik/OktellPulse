/* Oktell Pulse · charts: SVG-графики без внешних библиотек */
"use strict";
const niceMax=v=>{if(v<=5)return 5;const p=Math.pow(10,Math.floor(Math.log10(v)));const n=v/p;const m=n<=1?1:n<=2?2:n<=5?5:10;return m*p;};
const emptyMini=t=>'<div class="empty-mini">'+ico('info',20)+'<span>'+esc(t)+'</span></div>';
function spark(vals,color){
if(!vals.length)return '';
const W=110,H=30,mx=Math.max.apply(null,vals)||1;
const pts=vals.map((v,i)=>[i*(W/(Math.max(1,vals.length-1))),H-3-(H-8)*v/mx]);
const dline=pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join('');
return '<svg class="spark" viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none"><path d="'+dline+' L'+W+' '+H+' L0 '+H+' Z" style="fill:'+color+'" opacity="0.12"/><path d="'+dline+'" fill="none" style="stroke:'+color+'" stroke-width="1.6" stroke-linecap="round"/></svg>';
}
function legendHtml(){
const hid={};S.ui.hidden.forEach(r=>hid[r]=1);
return '<div class="legend">'+RORDER.map(r=>{const v=D.byRes[r]||0;return '<button class="lg-chip'+(hid[r]?' off':'')+'"'+A('legend','data-r="'+ea(r)+'"')+TT(r+'|'+(hid[r]?'Показать в графиках':'Скрыть из графиков'))+'><i style="background:'+RMETA[r].c+'"></i>'+esc(r)+'<b>'+v+'</b></button>';}).join('')+'</div>';
}
function chartStacked(){
const hid={};S.ui.hidden.forEach(r=>hid[r]=1);
const rows=Object.keys(D.byEmp).map(n=>{const e=D.byEmp[n];const segs=RORDER.filter(r=>!hid[r]&&e.res[r]).map(r=>({r:r,v:e.res[r]}));return {n:n,segs:segs,total:segs.reduce((s,g)=>s+g.v,0)};}).filter(x=>x.total>0).sort((a,b)=>b.total-a.total);
if(!rows.length)return emptyMini('Нет событий для выбранных фильтров');
const W=860,H=330,L=46,Rm=10,T=22,B=72,pw=W-L-Rm,ph=H-T-B;
const max=niceMax(Math.max.apply(null,rows.map(r=>r.total)));
const band=pw/rows.length,bw=Math.min(62,band*0.62);
let s='';
for(let i=0;i<=4;i++){const y=T+ph-ph*i/4;s+='<line x1="'+L+'" y1="'+y+'" x2="'+(W-Rm)+'" y2="'+y+'" class="gl"/><text x="'+(L-8)+'" y="'+(y+4)+'" class="ax" text-anchor="end">'+fmtInt(max*i/4)+'</text>';}
rows.forEach((row,i)=>{
const x=L+band*i+(band-bw)/2;let y=T+ph;
row.segs.forEach(g=>{const h=ph*g.v/max;y-=h;s+='<rect class="seg" x="'+x.toFixed(1)+'" y="'+y.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(1.2,h).toFixed(1)+'" rx="2.5" style="fill:'+RMETA[g.r].c+';animation-delay:'+(i*45)+'ms"'+TT(row.n+'|'+g.r+': '+g.v+' ('+fmtPct(pct(g.v,row.total))+')')+'/>';});
s+='<text x="'+(x+bw/2)+'" y="'+(y-7)+'" class="bv" text-anchor="middle">'+row.total+'</text>';
s+='<text x="'+(x+bw/2)+'" y="'+(T+ph+18)+'" class="ax" text-anchor="end" transform="rotate(-28 '+(x+bw/2)+' '+(T+ph+18)+')">'+esc(row.n.split(' ')[0])+'</text>';
});
return '<svg viewBox="0 0 '+W+' '+H+'" class="chart">'+s+'</svg>';
}
function chartDonut(){
const hid={};S.ui.hidden.forEach(r=>hid[r]=1);
const segs=RORDER.filter(r=>!hid[r]&&D.byRes[r]).map(r=>({r:r,v:D.byRes[r]}));
const total=segs.reduce((s,g)=>s+g.v,0);
if(!total)return emptyMini('Нет данных');
const r=78,C=2*Math.PI*r;let acc=0,s='';
segs.forEach(g=>{const len=C*g.v/total;
s+='<circle class="dn-seg" cx="110" cy="110" r="'+r+'" fill="none" style="stroke:'+RMETA[g.r].c+'" stroke-width="26" stroke-dasharray="'+Math.max(0.5,len-2).toFixed(2)+' '+(C-len+2).toFixed(2)+'" stroke-dashoffset="'+(-acc).toFixed(2)+'"'+TT(g.r+'|'+g.v+' событий · '+fmtPct(pct(g.v,total)))+' transform="rotate(-90 110 110)"/>';acc+=len;});
const svg='<svg viewBox="0 0 220 220" class="donut">'+s+'<text x="110" y="104" class="dn-total" text-anchor="middle">'+fmtInt(total)+'</text><text x="110" y="126" class="dn-sub" text-anchor="middle">событий</text></svg>';
const lg='<div class="dn-legend">'+RORDER.filter(r2=>D.byRes[r2]).map(r2=>'<button class="dn-row'+(hid[r2]?' off':'')+'"'+A('legend','data-r="'+ea(r2)+'"')+'><i style="background:'+RMETA[r2].c+'"></i><span>'+esc(r2)+'</span><b>'+D.byRes[r2]+'</b><em>'+fmtPct(pct(D.byRes[r2],total))+'</em></button>').join('')+'</div>';
return '<div class="dn-wrap">'+svg+lg+'</div>';
}
function chartDays(){
if(!D.days.length)return emptyMini('Нет событий в периоде');
const d0=new Date(D.days[0]+'T12:00:00'),d1=new Date(D.days[D.days.length-1]+'T12:00:00');
const days=[];for(let d=new Date(d0);d<=d1;d.setDate(d.getDate()+1))days.push(dayKey(d.getTime()));
const vals=days.map(k=>D.byDay[k]||{total:0,bad:0,succ:0});
const W=860,H=250,L=42,Rm=14,T=16,B=36,pw=W-L-Rm,ph=H-T-B;
const max=niceMax(Math.max.apply(null,vals.map(v=>v.total)));
const X=i=>L+(days.length===1?pw/2:pw*i/(days.length-1)),Y=v=>T+ph-ph*v/max;
let grid='';for(let i=0;i<=4;i++){const y=T+ph-ph*i/4;grid+='<line x1="'+L+'" y1="'+y+'" x2="'+(W-Rm)+'" y2="'+y+'" class="gl"/><text x="'+(L-7)+'" y="'+(y+4)+'" class="ax" text-anchor="end">'+fmtInt(max*i/4)+'</text>';}
const lineT=vals.map((v,i)=>(i?'L':'M')+X(i).toFixed(1)+' '+Y(v.total).toFixed(1)).join('');
const area=lineT+'L'+X(vals.length-1).toFixed(1)+' '+(T+ph)+'L'+X(0).toFixed(1)+' '+(T+ph)+'Z';
const lineB=vals.map((v,i)=>(i?'L':'M')+X(i).toFixed(1)+' '+Y(v.bad).toFixed(1)).join('');
let dots='',hits='',labels='';
const step=Math.max(1,Math.ceil(days.length/12));
vals.forEach((v,i)=>{
if(v.bad>0)dots+='<circle cx="'+X(i).toFixed(1)+'" cy="'+Y(v.bad).toFixed(1)+'" r="3" style="fill:var(--red)"/>';
const bw=pw/Math.max(1,days.length-1);
hits+='<rect x="'+(X(i)-bw/2).toFixed(1)+'" y="'+T+'" width="'+bw.toFixed(1)+'" height="'+ph+'" fill="transparent"'+TT(dFull(new Date(days[i]+'T12:00:00').getTime())+'|Всего: '+v.total+' · успех: '+v.succ+'|Сбросы (пропуск+удаление): '+v.bad)+'/>';
if(i%step===0)labels+='<text x="'+X(i).toFixed(1)+'" y="'+(H-12)+'" class="ax" text-anchor="middle">'+dShort(new Date(days[i]+'T12:00:00').getTime())+'</text>';
});
return '<svg viewBox="0 0 '+W+' '+H+'" class="chart"><defs><linearGradient id="gArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--cyan)" stop-opacity="0.32"/><stop offset="1" style="stop-color:var(--cyan)" stop-opacity="0.02"/></linearGradient></defs>'+grid+'<path d="'+area+'" fill="url(#gArea)"/><path d="'+lineT+'" fill="none" style="stroke:var(--cyan)" stroke-width="2.2" stroke-linejoin="round"/><path d="'+lineB+'" fill="none" style="stroke:var(--red)" stroke-width="2" stroke-linejoin="round"/>'+dots+labels+hits+'</svg>'+
'<div class="ch-note"><i class="dot" style="background:var(--cyan)"></i>все события <i class="dot" style="background:var(--red)"></i>сбросы задач</div>';
}
function chartHeat(){
const emps=Object.keys(D.heat).map(n=>({n:n,tot:Object.keys(D.heat[n]).reduce((a,h)=>a+D.heat[n][h],0)})).sort((a,b)=>b.tot-a.tot).slice(0,8);
if(!emps.length)return emptyMini('Сбросов не зафиксировано — тепловая карта пуста');
let max=1;emps.forEach(e=>{for(let h=0;h<24;h++)max=Math.max(max,D.heat[e.n][h]||0);});
const lw=150,cw=30,chh=28,W=lw+24*cw+8,H=emps.length*chh+40;
let s='';
emps.forEach((e,ri)=>{
const y=8+ri*chh;
s+='<text x="'+(lw-10)+'" y="'+(y+16)+'" class="ax hm-name" text-anchor="end">'+esc(e.n)+'</text>';
for(let h=0;h<24;h++){
const v=D.heat[e.n][h]||0,x=lw+h*cw;
const fill=v>0?'rgba(255,59,92,'+(0.14+0.8*v/max).toFixed(2)+')':'var(--track)';
s+='<rect class="hm-cell" x="'+x+'" y="'+y+'" width="'+(cw-3)+'" height="'+(chh-4)+'" rx="5" style="fill:'+fill+'"'+(v>0?' stroke="rgba(255,59,92,0.35)"'+A('heat','data-emp="'+ea(e.n)+'" data-h="'+h+'"')+TT(e.n+'|'+pad(h)+':00–'+pad(h+1)+':00 · '+v+' сбросов|Нажмите — разбор часа'):'')+'/>';
if(v>0)s+='<text x="'+(x+(cw-3)/2)+'" y="'+(y+16)+'" class="hm-v" text-anchor="middle" pointer-events="none">'+v+'</text>';
}
});
for(let h=0;h<24;h+=2)s+='<text x="'+(lw+h*cw+(cw-3)/2)+'" y="'+(H-10)+'" class="ax" text-anchor="middle">'+pad(h)+'</text>';
return '<div class="hm-legend"><span>интенсивность сбросов</span><i class="hm-scale"></i><span>0 → '+max+'</span></div><div class="hm-wrap"><svg viewBox="0 0 '+W+' '+H+'" class="chart hm">'+s+'</svg></div>';
}
function projBars(){
const rows=Object.keys(D.byProj).map(n=>({n:n,t:D.byProj[n].total,b:D.byProj[n].bad})).sort((a,b)=>b.t-a.t).slice(0,8);
if(!rows.length)return emptyMini('Нет данных по проектам');
const max=rows[0].t;
return '<div class="pbars">'+rows.map(r=>'<div class="pbar-row"'+TT(r.n+'|Всего: '+r.t+' · сбросы: '+r.b+' ('+fmtPct(pct(r.b,r.t))+')')+'><span class="pb-name">'+esc(r.n)+'</span><span class="pb-track"><i class="pb-fill" style="width:'+pct(r.t,max).toFixed(1)+'%"><b style="width:'+pct(r.b,r.t).toFixed(1)+'%"></b></i></span><span class="pb-val">'+r.t+'<em class="'+(r.b>0?'bad':'')+'">'+fmtPct(pct(r.b,r.t))+'</em></span></div>').join('')+'</div>';
}
function reaBars(){
const rows=Object.keys(D.byEmp).map(n=>{const e=D.byEmp[n];return {n:n,avg:e.rea/e.total,badShare:pct(e.bad,e.total)};}).sort((a,b)=>a.avg-b.avg);
if(!rows.length)return emptyMini('Нет данных');
const max=Math.max(30,Math.max.apply(null,rows.map(r=>r.avg)));
return '<div class="pbars">'+rows.map(r=>{const danger=r.avg<S.settings.rapid&&r.badShare>50;
return '<div class="pbar-row"'+TT(r.n+'|Среднее время: '+r.avg.toFixed(1).replace('.',',')+' с|Доля сбросов: '+fmtPct(r.badShare))+'><span class="pb-name">'+esc(r.n)+'</span><span class="pb-track"><i class="pb-fill'+(danger?' danger':'')+'" style="width:'+clamp(pct(r.avg,max),2,100).toFixed(1)+'%"></i></span><span class="pb-val mono">'+r.avg.toFixed(1).replace('.',',')+' с'+(danger?'<em class="bad">⚡</em>':'')+'</span></div>';}).join('')+'</div><div class="ch-note">Для пропущенных это время ожидания в очереди, для исходящих — время реакции оператора.</div>';
}
function chartHourly(){
const agg={};D.hourly.forEach(h=>{const a=agg[h.range]=agg[h.range]||{t:0,s:0,l:0};a.t+=h.total;a.s+=h.served;a.l+=h.lost;});
const keys=Object.keys(agg).sort();
if(!keys.length)return emptyMini('Нет почасовых отчётов в периоде');
const W=860,H=240,L=40,Rm=10,T=20,B=40,pw=W-L-Rm,ph=H-T-B;
const max=niceMax(Math.max.apply(null,keys.map(k=>agg[k].t)));
const band=pw/keys.length,bw=Math.min(20,band*0.3);
let s='';
for(let i=0;i<=4;i++){const y=T+ph-ph*i/4;s+='<line x1="'+L+'" y1="'+y+'" x2="'+(W-Rm)+'" y2="'+y+'" class="gl"/><text x="'+(L-7)+'" y="'+(y+4)+'" class="ax" text-anchor="end">'+fmtInt(max*i/4)+'</text>';}
keys.forEach((k,i)=>{
const a=agg[k],cx=L+band*i+band/2;
const hs=ph*a.s/max,hl=ph*a.l/max;
s+='<rect class="seg" x="'+(cx-bw-2)+'" y="'+(T+ph-hs)+'" width="'+bw+'" height="'+Math.max(1,hs)+'" rx="3" style="fill:var(--green)"'+TT(k+'|Обслужено: '+a.s+' из '+a.t)+'/>';
s+='<rect class="seg" x="'+(cx+2)+'" y="'+(T+ph-hl)+'" width="'+bw+'" height="'+Math.max(1,hl)+'" rx="3" style="fill:var(--red)"'+TT(k+'|Потеряно: '+a.l+' из '+a.t+' ('+fmtPct(pct(a.l,a.t))+')')+'/>';
if(a.l>0)s+='<text x="'+(cx+2+bw/2)+'" y="'+(T+ph-hl-6)+'" class="bv bad" text-anchor="middle">'+fmtPct(pct(a.l,a.t))+'</text>';
s+='<text x="'+cx+'" y="'+(H-12)+'" class="ax" text-anchor="middle">'+k.slice(0,2)+'</text>';
});
return '<svg viewBox="0 0 '+W+' '+H+'" class="chart">'+s+'</svg><div class="ch-note"><i class="dot" style="background:var(--green)"></i>обслужено <i class="dot" style="background:var(--red)"></i>потеряно · сверху — доля потерь</div>';
}
function opsCards(){
if(!D.ops.length)return emptyMini('Нет отчётов «Работа операторов» в выбранном периоде');
return '<div class="ops-grid">'+D.ops.map(o=>{
const col=o.util>=55?'var(--green)':o.util>=35?'var(--amber)':'var(--red)';
const r=44,C=2*Math.PI*r,len=C*o.util/100;
const gauge='<svg viewBox="0 0 110 110" class="gauge"><circle cx="55" cy="55" r="'+r+'" fill="none" style="stroke:var(--track2)" stroke-width="11"/><circle cx="55" cy="55" r="'+r+'" fill="none" style="stroke:'+col+'" stroke-width="11" stroke-linecap="round" stroke-dasharray="'+len.toFixed(1)+' '+(C-len).toFixed(1)+'" transform="rotate(-90 55 55)"'+TT(o.name+'|Загруженность: '+o.util+'%')+'/><text x="55" y="52" class="g-val" text-anchor="middle">'+o.util+'%</text><text x="55" y="70" class="g-sub" text-anchor="middle">загрузка</text></svg>';
const parts=[['Входящие',o.inb,'var(--blue)'],['Исходящие',o.outb,'var(--cyan)'],['Разговор',o.talk,'var(--green)'],['Перерыв',o.brk,'var(--amber)'],['Вне КЦ',o.out,'var(--slate)']];
const idle=Math.max(0,o.sys-parts.reduce((s,p)=>s+p[1],0));parts.push(['Ожидание',idle,'var(--idle)']);
const bar='<div class="op-bar">'+parts.filter(p=>p[1]>0).map(p=>'<i style="width:'+pct(p[1],o.sys).toFixed(2)+'%;background:'+p[2]+'"'+TT(p[0]+'|'+fmtSec(p[1]))+'></i>').join('')+'</div>';
const lg='<div class="op-lg">'+parts.filter(p=>p[1]>0).map(p=>'<span><i style="background:'+p[2]+'"></i>'+p[0]+' <b class="mono">'+fmtSec(p[1])+'</b></span>').join('')+'</div>';
return '<div class="op-card rv"><div class="op-top">'+gauge+'<div class="op-id"><b>'+esc(o.name)+'</b><span class="mono dim">в системе '+fmtSec(o.sys)+'</span><span class="dim">'+dFull(new Date(o.day+'T12:00:00').getTime())+'</span></div></div>'+bar+lg+'</div>';
}).join('')+'</div>';
}
function statusCards(){
if(!D.status.length)return emptyMini('Нет журнала состояний в выбранном периоде');
const byName={};D.status.forEach(s=>{(byName[s.name]=byName[s.name]||[]).push(s);});
return Object.keys(byName).map(name=>{
const evs=byName[name].slice().sort((a,b)=>a.t-b.t);
const dk=dayKey(evs[0].t),d0=new Date(dk+'T00:00:00').getTime(),d1=d0+86400000;
let cur=evs[0].st==='Вошел в КЦ'?'out':'in',start=d0;const segs=[];
evs.forEach(e=>{segs.push({a:start,b:e.t,st:cur});cur=e.st==='Вошел в КЦ'?'in':'out';start=e.t;});
segs.push({a:start,b:d1,st:cur});
const track='<div class="st-track">'+segs.map(sg=>'<i class="st-seg '+sg.st+'" style="left:'+pct(sg.a-d0,86400000).toFixed(2)+'%;width:'+Math.max(0.3,pct(sg.b-sg.a,86400000)).toFixed(2)+'%"'+TT((sg.st==='in'?'В КЦ':'Вне КЦ')+'|'+tHM(sg.a)+'–'+tHM(sg.b)+' · '+fmtSec((sg.b-sg.a)/1000))+'></i>').join('')+
evs.map(e=>'<b class="st-mark '+(e.st==='Вошел в КЦ'?'in':'out')+'" style="left:'+pct(e.t-d0,86400000).toFixed(2)+'%"'+TT(tTime(e.t)+' · '+e.st+'|До этого: '+fmtMin(e.prev))+'></b>').join('')+'</div>'+
'<div class="st-ticks"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>';
const chips='<div class="st-events">'+evs.slice().reverse().map(e=>'<span class="st-chip '+(e.st==='Вошел в КЦ'?'in':'out')+'"><b class="mono">'+tTime(e.t)+'</b>'+esc(e.st)+'<em>'+fmtMin(e.prev)+' до этого</em></span>').join('')+'</div>';
return '<div class="st-card rv"><div class="st-head">'+ico('wave',16)+'<b>'+esc(name)+'</b><span class="dim">'+dFull(evs[0].t)+'</span></div>'+track+chips+'</div>';
}).join('');
}
