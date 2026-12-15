/* Oktell Pulse · auth: API-клиент, cookie-сессии, вход/выход, профиль, роли */
"use strict";
/* ---------- API helper ---------- */
async function apiFetch(url,options){
options=options||{};
const headers={'x-requested-with':'XMLHttpRequest'};
if(options.body!=null)headers['Content-Type']='application/json';
if(options.headers)Object.keys(options.headers).forEach(k=>{headers[k]=options.headers[k];});
let res;
try{
res=await fetch(url,{method:options.method||'GET',headers:headers,body:options.body!=null?options.body:undefined,credentials:'include',cache:'no-store'});
}catch(e){const err=new Error('Сервер недоступен. Проверьте подключение.');err.status=0;throw err;}
if(res.status===204)return null;
const ct=res.headers.get('content-type')||'';
let data=null;
if(ct.indexOf('application/json')>=0){try{data=await res.json();}catch(e){data=null;}}
if(!res.ok){
let msg='Ошибка сервера ('+res.status+')';
if(data&&typeof data.detail==='string')msg=data.detail;
else if(data&&Array.isArray(data.detail))msg=data.detail.map(d=>d&&d.msg?d.msg:'Ошибка валидации').join('; ');
const err=new Error(msg);err.status=res.status;throw err;
}
return data;
}
/* ---------- crypto-safe password generator (без Math.random) ---------- */
const genPass=()=>{
if(!window.crypto||!crypto.getRandomValues){toast('Браузер не поддерживает криптостойкую генерацию','warn');return '';}
const cs='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const a=new Uint32Array(12);crypto.getRandomValues(a);
let s='';for(let i=0;i<12;i++)s+=cs[a[i]%cs.length];
return s.slice(0,4)+'-'+s.slice(4,8)+'-'+s.slice(8);
};
/* ---------- session state (источник истины — серверная httpOnly-cookie) ---------- */
let SESS=null,loginTimer=null,loggingIn=false,pfSaving=false;
let LOCK={n:0,until:0};
const SRV={users:null,audit:null,usersLoading:false,auditLoading:false,usersErr:null,auditErr:null};
const sessFromServer=d=>({id:d.id,login:d.login,name:d.full_name,role:d.role});
function loadLock(){try{const l=JSON.parse(localStorage.getItem('oktell-lock')||'null');if(l&&typeof l.until==='number')LOCK=l;}catch(e){}}
function saveLock(){try{localStorage.setItem('oktell-lock',JSON.stringify(LOCK));}catch(e){}}
function clearLegacySession(){try{sessionStorage.removeItem('oktell-pulse-session-v3');localStorage.removeItem('oktell-pulse-session-v3');}catch(e){}}
clearLegacySession();
const me=()=>SESS;
const meName=()=>S.ui.preview||(me()?me().name:'');
const isStaff=()=>{const u=me();return !!u&&(u.role==='admin'||u.role==='manager');};
const isAdmin=()=>{const u=me();return !!u&&u.role==='admin';};
const showFull=()=>typeof UNMASK_LEFT!=='undefined'&&UNMASK_LEFT>0&&isStaff()&&!S.ui.preview;
const phoneView=p=>{const s=String(p==null||p===''?'—':p);return (window.SRV_MASKED||showFull())?s:maskPhone(s);};
const ROLE={admin:{n:'Администратор',c:'var(--amber)',ic:'shield'},manager:{n:'Руководитель',c:'var(--blue)',ic:'users'},operator:{n:'Оператор',c:'var(--cyan)',ic:'user'}};
const roleBadge=r=>{const m=ROLE[r]||ROLE.operator;return '<span class="role-badge" style="--rb:'+m.c+'">'+ico(m.ic,12)+m.n+'</span>';};
const accessChip=u=>u.active?'<span class="acc-chip ok">'+ico('check',12)+'Активен</span>':'<span class="acc-chip off">'+ico('lock',12)+'Отключён</span>';
const AUD={login_ok:{n:'Успешный вход',c:'var(--green)'},login_fail:{n:'Ошибка входа',c:'var(--red)'},login_denied:{n:'Вход запрещён',c:'var(--orange)'},logout:{n:'Выход',c:'var(--slate)'},session_expired:{n:'Сессия истекла',c:'var(--amber)'},user_create:{n:'Сотрудник создан',c:'var(--cyan)'},user_update:{n:'Профиль изменён',c:'var(--blue)'},user_delete:{n:'Сотрудник удалён',c:'var(--red)'},access_grant:{n:'Доступ выдан',c:'var(--green)'},access_revoke:{n:'Доступ отозван',c:'var(--orange)'},pass_reset:{n:'Пароль сброшен',c:'var(--violet)'},pass_change:{n:'Пароль изменён',c:'var(--violet)'},mask_on:{n:'Маска включена',c:'var(--green)'},mask_off:{n:'Маска снята',c:'var(--orange)'}};
function allowedRoutes(){const u=me();if(!u)return[];if(u.role==='operator')return['me'];const r=['overview','detector','registry','import','team','me'];if(u.role==='admin')r.push('admin');return r;}
/* ---------- boot splash ---------- */
function renderBoot(){
document.body.classList.add('auth');
$('#login').innerHTML='<div class="boot"><div class="boot-in"><span class="b-mark"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+I.wave+'</svg><i class="b-sweep"></i></span><span class="spin light"></span><span>Проверяем сессию…</span></div></div>';
$('#login').classList.add('show');
}
/* ---------- login screen ---------- */
function renderLogin(){
document.body.classList.add('auth');
$('#login').innerHTML=
'<div class="lg-side">'+
'<div class="lg-brand"><span class="b-mark big"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+I.wave+'</svg><i class="b-sweep"></i></span><div class="b-txt"><b>OKTELL&nbsp;PULSE</b><small>novacontact · аналитика смен</small></div></div>'+
'<h2 class="lg-title">Контроль смены.<br>Без ручной рутины.</h2>'+
'<p class="lg-sub">Отчёты Oktell превращаются в дашборды, а детектор сам находит массовые сбросы задач. Администратор управляет персоналом, руководитель видит всех и может снимать маску номеров, оператор — только свои показатели.</p>'+
'<svg class="ecg" viewBox="0 0 520 90" preserveAspectRatio="none" aria-hidden="true"><path class="ecg-base" d="M0 55 H120 L138 55 150 20 164 78 178 40 190 55 H260 L276 55 288 30 300 70 312 55 H520"/><path class="ecg-run" d="M0 55 H120 L138 55 150 20 164 78 178 40 190 55 H260 L276 55 288 30 300 70 312 55 H520"/></svg>'+
'<div class="lg-stats"><span><b class="mono">FastAPI</b>сервер приложений</span><span><b class="mono">PostgreSQL</b>единая база данных</span><span><b class="mono">Argon2id</b>хеши паролей</span></div>'+
'<div class="lg-foot">'+ico('shield',14)+' Серверный контур: авторизация и данные — FastAPI + PostgreSQL, сессия — httpOnly-cookie (8 ч / 30 дней с «Запомнить»). Номера клиентов маскируются на сервере.</div>'+
'</div>'+
'<div class="lg-card-wrap"><div class="lg-card" id="lg-card">'+
'<button class="btn-ic lg-sound theme" style="top:14px;right:56px"'+A('theme')+TT(S.ui.theme==='light'?'Светлая тема|Переключить на ночную':'Ночная тема|Переключить на светлую')+' aria-label="Тема">'+ico(S.ui.theme==='light'?'moon':'sun',18)+'</button>'+
'<button class="btn-ic sound lg-sound'+(S.ui.sound?' on':'')+'"'+A('sound')+' aria-label="Звук">'+ico(S.ui.sound?'vol':'mute',18)+'</button>'+
'<h1>Вход в систему</h1><p class="lg-hint">Логин и пароль выдаёт администратор. Первый администратор создаётся при инициализации БД (FIRST_ADMIN_PASSWORD).</p>'+
'<form id="li-form" novalidate><label class="fld"><span>Логин</span><input class="inp" id="li-login" autocomplete="username" placeholder="например, admin" spellcheck="false"></label>'+
'<label class="fld"><span>Пароль</span><span class="pw-wrap"><input class="inp" id="li-pass" type="password" autocomplete="current-password" placeholder="••••••••"><button class="pw-eye" type="button"'+A('li-eye')+' aria-label="Показать пароль">'+ico('eye',16)+'</button></span></label>'+
'<div class="lg-row"><label class="ck-line"><input type="checkbox" id="li-rem" checked><i></i>Запомнить меня на 30 дней</label><button class="lg-link" type="button"'+A('auth-scheme')+'>Как это работает на сервере '+ico('chevR',12)+'</button></div>'+
'<div class="lg-err" id="li-err" hidden></div>'+
'<button class="btn btn-prime lg-go" id="li-btn" type="submit">'+ico('lock',16)+'Войти</button></form>'+
'</div></div>';
$('#login').classList.add('show');
if(loginTimer)clearInterval(loginTimer);
loginTimer=setInterval(()=>{
const btn=$('#li-btn');if(!btn||loggingIn)return;
const left=Math.ceil((LOCK.until-Date.now())/1000);
if(left>0){btn.disabled=true;btn.innerHTML=ico('lock',16)+'Повторите через '+left+' с';}
else if(btn.disabled){btn.disabled=false;btn.innerHTML=ico('lock',16)+'Войти';}
},400);
setTimeout(()=>{const i=$('#li-login');if(i)i.focus();},150);
}
function loginError(msg){
const e=$('#li-err');if(e){e.hidden=false;e.innerHTML=ico('alert',14)+'<span>'+esc(msg)+'</span>';}
const c=$('#lg-card');if(c){c.classList.remove('shake');void c.offsetWidth;c.classList.add('shake');}
snd('warn');
}
/* ---------- login / logout / session check ---------- */
async function doLogin(){
if(loggingIn)return;
if(Date.now()<LOCK.until){loginError('Вход временно заблокирован после 5 неудачных попыток.');return;}
const login=($('#li-login').value||'').trim(),pw=$('#li-pass').value||'';
if(!login||!pw){loginError('Введите логин и пароль.');return;}
const rem=$('#li-rem').checked;
const btn=$('#li-btn');btn.disabled=true;btn.innerHTML='<span class="spin"></span>Проверяем…';loggingIn=true;
try{
const data=await apiFetch('/api/v1/auth/login',{method:'POST',body:JSON.stringify({login:login,password:pw,remember:rem})});
SESS=sessFromServer(data);
LOCK={n:0,until:0};saveLock();loggingIn=false;
enterApp();snd('ok');toast('С возвращением, '+SESS.name+'!','ok');
}catch(err){
loggingIn=false;
if(btn){btn.disabled=false;btn.innerHTML=ico('lock',16)+'Войти';}
let msg=err.message||'Не удалось войти';
if(err.status===429){LOCK.until=Date.now()+30000;LOCK.n=0;msg='Слишком много попыток — вход заблокирован на 30 секунд.';}
else if(err.status===401){LOCK.n++;if(LOCK.n>=5){LOCK.until=Date.now()+30000;LOCK.n=0;msg='Слишком много попыток — вход заблокирован на 30 секунд.';}else msg=err.message+' Осталось попыток: '+(5-LOCK.n)+'.';}
saveLock();loginError(msg);
}
}
async function checkAuth(){
try{
const data=await apiFetch('/api/v1/auth/me');
SESS=sessFromServer(data);
enterApp();
}catch(err){
SESS=null;renderLogin();
}
}
function enterApp(){
document.body.classList.remove('auth');
$('#login').classList.remove('show');
$('#login').innerHTML='';
if(loginTimer){clearInterval(loginTimer);loginTimer=null;}
const u=me();S.ui.preview=null;
if(u&&u.role==='operator')S.ui.route='me';
else if(allowedRoutes().indexOf(S.ui.route)<0)S.ui.route='overview';
save();render();
}
async function doLogout(reason){
if(SESS&&reason!=='expired'){try{await apiFetch('/api/v1/auth/logout',{method:'POST'});}catch(e){}}
SESS=null;S.ui.preview=null;save();
closeDrawer();renderLogin();
toast(reason==='expired'?'Сессия истекла — войдите снова':'Вы вышли из системы','info');snd('click');
}
function startSessionPoll(){
setInterval(async()=>{
if(!SESS)return;
try{
const data=await apiFetch('/api/v1/auth/me');
if(!SESS)return;
if(data.role!==SESS.role||data.full_name!==SESS.name||data.login!==SESS.login){
SESS=sessFromServer(data);
if(allowedRoutes().indexOf(S.ui.route)<0)S.ui.route=SESS.role==='operator'?'me':'overview';
render();
}
}catch(err){
if(err.status===401)doLogout('expired');
}
},30000);
}
/* ---------- profile drawer ---------- */
function openProfile(){
const u=me();if(!u)return;
const body='<div class="pf-top"><span class="ava big" style="--ah:'+hueOf(u.name)+'">'+initials(u.name)+'</span><div><b class="pf-name">'+esc(u.name)+'</b>'+roleBadge(u.role)+'<div class="mono dim pf-login">'+esc(u.login||'—')+'</div></div></div>'+
'<div class="dr-sec-t">Текущая сессия</div>'+
'<div class="sess-card"><div class="sess-row"><span>Логин</span><b class="mono">'+esc(u.login)+'</b></div>'+
'<div class="sess-row"><span>Роль</span><b>'+ROLE[u.role].n+'</b></div>'+
'<div class="sess-row"><span>Сессия</span><b>httpOnly-cookie · токен недоступен скриптам</b></div>'+
'<div class="sess-row"><span>Срок действия</span><b>На сервере: 8 ч · 30 дней с «Запомнить»</b></div>'+
'<div class="sess-row"><span>Маска номеров</span><b>'+(isStaff()?(showFull()?'Снята — номера открыты ещё '+fmtMMSS(UNMASK_LEFT):'Включена — номера скрыты'):'Всегда включена')+'</b></div></div>'+
'<div class="dr-sec-t">Сменить пароль</div>'+
'<form class="form" id="pf-form" novalidate><label class="fld"><span>Текущий пароль</span><input class="inp" type="password" id="pf-old" autocomplete="current-password"></label>'+
'<div class="fld-2"><label class="fld"><span>Новый пароль</span><input class="inp" type="password" id="pf-new" autocomplete="new-password"></label>'+
'<label class="fld"><span>Повторите</span><input class="inp" type="password" id="pf-2" autocomplete="new-password"></label></div>'+
'<p class="thr-note">Минимум 8 символов. Пароль хешируется на сервере (Argon2id); остальные ваши сессии будут завершены.</p></form>';
openDrawer('Профиль и сессия',body,'<button class="btn danger"'+A('logout')+'>'+ico('logout',15)+'Выйти</button><span class="flex1"></span><button class="btn"'+A('drawer-close')+'>Закрыть</button><button class="btn btn-prime" id="pf-btn"'+A('pf-save')+'>'+ico('key',15)+'Сменить пароль</button>');
}
async function pfSave(){
if(pfSaving)return;
const o=$('#pf-old');if(!o)return;
const old=o.value||'',n1=$('#pf-new').value||'',n2=$('#pf-2').value||'';
if(!old){toast('Введите текущий пароль','warn');return;}
if(n1.length<8){toast('Новый пароль: минимум 8 символов','warn');return;}
if(n1!==n2){toast('Пароли не совпадают','warn');return;}
pfSaving=true;const btn=$('#pf-btn');if(btn){btn.disabled=true;btn.innerHTML='<span class="spin"></span>Сохраняем…';}
try{
await apiFetch('/api/v1/auth/password',{method:'POST',body:JSON.stringify({old_password:old,new_password:n1})});
pfSaving=false;closeDrawer();snd('ok');toast('Пароль обновлён. Другие сессии завершены.','ok');
}catch(err){
pfSaving=false;if(btn){btn.disabled=false;btn.innerHTML=ico('key',15)+'Сменить пароль';}
if(err.status===401){doLogout('expired');return;}
toast(err.message,'warn');snd('warn');
}
}
