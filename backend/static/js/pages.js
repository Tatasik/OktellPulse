/* Oktell Pulse · pages: оболочка, рендер, обзор, детектор, реестр, импорт, кабинет */
"use strict";
/* ---------- shell ---------- */
const NAV=[['overview','grid','Обзор'],['detector','radar','Детектор'],['registry','rows','Реестр событий'],['import','upload','Импорт и отчёты'],['team','users','Сотрудники'],['me','user','Мой кабинет']];
const TITLES={overview:'Обзор смены',detector:'Детектор аномалий',registry:'Реестр событий',import:'Импорт и отчёты',team:'Сотрудники',admin:'Персонал и доступ',me:'Мой кабинет'};
function renderShell(){
const u=me();if(!u)return;
const op=u.role==='operator';
const crit=D?D.episodes.filter(e=>e.sev!=='medium').length:0;
let nav='';
if(op){
nav='<button class="nav-it'+(S.ui.route==='me'?' act':'')+'"'+A('nav','data-r="me"')+'>'+ico('user')+'<span>Мой кабинет</span></button>'+
'<div class="nav-note">'+ico('shield',15)+'<div>Доступ оператора: видны только ваши показатели, номера клиентов всегда замаскированы.</div></div>';
}else{
const items=NAV.slice();
if(u.role==='admin')items.push(['admin','shield','Админ-панель']);
nav=items.map(n=>'<button class="nav-it'+(S.ui.route===n[0]?' act':'')+'"'+A('nav','data-r="'+n[0]+'"')+'>'+ico(n[1])+'<span>'+n[2]+'</span>'+
(n[0]==='detector'&&crit>0?'<em class="n-badge">'+crit+'</em>':'')+
(n[0]==='registry'?'<em class="n-cnt">'+fmtInt(S.calls.length)+'</em>':'')+
(n[0]==='admin'?'<em class="n-cnt">'+(SRV.users?SRV.users.length+' уч.':'сервер')+'</em>':'')+'</button>').join('');
}
$('#sidebar').innerHTML=
'<div class="brand"'+A('nav','data-r="'+(op?'me':'overview')+ '"')+' role="button" tabindex="0">'+
'<span class="b-mark"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+I.wave+'</svg><i class="b-sweep"></i></span>'+
'<span class="b-txt"><b>OKTELL&nbsp;PULSE</b><small>novacontact · аналитика смен</small></span></div>'+
'<nav class="nav">'+nav+'</nav>'+
'<div class="side-foot"><div class="sf-row">'+ico('db',15)+'<span>Серверная база · '+fmtInt(S.calls.length)+' событий</span></div>'+
'<div class="sf-row dim">'+ico('shield',15)+'<span>Номера скрыты маской по умолчанию</span></div>'+
'<div class="sf-ver">v1.3 · данные на сервере</div></div>';
const preset=S.ui.preset;
const rangeHtml='<div class="range">'+ico('cal',15)+
'<select class="sel sm" data-ch="preset" aria-label="Период">'+
'<option value="all"'+(preset==='all'?' selected':'')+'>Весь период</option>'+
'<option value="last7"'+(preset==='last7'?' selected':'')+'>Последние 7 дней</option>'+
'<option value="custom"'+(preset==='custom'?' selected':'')+'>Свой период</option></select>'+
'<input type="date" class="dt" data-ch="from" value="'+S.ui.from+'" aria-label="Дата с">'+
'<span class="r-dash">—</span>'+
'<input type="date" class="dt" data-ch="to" value="'+S.ui.to+'" aria-label="Дата по"></div>';
const staff=isStaff()&&!S.ui.preview;
$('#topbar').innerHTML=
'<button class="btn-ic burger"'+A('menu')+' aria-label="Меню">'+ico('menu',20)+'</button>'+
'<div class="tb-title"><h1>'+TITLES[S.ui.route]+'</h1><span class="live"><i></i><span id="clock">--:--:--</span></span>'+
(showFull()?'<span class="open-eyes"'+TT('Маска снята|Полные номера видны вам и попадают в экспорт. Верните переключатель «Маска номеров».')+'>'+ico('eyeOff',12)+'номера открыты</span>':'')+'</div>'+
'<div class="tb-tools">'+rangeHtml+
(staff?'<label class="sw-wrap"'+TT('Руководители|Скрыть помеченных сотрудников из статистики и детектора')+'><span class="sw-lbl">Скрывать руководителей</span><span class="sw"><input type="checkbox" data-ch="exclude"'+(S.settings.exclude?' checked':'')+'><i></i></span></label>':'')+
(staff?(UNMASK_LEFT>0?'<button class="btn sm danger"'+A('unmask-stop')+TT('Маска номеров|Скрыть номера раньше срока — до истечения окна')+'>'+ico('eyeOff',14)+'Номера · <b class="mono" id="unmask-left">'+fmtMMSS(UNMASK_LEFT)+'</b></button>':'<button class="btn sm"'+A('unmask-start')+TT('Маска номеров|Показать полные номера на 5 минут. Срок считает сервер, просмотр записан в журнал')+'>'+ico('eye',14)+'Номера · 5 мин</button>'):'')+
'<button class="user-chip"'+A('profile')+TT('Профиль и сессия|Сменить пароль, посмотреть сессию, выйти')+'><span class="ava sm" style="--ah:'+hueOf(u.name)+'">'+initials(u.name)+'</span><span class="uc-txt"><b>'+esc(u.name)+'</b><i style="color:'+ROLE[u.role].c+'">'+ROLE[u.role].n+'</i></span></button>'+
'<button class="btn-ic"'+A('logout')+TT('Выйти|Завершить сессию')+' aria-label="Выйти">'+ico('logout',18)+'</button>'+
'<button class="btn-ic"'+A('theme')+TT(S.ui.theme==='light'?'Светлая тема|Переключить на ночную':'Ночная тема|Переключить на светлую')+' aria-label="Тема">'+ico(S.ui.theme==='light'?'moon':'sun',19)+'</button>'+
'<button class="btn-ic sound'+(S.ui.sound?' on':'')+'"'+A('sound')+TT(S.ui.sound?'Звук включён|Нажмите, чтобы выключить':'Звук выключен|Нажмите, чтобы включить')+' aria-pressed="'+S.ui.sound+'">'+ico(S.ui.sound?'vol':'mute',19)+'</button>'+
(staff?'<button class="btn btn-prime"'+A('import-open')+'>'+ico('upload',16)+'<span>Импорт CSV</span></button>':'')+
'</div>';
tickClock();
}
function render(){
if(!SESS){renderLogin();return;}
computeDerived();
const u=me();
if(!u){doLogout();return;}
if(u.role==='operator'){S.ui.route='me';S.ui.preview=null;}
if(S.ui.preview&&!isStaff())S.ui.preview=null;
if(allowedRoutes().indexOf(S.ui.route)<0)S.ui.route=u.role==='operator'?'me':'overview';
renderShell();
const r=S.ui.route;
const html=r==='admin'?pageAdmin():r==='overview'?pageOverview():r==='detector'?pageDetector():r==='registry'?pageRegistry():r==='import'?pageImport():r==='team'?pageTeam():pageMe();
const banner=S.ui.preview?'<div class="preview-bar rv">'+ico('eye',16)+'<span>Просмотр кабинета: <b>'+esc(S.ui.preview)+'</b> · режим только для чтения · номера замаскированы, как у сотрудника</span><button class="btn sm"'+A('preview-exit')+'>'+ico('logout',14)+'Вернуться</button></div>':'';
$('#main').innerHTML=banner+'<div class="page">'+html+'</div>';
afterRender();
if(r==='admin'&&typeof ensureAdminData==='function')ensureAdminData();
if(r!=='detector'&&typeof loadEpisodes==='function')loadEpisodes().then(changed=>{if(changed&&SESS)render();});
}
/* ---------- shared page parts ---------- */
function sec(span,title,ic,body,hint){
return '<section class="card span-'+span+' rv"><header class="card-h">'+ico(ic,16)+'<h3>'+title+'</h3>'+(hint?'<span class="card-hint">'+hint+'</span>':'')+'</header><div class="card-b">'+body+'</div></section>';
}
function kpi(o){
const val=o.text!=null?'<div class="kpi-val mono">'+o.text+'</div>':'<div class="kpi-val" data-cnt="'+o.val+'">0</div>';
return '<div class="kpi rv'+(o.link?' kpi-link':'')+'" style="--kc:'+o.c+'"'+(o.link?A('nav','data-r="'+o.link+'"'):'')+'><div class="kpi-top"><span class="kpi-ic">'+ico(o.ic,17)+'</span><span class="kpi-label">'+o.label+'</span></div>'+val+'<div class="kpi-sub">'+o.sub+'</div>'+(o.spark||'')+'</div>';
}
function hero(title,sub,chips){
return '<div class="hero rv"><div class="hero-t"><h2>'+title+'</h2><p>'+sub+'</p></div><div class="hero-chips">'+(chips||'')+'</div></div>';
}
const chip=(txt,c)=>'<span class="h-chip" style="--hc:'+(c||'var(--cyan)')+'">'+txt+'</span>';
function reportsInRange(){return S.reports.filter(r=>r.from<=S.ui.to&&r.to>=S.ui.from);}
function epById(id){const t=String(id);return D.episodes.find(e=>String(e.id)===t)||ME_EPS.find(e=>String(e.id)===t);}
function epDesc(e){
if(e.rule==='burst')return e.count+' сбросов за '+Math.max(1,Math.round((e.end-e.start)/60000))+' мин (окно '+(e.extra.win||'?')+' мин)';
if(e.rule==='rapid')return 'средняя реакция '+e.avg.toFixed(1).replace('.',',')+' с на '+e.count+' сбросах за день';
if(e.rule==='chain')return e.count+' удалений подряд за '+Math.max(1,Math.round((e.end-e.start)/60000))+' мин';
if(e.rule==='purge')return (e.extra.share==null?'—':fmtPct(e.extra.share))+' действий за день — удаления ('+e.count+' из '+(e.extra.total||'?')+')';
return '';
}
function epRow(e){
const sv=SEV[e.sev];
return '<article class="ep rv" style="--sc:'+sv.c+'"'+A('ep-open','data-id="'+ea(e.id)+'"')+' tabindex="0" role="button">'+
'<span class="ep-dot'+(e.sev==='critical'?' pulse':'')+'"></span>'+
'<div class="ep-main"><div class="ep-l1"><b>'+esc(e.emp)+'</b><span class="sev-chip" style="--sc:'+sv.c+'">'+sv.n+'</span><span class="ep-rule">'+ico(RULES[e.rule].ic,13)+RULES[e.rule].n+'</span></div>'+
'<div class="ep-l2">'+dFull(e.start)+' · <b class="mono">'+tHM(e.start)+'–'+tHM(e.end)+'</b> · '+esc(epDesc(e))+'</div>'+
'<div class="ep-l3">'+e.projs.slice(0,3).map(p=>'<span class="mini-chip">'+esc(p)+'</span>').join('')+(e.projs.length>3?'<span class="mini-chip dim">+'+(e.projs.length-3)+'</span>':'')+'</div></div>'+
'<div class="ep-num"><b>'+e.count+'</b><span>событий</span></div>'+ico('chevR',18)+'</article>';
}
function feedEps(){
if(!D.episodes.length)return '<div class="empty-mini ok">'+ico('check',20)+'<span>Аномалий не обнаружено — смена выглядит спокойной.</span></div>';
return '<div class="ep-list">'+D.episodes.slice(0,3).map(epRow).join('')+'</div><div class="feed-more"><button class="btn"'+A('nav','data-r="detector"')+'>Все эпизоды ('+D.episodes.length+')'+ico('chevR',15)+'</button></div>';
}
/* ---------- page: overview ---------- */
function pageOverview(){
const rr=reportsInRange();
const chips=chip(ico('cal',13)+' '+dShort(new Date(S.ui.from+'T12:00:00').getTime())+' — '+dShort(new Date(S.ui.to+'T12:00:00').getTime()),'var(--cyan)')+
chip(ico('file',13)+' отчётов в периоде: '+rr.length,'var(--violet)')+
(D.crit>0?chip(ico('alert',13)+' критических эпизодов: '+D.crit,'var(--red)'):chip(ico('check',13)+' критических нет','var(--green)'));
let h=hero('Пульс смены','Сводка по всем загруженным отчётам Oktell за выбранный период. Данные объединяются автоматически.',chips);
if(D.total===0&&!D.hourly.length&&!D.ops.length&&!D.status.length){
return h+'<div class="card rv big-empty">'+ico('radar',40)+'<h3>В этом периоде пусто</h3><p>Расширьте диапазон дат или загрузите новые CSV-отчёты — дашборд оживёт сразу.</p><div class="be-btns"><button class="btn"'+A('range-full')+'>'+ico('cal',15)+'Весь период</button><button class="btn btn-prime"'+A('import-open')+'>'+ico('upload',15)+'Импорт CSV</button></div></div>';
}
const dayVals=D.days.map(k=>D.byDay[k].total),badVals=D.days.map(k=>D.byDay[k].bad);
h+='<div class="kpi-grid">'+
kpi({label:'События',val:D.total,sub:'за '+D.days.length+' дн. · '+rr.length+' отч.',ic:'phone',c:'var(--cyan)',spark:spark(dayVals,'var(--cyan)')})+
kpi({label:'Успех',val:D.succ,sub:fmtPct(pct(D.succ,D.total))+' от всех событий',ic:'check',c:'var(--green)'})+
kpi({label:'Пропуски',val:D.skip,sub:fmtPct(pct(D.skip,D.total))+' · задача уходит другому',ic:'alert',c:'var(--red)',spark:spark(badVals,'var(--red)')})+
kpi({label:'Удаления',val:D.del,sub:fmtPct(pct(D.del,D.total))+' · задача исчезает',ic:'trash',c:'var(--orange)'})+
kpi({label:'Ср. реакция',text:D.avgRea.toFixed(1).replace('.',',')+' с',sub:'реакция / ожидание в очереди',ic:'timer',c:'var(--violet)'})+
kpi({label:'Эпизоды детектора',val:D.episodes.length,sub:'критических: '+D.crit+' · нажмите для разбора',ic:'radar',c:'var(--amber)',link:'detector'})+
'</div>';
h+='<div class="grid">'+
sec(8,'Результаты по сотрудникам','users',legendHtml()+chartStacked(),'клик по легенде скрывает категорию')+
sec(4,'Структура результатов','grid',chartDonut())+
sec(7,'Хроника по дням','clock',chartDays())+
sec(5,'Проекты · нагрузка и сбросы','file',projBars(),'доля сбросов внутри полосы')+
sec(12,'Тепловая карта сбросов','radar',chartHeat(),'сотрудник × час дня · клик по ячейке — разбор')+
sec(5,'Время реакции по сотрудникам','timer',reaBars())+
sec(7,'Почасовая картина проекта','clock',chartHourly(),'обслужено / потеряно')+
sec(6,'Загруженность операторов','users',opsCards())+
sec(6,'Присутствие в КЦ','wave',statusCards(),'журнал «в КЦ / вне КЦ»')+
sec(12,'Свежие аномалии','alert',feedEps())+
'</div>';
return h;
}
/* ---------- page: detector (SERVER-SIDE) ---------- */
function thrSlider(k,label,min,max,step,val,unit){
    return '<div class="thr"><div class="thr-l"><span>'+label+'</span><output class="mono" id="thr-'+k+'">'+val+' '+unit+'</output></div><input type="range" min="'+min+'" max="'+max+'" step="'+step+'" value="'+val+'" data-inp="thr" data-k="'+k+'" data-unit="'+unit+'" aria-label="'+label+'"></div>';
}

