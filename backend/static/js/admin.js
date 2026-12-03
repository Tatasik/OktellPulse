/* Oktell Pulse · admin: учётные записи и журнал с сервера, схема авторизации, справочник сотрудников */
"use strict";
/* ---------- server data cache (SRV объявлен в auth.js) ---------- */
const srvDate=s=>{if(!s)return null;const t=new Date(s).getTime();return isNaN(t)?null:t;};
function ensureAdminData(){
const tab=S.ui.adminTab||'staff';
if(tab==='staff')loadServerUsers(false);
else if(tab==='log')loadServerAudit(false);
}
function refreshAdminData(){
const tab=S.ui.adminTab||'staff';
if(tab==='staff')loadServerUsers(true);
else if(tab==='log')loadServerAudit(true);
}
async function loadServerUsers(force){
if(SRV.usersLoading)return;
if(SRV.users&&!force)return;
SRV.usersLoading=true;SRV.usersErr=null;updateStaffDOM();
try{
const data=await apiFetch('/api/v1/users');
SRV.users=Array.isArray(data)?data:[];
}catch(err){
if(err.status===401){SRV.usersLoading=false;doLogout('expired');return;}
SRV.usersErr=err.message||'Не удалось загрузить список';
}
SRV.usersLoading=false;updateStaffDOM();updateAdminCounts();
}
async function loadServerAudit(force){
if(SRV.auditLoading)return;
if(SRV.audit&&!force)return;
SRV.auditLoading=true;SRV.auditErr=null;updateAuditDOM();
try{
const data=await apiFetch('/api/v1/audit?limit=200&offset=0');
SRV.audit=Array.isArray(data)?data:[];
}catch(err){
if(err.status===401){SRV.auditLoading=false;doLogout('expired');return;}
SRV.auditErr=err.message||'Не удалось загрузить журнал';
}
SRV.auditLoading=false;updateAuditDOM();
}
function updateAdminCounts(){
if(!SRV.users)return;
const t=$('#adm-total');if(t)t.textContent=SRV.users.length;
const a=$('#adm-active');if(a)a.textContent=SRV.users.filter(u=>u.active).length;
const o=$('#adm-off');if(o)o.textContent=SRV.users.filter(u=>!u.active).length;
const c=$('#staff-count');if(c)c.textContent=staffFiltered().length;
}
function updateStaffDOM(){
if(S.ui.route!=='admin'||(S.ui.adminTab||'staff')!=='staff')return;
const t=$('#staff-table');if(t)t.innerHTML=staffBody();
const c=$('#staff-count');if(c)c.textContent=staffFiltered().length;
}
function updateAuditDOM(){
if(S.ui.route!=='admin'||S.ui.adminTab!=='log')return;
const t=$('#audit-table');if(t)t.innerHTML=auditBody();
const c=$('#audit-count');if(c)c.textContent=(SRV.audit||[]).length;
}
/* ---------- staff (server accounts) ---------- */
function staffFiltered(){
if(!SRV.users)return[];
const q=(S.ui.staffQ||'').trim().toLowerCase();
let arr=SRV.users.slice().sort((a,b)=>String(a.full_name).localeCompare(String(b.full_name),'ru'));
if(S.ui.staffRole)arr=arr.filter(u=>u.role===S.ui.staffRole);
if(S.ui.staffNoAccess)arr=arr.filter(u=>!u.active);
if(q)arr=arr.filter(u=>(u.full_name+' '+u.login).toLowerCase().indexOf(q)>=0);
return arr;
}
function staffBody(){
if(SRV.usersLoading&&!SRV.users)return '<div class="empty-mini"><span class="spin light"></span><span>Загружаем учётные записи с сервера…</span></div>';
if(SRV.usersErr)return '<div class="empty-mini bad">'+ico('alert',20)+'<span>'+esc(SRV.usersErr)+'</span></div><div class="feed-more"><button class="btn"'+A('srv-refresh')+'>'+ico('refresh',15)+'Повторить</button></div>';
if(!SRV.users)return '<div class="empty-mini">'+ico('server',20)+'<span>Данные ещё не загружены.</span></div><div class="feed-more"><button class="btn"'+A('srv-refresh')+'>'+ico('refresh',15)+'Загрузить</button></div>';
return staffTable();
}
function staffTable(){
const arr=staffFiltered();
if(!arr.length)return emptyMini('Никого не найдено — измените фильтры');
return '<div class="tbl-wrap"><table class="tbl staff"><thead><tr><th>Сотрудник</th><th>Логин</th><th>Роль</th><th>Статус</th><th class="hide-sm">Создан</th><th class="hide-sm">Последний вход</th><th></th></tr></thead><tbody>'+
arr.map(u=>{
const self=me()&&u.id===me().id;
const created=srvDate(u.created_at),last=srvDate(u.last_login_at);
return '<tr><td><div class="emp-cell"><span class="ava" style="--ah:'+hueOf(u.full_name)+'">'+initials(u.full_name)+'</span><b>'+esc(u.full_name)+'</b>'+(self?'<span class="mini-chip mgr">вы</span>':'')+'</div></td>'+
'<td class="mono nw">'+esc(u.login)+'</td><td>'+roleBadge(u.role)+'</td><td>'+accessChip(u)+'</td>'+
'<td class="mono nw hide-sm">'+(created?dShort(created)+' '+tHM(created):'—')+'</td>'+
'<td class="mono nw hide-sm">'+(last?dShort(last)+' '+tHM(last):'—')+'</td>'+
'<td class="ta-r"><div class="row-ic">'+
'<button class="btn sm"'+A('user-edit','data-id="'+u.id+'"')+'>'+ico('edit',14)+'Изменить</button>'+
'<button class="btn-ic"'+A('user-reset','data-id="'+u.id+'"')+TT('Сбросить пароль|Новый пароль для выдачи сотруднику; его сессии завершатся')+' aria-label="Сбросить пароль">'+ico('key',15)+'</button>'+
'<button class="btn-ic danger"'+A('user-del','data-id="'+u.id+'"')+(self?' disabled':'')+' aria-label="Удалить">'+ico('trash',15)+'</button>'+
'</div></td></tr>';
}).join('')+'</tbody></table></div>';
}
/* ---------- audit (server, append-only) ---------- */
const AUD_GROUPS={all:['login_ok','login_fail','login_denied','logout','session_expired','user_create','user_update','user_delete','access_grant','access_revoke','pass_reset','pass_change','mask_on','mask_off'],login:['login_ok','logout','session_expired'],fail:['login_fail','login_denied'],staff:['user_create','user_update','user_delete','access_grant','access_revoke'],pass:['pass_reset','pass_change'],phone:['mask_on','mask_off']};
function auditBody(){
if(SRV.auditLoading&&!SRV.audit)return '<div class="empty-mini"><span class="spin light"></span><span>Загружаем журнал с сервера…</span></div>';
if(SRV.auditErr)return '<div class="empty-mini bad">'+ico('alert',20)+'<span>'+esc(SRV.auditErr)+'</span></div><div class="feed-more"><button class="btn"'+A('srv-refresh')+'>'+ico('refresh',15)+'Повторить</button></div>';
if(!SRV.audit)return '<div class="empty-mini">'+ico('server',20)+'<span>Журнал ещё не загружен.</span></div><div class="feed-more"><button class="btn"'+A('srv-refresh')+'>'+ico('refresh',15)+'Загрузить</button></div>';
return auditTable();
}
function auditTable(){
const g=AUD_GROUPS[S.ui.auditFilter||'all']||AUD_GROUPS.all;
const arr=(SRV.audit||[]).filter(a=>g.indexOf(a.action)>=0);
if(!arr.length)return emptyMini('Событий этого типа пока нет');
return '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Время</th><th>Событие</th><th>Кто</th><th>Цель</th><th>Детали</th><th class="hide-sm">IP</th></tr></thead><tbody>'+
arr.slice(0,120).map(a=>{
const m=AUD[a.action]||{n:a.action,c:'#5b7a9d'};const t=srvDate(a.ts);
return '<tr><td class="mono nw">'+(t?dShort(t)+' <b>'+tTime(t)+'</b>':'—')+'</td><td><span class="res-chip" style="--rc:'+m.c+'">'+esc(m.n)+'</span></td><td class="nw">'+esc(a.actor||'—')+'</td><td class="mono nw">'+esc(a.target_id||'—')+'</td><td class="dim">'+esc(a.detail||'—')+'</td><td class="mono nw hide-sm">'+esc(a.ip||'—')+'</td></tr>';
}).join('')+'</tbody></table></div>';
}
function exportAuditCSV(){
const g=AUD_GROUPS[S.ui.auditFilter||'all']||AUD_GROUPS.all;
const arr=(SRV.audit||[]).filter(a=>g.indexOf(a.action)>=0);
if(!arr.length){toast('Журнал пуст','warn');return;}
const rows=['Время;Событие;Кто;Цель;Детали;IP'].concat(arr.map(a=>{
const t=srvDate(a.ts);
return [t?dFull(t)+' '+tTime(t):'',(AUD[a.action]||{n:a.action}).n,a.actor||'',a.target_id||'',a.detail||'',a.ip||''].map(csvSafe).join(';');
}));
download('oktell_access_log.csv',rows.join('\n'));
toast('Журнал выгружен ('+arr.length+' записей)','ok');
}
/* ---------- admin page ---------- */
function pageAdmin(){
const total=SRV.users?SRV.users.length:'…';
const active=SRV.users?SRV.users.filter(u=>u.active).length:'…';
const off=SRV.users?SRV.users.filter(u=>!u.active).length:'…';
let h=hero('Персонал и доступ','Учётные записи, роли и пароли хранятся на сервере (PostgreSQL, Argon2id). Администратор заводит пользователей и управляет доступом; журнал ведётся сервером и защищён от изменения.',
chip(ico('users',13)+' учётных записей: <span id="adm-total">'+total+'</span>','#19c8ff')+
chip(ico('check',13)+' активных: <span id="adm-active">'+active+'</span>','#2fe089')+
chip(ico('lock',13)+' отключено: <span id="adm-off">'+off+'</span>','#ffd166'));
const tab=S.ui.adminTab||'staff';
h+='<div class="tabs rv">'+
'<button class="tab'+(tab==='staff'?' act':'')+'"'+A('admin-tab','data-t="staff"')+'>'+ico('users',15)+'Персонал</button>'+
'<button class="tab'+(tab==='log'?' act':'')+'"'+A('admin-tab','data-t="log"')+'>'+ico('rows',15)+'Журнал доступа<em class="n-cnt" id="audit-count">'+(SRV.audit?SRV.audit.length:'…')+'</em></button>'+
'<button class="tab'+(tab==='scheme'?' act':'')+'"'+A('admin-tab','data-t="scheme"')+'>'+ico('server',15)+'Схема авторизации</button>'+
'</div>';
if(tab==='staff'){
h+='<section class="card rv"><div class="card-b reg-tools"><div class="reg-row1">'+
'<div class="search">'+ico('search',16)+'<input class="inp" id="staff-q" data-inp="staff-q" placeholder="Поиск: имя или логин…" value="'+ea(S.ui.staffQ||'')+'"></div>'+
'<select class="sel" data-ch="staff-role" aria-label="Роль"><option value="">Все роли</option>'+['admin','manager','operator'].map(r=>'<option value="'+r+'"'+(S.ui.staffRole===r?' selected':'')+'>'+ROLE[r].n+'</option>').join('')+'</select>'+
'<button class="f-chip'+(S.ui.staffNoAccess?' on':'')+'" style="--rc:#ffd166"'+A('staff-noaccess')+'><i></i>Отключённые</button>'+
'<button class="btn"'+A('srv-refresh')+'>'+ico('refresh',15)+'Обновить</button>'+
'<button class="btn btn-prime"'+A('user-new')+'>'+ico('userPlus',15)+'Добавить учётную запись</button></div>'+
'<p class="thr-note">Пароли хранятся только как хеш Argon2id. Отключение учётной записи завершает её сессии. Сервер не позволит понизить или удалить последнего активного администратора.</p>'+
'</div></section>';
h+='<section class="card rv"><header class="card-h">'+ico('shield',16)+'<h3>Учётные записи</h3><span class="card-hint">найдено: <b id="staff-count">'+staffFiltered().length+'</b></span></header><div class="card-b" id="staff-table">'+staffBody()+'</div></section>';
}else if(tab==='log'){
const f=S.ui.auditFilter||'all';
const names={all:'Все',login:'Входы и выходы',fail:'Ошибки входа',staff:'Персонал',pass:'Пароли',phone:'Номера'};
h+='<section class="card rv"><header class="card-h">'+ico('rows',16)+'<h3>Журнал доступа</h3><span class="card-hint">последние 200 записей с сервера · показаны первые 120 по фильтру</span></header><div class="card-b">'+
'<div class="reg-row2" style="margin-bottom:12px">'+Object.keys(names).map(k=>'<button class="f-chip'+(f===k?' on':'')+'" style="--rc:#19c8ff"'+A('log-filter','data-f="'+k+'"')+'><i></i>'+names[k]+'</button>').join('')+
'<span class="flex1"></span><button class="btn sm"'+A('srv-refresh')+'>'+ico('refresh',14)+'Обновить</button><button class="btn sm"'+A('log-export')+'>'+ico('dl',14)+'CSV</button></div>'+
'<div id="audit-table">'+auditBody()+'</div>'+
'<p class="thr-note">'+ico('shield',13)+' Журнал append-only: изменение и удаление записей запрещены триггером PostgreSQL. Очистка через интерфейс невозможна.</p>'+
'</div></section>';
}else{
h+=schemeHTML();
}
return h;
}
/* ---------- user drawers ---------- */
function openUserCreate(prefillName) {
  const body = '<div class="form">' +
    '<label class="fld"><span>ФИО сотрудника</span><input class="inp" id="uf-name" placeholder="Фамилия Имя" maxlength="60"></label>' +
    '<div class="fld-2"><label class="fld"><span>Логин</span><input class="inp mono" id="uf-login" placeholder="ivanov" spellcheck="false" maxlength="32"></label>' +
    '<label class="fld"><span>Роль</span><select class="sel" id="uf-role">' + ['operator', 'manager', 'admin'].map(r => '<option value="' + r + '">' + ROLE[r].n + '</option>').join('') + '</select></label></div>' +
    '<label class="fld"><span>Пароль для входа</span><span class="pw-wrap"><input class="inp mono" id="uf-pass" placeholder="минимум 8 символов" spellcheck="false"><button class="pw-eye" data-action="pw-gen" aria-label="Сгенерировать">' + ico('refresh', 15) + '</button></span></label>' +
    '<p class="thr-note">' + ico('shield', 13) + ' Логин: латиница, цифры, . _ - , от 3 до 32 символов. Пароль хешируется на сервере (Argon2id). Учётная запись создаётся активной.</p>' +
    '</div>';
  
  const foot = '<button class="btn" data-action="creds-copy">' + ico('copy', 15) + 'Скопировать доступ</button><span class="flex1"></span><button class="btn" data-action="drawer-close">Отмена</button><button class="btn btn-prime" id="uf-btn" data-action="user-save" data-id="">' + ico('save', 15) + 'Создать</button>';
  
  openDrawer('Новая учётная запись', body, foot);

  // Подставляем ФИО, если открыли через кнопку «Выдать доступ»
  if (prefillName) {
    setTimeout(() => { const nf = $('#uf-name'); if (nf) nf.value = prefillName; }, 50);
  }
}
function openUserEdit(id){
const u=(SRV.users||[]).find(x=>x.id===id);if(!u){toast('Пользователь не найден — обновите список','warn');return;}
const created=srvDate(u.created_at),last=srvDate(u.last_login_at);
const body='<div class="form">'+
'<label class="fld"><span>ФИО сотрудника</span><input class="inp" id="uf-name" value="'+ea(u.full_name)+'" maxlength="60"></label>'+
'<div class="fld-2"><label class="fld"><span>Логин (не изменяется)</span><div class="ro mono">'+esc(u.login)+'</div></label>'+
'<label class="fld"><span>Роль</span><select class="sel" id="uf-role">'+['operator','manager','admin'].map(r=>'<option value="'+r+'"'+(u.role===r?' selected':'')+'>'+ROLE[r].n+'</option>').join('')+'</select></label></div>'+
'<label class="ck-line big"><input type="checkbox" id="uf-active"'+(u.active?' checked':'')+'><i></i>Доступ включён</label>'+
'<p class="thr-note">'+ico('shield',13)+' Отключение завершает все сессии пользователя. Нельзя понизить или отключить последнего активного администратора — сервер проверяет это.</p>'+
'<div class="dr-meta">Создан: '+(created?dFull(created)+' '+tHM(created):'—')+' · последний вход: '+(last?dFull(last)+' '+tHM(last):'не было')+'</div>'+
'</div>';
const foot=(me()&&u.id!==me().id?'<button class="btn danger"'+A('user-del','data-id="'+u.id+'"')+'>'+ico('trash',15)+'Удалить</button>':'')+
'<span class="flex1"></span><button class="btn"'+A('drawer-close')+'>Отмена</button><button class="btn btn-prime" id="uf-btn"'+A('user-save','data-id="'+u.id+'"')+'>'+ico('save',15)+'Сохранить</button>';
openDrawer('Учётная запись · '+esc(u.full_name),body,foot);
}
function openUserReset(id){
const u=(SRV.users||[]).find(x=>x.id===id);if(!u){toast('Пользователь не найден — обновите список','warn');return;}
const body='<div class="pf-top"><span class="ava big" style="--ah:'+hueOf(u.full_name)+'">'+initials(u.full_name)+'</span><div><b class="pf-name">'+esc(u.full_name)+'</b>'+roleBadge(u.role)+'<div class="mono dim pf-login">'+esc(u.login)+'</div></div></div>'+
'<div class="dr-sec-t">Новый пароль</div>'+
'<div class="form"><label class="fld"><span>Пароль для выдачи</span><span class="pw-wrap"><input class="inp mono" id="uf-pass" value="'+ea(genPass())+'" spellcheck="false"><button class="pw-eye"'+A('pw-gen')+' aria-label="Сгенерировать другой">'+ico('refresh',15)+'</button></span></label>'+
'<input type="hidden" id="uf-login" value="'+ea(u.login)+'"><input type="hidden" id="uf-name" value="'+ea(u.full_name)+'">'+
'<p class="thr-note">'+ico('alert',13)+' После сброса все сессии пользователя завершаются. Скопируйте доступ и передайте сотруднику — пароль хранится только как хеш Argon2id.</p></div>';
const foot='<button class="btn"'+A('creds-copy')+'>'+ico('copy',15)+'Скопировать доступ</button><span class="flex1"></span><button class="btn"'+A('drawer-close')+'>Отмена</button><button class="btn btn-prime" id="uf-btn"'+A('user-reset-apply','data-id="'+u.id+'"')+'>'+ico('key',15)+'Сбросить пароль</button>';
openDrawer('Сброс пароля',body,foot);
setTimeout(()=>{const p=$('#uf-pass');if(p){p.focus();p.select();}},160);
}
let userSaving=false;
async function userSave(id){
if(userSaving)return;
const nameEl=$('#uf-name');if(!nameEl)return;
const name=(nameEl.value||'').trim().replace(/\s+/g,' ');
const role=$('#uf-role').value;
if(name.length<3){toast('Укажите ФИО сотрудника','warn');return;}
if(['admin','manager','operator'].indexOf(role)<0){toast('Выберите роль','warn');return;}
let req;
if(id){
const active=$('#uf-active').checked;
req=apiFetch('/api/v1/users/'+id,{method:'PATCH',body:JSON.stringify({full_name:name,role:role,active:active})});
}else{
const login=($('#uf-login').value||'').trim();
const pass=$('#uf-pass').value||'';
if(!/^[a-zA-Z0-9_.-]{3,32}$/.test(login)){toast('Логин: латиница, цифры, . _ - , от 3 до 32 символов','warn');return;}
if(pass.length<8){toast('Задайте пароль: минимум 8 символов (или нажмите генератор)','warn');return;}
req=apiFetch('/api/v1/users',{method:'POST',body:JSON.stringify({login:login,full_name:name,role:role,password:pass})});
}
userSaving=true;const btn=$('#uf-btn');if(btn){btn.disabled=true;btn.innerHTML='<span class="spin"></span>Сохраняем…';}
try{
await req;
userSaving=false;closeDrawer();snd('ok');
await loadServerUsers(true);
toast(id?'Изменения сохранены':'Учётная запись создана','ok');
}catch(err){
userSaving=false;if(btn){btn.disabled=false;btn.innerHTML=ico('save',15)+(id?'Сохранить':'Создать');}
if(err.status===401){doLogout('expired');return;}
toast(err.message,'warn');snd('warn');
}
}
async function userResetApply(id){
if(userSaving)return;
const pass=$('#uf-pass')?$('#uf-pass').value:'';
if(pass.length<8){toast('Пароль: минимум 8 символов','warn');return;}
userSaving=true;const btn=$('#uf-btn');if(btn){btn.disabled=true;btn.innerHTML='<span class="spin"></span>Сбрасываем…';}
try{
await apiFetch('/api/v1/users/'+id+'/password',{method:'POST',body:JSON.stringify({password:pass})});
userSaving=false;closeDrawer();snd('ok');
await loadServerUsers(true);
toast('Пароль сброшен. Сессии пользователя завершены.','ok');
}catch(err){
userSaving=false;if(btn){btn.disabled=false;btn.innerHTML=ico('key',15)+'Сбросить пароль';}
if(err.status===401){doLogout('expired');return;}
toast(err.message,'warn');snd('warn');
}
}
function confirmUserDel(id){
const u=(SRV.users||[]).find(x=>x.id===id);if(!u)return;
if(me()&&u.id===me().id){toast('Нельзя удалить собственную учётную запись','warn');return;}
openDrawer('Удалить учётную запись','<p class="confirm-txt">Учётная запись <b>'+esc(u.full_name)+'</b> ('+esc(u.login)+') будет удалена вместе со всеми сессиями. События в статистике сохранятся. Сервер не даст удалить последнего активного администратора.</p>','<button class="btn"'+A('drawer-close')+'>Отмена</button><button class="btn danger"'+A('user-del-yes','data-id="'+id+'"')+'>'+ico('trash',15)+'Удалить</button>');
}
async function userDelete(id){
if(userSaving)return;
userSaving=true;
try{
await apiFetch('/api/v1/users/'+id,{method:'DELETE'});
userSaving=false;closeDrawer();snd('del');
await loadServerUsers(true);
toast('Учётная запись удалена','ok');
}catch(err){
userSaving=false;
if(err.status===401){doLogout('expired');return;}
toast(err.message,'warn');snd('warn');
}
}
function credsCopy(){
const l=$('#uf-login'),p=$('#uf-pass'),n=$('#uf-name');
const login=l?(l.value||'').trim():'',pass=p?(p.value||''):'',name=n?(n.value||'').trim():'';
if(!login){toast('Сначала задайте логин','warn');return;}
if(!pass){toast('Задайте или сгенерируйте пароль','warn');return;}
copyText('Oktell Pulse — доступ для сотрудника '+name+'\nАдрес: '+location.origin+'\nЛогин: '+login+'\nПароль: '+pass+'\nРекомендуем сменить пароль в профиле после первого входа.');
}
/* ---------- scheme: как это реально работает на сервере ---------- */
function schemeHTML(){
const steps=[
['POST /api/v1/auth/login','Клиент отправляет логин и пароль. Сервер сверяет пароль с хешем Argon2id в таблице users (PostgreSQL). Защита от перебора: 5 неудач по паре IP+логин → блокировка на 30 секунд.'],
['Сессия и cookie','При успехе сервер генерирует криптостойкий токен (64 hex), сохраняет в sessions только его SHA-256-хеш и отдаёт токен в cookie httpOnly + SameSite=Lax. JavaScript не имеет доступа к токену; утечка дампа БД не даёт действующих сессий.'],
['Каждый запрос','Cookie отправляется автоматически (credentials: include). Мутирующие запросы несут заголовок X-Requested-With — практичная CSRF-защита. Зависимости require_user / require_roles проверяют сессию и роль на сервере.'],
['Срок и выход','Сессия живёт 8 часов или 30 дней с «Запомнить меня». POST /api/v1/auth/logout отзывает её в БД; смена пароля завершает остальные сессии пользователя.'],
['Аудит','Входы, ошибки входа, изменения персонала и паролей пишутся в append-only таблицу audit_log: UPDATE и DELETE запрещены триггером PostgreSQL. Очистка журнала через UI невозможна.']
];
const endpoints='POST   /api/v1/auth/login            {login, password, remember} → Set-Cookie\nGET    /api/v1/auth/me               профиль текущей сессии\nPOST   /api/v1/auth/logout           отзыв сессии\nPOST   /api/v1/auth/password         смена своего пароля\nGET    /api/v1/users                 список учёток         (admin)\nPOST   /api/v1/users                 создать учётку        (admin)\nPATCH  /api/v1/users/{id}            ФИО, роль, активность (admin)\nPOST   /api/v1/users/{id}/password   сброс пароля          (admin)\nDELETE /api/v1/users/{id}            удаление              (admin)\nGET    /api/v1/audit                 журнал (append-only)  (admin)\nGET    /healthz                      проверка БД';
const sql='CREATE TABLE users (\n  id bigserial PRIMARY KEY,\n  login text UNIQUE NOT NULL,\n  full_name text NOT NULL,\n  password_hash text NOT NULL,          -- Argon2id\n  role text CHECK (role IN (\'admin\',\'manager\',\'operator\')),\n  active boolean DEFAULT true,\n  created_at timestamptz DEFAULT now(),\n  last_login_at timestamptz\n);\n\nCREATE TABLE sessions (\n  id bigserial PRIMARY KEY,\n  user_id bigint REFERENCES users(id) ON DELETE CASCADE,\n  token_hash bytea UNIQUE NOT NULL,     -- SHA-256 токена\n  expires_at timestamptz NOT NULL,\n  remember boolean DEFAULT false,\n  ip inet, user_agent text,\n  revoked_at timestamptz\n);\n\nCREATE TABLE audit_log (\n  id bigserial PRIMARY KEY,\n  ts timestamptz DEFAULT now(),\n  actor_id bigint REFERENCES users(id),\n  action text NOT NULL,\n  target_type text, target_id text,\n  detail text, ip inet, user_agent text\n);\n\n-- Append-only: UPDATE/DELETE запрещены триггером\nCREATE TRIGGER trg_audit_no_update\n  BEFORE UPDATE OR DELETE ON audit_log\n  FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();';
const matrix=[
['Общий дашборд и детектор',1,1,0],['Реестр всех событий, экспорт CSV',1,1,0],['Импорт CSV-отчётов',1,1,0],
['Просмотр полных номеров клиентов',1,1,0],['Исключение сотрудников из статистики',1,1,0],['Просмотр кабинета сотрудника',1,1,0],
['Персонал: создание, роли, пароли',1,0,0],['Журнал доступа и схема авторизации',1,0,0],['Свой кабинет и свои показатели',1,1,1]
];
const yn=v=>v?'<span class="mx-y">'+ico('check',14)+'</span>':'<span class="mx-n">'+ico('x',14)+'</span>';
return '<div class="grid scheme-grid">'+
'<section class="card span-7 rv"><header class="card-h">'+ico('lock',16)+'<h3>Поток авторизации на сервере</h3></header><div class="card-b"><ol class="steps">'+
steps.map((s,i)=>'<li><span class="st-num">'+(i+1)+'</span><div><b class="mono">'+esc(s[0])+'</b><p>'+esc(s[1])+'</p></div></li>').join('')+
'</ol></div></section>'+
'<section class="card span-5 rv"><header class="card-h">'+ico('server',16)+'<h3>Эндпоинты API</h3></header><div class="card-b"><pre class="code">'+esc(endpoints)+'</pre></div></section>'+
'<section class="card span-7 rv"><header class="card-h">'+ico('db',16)+'<h3>Схема PostgreSQL</h3></header><div class="card-b"><pre class="code">'+esc(sql)+'</pre></div></section>'+
'<section class="card span-5 rv"><header class="card-h">'+ico('users',16)+'<h3>Матрица ролей</h3></header><div class="card-b"><table class="tbl matrix"><thead><tr><th>Возможность</th><th>Админ</th><th>Рук.</th><th>Опер.</th></tr></thead><tbody>'++
matrix.map(r=>'<tr><td>'+esc(r[0])+'</td><td>'+yn(r[1])+'</td><td>'+yn(r[2])+'</td><td>'+yn(r[3])+'</td></tr>').join('')+
'</tbody></table></div></section>'+
'<section class="card span-12 rv demo-note"><header class="card-h">'+ico('check',16)+'<h3>Текущий этап и что дальше</h3></header><div class="card-b"><p>Все данные — в общей базе PostgreSQL: отчёты, события, эпизоды детектора и журнал доступа. Авторизация и роли — на сервере (FastAPI, Argon2id, httpOnly-cookie); маска номеров применяется на сервере, а каждый просмотр полных номеров записывается в журнал. Эпизоды детектора считаются на сервере и автоматически пересчитываются при изменении данных. Дальше — автоматическая очистка данных по сроку хранения и фоновые пересчёты. Интерфейс, роли и разделы остаются теми же.</p></div></section>'+
'</div>';
}
/* ---------- team page: справочник + привязка учёток по ФИО ---------- */
let TEAM_DATA = null, teamLoading = false;

