/* Oktell Pulse · core: утилиты, иконки, домен, демо-данные, состояние, детектор, UI-база */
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
const copyText=txt=>{if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(txt).then(()=>toast('Скопировано в буфер обмена','ok')).catch(()=>fallbackCopy(txt));}else fallbackCopy(txt);};
const fallbackCopy=txt=>{const ta=document.createElement('textarea');ta.value=txt;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();try{document.execCommand('copy');toast('Скопировано в буфер обмена','ok');}catch(e){toast('Не удалось скопировать','warn');}ta.remove();};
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
wave:'<path d="M3 12h2l2-5 3 10 3-14 3 12 2-3h3"/>'
};
const ico=(n,sz)=>'<svg class="ic" width="'+(sz||18)+'" height="'+(sz||18)+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+I[n]+'</svg>';
/* ---------- domain constants ---------- */
const RES={U:'Успех',P:'Пропуск оператором',D:'Удален оператором',X:'Не отвечает',B:'Занято',O:'Оператор отсутствует',F:'Отбой из дозванивающихся',N:'Неопределен'};
const RMETA={};
RMETA[RES.U]={c:'#2fe089'};RMETA[RES.P]={c:'#ff3b5c'};RMETA[RES.D]={c:'#ff9f2e'};
RMETA[RES.X]={c:'#8f6bff'};RMETA[RES.B]={c:'#ffd166'};RMETA[RES.O]={c:'#5b7a9d'};
RMETA[RES.F]={c:'#19c8ff'};RMETA[RES.N]={c:'#ff5ea8'};
const RORDER=[RES.U,RES.P,RES.D,RES.X,RES.B,RES.O,RES.F,RES.N];
const isBad=r=>r===RES.P||r===RES.D;
const MANAGERS=['Шевченко Кирилл','Абрамова Наталья','Безбородых Сергей'];
const RTYPES={out:{n:'Исходящие · удержание',ic:'phone',c:'#19c8ff'},missed:{n:'Пропущенные вызовы',ic:'alert',c:'#ff3b5c'},hourly:{n:'Почасовая по проекту',ic:'clock',c:'#8f6bff'},ops:{n:'Работа операторов',ic:'users',c:'#2fe089'},status:{n:'Состояния в КЦ / вне КЦ',ic:'wave',c:'#ffd166'},manual:{n:'Ручные записи',ic:'edit',c:'#ff5ea8'}};
const SEV={critical:{n:'Критический',c:'#ff3b5c',r:3},high:{n:'Высокий',c:'#ff9f2e',r:2},medium:{n:'Средний',c:'#ffd166',r:1}};
const RULES={burst:{n:'«Пулемёт» — массовый сброс',ic:'bolt',d:'Плотность пропусков и удалений в скользящем окне'},rapid:{n:'«Мгновенный сброс»',ic:'timer',d:'Аномально быстрая реакция на сбросах за день'},chain:{n:'«Цепочка удалений»',ic:'chain',d:'3+ удаления задач в течение 10 минут'},purge:{n:'«Чистка»',ic:'broom',d:'Доля удалений от всех действий за день'}};
/* ---------- seed data (демо-выгрузки Oktell; аналитика пока локальная — этап 3 перенесёт в PostgreSQL) ---------- */
const CH_COMBOS=[
['Telincom','Telincom: Перезвон абонентам'],['Telincom','ТЕЛИНКОМ перезвон по заявкам'],
['Мослайн','Мослайн: входящие'],['Точка Связи','Точка Связи: входящие'],['Люби','Операторы Люби'],
['ИСКРА-ВЭКТ','ИСКРА-ВЭКТ - КТВ входящие звонки'],['ИСКРА-ВЭКТ','ИСКРА-ВЭКТ – ИНТЕРНЕТ входящие звонки'],
['Лига Линк','ЛигаЛинк'],['Легче лайф','Легче лайф - входящие'],['БинКом','БинКом: Входящие'],
['Микрон-Медиа','Микрон-Медиа входящие звонки'],['Telincom','Операторы Телинком']];
const OUT_EMP=['Репрынцев Евгений','Нагорный Константин','Палагина Виктория','Алыбин Алексей','Шевченко Кирилл','Чурсин Артём','Тандыянов Судур','Калугин Михаил','Пинигина Юлия'];
const OUT_TASK=['МарьиноНет : Перезвон абонентам','Легчелайф: Перезвон абонентам','Telincom: Перезвон абонентам','Точка Связи: перезвон по пропущенным','FRESHnet.online : Перезвон абонентам','Кириши.нет : Перезвон абонентам (1)','ИСКРА-ВЭКТ – КТВ перезвон по пропущенным','Новая Линия: Перезвон абонентам','ТЕЛИНКОМ перезвон по заявкам','Люби : Перезвон абонентам','НОВАКОНТАКТ : Перезвон абонентам','Net-Nord: Перезвон абонентам','ОПТИКОМ : Перезвон абонентам'];
const SEED_MISSED='02 103822 0 P 15;02 105903 0 P 9;02 114359 0 P 1;02 121424 0 P 3;02 130837 0 P 3;02 131227 1 P 3;02 131446 0 P 4;02 134616 0 P 2;02 151318 2 P 4;02 151421 2 P 8;02 155710 2 P 3;02 155854 1 P 7;02 164937 0 P 3;03 100702 0 P 3;03 103138 0 P 4;03 110526 0 P 2;03 110646 0 P 5;03 110945 0 P 1;03 111003 0 D 8;03 111028 0 P 1;03 111127 0 D 1;03 111242 0 P 2;03 130200 1 P 4;03 132455 0 P 2;03 140702 1 P 5;03 140719 3 P 9;03 140737 1 P 2;03 142725 0 P 2;03 142839 0 D 2;03 143217 0 D 3;03 144236 0 P 2;03 145327 0 P 4;03 145639 0 P 9;03 150154 2 P 3;03 150422 0 P 2;03 153408 1 P 3;03 155602 0 P 14;03 160305 0 P 2;03 160724 0 P 1;03 160852 0 P 4;03 161505 0 P 7;03 171741 0 P 8;03 172821 0 P 1;03 173410 0 P 2;04 090705 4 P 4;04 091220 4 P 3;04 103845 5 P 2;04 103920 2 P 3;04 105034 2 P 6;04 105423 2 P 6;04 105459 2 P 4;04 112002 2 P 2;04 120129 0 P 2;04 121226 3 P 4;04 123459 6 P 2;04 123834 7 P 2;04 124417 7 P 12;04 125212 2 P 2;04 133225 0 P 2;04 134450 0 P 1;04 135500 2 P 10;04 140452 3 P 1;04 142200 0 P 6;04 142328 2 P 1;04 150141 2 P 2;04 151013 2 P 3;04 151533 2 P 4;04 152607 1 D 3;04 152637 2 P 3;04 162015 1 P 10;04 162357 2 P 2;04 165249 2 P 5;04 165315 2 P 11;04 165744 3 P 1;05 100629 1 P 2;05 101145 1 P 2;05 103358 7 P 12;05 103926 8 P 7;05 115814 2 P 3;05 124759 3 P 5;05 124906 3 P 9;05 130135 2 P 3;05 134503 9 P 4;05 140454 2 P 1;05 154458 8 P 2;05 154528 2 P 5;05 162526 8 P 9;06 162333 0 P 3;06 175943 8 P 5;06 180811 10 P 7;06 182113 8 P 5;06 182221 8 P 6;06 205611 1 D 2;06 222421 2 P 8;06 230942 4 P 12;06 232938 4 P 6;06 235555 11 P 210;09 092121 8 P 4;09 135344 11 P 7;09 140631 2 P 14;09 175953 7 P 9;10 100937 0 D 96;10 111430 0 P 2;10 180457 3 P 7;11 112216 2 P 5;11 125425 0 P 5;11 135123 2 P 3;11 152114 11 P 5;11 152540 5 P 14;11 163106 0 P 2;11 171014 0 P 9;12 140008 3 P 12;12 151103 11 P 24;12 154229 4 P 12;12 180057 2 P 4;13 100828 11 P 172;13 102338 3 P 5;13 111421 1 D 12;13 111625 1 P 2;13 122905 6 P 6;13 124836 3 P 10;13 133523 11 P 2;13 143118 4 P 5;13 151133 11 P 5;13 151306 11 P 3;13 151316 0 D 3;13 165521 11 P 2;16 095014 11 P 6;16 112020 5 P 6;16 121128 0 P 2;16 123639 5 P 3;16 125430 5 P 4;16 130659 11 P 161;16 131612 0 D 2;16 140616 2 P 6;16 143948 10 P 5;16 144643 5 P 12;16 150950 2 P 8;16 151006 3 P 4;16 152301 3 P 10;16 153310 10 P 8;16 174808 0 P 5;16 175052 2 P 3;17 091945 0 P 6;17 092339 1 P 10;17 102031 0 D 19;17 103117 11 P 16;17 115502 1 P 6;17 132856 8 P 2;17 133223 5 P 11;17 134715 7 P 6;17 134716 8 P 5;17 142251 10 P 11;17 142950 11 P 9;17 150724 11 P 14;17 150730 0 D 4;17 151122 11 P 173;17 151444 11 P 10;17 151933 11 P 3;18 090452 1 P 3;18 091125 1 P 1;18 095202 3 P 7;18 101142 8 P 6;18 103632 11 P 229;18 104137 11 P 7;18 110505 11 P 2;18 110453 0 P 1;18 111142 0 P 7;18 112553 0 P 4;18 112756 0 P 6;18 113120 0 D 2;18 114250 0 P 4;18 115127 0 D 4;18 120344 3 P 12;18 122357 2 P 8;18 123752 0 P 5;18 123904 1 D 3;18 125757 11 P 7;18 130113 1 D 41;18 130156 1 D 10;18 130208 1 D 2;18 130548 11 P 5;18 130751 1 P 1;18 130822 11 P 5;18 140055 2 P 2;18 142303 5 P 3;18 142945 8 P 12;18 144158 10 P 12;18 144828 2 P 2;18 150221 1 D 2;18 151549 8 P 8;18 152653 3 P 13;18 153133 8 P 14;18 160101 11 P 6;18 160158 11 P 6;18 160155 0 D 3;18 160314 0 P 2;18 162101 2 P 7;18 162309 11 P 12;18 174827 11 P 46;19 090814 1 P 4;19 093358 0 P 4;19 093733 1 P 5;19 093751 1 D 2;19 094008 0 P 2;19 094553 0 D 11;19 094728 1 P 6;19 100400 1 P 5;19 102002 1 P 3;19 102530 1 P 2;19 103055 1 P 4;19 103850 1 P 3;19 104535 1 P 3;19 105152 1 P 2;19 110126 1 P 1;19 113434 1 P 2;19 113504 1 P 2;19 114104 1 P 1;19 114127 1 P 5;19 114308 3 P 23;19 115403 1 D 4;19 115455 1 P 6;19 120308 1 P 3;19 121601 1 P 6;19 122432 1 P 2;19 122946 1 D 3;19 123136 1 P 1;19 124027 1 P 2;19 131223 0 P 13;19 131514 1 P 6;19 132343 0 P 4;19 142011 11 P 61;19 144116 0 D 3;19 150548 0 P 3;19 154301 11 P 15;19 154751 8 P 2;19 155918 11 P 5;19 161504 2 P 4;20 101437 0 P 3;20 110928 11 P 44;20 111453 2 P 2;20 122819 3 P 4;20 123133 2 P 2;20 124214 3 P 3;20 124225 2 P 3;20 131436 1 D 3;20 132828 3 P 6;20 135128 11 P 223;20 135710 0 P 3;20 140339 0 P 4;20 140746 0 P 1;20 143557 3 P 9;20 143825 3 P 4;20 145302 0 P 7;20 152106 0 P 2;20 152352 2 P 14;20 152753 0 P 2;20 155156 11 P 33;20 155657 2 P 5;20 160743 11 P 5;20 170103 10 P 9;20 170156 10 P 4;20 173043 10 P 4;20 174144 3 P 2;20 175148 3 P 2;20 175709 2 P 2;20 180047 3 P 5;23 090503 1 P 3;23 090740 1 P 3;23 090823 9 P 6;23 090840 9 P 7;23 092222 1 P 9;23 092307 1 P 3;23 093448 1 P 2;23 093656 2 P 4;23 094201 1 P 1;23 095027 1 P 5;23 095726 1 P 1;23 100339 1 P 1;23 100503 1 P 1;23 100544 1 D 2;23 101934 1 P 2;23 102412 2 P 14;23 102652 1 P 1;23 102704 1 D 1;23 103301 1 D 2;23 105122 1 P 2;23 120247 0 P 2;23 121224 0 P 1;23 121250 0 P 7;23 122533 0 P 2;23 122602 0 D 2;23 123208 0 P 2;23 124200 0 P 1;23 124803 0 P 2;23 125228 2 P 14;23 125325 0 P 3;23 125901 0 P 1;23 125928 2 P 1;23 130117 2 P 2;23 130633 0 P 1;23 130805 4 P 2;23 131120 2 P 2;23 131157 0 P 2;23 131744 0 P 1;23 131939 1 P 1;23 133310 0 D 3;23 133313 2 P 4;23 133335 1 P 2;23 133503 0 P 2;23 133854 1 D 5;23 133904 1 P 2;23 134006 1 P 2;23 134031 0 D 8;23 134148 1 P 4;23 134236 1 P 2;23 134258 1 D 1;23 134302 1 D 4;23 134547 1 P 4;23 134812 1 P 5;23 134855 1 D 2;23 134859 1 P 2;23 134907 1 P 2;23 134946 1 D 4;23 135146 1 P 2;23 135404 1 P 1;23 135611 1 P 5;23 135733 1 P 6;23 135838 1 P 2;23 140035 1 P 2;23 140144 2 P 8;23 140200 1 P 1;23 140305 1 P 2;23 140401 1 P 1;23 140612 1 P 2;23 140731 1 P 3;23 140853 1 P 1;23 140955 1 P 1;23 141141 1 P 1;23 141251 1 P 2;23 141406 1 P 1;23 141508 1 P 2;23 141654 1 P 2;23 141805 1 P 1;23 141941 1 P 1;23 142111 1 P 2;23 142231 1 P 1;23 142900 1 P 1;23 142912 1 P 1;23 142921 1 D 2;23 142927 1 P 1;23 143529 1 P 1;23 143627 1 P 2;23 143702 1 P 1;23 143830 2 P 2;23 143849 2 P 1;23 144038 1 P 1;23 144145 1 P 1';
const SEED_OUT='225042 0 0 U 5;224308 0 0 B 18;223504 0 0 N 160;221858 0 0 O 6;220212 0 1 U 4;215833 0 0 U 1;215320 0 2 U 5;214920 0 1 O 168;214714 1 3 U 10;214159 0 1 O 4;214038 0 1 F 5;214008 0 0 O 27;213932 1 4 U 3;212616 0 0 B 363;211912 0 0 X 8;211432 0 0 U 11;211126 0 0 X 36;204138 2 4 D 45;203543 2 4 U 54;203444 3 5 U 1;202522 0 0 U 219;200412 0 6 U 2;200405 0 0 B 2;200213 0 1 U 90;195943 0 1 U 32;183741 2 5 U 34;183739 1 7 U 6;173635 2 3 U 7;173413 4 6 U 3;144215 5 8 O 52;144143 5 8 P 2;144038 5 8 P 0;143637 5 8 P 25;143538 5 8 P 49;143435 5 8 P 54;142925 5 8 P 2;142921 5 8 D 3;142910 5 8 P 2;142852 5 8 P 8;142203 5 8 P 28;142021 5 8 P 50;141921 5 8 P 20;141803 5 8 P 2;141740 1 4 U 9;141650 5 8 P 4;141506 5 8 P 2;141402 5 8 P 4;141246 5 8 P 5;141137 5 8 P 4;140912 5 8 P 43;140815 5 8 P 38;140712 5 8 P 19;140543 5 8 P 29;140358 5 8 P 3;140255 5 8 P 9;140155 5 8 P 5;135943 5 8 P 52;135747 5 8 P 51;135628 5 8 P 65;135443 5 8 P 88;135400 5 8 P 4;135135 5 8 P 11;134951 5 9 D 2;134946 5 8 D 4;134903 5 8 P 4;134859 5 8 P 2;134855 5 8 D 3;134630 5 8 P 102;134532 5 8 P 15;134307 5 8 O 81;134302 5 8 D 4;134258 5 8 D 2;134219 5 8 P 17;134143 5 8 P 5;134031 5 2 D 9;133916 5 8 P 50;133901 5 8 P 3;133854 5 8 D 6;133456 5 2 P 7;133350 5 9 X 24;133321 5 8 P 14;133310 5 2 D 3;132011 5 1 D 2;131925 5 8 P 14;131740 5 2 P 4;131452 5 1 P 3;131240 5 1 D 3;131149 5 2 P 8;131015 5 9 D 4;130900 5 9 D 9;130629 5 2 P 4;125855 5 2 P 6;125323 5 2 P 2;124725 5 2 P 38;124227 5 1 P 58;124153 5 2 P 7;123144 5 2 P 24;122602 5 2 D 2;122405 5 2 P 88;121239 5 2 P 11;121220 5 2 P 4;120146 5 2 P 61;115757 6 7 B 6;114853 6 7 B 6;114320 4 6 U 1;114313 7 10 U 14;114210 6 7 B 32;111018 6 7 U 1;110754 6 7 U 8;110719 6 7 U 2;110422 5 8 X 47;105117 5 8 P 5;105050 5 1 P 10;104512 5 1 P 16;103911 5 1 P 41;103301 5 8 D 3;103150 5 1 P 48;102704 5 8 D 2;102650 5 8 P 2;102429 5 1 P 127;101946 5 8 X 14;101932 5 8 P 2;101902 5 1 P 13;100608 3 5 X 3;100544 5 8 D 2;100525 5 1 P 3;100400 5 8 P 63;100302 5 8 P 37;100018 3 5 X 1;095802 5 1 P 80;095643 5 8 P 43;095527 5 1 P 62;095422 8 5 X 2;095021 5 8 P 6;095002 5 1 P 3;094156 5 8 P 5;093856 5 1 P 145;093445 5 8 P 3;093355 5 8 X 9;093327 5 1 P 12;093117 6 11 U 2;092725 5 1 P 32;092258 5 8 P 9;092218 5 8 P 4;092006 5 1 X 90;090535 5 8 P 125;090435 5 8 P 28;090152 5 1 P 146;073552 0 7 U 8;002553 0 12 U 3;000729 0 5 U 13';
const SEED_HOURLY='00:00—01:00;1;1;0|08:00—09:00;2;2;0|09:00—10:00;5;2;3|10:00—11:00;1;0;1|11:00—12:00;4;4;0|12:00—13:00;3;2;1|13:00—14:00;4;1;3|14:00—15:00;4;3;1|16:00—17:00;3;2;1|17:00—18:00;4;4;0|19:00—20:00;9;9;0|20:00—21:00;4;4;0|21:00—22:00;5;4;1';
const SEED_OPS='Безбородых Сергей;05:05:41;00:35:04;01:42:27;00:03:02;01:45:29;38;00:00:18|Ластин Кирилл;05:04:53;00:31:32;02:34:29;00:17:30;02:51:59;62;00:00:06';
const SEED_STATUS='24 220009 0 89;24 203136 1 0;24 203114 0 632;24 095947 1 3599';
const maskPhone=p=>{const s=String(p==null?'':p).replace(/\D/g,'');return s.length>=4?'*'.repeat(s.length-4)+s.slice(-4):(s||'—');};
const phoneAt=i=>'88002000'+String(600+i).padStart(3,'0');
const projOfTask=task=>{const t=String(task||'').trim();if(t.indexOf(':')>0)return t.split(':')[0].trim();if(/ИСКРА-ВЭКТ/i.test(t))return 'ИСКРА-ВЭКТ';if(/ТЕЛИНКОМ/i.test(t))return 'Telincom';return t.split(' ')[0]||'—';};
const hms=s=>{const p=String(s).split(':').map(Number);return (p[0]||0)*3600+(p[1]||0)*60+(p[2]||0);};
const mk=(y,mo,d,hhmmss)=>new Date(y,mo-1,d,Math.floor(hhmmss/10000),Math.floor(hhmmss/100)%100,hhmmss%100).getTime();
function buildSeeds(){
let id=1;const reports=[],calls=[],hourly=[],ops=[],status=[];
const rOut={id:id++,name:'Отчёт по времени и результату удерживания для исходящих.csv',type:'out',up:mk(2026,11,24,91500),rows:151,from:'2026-11-23',to:'2026-11-23',seed:true};
const rMis={id:id++,name:'Чурсин Ноябрь.csv',type:'missed',up:mk(2026,11,24,92000),rows:358,from:'2026-11-02',to:'2026-11-23',seed:true};
const rHr={id:id++,name:'Отчёт по пропущенным вызовам по проекту.csv',type:'hourly',up:mk(2026,11,24,92500),rows:13,from:'2026-11-23',to:'2026-11-23',seed:true};
const rOps={id:id++,name:'Отчёт по работе операторов.csv',type:'ops',up:mk(2026,11,25,84000),rows:2,from:'2026-11-24',to:'2026-11-24',seed:true};
const rSt={id:id++,name:'Смена состояние в КЦ не в КЦ.csv',type:'status',up:mk(2026,11,25,84500),rows:4,from:'2026-11-24',to:'2026-11-24',seed:true};
reports.push(rOut,rMis,rHr,rOps,rSt);
SEED_OUT.split(';').forEach((r,i)=>{const p=r.split(' ');const task=OUT_TASK[+p[2]];
calls.push({id:id++,rid:rOut.id,t:mk(2026,11,23,+p[0]),phone:phoneAt(i),emp:OUT_EMP[+p[1]],proj:projOfTask(task),task:task,res:RES[p[3]],rea:+p[4],src:'out'});});
SEED_MISSED.split(';').forEach((r,i)=>{const p=r.split(' ');const cb=CH_COMBOS[+p[2]];
calls.push({id:id++,rid:rMis.id,t:mk(2026,11,+p[0],+p[1]),phone:phoneAt(i),emp:'Чурсин Артём',proj:cb[0],task:cb[1],res:RES[p[3]],rea:+p[4],src:'missed'});});
SEED_HOURLY.split('|').forEach(r=>{const p=r.split(';');hourly.push({id:id++,rid:rHr.id,day:'2026-11-23',range:p[0],total:+p[1],served:+p[2],lost:+p[3]});});
SEED_OPS.split('|').forEach(r=>{const p=r.split(';');ops.push({id:id++,rid:rOps.id,day:'2026-11-24',name:p[0],sys:hms(p[1]),brk:hms(p[2]),inb:hms(p[3]),outb:hms(p[4]),talk:hms(p[5]),util:+p[6],out:hms(p[7])});});
SEED_STATUS.split(';').forEach(r=>{const p=r.split(' ');status.push({id:id++,rid:rSt.id,t:mk(2026,11,+p[0],+p[1]),name:'Семёнов Виктор',st:+p[2]===1?'Вошел в КЦ':'Вышел из КЦ',prev:+p[3]});});
const names={};calls.forEach(c=>names[c.emp]=1);ops.forEach(o=>names[o.name]=1);status.forEach(s=>names[s.name]=1);
MANAGERS.forEach(m=>names[m]=1);
/* Справочник сотрудников для статистики. Учётные записи (логины/пароли) — только на сервере. */
const users=Object.keys(names).sort((a,b)=>a.localeCompare(b,'ru')).map(n=>({id:id++,name:n,role:MANAGERS.indexOf(n)>=0?'manager':'operator',active:true,excluded:MANAGERS.indexOf(n)>=0,created:mk(2026,11,20,120000),lastLogin:null}));
const audit=[];
const au=(t,type,actor,target,detail)=>audit.push({id:id++,t:t,type:type,actor:actor,target:target,detail:detail});
au(mk(2026,11,24,91600),'mask_off','Абрамова Наталья','','Просмотр полных номеров включён');
au(mk(2026,11,24,92500),'mask_on','Абрамова Наталья','','Маска номеров восстановлена');
au(mk(2026,11,25,84000),'user_update','Шевченко Кирилл','Безбородых Сергей','роль → Руководитель');
audit.sort((a,b)=>b.t-a.t);
return {v:3,nextId:id,reports:reports,calls:calls,hourly:hourly,ops:ops,status:status,users:users,audit:audit,
settings:{window:60,burst:10,critical:20,rapid:5,purge:30,minAct:5,exclude:true,rules:{burst:true,rapid:true,chain:true,purge:true}},
views:[{id:'v1',name:'Сбросы за 23.11',f:{q:'',emp:'',proj:'',res:[RES.P,RES.D],report:null,day:'2026-11-23'}},{id:'v2',name:'Только удаления',f:{q:'',emp:'',proj:'',res:[RES.D],report:null,day:null}}],
ui:{route:'overview',preset:'all',from:'2026-11-02',to:'2026-11-24',hidden:[],sound:true,viewForm:false,preview:null,unmask:false,adminTab:'staff',staffQ:'',staffRole:'',staffNoAccess:false,auditFilter:'all',
reg:{q:'',emp:'',proj:'',res:[],report:null,day:null,sort:'t',dir:-1,page:1,per:25,sel:[]}}};
}
/* ---------- state ---------- */
const LS='oktell-pulse-v3';
let S=null,D=null,TQ={queue:[],cur:null};
function load(){try{const raw=localStorage.getItem(LS);if(raw){const p=JSON.parse(raw);if(p&&p.v===3&&p.calls&&p.ui&&p.settings&&p.users){p.users.forEach(u=>{delete u.salt;delete u.pass;delete u.login;});S=p;return;}}}catch(e){}S=buildSeeds();}
function save(){try{localStorage.setItem(LS,JSON.stringify(S));}catch(e){toast('Хранилище браузера переполнено — данные не сохранены','warn');}}
const nid=()=>S.nextId++;
const empByName=n=>S.users.find(e=>e.name===n);
const excludedSet=()=>{const s={};if(S.settings.exclude)S.users.forEach(e=>{if(e.excluded)s[e.name]=1;});return s;};
const inRange=(t,from,to)=>{const k=dayKey(t);return k>=from&&k<=to;};
/* ---------- derived ---------- */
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
const episodes=detect(calls);
D={calls:calls,byRes:byRes,byEmp:byEmp,byProj:byProj,byDay:byDay,days:days,heat:heat,hourly:hourly,ops:ops,status:status,episodes:episodes,
total:calls.length,bad:bad,succ:succ,del:del,skip:bad-del,avgRea:calls.length?reaSum/calls.length:0,
crit:episodes.filter(e=>e.sev==='critical').length};
}
function mkEp(rule,sev,emp,day,evs,extra){
const del=evs.filter(c=>c.res===RES.D).length;
const projs={};evs.forEach(c=>projs[c.proj]=(projs[c.proj]||0)+1);
const pl=Object.keys(projs).sort((a,b)=>projs[b]-projs[a]);
return {id:rule+'|'+emp+'|'+day,rule:rule,sev:sev,emp:emp,day:day,start:evs[0].t,end:evs[evs.length-1].t,
count:evs.length,del:del,skip:evs.length-del,avg:evs.reduce((s,c)=>s+c.rea,0)/evs.length,
projs:pl,ids:evs.map(c=>c.id),srcOut:evs.filter(c=>c.src==='out').length,srcMis:evs.filter(c=>c.src==='missed').length,extra:extra||{}};
}
function detect(calls){
const st=S.settings,eps=[],badDay={},allDay={};
calls.forEach(c=>{const k=c.emp+'|'+dayKey(c.t);(allDay[k]=allDay[k]||[]).push(c);if(isBad(c.res))(badDay[k]=badDay[k]||[]).push(c);});
Object.keys(badDay).forEach(k=>{
const arr=badDay[k].slice().sort((a,b)=>a.t-b.t),emp=arr[0].emp,day=dayKey(arr[0].t);
if(st.rules.burst){
const w=st.window*60000;let l=0,best=null;
for(let r=0;r<arr.length;r++){while(arr[r].t-arr[l].t>w)l++;const n=r-l+1;if(!best||n>best.n)best={n:n,i:l,j:r};}
if(best&&best.n>=st.burst)eps.push(mkEp('burst',best.n>=st.critical?'critical':'high',emp,day,arr.slice(best.i,best.j+1),{win:st.window}));
}
if(st.rules.rapid&&arr.length>=st.minAct){
const avg=arr.reduce((s,c)=>s+c.rea,0)/arr.length;
if(avg<st.rapid)eps.push(mkEp('rapid','medium',emp,day,arr,{avg:avg,fast:arr.filter(c=>c.rea<=2).length}));
}
if(st.rules.chain){
const ds=arr.filter(c=>c.res===RES.D);
if(ds.length>=3){let l=0,best=null;
for(let r=0;r<ds.length;r++){while(ds[r].t-ds[l].t>600000)l++;const n=r-l+1;if(!best||n>best.n)best={n:n,i:l,j:r};}
if(best&&best.n>=3)eps.push(mkEp('chain','high',emp,day,ds.slice(best.i,best.j+1),{}));}
}
if(st.rules.purge){
const all=allDay[k];
if(all.length>=10){const d=all.filter(c=>c.res===RES.D).length,share=d/all.length*100;
if(share>=st.purge)eps.push(mkEp('purge','high',emp,day,all.filter(c=>c.res===RES.D),{share:share,total:all.length}));}
}
});
eps.sort((a,b)=>SEV[b.sev].r-SEV[a.sev].r||b.count-a.count||a.start-b.start);
return eps;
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
else if(p==='peak'){S.ui.from='2026-11-23';S.ui.to='2026-11-23';}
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
