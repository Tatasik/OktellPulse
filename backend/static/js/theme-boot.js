/* Анти-FOUC: применяем сохранённую тему до первой отрисовки. Внешний файл — CSP 'self'. */
try{var p=JSON.parse(localStorage.getItem('oktell-pulse-v3')||'0');if(p&&p.ui&&p.ui.theme==='light')document.documentElement.setAttribute('data-theme','light');}catch(e){}
