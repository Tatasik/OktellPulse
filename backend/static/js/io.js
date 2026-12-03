/* Oktell Pulse · io: CSV-парсер и импорт, безопасный экспорт, обработчики, старт приложения */
"use strict";
/* ---------- limits ---------- */
const MAX_FILE_MB=20,MAX_ROWS=50000;
const fileHash=s=>{let h=0x811c9dc5;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=(h*0x01000193)>>>0;}return ('00000000'+h.toString(16)).slice(-8);};
/* ---------- CSV parsing (кавычки и переносы строк внутри полей учитываются) ---------- */
function parseCSVText(text){
text=text.replace(/^\ufeff/,'');
let firstLine='',q=false;
for(let i=0;i<text.length;i++){const ch=text[i];
if((ch==='\n'||ch==='\r')&&!q)break;
firstLine+=ch;
if(ch==='"'){if(q&&text[i+1]==='"'){firstLine+=text[i+1];i++;}else q=!q;}
}
let sep=';',best=0;
[';',',','\t'].forEach(s=>{const n=firstLine.split(s).length;if(n>best){best=n;sep=s;}});
const rows=[];let row=[],cur='',inQ=false;
for(let i=0;i<text.length;i++){const ch=text[i];
if(inQ){
if(ch==='"'){if(text[i+1]==='"'){cur+='"';i++;}else inQ=false;}
else cur+=ch;
}else{
if(ch==='"')inQ=true;
else if(ch===sep){row.push(cur.trim());cur='';}
else if(ch==='\n'||ch==='\r'){
if(ch==='\r'&&text[i+1]==='\n')i++;
row.push(cur.trim());cur='';
if(row.some(c=>c.length))rows.push(row);
row=[];
}else cur+=ch;
}
}
row.push(cur.trim());
if(row.some(c=>c.length))rows.push(row);
if(rows.length<2)throw new Error('файл пуст или содержит только заголовок');
return {cols:rows[0],rows:rows.slice(1)};
}
function detectType(cols){
const has=n=>cols.indexOf(n)>=0;
if(has('Номер абонента')&&has('Результат звонка'))return 'missed';
if(has('Номер')&&has('Результат обработки'))return 'out';
if(has('int')&&has('total')&&has('served')&&has('lost'))return 'hourly';
if(has('загруженность')&&(has('Всистеме')||has('В системе')))return 'ops';
if(has('Статус')&&has('Время в прошлом статусе'))return 'status';
return null;
}
function ruDate(d,t){
const m=String(d||'').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);if(!m)return null;
let hh=0,mi=0,ss=0;
let tm=String(t||'').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
if(!tm)tm=String(d).match(/\s(\d{1,2}):(\d{2})(?::(\d{2}))?/);
if(tm){hh=+tm[1];mi=+tm[2];ss=tm[3]?+tm[3]:0;}
return new Date(+m[3],+m[2]-1,+m[1],hh,mi,ss).getTime();
}
const normRes=r=>RORDER.indexOf(r)>=0?r:RES.N;
const waitSec=s=>{const p=String(s||'').split(':').map(Number);if(p.length===3)return p[0]*3600+p[1]*60+p[2];if(p.length===2)return p[0]*60+p[1];return parseInt(s,10)||0;};
function buildRecords(parsed,type,day){
const ix={};parsed.cols.forEach((c,i)=>ix[c]=i);
const g=(row,name)=>row[ix[name]]!=null?row[ix[name]]:'';
const recs=[];let skipped=0;const emps={};
let from=null,to=null;
const eat=t=>{if(t==null)return;const k=dayKey(t);if(from===null||k<from)from=k;if(to===null||k>to)to=k;};
parsed.rows.forEach(row=>{
if(type==='out'){
const t=ruDate(g(row,'Дата'));if(t==null){skipped++;return;}
const task=g(row,'Задача')||'—';const emp=g(row,'Пользователь')||'—';
recs.push({t:t,phone:String(g(row,'Номер')||'').trim(),emp:emp,proj:projOfTask(task),task:task,res:normRes(g(row,'Результат обработки')),rea:parseInt(g(row,'Время реакции (сек)'),10)||0,src:'out'});
emps[emp]=1;eat(t);
}else if(type==='missed'){
const t=ruDate(g(row,'Дата'),g(row,'Время'));if(t==null){skipped++;return;}
const task=g(row,'Задача')||'—';const emp=g(row,'Оператор')||'—';
recs.push({t:t,phone:String(g(row,'Номер абонента')||'').trim(),emp:emp,proj:g(row,'Проект')||projOfTask(task),task:task,res:normRes(g(row,'Результат звонка')),rea:waitSec(g(row,'Время ожидания в очереди')),src:'missed'});
emps[emp]=1;eat(t);
}else if(type==='hourly'){
recs.push({day:day,range:g(row,'int'),total:parseInt(g(row,'total'),10)||0,served:parseInt(g(row,'served'),10)||0,lost:parseInt(g(row,'lost'),10)||0});
from=day;to=day;
}else if(type==='ops'){
const name=g(row,'Оператор');
if(/БЩЕЕ ВРЕМЯ/i.test(name)){skipped++;return;}
const sysCol=ix['Всистеме']!=null?'Всистеме':'В системе';
recs.push({day:day,name:name,sys:waitSec(g(row,sysCol)),brk:waitSec(g(row,'перерыв')),inb:waitSec(g(row,'вход')),outb:waitSec(g(row,'исход')),talk:waitSec(g(row,'разговоре')),util:parseInt(String(g(row,'загруженность')).replace('%',''),10)||0,out:waitSec(g(row,'внеКЦ'))});
emps[name]=1;from=day;to=day;
}else if(type==='status'){
const t=ruDate(g(row,'Дата'),g(row,'Время'));if(t==null){skipped++;return;}
const prevRaw=g(row,'Время в прошлом статусе');
const prev=/меньше/i.test(prevRaw)?0:parseInt(prevRaw,10)||0;
recs.push({t:t,name:g(row,'Оператор')||'—',st:g(row,'Статус')||'—',prev:prev});
emps[g(row,'Оператор')||'—']=1;eat(t);
}
});
return {recs:recs,skipped:skipped,emps:Object.keys(emps).filter(Boolean),from:from,to:to};
}
function readFileText(file,cb){
const fr=new FileReader();
fr.onload=()=>{const buf=fr.result;let txt;
try{txt=new TextDecoder('utf-8',{fatal:true}).decode(buf);}
catch(e){try{txt=new TextDecoder('windows-1251').decode(buf);}catch(e2){txt=new TextDecoder('utf-8').decode(buf);}}
cb(txt);};
fr.onerror=()=>toast('Не удалось прочитать файл '+file.name,'bad');
fr.readAsArrayBuffer(file);
}
function handleFiles(files){
const arr=Array.from(files).filter(f=>/\.csv$/i.test(f.name)||f.type==='text/csv');
if(!arr.length){toast('Нужны файлы CSV из Oktell','warn');return;}
const big=arr.find(f=>f.size>MAX_FILE_MB*1024*1024);
if(big){toast('Файл «'+big.name+'» больше '+MAX_FILE_MB+' МБ — разбейте выгрузку на части','bad');return;}
TQ.queue=arr.slice(1);previewFile(arr[0]);
}
function previewFile(file){
readFileText(file,txt=>{
let parsed=null,type=null,err=null,hash=fileHash(txt);
try{
parsed=parseCSVText(txt);
if(parsed.rows.length>MAX_ROWS)throw new Error('строк больше лимита '+fmtInt(MAX_ROWS)+' — разбейте файл на части');
type=detectType(parsed.cols);
}catch(e){err=e.message;}
const b=dataBounds();
const day=b.max;
let built=null;
if(type)built=buildRecords(parsed,type,day);
const dupExact=!!S.reports.find(r=>r.hash&&r.hash===hash);
const dupSoft=!dupExact&&!!S.reports.find(r=>r.name===file.name&&parsed&&r.rows===parsed.rows.length);
TQ.cur={name:file.name,type:type,parsed:parsed,built:built,day:day,err:err,dupExact:dupExact,hash:hash};
const rt=type?RTYPES[type]:null;
let body='';
if(err||!type){
body='<div class="empty-mini bad">'+ico('alert',20)+'<span>'+esc(err?'Ошибка чтения: '+err:'Тип отчёта не распознан. Сравните заголовки с шаблонами на странице импорта.')+'</span></div>'+
(parsed?'<div class="dr-sec-t">Заголовки файла</div><code class="sig">'+esc(parsed.cols.join(';'))+'</code>':'');
}else{
const isAgg=type==='hourly'||type==='ops';
body='<div class="fmt-top" style="--fc:'+rt.c+';margin-bottom:12px">'+ico(rt.ic,18)+'<b>'+rt.n+'</b><span class="mini-chip">распознан автоматически</span></div>'+
(dupExact?'<div class="empty-mini warn">'+ico('alert',18)+'<span>Этот файл уже импортирован — содержимое совпадает полностью. Удалите прежний отчёт в истории загрузок, чтобы загрузить его заново.</span></div>':'')+
(dupSoft?'<div class="empty-mini warn">'+ico('alert',18)+'<span>Похоже, этот отчёт уже загружен (имя и число строк совпадают). Повторный импорт удвоит данные.</span></div>':'')+
'<div class="stat-chips"><span class="stat-chip" style="--sc:#19c8ff"><b>'+built.recs.length+'</b>записей</span>'+(built.skipped?'<span class="stat-chip" style="--sc:#ffd166"><b>'+built.skipped+'</b>пропущено</span>':'')+'<span class="stat-chip" style="--sc:#8f6bff"><b id="imp-period">'+(built.from?dShort(new Date(built.from+'T12:00:00').getTime())+'–'+dShort(new Date(built.to+'T12:00:00').getTime()):'—')+'</b>период</span></div>'+
(isAgg?'<label class="fld"><span>Дата отчёта (в файле нет дат)</span><input class="inp" type="date" data-ch="imp-day" value="'+day+'"></label>':'')+
(built.emps.length?'<div class="dr-sec-t">Сотрудники в файле</div><div class="src-chips">'+built.emps.map(n=>'<span class="mini-chip">'+esc(n)+'</span>').join('')+'</div>':'')+
'<div class="dr-sec-t">Превью · первые строки</div><div class="tbl-wrap slim"><table class="tbl"><thead><tr>'+parsed.cols.map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+
parsed.rows.slice(0,5).map(r=>'<tr>'+parsed.cols.map((c,i)=>'<td class="'+(/номер/i.test(c)?'mono ph'+(showFull()?' ph-full':''):'')+'">'+esc(/номер/i.test(c)?phoneView(r[i]):r[i])+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
'<p class="thr-note">'+ico('shield',13)+' '+(showFull()?'Маска снята: номера показаны открыто и попадут в экспорт.':'Номера показываются как *******0600. Снять маску может руководитель или администратор.')+'</p>';
}
const canImport=!!type&&!dupExact;
const foot='<button class="btn"'+A('imp-cancel')+'>Отмена</button><span class="flex1"></span>'+(TQ.queue.length?'<span class="mini-chip dim">в очереди ещё '+TQ.queue.length+'</span>':'')+'<button class="btn btn-prime"'+A('imp-confirm')+(canImport?'':' disabled')+'>'+ico('upload',15)+'Импортировать</button>';
openDrawer('Предпросмотр · '+esc(file.name),body,foot,true);
});
}
function impConfirm(){
const c=TQ.cur;if(!c||!c.type||c.dupExact)return;
const before=D.episodes.map(e=>e.id);
const built=c.type==='hourly'||c.type==='ops'?buildRecords(c.parsed,c.type,c.day):c.built;
const rid=nid();
const rep={id:rid,name:c.name,type:c.type,up:Date.now(),rows:built.recs.length,from:built.from||c.day,to:built.to||c.day,seed:false,hash:c.hash};
S.reports.push(rep);
built.recs.forEach(r=>{r.id=nid();r.rid=rid;
if(c.type==='out'||c.type==='missed')S.calls.push(r);
else if(c.type==='hourly')S.hourly.push(r);
else if(c.type==='ops')S.ops.push(r);
else if(c.type==='status')S.status.push(r);});
const freshUsers=[];
built.emps.forEach(n=>{if(!empByName(n)){S.users.push({id:nid(),name:n,role:MANAGERS.indexOf(n)>=0?'manager':'operator',active:true,excluded:MANAGERS.indexOf(n)>=0,created:Date.now(),lastLogin:null});freshUsers.push(n);}});
if(freshUsers.length)audit('user_create',me()?me().name:'Импорт',freshUsers.join(', '),'Автодобавление в справочник сотрудников из CSV');
save();computeDerived();
const fresh=D.episodes.filter(e=>before.indexOf(e.id)<0);
const crit=fresh.filter(e=>e.sev==='critical').length;
snd('ok');
toast('Импортировано: '+built.recs.length+' записей из «'+c.name+'»','ok');
if(freshUsers.length)toast('В справочник добавлено сотрудников: '+freshUsers.length+'. Учётные записи создаются в админ-панели.','info');
if(crit>0){snd('alert');toast('Детектор: '+crit+' новых критических эпизодов! Откройте вкладку «Детектор».','bad',{label:'Открыть',fn:()=>go('detector')});}
else if(fresh.length>0)toast('Детектор: новых эпизодов — '+fresh.length,'warn');
closeDrawer();render();
if(TQ.queue.length){const next=TQ.queue.shift();setTimeout(()=>previewFile(next),350);}
}
/* ---------- CSV export (экранирование + защита от formula injection) ---------- */
const csvSafe=v=>{let s=String(v==null?'':v);if(/^[=+\-@\t\r]/.test(s))s="'"+s;if(/[";\n\r]/.test(s))s='"'+s.replace(/"/g,'""')+'"';return s;};
const csvCalls=arr=>['Дата;Время;Сотрудник;Проект;Задача;Результат;Реакция (сек);Номер'].concat(arr.map(c=>[dFull(c.t),tTime(c.t),c.emp,c.proj,c.task,c.res,c.rea,phoneView(c.phone)].map(csvSafe).join(';'))).join('\n');
const csvEps=eps=>['Серьёзность;Сотрудник;Дата;Начало;Конец;Правило;Событий;Пропусков;Удалений;Ср.реакция (с);Проекты'].concat(eps.map(e=>[SEV[e.sev].n,e.emp,dFull(e.start),tHM(e.start),tHM(e.end),RULES[e.rule].n,e.count,e.skip,e.del,e.avg.toFixed(1).replace('.',','),e.projs.join(', ')].map(csvSafe).join(';'))).join('\n');
/* ---------- confirm drawers ---------- */
function confirmReset(){
openDrawer('Сброс к демо-данным','<p class="confirm-txt">Локальные аналитические данные будут заменены исходным демо-набором (5 отчётов, 509 событий). Ваши импорты, виды и настройки детектора будут потеряны. Учётные записи и журнал на сервере не затрагиваются — выходить из системы не потребуется.</p>','<button class="btn"'+A('drawer-close')+'>Отмена</button><button class="btn danger"'+A('demo-reset-yes')+'>'+ico('refresh',15)+'Сбросить</button>');
}
function confirmWipe(){
openDrawer('Очистить базу','<p class="confirm-txt">Все локальные отчёты и события будут удалены. Справочник сотрудников, учётные записи на сервере и журнал доступа останутся. Действие можно отменить в уведомлении.</p>','<button class="btn"'+A('drawer-close')+'>Отмена</button><button class="btn danger"'+A('wipe-yes')+'>'+ico('trash',15)+'Очистить</button>');
}
/* ---------- actions ---------- */
const ACT={
'nav':el=>{const r=el.getAttribute('data-r');if(allowedRoutes().indexOf(r)<0){toast('Недостаточно прав для этого раздела','warn');return;}if(r!=='me')S.ui.preview=null;snd('click');document.body.classList.remove('nav-open');$('#scrim').classList.remove('show');go(r);},
'menu':()=>{document.body.classList.toggle('nav-open');$('#scrim').classList.toggle('show',document.body.classList.contains('nav-open'));},
'drawer-close':()=>closeDrawer(),
'sound':()=>{S.ui.sound=!S.ui.sound;save();if(SESS)renderShell();else{const b=$('#login .sound');if(b){b.classList.toggle('on',S.ui.sound);b.innerHTML=ico(S.ui.sound?'vol':'mute',18);}}if(S.ui.sound)snd('ok');toast(S.ui.sound?'Звук включён':'Звук выключен','info');},
'import-open':()=>{if(!isStaff()){toast('Импорт доступен руководителю и администратору','warn');return;}$('#file').value='';$('#file').click();},
'range-full':()=>applyPreset('all'),
'legend':el=>{const r=el.getAttribute('data-r');const i=S.ui.hidden.indexOf(r);if(i>=0)S.ui.hidden.splice(i,1);else S.ui.hidden.push(r);snd('click');commit();},
'heat':el=>openHeat(el.getAttribute('data-emp'),+el.getAttribute('data-h')),
'ep-open':el=>openEpisode(el.getAttribute('data-id')),
'ep-copy':el=>{const e=epById(el.getAttribute('data-id'));if(e)copyText(epSummaryText(e));},
'ep-export': el => {
    const e = epById(el.getAttribute('data-id'));
    if (!e) return;
    // Используем серверные события, если они есть, иначе фоллбэк на клиентские
    const evs = e.serverEvents || e.ids.map(id => S.calls.find(c => c.id === id)).filter(Boolean);
    download('episode_' + e.emp.split(' ')[0] + '_' + e.day + '.csv', csvCalls(evs));
    toast('CSV эпизода выгружен' + (showFull() ? ' · номера открыты' : ' · номера замаскированы'), 'ok');
},
'ep-registry':el=>{const e=epById(el.getAttribute('data-id'));if(!e)return;if(!isStaff()){toast('Реестр доступен руководителю и администратору','warn');return;}S.ui.reg={q:'',emp:e.emp,proj:'',res:[RES.P,RES.D],report:null,day:e.day,sort:'t',dir:1,page:1,per:25,sel:[]};closeDrawer();go('registry');},
'copy-period':()=>copyText(periodSummary()),
'export-eps':()=>{if(!D.episodes.length){toast('Нет эпизодов для выгрузки','warn');return;}download('oktell_episodes.csv',csvEps(D.episodes));toast('Сводка эпизодов выгружена','ok');},
'thr-reset': async () => {
    S.settings = {
        window: 60, burst: 10, critical: 20, rapid: 5, purge: 30, minAct: 5,
        rules: { burst: true, rapid: true, chain: true, purge: true }
    };
    snd('ok');
    save();
    try {
        await apiFetch('/api/v1/detector/settings', {
            method: 'PUT',
            body: JSON.stringify(settingsToServer(S.settings))
        });
        if (typeof loadDetectorData === 'function') {
            await loadDetectorData();
        }
        toast('Пороги сброшены к рекомендуемым и пересчитаны на сервере', 'ok');
    } catch (err) {
        toast('Ошибка сброса порогов: ' + err.message, 'bad');
    }
},
'reg-sort':el=>{const k=el.getAttribute('data-k');const f=S.ui.reg;if(f.sort===k)f.dir*=-1;else{f.sort=k;f.dir=k==='t'?-1:1;}snd('click');updateReg();},
'reg-sel':el=>{const id=+el.getAttribute('data-id');const f=S.ui.reg;const i=f.sel.indexOf(id);if(i>=0)f.sel.splice(i,1);else f.sel.push(id);updateReg();},
'reg-sel-all':()=>{const f=S.ui.reg;const all=regFiltered();const rows=all.slice((f.page-1)*f.per,f.page*f.per);const every=rows.length>0&&rows.every(c=>f.sel.indexOf(c.id)>=0);rows.forEach(c=>{const i=f.sel.indexOf(c.id);if(every&&i>=0)f.sel.splice(i,1);if(!every&&i<0)f.sel.push(c.id);});updateReg();},
'reg-sel-clear':()=>{S.ui.reg.sel=[];updateReg();},
'reg-bulk-del':()=>{const f=S.ui.reg;const n=f.sel.length;if(!n)return;const removed=S.calls.filter(c=>f.sel.indexOf(c.id)>=0);S.calls=S.calls.filter(c=>f.sel.indexOf(c.id)<0);f.sel=[];snd('del');commit();pushUndo('Удалено записей: '+n,()=>{S.calls=S.calls.concat(removed);commit();});},
'reg-export':()=>{const arr=regFiltered();if(!arr.length){toast('Нечего выгружать','warn');return;}download('oktell_events.csv',csvCalls(arr));toast('Выгружено строк: '+arr.length+(showFull()?' · номера открыты':' · номера замаскированы'),'ok');},
'reg-export-sel':()=>{const f=S.ui.reg;const arr=S.calls.filter(c=>f.sel.indexOf(c.id)>=0);if(!arr.length){toast('Нечего выгружать','warn');return;}download('oktell_selected.csv',csvCalls(arr));toast('Выгружено строк: '+arr.length+(showFull()?' · номера открыты':' · номера замаскированы'),'ok');},
'reg-page':el=>{S.ui.reg.page+=+el.getAttribute('data-d');snd('click');updateReg();},
'reg-res':el=>{const r=el.getAttribute('data-r');const f=S.ui.reg;const i=f.res.indexOf(r);if(i>=0)f.res.splice(i,1);else f.res.push(r);f.page=1;snd('click');commit();},
'reg-clear':()=>{S.ui.reg={q:'',emp:'',proj:'',res:[],report:null,day:null,sort:'t',dir:-1,page:1,per:S.ui.reg.per,sel:[]};commit();},
'reg-clear-day':()=>{S.ui.reg.day=null;commit();},
'reg-clear-report':()=>{S.ui.reg.report=null;commit();},
'rec-open':el=>openRecord(+el.getAttribute('data-id')),
'rec-new':()=>openNewRecord(),
'rec-save':el=>{const id=+el.getAttribute('data-id');const c=S.calls.find(x=>x.id===id);if(!c)return;const o=readRecForm();c.t=o.t;c.emp=o.emp;c.proj=o.proj;c.task=o.task;c.res=o.res;c.rea=o.rea;snd('ok');closeDrawer();commit();toast('Запись обновлена','ok');},
'rec-del':el=>{const id=+el.getAttribute('data-id');const c=S.calls.find(x=>x.id===id);if(!c)return;S.calls=S.calls.filter(x=>x.id!==id);snd('del');closeDrawer();commit();pushUndo('Запись удалена',()=>{S.calls.push(c);commit();});},
'rec-create':()=>{const o=readRecForm();let rep=S.reports.find(r=>r.type==='manual');if(!rep){rep={id:nid(),name:'Ручные записи',type:'manual',up:Date.now(),rows:0,from:dayKey(o.t),to:dayKey(o.t),seed:false};S.reports.push(rep);}
rep.rows++;rep.from=rep.from<dayKey(o.t)?rep.from:dayKey(o.t);rep.to=rep.to>dayKey(o.t)?rep.to:dayKey(o.t);
const ph=$('#rf-phone')?$('#rf-phone').value:'';const raw=String(ph).replace(/\D/g,'');
S.calls.push({id:nid(),rid:rep.id,t:o.t,phone:raw||'—',emp:o.emp,proj:o.proj,task:o.task,res:o.res,rea:o.rea,src:'manual'});
snd('ok');closeDrawer();commit();toast('Запись создана','ok');},
'view-form':()=>{S.ui.viewForm=!S.ui.viewForm;commit();if(S.ui.viewForm)setTimeout(()=>{const i=$('#view-name');if(i)i.focus();},60);},
'view-save':()=>{const i=$('#view-name');const name=i?i.value.trim():'';if(!name){toast('Введите название вида','warn');return;}
const f=S.ui.reg;S.views.push({id:'v'+nid(),name:name,f:{q:f.q,emp:f.emp,proj:f.proj,res:f.res.slice(),report:f.report,day:f.day}});S.ui.viewForm=false;snd('ok');commit();toast('Вид «'+name+'» сохранён','ok');},
'view-apply':el=>{const v=S.views.find(x=>x.id===el.getAttribute('data-id'));if(!v)return;const f=S.ui.reg;f.q=v.f.q;f.emp=v.f.emp;f.proj=v.f.proj;f.res=v.f.res.slice();f.report=v.f.report;f.day=v.f.day;f.page=1;f.sel=[];snd('click');commit();toast('Вид «'+v.name+'» применён','info');},
'view-del':el=>{const id=el.getAttribute('data-id');const v=S.views.find(x=>x.id===id);if(!v)return;S.views=S.views.filter(x=>x.id!==id);commit();pushUndo('Вид «'+(v?v.name:'')+'» удалён',()=>{if(v)S.views.push(v);commit();});},
'tpl':el=>{const f=FORMATS.find(x=>x.t===el.getAttribute('data-t'));if(!f)return;download('template_'+f.t+'.csv',f.sig+'\n'+f.sample+'\n');toast('Шаблон скачан','ok');},
'rep-view':el=>{const id=+el.getAttribute('data-id');S.ui.reg={q:'',emp:'',proj:'',res:[],report:id,day:null,sort:'t',dir:-1,page:1,per:25,sel:[]};go('registry');},
'rep-del':el=>{const id=+el.getAttribute('data-id');const rep=S.reports.find(r=>r.id===id);if(!rep)return;
const snap={rep:rep,calls:S.calls.filter(c=>c.rid===id),hourly:S.hourly.filter(c=>c.rid===id),ops:S.ops.filter(c=>c.rid===id),status:S.status.filter(c=>c.rid===id)};
S.reports=S.reports.filter(r=>r.id!==id);S.calls=S.calls.filter(c=>c.rid!==id);S.hourly=S.hourly.filter(c=>c.rid!==id);S.ops=S.ops.filter(c=>c.rid!==id);S.status=S.status.filter(c=>c.rid!==id);
snd('del');commit();
pushUndo('Отчёт «'+rep.name+'» удалён ('+snap.calls.length+' событий)',()=>{S.reports.push(snap.rep);S.calls=S.calls.concat(snap.calls);S.hourly=S.hourly.concat(snap.hourly);S.ops=S.ops.concat(snap.ops);S.status=S.status.concat(snap.status);commit();});},
'demo-reset':()=>confirmReset(),
'demo-reset-yes':()=>{const snd0=S.ui.sound;S=buildSeeds();S.ui.sound=snd0;save();closeDrawer();snd('ok');commit();toast('Демо-данные восстановлены','ok');},
'wipe':()=>confirmWipe(),
'wipe-yes':()=>{const snap={reports:S.reports,calls:S.calls,hourly:S.hourly,ops:S.ops,status:S.status};
S.reports=[];S.calls=[];S.hourly=[];S.ops=[];S.status=[];closeDrawer();snd('del');commit();
pushUndo('База очищена',()=>{S.reports=snap.reports;S.calls=snap.calls;S.hourly=snap.hourly;S.ops=snap.ops;S.status=snap.status;commit();});},
'emp-cab':el=>{if(!isStaff()){toast('Просмотр кабинетов доступен руководителю и администратору','warn');return;}const name=el.getAttribute('data-name');S.ui.preview=name;S.ui.route='me';snd('click');commit();toast('Просмотр кабинета: '+name+' · номера замаскированы','info');},
'preview-exit':()=>{S.ui.preview=null;S.ui.route='team';snd('click');commit();},
'li-go':()=>doLogin(),
'li-eye':el=>{const p=$('#li-pass');if(!p)return;const show=p.type==='password';p.type=show?'text':'password';el.innerHTML=ico(show?'eyeOff':'eye',16);snd('click');},
'auth-scheme':()=>openDrawer('Схема авторизации на сервере',schemeHTML(),'<button class="btn"'+A('drawer-close')+'>Понятно</button>',true),
'logout':()=>doLogout(),
'profile':()=>openProfile(),
'pf-save':()=>pfSave(),
'admin-tab':el=>{S.ui.adminTab=el.getAttribute('data-t');snd('click');commit();},
'staff-noaccess':()=>{S.ui.staffNoAccess=!S.ui.staffNoAccess;snd('click');commit();},
'srv-refresh':()=>{snd('click');refreshAdminData();},
'emp-grant':el=>{grantAccessFor(el.getAttribute('data-name'));},
'user-new':()=>openUserCreate(),
'user-edit':el=>openUserEdit(+el.getAttribute('data-id')),
'user-reset':el=>openUserReset(+el.getAttribute('data-id')),
'user-reset-apply':el=>userResetApply(+el.getAttribute('data-id')),
'user-save':el=>userSave(el.getAttribute('data-id')),
'user-del':el=>confirmUserDel(+el.getAttribute('data-id')),
'user-del-yes':el=>userDelete(+el.getAttribute('data-id')),
'pw-gen':()=>{const p=$('#uf-pass');if(p){const v=genPass();if(!v)return;p.value=v;p.focus();p.select();snd('click');toast('Пароль сгенерирован — не забудьте скопировать доступ','info');}},
'creds-copy':()=>credsCopy(),
'log-filter':el=>{S.ui.auditFilter=el.getAttribute('data-f');snd('click');commit();},
'log-export':()=>exportAuditCSV(),
'imp-cancel':()=>{closeDrawer();if(TQ.queue.length){const n=TQ.queue.shift();setTimeout(()=>previewFile(n),300);}},
'imp-confirm':()=>impConfirm()
};
/* ---------- change & input handlers ---------- */
const CH={
'preset':el=>applyPreset(el.value),
'from':el=>{if(!el.value)return;S.ui.from=el.value;if(S.ui.from>S.ui.to)S.ui.to=S.ui.from;S.ui.preset='custom';commit();},
'to':el=>{if(!el.value)return;S.ui.to=el.value;if(S.ui.to<S.ui.from)S.ui.from=S.ui.to;S.ui.preset='custom';commit();},
'exclude':el=>{S.settings.exclude=el.checked;snd('click');commit();toast(el.checked?'Руководители скрыты из статистики':'Руководители учитываются в статистике','info');},
'unmask':el=>{if(!isStaff()){toast('Снимать маску могут руководитель и администратор','warn');render();return;}
S.ui.unmask=!el.checked;
audit(S.ui.unmask?'mask_off':'mask_on',me().name,'',S.ui.unmask?'Просмотр полных номеров включён':'Маска номеров восстановлена');
snd(S.ui.unmask?'warn':'click');commit();
toast(S.ui.unmask?'Маска снята: полные номера видны вам и в экспорте':'Маска номеров включена — номера снова скрыты',S.ui.unmask?'warn':'ok');},
'rule':el=>{S.settings.rules[el.getAttribute('data-r')]=el.checked;snd('click');updateDetector();},
'per':el=>{S.ui.reg.per=+el.value;S.ui.reg.page=1;updateReg();},
'reg-emp':el=>{S.ui.reg.emp=el.value;S.ui.reg.page=1;commit();},
'reg-proj':el=>{S.ui.reg.proj=el.value;S.ui.reg.page=1;commit();},
'user-excl':el=>{if(!isStaff()){toast('Недостаточно прав','warn');render();return;}const u=S.users.find(x=>x.id===+el.getAttribute('data-id'));if(!u)return;u.excluded=!el.checked;audit('user_update',me().name,u.name,u.excluded?'исключён из статистики':'возвращён в статистику');snd('click');commit();toast(u.name+(u.excluded?' — исключён из статистики':' — снова в статистике'),'info');},
'staff-role':el=>{S.ui.staffRole=el.value;commit();},
'imp-day':el=>{if(!TQ.cur)return;TQ.cur.day=el.value;const p=$('#imp-period');if(p)p.textContent=dShort(new Date(el.value+'T12:00:00').getTime())+'–'+dShort(new Date(el.value+'T12:00:00').getTime());}
};
const regQDebounced=debounce(()=>updateReg(),160);
const staffQDebounced=debounce(()=>{save();updateStaffDOM();},160);
const INP={
'reg-q':el=>{S.ui.reg.q=el.value;S.ui.reg.page=1;regQDebounced();},
'staff-q':el=>{S.ui.staffQ=el.value;staffQDebounced();},
'thr':el=>{const k=el.getAttribute('data-k');S.settings[k]=+el.value;const o=$('#thr-'+k);if(o)o.textContent=el.value+' '+el.getAttribute('data-unit');updateDetector();}
};
/* ---------- global events ---------- */
let dragVid=null;
document.addEventListener('click',e=>{
const el=e.target&&e.target.closest?e.target.closest('[data-action]'):null;
if(!el)return;
const fn=ACT[el.getAttribute('data-action')];
if(fn){e.preventDefault();fn(el,e);}
});
document.addEventListener('change',e=>{
const el=e.target&&e.target.closest?e.target.closest('[data-ch]'):null;
if(el&&CH[el.getAttribute('data-ch')])CH[el.getAttribute('data-ch')](el);
if(e.target&&e.target.id==='file'&&e.target.files&&e.target.files.length)handleFiles(e.target.files);
});
document.addEventListener('input',e=>{
const el=e.target&&e.target.closest?e.target.closest('[data-inp]'):null;
if(el&&INP[el.getAttribute('data-inp')])INP[el.getAttribute('data-inp')](el);
});
document.addEventListener('keydown',e=>{
if(e.key==='Escape'){closeDrawer();document.body.classList.remove('nav-open');$('#scrim').classList.remove('show');}
if(e.key==='Enter'&&e.target&&(e.target.id==='li-login'||e.target.id==='li-pass')){e.preventDefault();doLogin();}
if(e.key==='Enter'&&e.target&&e.target.id==='view-name')ACT['view-save']();
if(e.key==='/'&&SESS&&S.ui.route==='registry'&&!$('#drawer').classList.contains('open')){
const tag=(e.target.tagName||'').toLowerCase();
if(tag!=='input'&&tag!=='select'&&tag!=='textarea'){e.preventDefault();const i=$('#reg-q');if(i)i.focus();}
}
});
$('#scrim').addEventListener('click',()=>{closeDrawer();document.body.classList.remove('nav-open');$('#scrim').classList.remove('show');});
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>e.preventDefault());
document.addEventListener('dragover',e=>{
const dz=e.target.closest?e.target.closest('#dropzone'):null;if(dz){e.preventDefault();dz.classList.add('over');}
const vc=e.target.closest?e.target.closest('.view-chip'):null;if(vc){e.preventDefault();vc.classList.add('drag-over');}
});
document.addEventListener('dragleave',e=>{
const dz=e.target.closest?e.target.closest('#dropzone'):null;if(dz)dz.classList.remove('over');
const vc=e.target.closest?e.target.closest('.view-chip'):null;if(vc)vc.classList.remove('drag-over');
});
document.addEventListener('drop',e=>{
const dz=e.target.closest?e.target.closest('#dropzone'):null;
if(dz){e.preventDefault();dz.classList.remove('over');if(e.dataTransfer&&e.dataTransfer.files&&e.dataTransfer.files.length)handleFiles(e.dataTransfer.files);return;}
const vc=e.target.closest?e.target.closest('.view-chip'):null;
if(vc&&dragVid){e.preventDefault();const target=vc.getAttribute('data-vid');
if(target!==dragVid){const from=S.views.findIndex(v=>v.id===dragVid),to=S.views.findIndex(v=>v.id===target);
if(from>=0&&to>=0){const m=S.views.splice(from,1)[0];S.views.splice(to,0,m);commit();toast('Порядок видов изменён','info');}}
vc.classList.remove('drag-over');}
});
document.addEventListener('dragstart',e=>{const vc=e.target.closest?e.target.closest('.view-chip'):null;if(vc){dragVid=vc.getAttribute('data-vid');if(e.dataTransfer){e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',dragVid);}catch(x){}}}});
document.addEventListener('dragend',()=>{dragVid=null;$$('.view-chip').forEach(c=>c.classList.remove('drag-over'));});
document.addEventListener('pointerdown',function unlock(){if(S&&S.ui.sound)ac();document.removeEventListener('pointerdown',unlock);});
/* ---------- init ---------- */
load();
S.ui.hidden=S.ui.hidden||[];
S.views=S.views||[];
S.audit=S.audit||[];
S.settings.rules=S.settings.rules||{burst:true,rapid:true,chain:true,purge:true};
S.ui.reg=S.ui.reg||{q:'',emp:'',proj:'',res:[],report:null,day:null,sort:'t',dir:-1,page:1,per:25,sel:[]};
S.ui.reg.sel=(S.ui.reg.sel||[]).filter(id=>S.calls.some(c=>c.id===id));
S.ui.adminTab=S.ui.adminTab||'staff';
S.ui.auditFilter=S.ui.auditFilter||'all';
S.ui.preview=null;
S.ui.unmask=!!S.ui.unmask;
loadLock();
renderBoot();
checkAuth();
startSessionPoll();