function ruleCards(){
    return '<div class="rules">'+Object.keys(RULES).map(k=>{
        const n=D.episodes.filter(e=>e.rule===k).length;
        return '<div class="rule rv'+(S.settings.rules[k]?'':' off')+'" style="--rc:'+(n>0?'var(--red)':'var(--green)')+'"><div class="rule-top">'+ico(RULES[k].ic,17)+'<b>'+RULES[k].n+'</b><span class="rule-n">'+n+'</span></div><p>'+RULES[k].d+'</p><label class="sw sm"><input type="checkbox" data-ch="rule" data-r="'+k+'"'+(S.settings.rules[k]?' checked':'')+'><i></i></label></div>';
    }).join('')+'</div>';
}

function thresholdsPanel(){
    const st=S.settings;
    return '<div class="thr-panel">'+
    thrSlider('window','Окно плотности',15,120,5,st.window,'мин')+
    thrSlider('burst','Порог сбросов в окне',5,30,1,st.burst,'шт')+
    thrSlider('critical','Критический порог',10,60,1,st.critical,'шт')+
    thrSlider('rapid','Быстрая реакция, менее',2,15,1,st.rapid,'с')+
    thrSlider('purge','Доля удалений за день',10,60,5,st.purge,'%')+
    thrSlider('minAct','Минимум событий для анализа',3,20,1,st.minAct,'шт')+
    '<button class="btn w100"'+A('thr-reset')+'>'+ico('refresh',15)+'Сбросить пороги</button>'+
    '<p class="thr-note">Правила пересчитываются мгновенно. «Цепочка удалений»: 3+ удаления за 10 минут.</p></div>';
}