function normName(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

function teamAccessFor(fullName) {
  if (!TEAM_DATA) return null;
  const n = normName(fullName);
  return TEAM_DATA.find(e => normName(e.full_name) === n) || null;
}

async function ensureTeamData() {
  if (teamLoading) return;
  teamLoading = true;
  try {
    // Синхронизируем локальный справочник с сервером (упсерт по нормализованному ФИО)
    const names = S.users.map(u => u.name).filter(Boolean);
    if (names.length) {
      await apiFetch('/api/v1/employees/sync', { method: 'POST', body: JSON.stringify({ names: names }) });
    }
    // Загружаем сотрудников с привязанными учётками
    TEAM_DATA = await apiFetch('/api/v1/employees/');
    updateTeamAccess();
  } catch (e) {
    console.warn('ensureTeamData:', e.message || e);
    const note = $('#team-access-note');
    if (note) note.innerHTML = '<span class="dim">Данные о доступе недоступны (' + esc(e.message || '') + '). Показан локальный справочник.</span>';
  }
  teamLoading = false;
}

// Обновляем только ячейки доступа, не перерисовывая всю таблицу
function updateTeamAccess() {
  $$('#team-table tr[data-emp]').forEach(tr => {
    const name = tr.getAttribute('data-emp');
    const cell = tr.querySelector('.team-access-cell');
    if (!cell) return;
    const acc = teamAccessFor(name);
    const isAdminNow = isAdmin();
    const actionsCell = tr.querySelector('.team-actions-cell');

    if (acc && acc.user_id) {
      cell.innerHTML = '<span class="acc-chip ok">' + ico('check', 12) + esc(acc.login) + '</span>' +
        (acc.active ? '' : ' <span class="acc-chip off">' + ico('lock', 12) + 'откл.</span>');
      if (actionsCell && isAdminNow) {
        actionsCell.innerHTML = '<div class="row-ic">' +
          '<button class="btn sm" data-action="user-edit" data-id="' + acc.user_id + '">' + ico('edit', 14) + 'Учётка</button> ' +
          '<button class="btn sm" data-action="emp-cab" data-name="' + ea(name) + '">' + ico('eye', 14) + 'Кабинет</button>' +
          '</div>';
      }
    } else if (TEAM_DATA) {
      cell.innerHTML = '<span class="acc-chip none">' + ico('info', 12) + 'нет</span>';
      if (actionsCell && isAdminNow) {
        actionsCell.innerHTML = '<div class="row-ic">' +
          '<button class="btn sm btn-prime" data-action="emp-grant" data-name="' + ea(name) + '">' + ico('userPlus', 14) + 'Выдать доступ</button> ' +
          '<button class="btn sm" data-action="emp-cab" data-name="' + ea(name) + '">' + ico('eye', 14) + 'Кабинет</button>' +
          '</div>';
      }
    }
  });
  const note = $('#team-access-note');
  if (note && TEAM_DATA) note.innerHTML = '';
}

function pageTeam() {
  let h = hero('Сотрудники', 'Справочник и показатели за выбранный период. Учётные записи привязываются к сотрудникам по ФИО.',
    chip(ico('users', 13) + ' всего: ' + S.users.length, '#19c8ff') +
    chip(ico('shield', 13) + ' руководителей: ' + S.users.filter(e => e.role !== 'operator').length, '#ffd166'));

  const isAdminNow = isAdmin();
  const rows = S.users.slice().sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  let tbody = '';
  rows.forEach(e => {
    const st = empStats(e.name);
    const hue = hueOf(e.name);
    const acc = teamAccessFor(e.name);

    let accessCell;
    if (acc && acc.user_id) {
      accessCell = '<span class="acc-chip ok">' + ico('check', 12) + esc(acc.login) + '</span>' +
        (acc.active ? '' : ' <span class="acc-chip off">' + ico('lock', 12) + 'откл.</span>');
    } else if (TEAM_DATA) {
      accessCell = '<span class="acc-chip none">' + ico('info', 12) + 'нет</span>';
    } else {
      accessCell = '<span class="dim">…</span>';
    }

    let actions = '<button class="btn sm" data-action="emp-cab" data-name="' + ea(e.name) + '" data-tt="Просмотр кабинета|Режим только для чтения, номера замаскированы">' + ico('eye', 14) + 'Кабинет</button>';
    if (isAdminNow) {
      if (acc && acc.user_id) {
        actions = '<button class="btn sm" data-action="user-edit" data-id="' + acc.user_id + '">' + ico('edit', 14) + 'Учётка</button> ' + actions;
      } else {
        actions = '<button class="btn sm btn-prime" data-action="emp-grant" data-name="' + ea(e.name) + '">' + ico('userPlus', 14) + 'Выдать доступ</button> ' + actions;
      }
    }

    tbody += '<tr data-emp="' + ea(e.name) + '">' +
      '<td><div class="emp-cell"><span class="ava" style="--ah:' + hue + '">' + initials(e.name) + '</span><b>' + esc(e.name) + '</b>' +
      (e.role && e.role !== 'operator' ? '<span class="mini-chip mgr">рук.</span>' : '') + '</div></td>' +
      '<td>' + roleBadge(e.role) + '</td>' +
      '<td class="mono">' + st.total + '</td>' +
      '<td class="mono">' + (st.bad > 0 ? '<span class="bad-n">' + st.bad + ' · ' + fmtPct(pct(st.bad, st.total)) + '</span>' : '0') + '</td>' +
      '<td class="mono">' + (st.total ? st.avg.toFixed(1).replace('.', ',') + ' с' : '—') + '</td>' +
      '<td class="hide-sm"><label class="sw sm" data-tt="' + (e.excluded ? 'Исключён из статистики' : 'Учитывается в статистике') + '">' +
        '<input type="checkbox" data-ch="user-excl" data-id="' + e.id + '"' + (e.excluded ? '' : ' checked') + '><i></i></label></td>' +
      '<td class="team-access-cell">' + accessCell + '</td>' +
      '<td class="ta-r team-actions-cell"><div class="row-ic">' + actions + '</div></td>' +
    '</tr>';
  });

  h += '<section class="card rv"><header class="card-h">' + ico('users', 16) + '<h3>Справочник</h3>' +
    '<span class="card-hint">доступ привязан по ФИО</span></header><div class="card-b">' +
    '<div id="team-table"><div class="tbl-wrap"><table class="tbl team"><thead><tr>' +
    '<th>Сотрудник</th><th>Роль</th><th>События</th><th>Сбросы</th><th>Ср. реакция</th>' +
    '<th class="hide-sm">В статистике</th><th>Доступ</th><th></th>' +
    '</tr></thead><tbody>' + tbody + '</tbody></table></div></div>' +
    '<div id="team-access-note" style="margin-top:8px"></div>' +
    '<p class="thr-note">Переключатель «В статистике» исключает сотрудника из дашборда и детектора. ' +
    (isAdminNow ? 'Учётные записи привязываются к сотрудникам по ФИО — нажмите «Выдать доступ» напротив нужной строки.' :
    'Управление доступом доступно администратору.') + '</p>' +
    '</div></section>';

  // Подгружаем данные о доступе асинхронно, не блокируя рендер
  setTimeout(ensureTeamData, 100);
  return h;
}
function grantAccessFor(name){
  openUserCreate();
  setTimeout(()=>{const nf=$('#uf-name');if(nf){nf.value=name||'';}},120);
}