function periodSummary(){
    if(!D.episodes.length)return 'За выбранный период аномалий не обнаружено. Пороги: '+S.settings.burst+' сбросов за '+S.settings.window+' мин.';
    const top=D.episodes[0];
    const emps={};D.episodes.forEach(e=>emps[e.emp]=1);
    return 'Обнаружено '+D.episodes.length+' эпизодов у '+Object.keys(emps).length+' сотрудников (критических: '+D.crit+'). Самый плотный: '+top.emp+' — '+epDesc(top)+' ('+dFull(top.start)+', '+tHM(top.start)+'–'+tHM(top.end)+').';
}

function mapServerEpisode(se) {
    // Поля сервера: employee, event_count, missed_count, deleted_count, avg_reaction_sec, extra (json)
    return {
        id: se.id,
        sev: se.severity,
        rule: se.rule,
        emp: se.employee || String(se.employee_id),
        day: se.day,
        start: new Date(se.start_ts).getTime(),
        end: new Date(se.end_ts).getTime(),
        count: se.event_count || 0,
        skip: se.missed_count || 0,
        del: se.deleted_count || 0,
        avg: se.avg_reaction_sec || 0,
        srcOut: se.src_out || 0,
        srcMis: se.src_mis || 0,
        projs: se.projects || [],
        ids: se.call_ids || [],
        extra: (se.extra && typeof se.extra === 'object') ? se.extra : {}
    };
}

// Маппинг клиентских имён порогов (S.settings) в серверные (SettingsIn: window_min, rapid_sec, purge_pct, min_events)
function settingsToServer(st) {
    return {
        window_min: st.window,
        burst: st.burst,
        critical: st.critical,
        rapid_sec: st.rapid,
        purge_pct: st.purge,
        min_events: st.minAct,
        exclude_managers: st.exclude_managers === undefined ? true : !!st.exclude_managers,
        rules: st.rules || { burst: true, rapid: true, chain: true, purge: true }
    };
}

// Обратный маппинг: серверные имена порогов -> клиентские ключи S.settings
function settingsFromServer(srv, cur) {
    return Object.assign({}, cur, {
        window: srv.window_min,
        burst: srv.burst,
        critical: srv.critical,
        rapid: srv.rapid_sec,
        purge: srv.purge_pct,
        minAct: srv.min_events,
        exclude_managers: !!srv.exclude_managers,
        rules: Object.assign({ burst: true, rapid: true, chain: true, purge: true }, srv.rules || {})
    });
}

function renderDetectorUI(episodes) {
    D.episodes = episodes;
    D.crit = episodes.filter(e => e.sev === 'critical').length;
    if (typeof srvSetEpisodes === 'function') srvSetEpisodes(episodes);

    const chipEps = $('#det-chip-eps');
    if (chipEps) chipEps.innerHTML = ico('radar', 13) + ' эпизодов: ' + episodes.length;
    const chipCrit = $('#det-chip-crit');
    if (chipCrit) chipCrit.innerHTML = ico('alert', 13) + ' критических: ' + D.crit;

    const list = $('#ep-list');
    if (list) {
        list.innerHTML = episodes.length
            ? '<div class="ep-list">' + episodes.map(epRow).join('') + '</div>'
            : '<div class="empty-mini ok">' + ico('check', 20) + '<span>Ничего подозрительного при текущих порогах.</span></div>';
    }
    const rules = $('.rules');
    if (rules) rules.outerHTML = ruleCards();
    const sm = $('#det-summary');
    if (sm) sm.textContent = periodSummary();
}

async function loadDetectorData() {
    const list = $('#ep-list');
    if (list) list.innerHTML = '<div class="empty-mini"><span class="spin"></span> Загружаем эпизоды...</div>';

    try {
        // 1. Читаем актуальные пороги с сервера (серверные имена -> клиентские ключи)
        const settings = await apiFetch('/api/v1/detector/settings');
        if (settings) {
            S.settings = settingsFromServer(settings, S.settings);
            ['window', 'burst', 'critical', 'rapid', 'purge', 'minAct'].forEach(k => {
                const el = $('#thr-' + k);
                if (el) {
                    const unit = k === 'purge' ? '%' : (k === 'rapid' ? 'с' : (k === 'window' ? 'мин' : 'шт'));
                    el.textContent = S.settings[k] + ' ' + unit;
                    const slider = document.querySelector(`input[data-k="${k}"]`);
                    if (slider) slider.value = S.settings[k];
                }
            });
            Object.keys(S.settings.rules || {}).forEach(k => {
                const cb = document.querySelector(`input[data-ch="rule"][data-r="${k}"]`);
                if (cb) cb.checked = !!S.settings.rules[k];
            });
        }

        // 2. Загружаем эпизоды за текущий период
        const from = S.ui.from;
        const to = S.ui.to;
        const epsRes = await apiFetch(`/api/v1/detector/episodes?from=${from}&to=${to}`);
        const rawEps = epsRes.items || epsRes || [];
        const episodes = rawEps.map(mapServerEpisode);

        renderDetectorUI(episodes);
        save(); // Сохраняем обновлённые S.settings локально для консистентности
    } catch (err) {
        if (list) list.innerHTML = '<div class="empty-mini bad">' + ico('alert', 20) + '<span>Ошибка загрузки: ' + esc(err.message) + '</span></div>';
        console.error('Detector load error:', err);
    }
}

let detectorSaveTimeout = null;
function updateDetector() {
    save(); // Мгновенно сохраняем локально для отзывчивости UI
    if (detectorSaveTimeout) clearTimeout(detectorSaveTimeout);
    // Debounce запроса на сервер (600 мс), чтобы не спамить при перетаскивании слайдера
    detectorSaveTimeout = setTimeout(async () => {
        try {
            await apiFetch('/api/v1/detector/settings', {
                method: 'PUT',
                body: JSON.stringify(settingsToServer(S.settings))
            });
            await loadDetectorData(); // Сервер уже пересчитал эпизоды, забираем свежие
            toast('Пороги сохранены и эпизоды пересчитаны', 'ok');
        } catch (err) {
            toast('Ошибка сохранения порогов: ' + err.message, 'bad');
        }
    }, 600);
}

function pageDetector() {
    const chips = '<span id="det-chip-eps" class="h-chip" style="--hc:var(--amber)">' + ico('radar', 13) + ' эпизодов: ' + (D.episodes ? D.episodes.length : 0) + '</span>' +
                  '<span id="det-chip-crit" class="h-chip" style="--hc:var(--red)">' + ico('alert', 13) + ' критических: ' + (D.crit || 0) + '</span>' +
                  '<span class="h-chip" style="--hc:var(--cyan)">' + ico('cal', 13) + ' ' + dShort(new Date(S.ui.from + 'T12:00:00').getTime()) + ' — ' + dShort(new Date(S.ui.to + 'T12:00:00').getTime()) + '</span>';
    let h = hero('Детектор аномалий', 'Поиск паттернов, которые отличают случайный сбой от намеренного сброса задач. Эпизоды строятся по объединённым данным всех отчётов.', chips);
    h += '<div class="grid det-grid"><div class="span-8 det-left">' + ruleCards() +
        '<section class="card rv"><header class="card-h">' + ico('alert', 16) + '<h3>Эпизоды</h3><span class="card-hint">сортировка по серьёзности</span></header><div class="card-b" id="ep-list">' +
        (D.episodes && D.episodes.length ? '<div class="ep-list">' + D.episodes.map(epRow).join('') + '</div>' : '<div class="empty-mini ok">' + ico('check', 20) + '<span>Ничего подозрительного при текущих порогах.</span></div>') +
        '</div></section></div>' +
        '<div class="span-4 det-right">' +
        '<section class="card rv sticky"><header class="card-h">' + ico('filter', 16) + '<h3>Пороги детектора</h3></header><div class="card-b">' + thresholdsPanel() + '</div></section>' +
        '<section class="card rv"><header class="card-h">' + ico('copy', 16) + '<h3>Сводка периода</h3></header><div class="card-b"><p class="summary" id="det-summary">' + esc(periodSummary()) + '</p><div class="row-btns"><button class="btn"' + A('copy-period') + '>' + ico('copy', 15) + 'Скопировать</button><button class="btn"' + A('export-eps') + '>' + ico('dl', 15) + 'CSV</button></div></div></section>' +
        '</div></div>';

    // Триггерим загрузку серверных данных сразу после отрисовки оболочки
    setTimeout(() => loadDetectorData(), 0);
    return h;
}

/* ---------- episode drawer (SERVER-AWARE) ---------- */
function epTimeline(e) {
    // Если есть серверные события (из openEpisode), используем их, иначе фоллбэк на клиентские
    const evs = e.serverEvents || e.ids.map(id => S.calls.find(c => c.id === id)).filter(Boolean);
    if (!evs.length) return '<div class="empty-mini">События не найдены</div>';
    const a = e.start - 30000, b = e.end + 30000, W = 800, H = 96;
    const X = t => 10 + (W - 20) * (t - a) / (b - a);
    let s = '<line x1="10" y1="34" x2="' + (W - 10) + '" y2="34" class="gl"/><line x1="10" y1="66" x2="' + (W - 10) + '" y2="66" class="gl"/>';
    s += '<text x="10" y="18" class="ax">пропуски</text><text x="10" y="88" class="ax">удаления</text>';
    const span = b - a, stepMs = span > 3600000 ? 600000 : 300000;
    for (let t = Math.ceil(a / stepMs) * stepMs; t <= b; t += stepMs) s += '<text x="' + X(t).toFixed(1) + '" y="52" class="ax" text-anchor="middle">' + tHM(t) + '</text>';
    evs.forEach(c => {
        const y = c.res === RES.D ? 66 : 34;
        s += '<circle cx="' + X(c.t).toFixed(1) + '" cy="' + y + '" r="4.5" fill="' + RMETA[c.res].c + '"' + TT(tTime(c.t) + ' · ' + c.res + '|' + c.task + '|реакция: ' + c.rea + ' с · ' + phoneView(c.phone)) + '/>';
    });
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="chart ep-tl">' + s + '</svg>';
}

function epEventsTable(e) {
    const evs = (e.serverEvents || e.ids.map(id => S.calls.find(c => c.id === id)).filter(Boolean)).sort((x, y) => x.t - y.t);
    return '<div class="tbl-wrap slim"><table class="tbl"><thead><tr><th>Время</th><th>Результат</th><th>Задача</th><th>Реакция</th><th>Номер</th></tr></thead><tbody>' +
        evs.map(c => '<tr><td class="mono">' + tTime(c.t) + '</td><td><span class="res-chip" style="--rc:' + RMETA[c.res].c + '">' + esc(c.res) + '</span></td><td class="td-task">' + esc(c.task) + '</td><td class="mono">' + c.rea + ' с</td><td class="mono ph' + (showFull() ? ' ph-full' : '') + '">' + esc(phoneView(c.phone)) + '</td></tr>').join('') + '</tbody></table></div>';
}

function epSummaryText(e){
return 'СЛУЖЕБНАЯ СВОДКА · Oktell Pulse\n'+
'Сотрудник: '+e.emp+'\nПериод: '+dFull(e.start)+' '+tHM(e.start)+'–'+tHM(e.end)+'\n'+
'Паттерн: '+RULES[e.rule].n+' ('+SEV[e.sev].n.toLowerCase()+')\n'+
'Событий: '+e.count+' (пропусков: '+e.skip+', удалений: '+e.del+')\n'+
'Среднее время реакции: '+(e.avg||0).toFixed(1).replace('.',',')+' с\n'+
'Источники: исходящие — '+(e.srcOut||0)+', пропущенные — '+(e.srcMis||0)+'\n'+
'Проекты: '+(e.projs||[]).join(', ')+'\n'+
'Комментарий: '+epDesc(e)+'. Плотность превышает настроенные пороги — рекомендуется разбор с сотрудником.';
}
async function openEpisode(id) {
    const e = epById(id);
    if (!e) {
        toast('Эпизод не найден — возможно, изменились пороги или данные', 'warn');
        return;
    }
    snd('click');
    openDrawer('Загрузка эпизода...', '<div class="empty-mini"><span class="spin"></span> Загружаем детали эпизода...</div>', '<button class="btn" data-action="drawer-close">Закрыть</button>');

    try {
        const unmask = showFull() ? 1 : 0;
        const res = await apiFetch(`/api/v1/detector/episodes/${id}?unmask=${unmask}`);

        // Внедряем серверные события в объект эпизода, чтобы старые функции отрисовки работали без изменений
        if (res.events && Array.isArray(res.events)) {
            e.serverEvents = res.events.map(c => ({
                id: c.id,
                t: new Date(c.event_ts).getTime(),
                emp: c.employee_name || e.emp,
                proj: c.project || '—',
                task: c.task || '—',
                res: c.result || '—',
                rea: c.reaction_sec || 0,
                phone: c.phone || '—'
            }));
        }

        const sv = SEV[e.sev] || SEV.critical;
        const body = '<div class="ep-dr-top" style="--sc:' + sv.c + '"><span class="sev-chip big" style="--sc:' + sv.c + '">' + sv.n + '</span><span class="ep-rule">' + ico(RULES[e.rule].ic, 14) + RULES[e.rule].n + '</span></div>' +
            '<h4 class="dr-emp">' + esc(e.emp) + '</h4><div class="dr-sub">' + dFull(e.start) + ' · <b class="mono">' + tHM(e.start) + '–' + tHM(e.end) + '</b> · ' + esc(epDesc(e)) + '</div>' +
            '<div class="stat-chips"><span class="stat-chip" style="--sc:var(--red)"><b>' + e.count + '</b>событий</span><span class="stat-chip" style="--sc:var(--red)"><b>' + e.skip + '</b>пропусков</span><span class="stat-chip" style="--sc:var(--orange)"><b>' + e.del + '</b>удалений</span><span class="stat-chip" style="--sc:var(--violet)"><b>' + (e.avg || 0).toFixed(1).replace('.', ',') + ' с</b>ср. реакция</span></div>' +
            '<div class="src-chips"><span class="mini-chip">' + ico('phone', 12) + ' исходящие: ' + (e.srcOut || 0) + '</span><span class="mini-chip">' + ico('alert', 12) + ' пропущенные: ' + (e.srcMis || 0) + '</span>' + (e.projs || []).map(p => '<span class="mini-chip">' + esc(p) + '</span>').join('') + '</div>' +
            '<div class="dr-sec-t">Хронология окна</div>' + epTimeline(e) +
            '<div class="dr-sec-t">События эпизода</div>' + epEventsTable(e);

        const foot = (isStaff() ? '<button class="btn" data-action="ep-registry" data-id="' + e.id + '" data-emp="' + esc(e.emp) + '" data-day="' + e.day + '">' + ico('rows', 15) + 'В реестр</button>' : '') +
            '<button class="btn" data-action="ep-export" data-id="' + e.id + '">' + ico('dl', 15) + 'CSV</button><button class="btn btn-prime" data-action="ep-copy" data-id="' + e.id + '">' + ico('copy', 15) + 'Служебная сводка</button>';

        openDrawer('Разбор эпизода', body, foot, true);
    } catch (err) {
        closeDrawer();
        toast('Эпизод не найден или ошибка загрузки: ' + err.message, 'warn');
    }
}
/* ---------- registry ---------- */
function regBase(){
const f=S.ui.reg,q=f.q.trim().toLowerCase();
let arr=S.calls.slice();
if(f.report)arr=arr.filter(c=>c.rid===f.report);
else if(f.day)arr=arr.filter(c=>dayKey(c.t)===f.day);
else arr=arr.filter(c=>inRange(c.t,S.ui.from,S.ui.to));
if(f.emp)arr=arr.filter(c=>c.emp===f.emp);
if(f.proj)arr=arr.filter(c=>c.proj===f.proj);
if(q)arr=arr.filter(c=>(c.emp+' '+c.proj+' '+c.task+' '+c.res+' '+phoneView(c.phone)).toLowerCase().indexOf(q)>=0);
return arr;
}
function regFiltered(){
const f=S.ui.reg;let arr=regBase();
if(f.res.length)arr=arr.filter(c=>f.res.indexOf(c.res)>=0);
const k=f.sort,dir=f.dir;
arr.sort((a,b)=>{const x=a[k],y=b[k];if(typeof x==='string')return String(x).localeCompare(String(y),'ru')*dir;return (x-y)*dir;});
return arr;
}
const dtLocal=t=>{const d=new Date(t);return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes())+':'+pad(d.getSeconds());};
function regTable(){
const f=S.ui.reg,all=regFiltered();
const pages=Math.max(1,Math.ceil(all.length/f.per));
f.page=clamp(f.page,1,pages);
const rows=all.slice((f.page-1)*f.per,f.page*f.per);
const sel={};f.sel.forEach(id=>sel[id]=1);
const allSel=rows.length>0&&rows.every(c=>sel[c.id]);
const th=(k,label,cls)=>'<th class="'+(cls||'')+' sortable'+(f.sort===k?' sorted':'')+'"'+A('reg-sort','data-k="'+k+'"')+'>'+label+(f.sort===k?'<span class="s-arr">'+(f.dir>0?'↑':'↓')+'</span>':'')+'</th>';
let h='';
if(f.sel.length)h+='<div class="bulkbar"><b>'+f.sel.length+'</b><span>выбрано</span><button class="btn sm"'+A('reg-export-sel')+'>'+ico('dl',14)+'Экспорт</button><button class="btn sm danger"'+A('reg-bulk-del')+'>'+ico('trash',14)+'Удалить</button><button class="btn sm ghost"'+A('reg-sel-clear')+'>Снять</button></div>';
if(!rows.length){
h+='<div class="empty-mini">'+ico('search',20)+'<span>Ничего не найдено. Измените фильтры или период.</span></div><div class="feed-more"><button class="btn"'+A('reg-clear')+'>'+ico('refresh',15)+'Сбросить фильтры</button></div>';
}else{
h+='<div class="tbl-wrap"><table class="tbl reg"><thead><tr><th class="ck"><button class="ckbox'+(allSel?' on':'')+'"'+A('reg-sel-all')+' aria-label="Выбрать страницу">'+(allSel?ico('check',12):'')+'</button></th>'+th('t','Дата / время')+th('emp','Сотрудник')+th('proj','Проект')+th('task','Задача','hide-sm')+th('res','Результат')+th('rea','Реакция')+th('phone','Номер','hide-sm')+'</tr></thead><tbody>'+
rows.map(c=>'<tr class="'+(sel[c.id]?'sel':'')+'"'+A('rec-open','data-id="'+c.id+'"')+'>'+
'<td class="ck"><button class="ckbox'+(sel[c.id]?' on':'')+'"'+A('reg-sel','data-id="'+c.id+'"')+' aria-label="Выбрать">'+(sel[c.id]?ico('check',12):'')+'</button></td>'+
'<td class="mono nw">'+dShort(c.t)+' <b>'+tTime(c.t)+'</b></td><td class="nw">'+esc(c.emp)+(empByName(c.emp)&&empByName(c.emp).role!=='operator'?' <span class="mini-chip mgr">рук.</span>':'')+'</td><td class="nw">'+esc(c.proj)+'</td><td class="td-task hide-sm">'+esc(c.task)+'</td>'+
'<td><span class="res-chip" style="--rc:'+RMETA[c.res].c+'">'+esc(c.res)+'</span></td>'+
'<td class="mono nw">'+c.rea+' с'+(isBad(c.res)&&c.rea<=2?' <span class="fast">⚡</span>':'')+'</td>'+
'<td class="mono ph hide-sm'+(showFull()?' ph-full':'')+'">'+(showFull()?'<button class="ph-copy"'+A('reg-copy-phone','data-num="'+ea(c.phone)+'"')+TT('Клик — скопировать номер в буфер обмена')+'>'+esc(phoneView(c.phone))+' '+ico('copy',11)+'</button>':esc(phoneView(c.phone)))+'</td></tr>').join('')+'</tbody></table></div>'+
'<div class="pager"><span class="pg-info">стр. <b>'+f.page+'</b> из '+pages+' · '+fmtInt(all.length)+' записей</span><div class="pg-btns"><select class="sel sm" data-ch="per" aria-label="На странице"><option value="25"'+(f.per===25?' selected':'')+'>25</option><option value="50"'+(f.per===50?' selected':'')+'>50</option><option value="100"'+(f.per===100?' selected':'')+'>100</option></select><button class="btn-ic"'+A('reg-page','data-d="-1"')+(f.page<=1?' disabled':'')+' aria-label="Назад">'+ico('chevL',16)+'</button><button class="btn-ic"'+A('reg-page','data-d="1"')+(f.page>=pages?' disabled':'')+' aria-label="Вперёд">'+ico('chevR',16)+'</button></div></div>';
}
return h;
}
function updateReg(){save();computeDerived();const t=$('#reg-table');if(t)t.innerHTML=regTable();const c=$('#reg-count');if(c)c.textContent=fmtInt(regFiltered().length);}
function viewChips(){
return '<div class="views" id="views">'+S.views.map(v=>'<span class="view-chip" draggable="true" data-vid="'+v.id+'"'+TT('Сохранённый вид|Перетащите, чтобы изменить порядок')+'><i class="vc-grip">'+ico('grip',12)+'</i><button class="vc-name"'+A('view-apply','data-id="'+v.id+'"')+'>'+esc(v.name)+'</button><button class="vc-x"'+A('view-del','data-id="'+v.id+'"')+' aria-label="Удалить вид">'+ico('x',11)+'</button></span>').join('')+
'<button class="btn sm ghost"'+A('view-form')+'>'+ico('star',14)+'Сохранить вид</button></div>'+
(S.ui.viewForm?'<div class="view-form"><input class="inp" id="view-name" placeholder="Название вида, например «Сбросы Чурсина»" maxlength="40"><button class="btn sm btn-prime"'+A('view-save')+'>'+ico('save',14)+'Сохранить</button><button class="btn sm ghost"'+A('view-form')+'>Отмена</button></div>':'');
}
function pageRegistry(){
const f=S.ui.reg;
const emps=S.users.map(e=>e.name);
const projs={};S.calls.forEach(c=>projs[c.proj]=1);
const base=regBase();const counts={};base.forEach(c=>counts[c.res]=(counts[c.res]||0)+1);
const rep=f.report?S.reports.find(r=>r.id===f.report):null;
let chips=chip(ico('rows',13)+' записей: '+fmtInt(S.calls.length),'var(--cyan)');
if(f.day)chips+='<span class="h-chip filter-chip" style="--hc:var(--violet)">'+ico('cal',13)+' день: '+dShort(new Date(f.day+'T12:00:00').getTime())+'<button'+A('reg-clear-day')+' aria-label="Снять">'+ico('x',11)+'</button></span>';
if(rep)chips+='<span class="h-chip filter-chip" style="--hc:var(--amber)">'+ico('file',13)+' '+esc(rep.name.length>26?rep.name.slice(0,26)+'…':rep.name)+'<button'+A('reg-clear-report')+' aria-label="Снять">'+ico('x',11)+'</button></span>';
let h=hero('Реестр событий','Каждая строка — звонок или задача из отчётов. Номера замаскированы по умолчанию; руководитель может снять маску переключателем сверху.',chips);
h+='<section class="card rv"><div class="card-b reg-tools">'+
'<div class="reg-row1"><div class="search">'+ico('search',16)+'<input class="inp" id="reg-q" data-inp="reg-q" placeholder="Поиск: сотрудник, проект, задача… · номер (6+ цифр) + Enter — вся база · ( / )" value="'+ea(f.q)+'"></div>'+
'<select class="sel" data-ch="reg-emp" aria-label="Сотрудник"><option value="">Все сотрудники</option>'+emps.map(n=>'<option value="'+ea(n)+'"'+(f.emp===n?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select>'+
'<select class="sel" data-ch="reg-proj" aria-label="Проект"><option value="">Все проекты</option>'+Object.keys(projs).sort((a,b)=>a.localeCompare(b,'ru')).map(p=>'<option value="'+ea(p)+'"'+(f.proj===p?' selected':'')+'>'+esc(p)+'</option>').join('')+'</select>'+
'<button class="btn"'+A('rec-new')+'>'+ico('plus',15)+'Запись</button>'+
'<button class="btn"'+A('reg-export')+'>'+ico('dl',15)+'CSV</button></div>'+
'<div class="reg-row2">'+RORDER.map(r=>'<button class="f-chip'+(f.res.indexOf(r)>=0?' on':'')+'" style="--rc:'+RMETA[r].c+'"'+A('reg-res','data-r="'+ea(r)+'"')+'><i></i>'+esc(r)+'<b>'+(counts[r]||0)+'</b></button>').join('')+
'<button class="btn sm ghost"'+A('reg-clear')+'>'+ico('refresh',13)+'Сброс</button></div>'+
viewChips()+
'</div></section>';
h+='<section class="card rv"><header class="card-h">'+ico('rows',16)+'<h3>События</h3><span class="card-hint">найдено: <b id="reg-count">'+fmtInt(regFiltered().length)+'</b> · клик по строке — карточка</span></header><div class="card-b" id="reg-table">'+regTable()+'</div></section>';
return h;
}
/* ---------- record drawer ---------- */
function recForm(c){
const isNew=!c;
const v=c||{t:Date.now(),emp:S.users.length?S.users[0].name:'',proj:'',task:'',res:RES.U,rea:5,phone:''};
return '<div class="form">'+
'<label class="fld"><span>Дата и время</span><input class="inp" type="datetime-local" id="rf-t" step="1" value="'+dtLocal(v.t)+'"></label>'+
'<label class="fld"><span>Сотрудник</span><select class="sel" id="rf-emp">'+S.users.map(e=>'<option value="'+ea(e.name)+'"'+(v.emp===e.name?' selected':'')+'>'+esc(e.name)+'</option>').join('')+'</select></label>'+
'<div class="fld-2"><label class="fld"><span>Проект</span><input class="inp" id="rf-proj" value="'+ea(v.proj)+'" placeholder="Telincom"></label>'+
'<label class="fld"><span>Реакция, сек</span><input class="inp" type="number" id="rf-rea" min="0" max="9999" value="'+v.rea+'"></label></div>'+
'<label class="fld"><span>Задача</span><input class="inp" id="rf-task" value="'+ea(v.task)+'" placeholder="Telincom: Перезвон абонентам"></label>'+
'<label class="fld"><span>Результат</span><select class="sel" id="rf-res">'+RORDER.map(r=>'<option value="'+ea(r)+'"'+(v.res===r?' selected':'')+'>'+esc(r)+'</option>').join('')+'</select></label>'+
(isNew?'<label class="fld"><span>Номер клиента (хранится полностью, показ — по маске)</span><input class="inp" id="rf-phone" placeholder="89001234567 → *******4567"></label>'
:'<div class="fld"><span>Номер</span><div class="ro mono'+(showFull()?' ph-full':'')+'">'+esc(phoneView(v.phone))+'</div></div>')+
(c?'<div class="dr-meta">Источник: '+esc((S.reports.find(r=>r.id===c.rid)||{name:'—'}).name)+' · тип: '+esc((RTYPES[(S.reports.find(r=>r.id===c.rid)||{type:'manual'}).type]||{n:'—'}).n)+'</div>':'')+
'</div>';
}
function openRecord(id){
const c=S.calls.find(x=>x.id===id);if(!c)return;
snd('click');
openDrawer('Карточка события',recForm(c),'<button class="btn danger"'+A('rec-del','data-id="'+id+'"')+'>'+ico('trash',15)+'Удалить</button><span class="flex1"></span><button class="btn"'+A('drawer-close')+'>Отмена</button><button class="btn btn-prime"'+A('rec-save','data-id="'+id+'"')+'>'+ico('save',15)+'Сохранить</button>');
}
function openNewRecord(){
snd('click');
openDrawer('Новая запись',recForm(null),'<button class="btn"'+A('drawer-close')+'>Отмена</button><button class="btn btn-prime"'+A('rec-create')+'>'+ico('plus',15)+'Создать</button>');
}
function readRecForm(){
const t=new Date($('#rf-t').value).getTime();
const o={t:isNaN(t)?Date.now():t,emp:$('#rf-emp').value,proj:$('#rf-proj').value.trim()||'—',task:$('#rf-task').value.trim()||'—',res:$('#rf-res').value,rea:clamp(parseInt($('#rf-rea').value,10)||0,0,9999)};
return o;
}
/* ---------- page: import ---------- */
const FORMATS=[
{t:'out',sig:'Дата;Номер;Пользователь;Задача;Результат обработки;Время реакции (сек)',sample:'23.11.2026 22:50:42;88002000600;Репрынцев Евгений;МарьиноНет : Перезвон абонентам;Успех;5'},
{t:'missed',sig:'Дата;Время;Проект;Задача;Оператор;Результат звонка;Номер абонента;Время ожидания в очереди',sample:'02.11.2026;10:38:22;Telincom;Telincom: Перезвон абонентам;Чурсин Артём;Пропуск оператором;88002000600;00:00:15'},
{t:'hourly',sig:'int;total;served;lost',sample:'09:00—10:00;5;2;3'},
{t:'ops',sig:'Оператор;Всистеме;перерыв;вход;исход;разговоре;загруженность;внеКЦ',sample:'Ластин Кирилл;05:04:53;00:31:32;02:34:29;00:17:30;02:51:59;62%;00:00:06'},
{t:'status',sig:'Дата;Время;Оператор;Статус;Время в прошлом статусе',sample:'24.11.2026;09:59:47;Семёнов Виктор;Вошел в КЦ;Меньше минуты'}
];
function pageImport(){
let h=hero('Импорт и отчёты','Перетащите CSV из Oktell — тип определится по заголовкам, детектор пересчитается на сервере. Новые сотрудники из файлов появятся в справочнике «Сотрудники»; учётные записи и пароли создаются в админ-панели.',chip(ico('file',13)+' отчётов: '+S.reports.length,'var(--violet)')+chip(ico('db',13)+' событий: '+fmtInt(S.calls.length),'var(--cyan)'));
h+='<div class="grid">'+
'<section class="card span-7 rv"><div class="card-b"><div class="dropzone" id="dropzone">'+ico('upload',34)+'<b>Перетащите CSV сюда</b><span>или нажмите — можно выбрать сразу несколько файлов</span><button class="btn btn-prime"'+A('import-open')+'>'+ico('file',15)+'Выбрать файлы</button><em>Кодировка UTF-8 / Windows-1251 · разделитель «;» или «,»</em></div></div></section>'+
'<section class="card span-5 rv"><header class="card-h">'+ico('db',16)+'<h3>Хранилище</h3></header><div class="card-b"><div class="store-row"><span>База данных</span><b class="mono">PostgreSQL на сервере</b></div><div class="store-grid"><span>Отчёты<b>'+S.reports.length+'</b></span><span>События<b>'+fmtInt(S.calls.length)+'</b></span><span>Сотрудники<b>'+S.users.length+'</b></span><span>Виды<b>'+S.views.length+'</b></span></div><p class="thr-note">Данные общие для всех пользователей и хранятся на сервере. Отчёты удаляются по одному в истории загрузок — записи и эпизоды детектора пересчитываются автоматически.</p></div></section>'+
'<section class="card span-12 rv"><header class="card-h">'+ico('file',16)+'<h3>Поддерживаемые форматы</h3><span class="card-hint">скачайте шаблон и сравните заголовки</span></header><div class="card-b"><div class="fmt-grid">'+
FORMATS.map(f=>'<div class="fmt" style="--fc:'+RTYPES[f.t].c+'"><div class="fmt-top">'+ico(RTYPES[f.t].ic,16)+'<b>'+RTYPES[f.t].n+'</b></div><code>'+esc(f.sig)+'</code><button class="btn sm ghost"'+A('tpl','data-t="'+f.t+'"')+'>'+ico('dl',13)+'Шаблон CSV</button></div>').join('')+
'</div></div></section>'+
'<section class="card span-12 rv"><header class="card-h">'+ico('clock',16)+'<h3>История загрузок</h3></header><div class="card-b" id="rep-list">'+repList()+'</div></section>'+
'</div>';
return h;
}
function repList(){
if(!S.reports.length)return emptyMini('Отчётов пока нет — загрузите первый CSV');
return '<div class="rep-rows">'+S.reports.slice().sort((a,b)=>b.up-a.up).map(r=>{
const rt=RTYPES[r.type]||RTYPES.manual;
return '<div class="rep-row rv"><span class="rep-ic" style="--fc:'+rt.c+'">'+ico(rt.ic,17)+'</span><div class="rep-main"><b>'+esc(r.name)+'</b><span class="rep-meta">'+rt.n+' · '+fmtInt(r.rows)+' строк · период '+dShort(new Date(r.from+'T12:00:00').getTime())+'–'+dShort(new Date(r.to+'T12:00:00').getTime())+' · загружен '+dFull(r.up)+' '+tHM(r.up)+'</span></div><button class="btn sm"'+A('rep-view','data-id="'+r.id+'"')+'>'+ico('eye',14)+'Записи</button><button class="btn-ic danger"'+A('rep-del','data-id="'+r.id+'"')+TT('Удалить отчёт|Вместе со всеми его записями; эпизоды детектора пересчитаются. Отменить нельзя.')+' aria-label="Удалить">'+ico('trash',16)+'</button></div>';
}).join('')+'</div>';
}
function empStats(name){
const arr=S.calls.filter(c=>c.emp===name&&inRange(c.t,S.ui.from,S.ui.to));
const bad=arr.filter(c=>isBad(c.res)).length;
return {total:arr.length,bad:bad,avg:arr.length?arr.reduce((s,c)=>s+c.rea,0)/arr.length:0};
}
/* ---------- page: me ---------- */
let ME_EPS=[];
function myDaysChart(arr){
const byDay={};arr.forEach(c=>{const k=dayKey(c.t);const d=byDay[k]=byDay[k]||{t:0,b:0};d.t++;if(isBad(c.res))d.b++;});
const days=Object.keys(byDay).sort();
if(!days.length)return emptyMini('Нет событий в периоде');
const W=860,H=220,L=40,Rm=10,T=18,B=36,pw=W-L-Rm,ph=H-T-B;
const max=niceMax(Math.max.apply(null,days.map(k=>byDay[k].t)));
const band=pw/days.length,bw=Math.min(34,band*0.6);
let s='';
for(let i=0;i<=4;i++){const y=T+ph-ph*i/4;s+='<line x1="'+L+'" y1="'+y+'" x2="'+(W-Rm)+'" y2="'+y+'" class="gl"/><text x="'+(L-7)+'" y="'+(y+4)+'" class="ax" text-anchor="end">'+fmtInt(max*i/4)+'</text>';}
days.forEach((k,i)=>{
const d=byDay[k],x=L+band*i+(band-bw)/2;
const ht=ph*d.t/max,hb=ph*d.b/max;
s+='<rect class="seg" x="'+x.toFixed(1)+'" y="'+(T+ph-ht).toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(1,ht).toFixed(1)+'" rx="3" fill="rgba(25,200,255,0.35)"'+TT(dFull(new Date(k+'T12:00:00').getTime())+'|Всего: '+d.t+' · сбросы: '+d.b)+'/>';
if(d.b>0)s+='<rect class="seg" x="'+x.toFixed(1)+'" y="'+(T+ph-hb).toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(1,hb).toFixed(1)+'" rx="3" style="fill:var(--red)"'+TT(dFull(new Date(k+'T12:00:00').getTime())+'|Сбросы: '+d.b+' из '+d.t)+'/>';
s+='<text x="'+(x+bw/2)+'" y="'+(H-12)+'" class="ax" text-anchor="middle">'+dShort(new Date(k+'T12:00:00').getTime())+'</text>';
});
return '<svg viewBox="0 0 '+W+' '+H+'" class="chart">'+s+'</svg><div class="ch-note"><i class="dot" style="background:rgba(25,200,255,0.6)"></i>все события <i class="dot" style="background:var(--red)"></i>сбросы</div>';
}
function pageMe(){
const name=meName();
const arr=S.calls.filter(c=>c.emp===name&&inRange(c.t,S.ui.from,S.ui.to)).sort((a,b)=>a.t-b.t);
ME_EPS=(D.episodes||[]).filter(e=>e.emp===name);
const bad=arr.filter(c=>isBad(c.res)).length,succ=arr.filter(c=>c.res===RES.U).length,del=arr.filter(c=>c.res===RES.D).length;
const avg=arr.length?arr.reduce((s,c)=>s+c.rea,0)/arr.length:0;
const teamBad=pct(D.bad,D.total),myBad=pct(bad,arr.length);
let h=hero('Здравствуйте, '+esc(name.split(' ')[1]||name),'Личный кабинет: показатели за период. Номера клиентов защищены маской — полные номера доступны только руководству.',chip(ico('cal',13)+' '+dShort(new Date(S.ui.from+'T12:00:00').getTime())+' — '+dShort(new Date(S.ui.to+'T12:00:00').getTime()),'var(--cyan)')+chip(ico('shield',13)+' доступ: '+esc(ROLE[(me()||{role:'operator'}).role].n.toLowerCase()),'var(--green)'));
if(!arr.length)return h+'<div class="card rv big-empty">'+ico('user',40)+'<h3>Событий за период нет</h3><p>Попробуйте расширить период сверху — возможно, в эти дни событий не было.</p><div class="be-btns"><button class="btn"'+A('range-full')+'>'+ico('cal',15)+'Весь период</button></div></div>';
h+='<div class="kpi-grid">'+
kpi({label:'Мои события',val:arr.length,sub:'звонки и задачи',ic:'phone',c:'var(--cyan)'})+
kpi({label:'Успех',val:succ,sub:fmtPct(pct(succ,arr.length))+' моих событий',ic:'check',c:'var(--green)'})+
kpi({label:'Сбросы',val:bad,sub:'пропуски: '+(bad-del)+' · удаления: '+del,ic:'alert',c:'var(--red)'})+
kpi({label:'Ср. реакция',text:avg.toFixed(1).replace('.',',')+' с',sub:'реакция / ожидание',ic:'timer',c:'var(--violet)'})+
'</div>';
const cmp='<div class="cmp"><div class="cmp-row"><span>Вы</span><div class="cmp-track"><i style="width:'+clamp(myBad,1,100).toFixed(1)+'%;background:'+(myBad>teamBad?'var(--red)':'var(--green)')+'"></i></div><b class="mono">'+fmtPct(myBad)+'</b></div><div class="cmp-row"><span>Команда</span><div class="cmp-track"><i style="width:'+clamp(teamBad,1,100).toFixed(1)+'%;background:var(--blue)"></i></div><b class="mono">'+fmtPct(teamBad)+'</b></div><p class="thr-note">Доля сброшенных задач. '+(myBad>teamBad?'Выше среднего по команде — есть о чём поговорить с руководителем.':'Не выше среднего по команде — так держать.')+'</p></div>';
const resCounts={};arr.forEach(c=>resCounts[c.res]=(resCounts[c.res]||0)+1);
const resBars='<div class="pbars">'+RORDER.filter(r=>resCounts[r]).map(r=>'<div class="pbar-row"><span class="pb-name">'+esc(r)+'</span><span class="pb-track"><i class="pb-fill" style="width:'+pct(resCounts[r],arr.length).toFixed(1)+'%;background:'+RMETA[r].c+'"></i></span><span class="pb-val mono">'+resCounts[r]+'</span></div>').join('')+'</div>';
h+='<div class="grid">'+
sec(8,'Мои дни','clock',myDaysChart(arr))+
sec(4,'Сравнение с командой','users',cmp)+
sec(5,'Мои результаты','grid',resBars)+
sec(7,'Мои эпизоды детектора','radar',ME_EPS.length?'<div class="ep-list">'+ME_EPS.map(epRow).join('')+'</div>':'<div class="empty-mini ok">'+ico('check',20)+'<span>Аномалий в вашей работе не найдено.</span></div>')+
sec(12,'Последние события','rows','<div class="tbl-wrap slim"><table class="tbl"><thead><tr><th>Дата / время</th><th>Проект</th><th>Задача</th><th>Результат</th><th>Реакция</th><th>Номер</th></tr></thead><tbody>'+ 
arr.slice(-30).reverse().map(c=>'<tr><td class="mono nw">'+dShort(c.t)+' <b>'+tTime(c.t)+'</b></td><td>'+esc(c.proj)+'</td><td class="td-task">'+esc(c.task)+'</td><td><span class="res-chip" style="--rc:'+RMETA[c.res].c+'">'+esc(c.res)+'</span></td><td class="mono">'+c.rea+' с</td><td class="mono ph'+(showFull()?' ph-full':'')+'">'+esc(phoneView(c.phone))+'</td></tr>').join('')+'</tbody></table></div><p class="thr-note">Показаны последние 30 событий. Полная история — у руководителя.</p>')+
'</div>';
return h;
}
