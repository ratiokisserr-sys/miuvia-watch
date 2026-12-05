const $ = id => document.getElementById(id);
const config = window.MIUVIA_CONFIG || {};
const supabaseReady = !!(config.supabaseUrl && config.supabaseAnonKey && window.supabase);
const sb = supabaseReady ? window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey) : null;
let user = null, authMode = 'login', kind = 'multi', results = [], favorites = [];
let ws = null, roomCode = null, videoUrl = '', remoteUpdate = false, syncTimer = null;
const fallback = [
 {id:'sample-1',title:'Лунный экспресс',year:'2025',type:'Аниме',rating:'9.4',overview:'Небольшая подборка-пример. Введи название в поиск, чтобы найти реальные фильмы и сериалы.',poster:''},
 {id:'sample-2',title:'Город после нас',year:'2025',type:'Фантастика',rating:'8.9',overview:'Поиск реального каталога подключается через TMDB API.',poster:''},
 {id:'sample-3',title:'Тихие слова',year:'2024',type:'Драма',rating:'9.1',overview:'Добавь понравившееся в избранное и создай свою коллекцию.',poster:''}
];
function escapeHtml(s=''){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function card(m){
 const liked=favorites.some(x=>x.id===m.id);
 const poster=m.poster?`<img class="movie-poster" src="${escapeHtml(m.poster)}" alt="Постер ${escapeHtml(m.title)}" loading="lazy" onerror="this.outerHTML='<div class=&quot;poster-placeholder&quot;>${escapeHtml(m.title)}</div>'">`:`<div class="poster-placeholder">${escapeHtml(m.title)}</div>`;
 return `<article class="movie-card">${poster}<div class="movie-info"><strong>${escapeHtml(m.title)}</strong><div class="movie-meta">${escapeHtml(m.year||'')} · ${escapeHtml(m.type||'')} ${m.rating?'· ★ '+escapeHtml(m.rating):''}</div>${m.overview?`<p class="movie-overview">${escapeHtml(m.overview)}</p>`:''}<div class="movie-actions"><button onclick="window.pickMovie('${encodeURIComponent(m.id)}')">В комнату</button><button class="heart" aria-label="В избранное" onclick="window.toggleFavorite('${encodeURIComponent(m.id)}')">${liked?'♥':'♡'}</button></div></div></article>`;
}
function renderResults(){ $('movies').innerHTML=results.length?results.map(card).join(''):'<div class="empty-state">Ничего не найдено. Попробуй другое название.</div>'; }
function renderFavorites(){ $('favorite-list').innerHTML=favorites.length?favorites.map(card).join(''):'<div class="empty-state">Сохраняй понравившиеся фильмы сердечком.</div>'; }
function setResults(items){results=items;renderResults();}
async function search(){
 const q=$('search').value.trim();
 if(!q){$('catalog-note').textContent='Введи название, чтобы найти кино';setResults([]);return;}
 $('catalog-note').textContent='Ищем...';
 if(kind==='anime'){
   try{
    const r=await fetch(`https://api.jikan.moe/v4/anime?q=${encodeURIComponent(q)}&limit=24`);
    if(!r.ok)throw new Error();
    const d=await r.json();
    setResults((d.data||[]).map(x=>({id:'anime-'+x.mal_id,title:x.title,year:x.year||x.aired?.prop?.from?.year||'',type:'Аниме',rating:x.score?.toFixed(1)||'',overview:x.synopsis||'',poster:x.images?.jpg?.large_image_url||x.images?.jpg?.image_url||''})));
    $('catalog-note').textContent='Результаты поиска аниме';
   }catch{$('catalog-note').textContent='Сервис аниме временно недоступен';setResults([]);}
   return;
 }
 try{
  const url=`/api/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(kind)}`;
  const r=await fetch(url),d=await r.json();
  if(!r.ok)throw new Error(d.error||'Ошибка поиска');
  setResults((d.results||[]).map(x=>({...x,type:x.type==='tv'?'Сериал':'Фильм'})));
  $('catalog-note').textContent='Результаты поиска';
 }catch(e){$('catalog-note').textContent=e.message;setResults([]);}
}
$('search-btn').onclick=search;
$('search').addEventListener('keydown',e=>{if(e.key==='Enter')search();});
document.querySelectorAll('.filter').forEach(b=>b.onclick=()=>{document.querySelectorAll('.filter').forEach(x=>x.classList.remove('active'));b.classList.add('active');kind=b.dataset.kind;if($('search').value.trim())search();else{$('catalog-note').textContent=kind==='anime'?'Поиск аниме через MyAnimeList':'Поиск фильмов и сериалов';}});
window.pickMovie=encoded=>{const m=[...results,...favorites].find(x=>x.id===decodeURIComponent(encoded));if(!m)return;$('player-title').textContent=m.title;$('watch').scrollIntoView({behavior:'smooth'});if(roomCode)sendSync();};
window.toggleFavorite=async encoded=>{
 const id=decodeURIComponent(encoded),m=[...results,...favorites].find(x=>x.id===id);if(!m)return;
 if(favorites.some(x=>x.id===id))favorites=favorites.filter(x=>x.id!==id);else favorites.unshift(m);
 if(user&&sb){const row={user_id:user.id,item_id:id,item:m};if(favorites.some(x=>x.id===id))await sb.from('favorites').upsert(row,{onConflict:'user_id,item_id'});else await sb.from('favorites').delete().eq('user_id',user.id).eq('item_id',id);}
 else localStorage.setItem('miuvia-favorites',JSON.stringify(favorites));
 renderFavorites();renderResults();
};
async function loadFavorites(){
 if(user&&sb){const {data,error}=await sb.from('favorites').select('item').eq('user_id',user.id).order('created_at',{ascending:false});if(!error)favorites=(data||[]).map(x=>x.item);}
 else{try{favorites=JSON.parse(localStorage.getItem('miuvia-favorites')||'[]');}catch{favorites=[];}}
 renderFavorites();renderResults();
}
function modal(open){$('auth-modal').hidden=!open;}
function authUI(){
 $('profile-open').textContent=user?(user.user_metadata?.nickname||user.email.split('@')[0]):'Войти';
 $('auth-title').textContent=user?'Твой профиль':(authMode==='login'?'Войти в Miuvia':'Создать аккаунт');
 $('auth-hint').textContent=user?`Ты вошла как ${user.email}`:'Войди, чтобы сохранять свою коллекцию на всех устройствах.';
 $('auth-form').hidden=!!user;$('auth-switch').hidden=!!user;$('signout').hidden=!user;
}
$('profile-open').onclick=()=>{authUI();modal(true);};
$('profile-open-2').onclick=()=>{authMode='signup';authUI();modal(true);};
$('modal-close').onclick=()=>modal(false);
$('auth-switch').onclick=()=>{authMode=authMode==='login'?'signup':'login';$('nickname-label').hidden=authMode!=='signup';authUI();$('nickname-label').hidden=authMode!=='signup';$('auth-message').textContent='';};
$('auth-form').onsubmit=async e=>{
 e.preventDefault();$('auth-message').textContent='';
 if(!sb){$('auth-message').textContent='Регистрация пока не настроена. Добавь ключи Supabase в public/config.js — инструкция в README.';return;}
 const email=$('auth-email').value.trim(),password=$('auth-password').value;
 let result;
 if(authMode==='signup')result=await sb.auth.signUp({email,password,options:{data:{nickname:$('auth-nickname').value.trim()||email.split('@')[0]}}});
 else result=await sb.auth.signInWithPassword({email,password});
 if(result.error){$('auth-message').textContent=result.error.message;return;}
 if(authMode==='signup'&&!result.data.session){$('auth-message').textContent='Проверь почту и подтверди регистрацию.';return;}
 user=result.data.user;await loadFavorites();authUI();$('auth-message').textContent='Готово!';setTimeout(()=>modal(false),700);
};
$('signout').onclick=async()=>{if(sb)await sb.auth.signOut();user=null;favorites=[];await loadFavorites();authUI();$('auth-message').textContent='Ты вышла из аккаунта.';};
if(sb){sb.auth.getSession().then(async({data})=>{user=data.session?.user||null;await loadFavorites();authUI();});sb.auth.onAuthStateChange(async(_event,session)=>{user=session?.user||null;await loadFavorites();authUI();});}
else{loadFavorites();authUI();$('catalog-note').textContent='Гостевой режим: добавь TMDB API key для поиска фильмов и сериалов';}

function connect(action,code){
 if(ws)ws.close();
 const protocol=location.protocol==='https:'?'wss':'ws';
 ws=new WebSocket(`${protocol}://${location.host}`);
 ws.onopen=()=>ws.send(JSON.stringify(action==='create'?{type:'create'}:{type:'join',code}));
 ws.onmessage=e=>{
  const m=JSON.parse(e.data);
  if(m.type==='created'||m.type==='joined'){
   roomCode=m.code;$('room-code').value=roomCode;$('room-status').classList.remove('error');
   $('room-status').textContent=`Комната ${roomCode} · участников: ${m.viewers}`;
   $('copy-invite').hidden=false;
   const s=m.state||{};if(s.title)$('player-title').textContent=s.title;
   if(s.videoUrl&&s.videoUrl!==videoUrl)loadVideo(s.videoUrl,false);
   if(s.currentTime&&$('video').src)$('video').currentTime=s.currentTime;
   if(s.playing)$('video').play().catch(()=>{});
  }
  if(m.type==='error'){$('room-status').textContent=m.message;$('room-status').classList.add('error');}
  if(m.type==='viewers')$('room-status').textContent=`Комната ${roomCode} · участников: ${m.viewers}`;
  if(m.type==='sync'){
   const s=m.state||{};remoteUpdate=true;
   if(s.title)$('player-title').textContent=s.title;
   if(s.videoUrl&&s.videoUrl!==videoUrl)loadVideo(s.videoUrl,false);
   const v=$('video');if(s.videoUrl&&v.src&&Math.abs(v.currentTime-s.currentTime)>2)v.currentTime=s.currentTime;
   if(s.playing)v.play().catch(()=>{});else v.pause();
   setTimeout(()=>remoteUpdate=false,300);
  }
  if(m.type==='chat')addChat(m.item.name,m.item.text);
 };
 ws.onclose=()=>{};
 ws.onerror=()=>{$('room-status').textContent='Не удалось подключиться. Обнови страницу и попробуй снова.';};
}
function send(x){if(ws&&ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(x));}
function sendSync(){
 const v=$('video');send({type:'sync',playing:!v.paused,currentTime:v.currentTime||0,title:$('player-title').textContent,videoUrl});
}
$('create-room').onclick=()=>connect('create');
$('join-room').onclick=()=>{const c=$('room-code').value.trim().toUpperCase();if(c.length!==6){$('room-status').textContent='Введи код из 6 символов.';return;}connect('join',c);};
$('copy-invite').onclick=async()=>{const link=`${location.origin}${location.pathname}?room=${roomCode}`;try{await navigator.clipboard.writeText(link);$('room-status').textContent='Ссылка скопирована — отправь её подруге!';}catch{$('room-status').textContent=`Код комнаты: ${roomCode}`;}};
const params=new URLSearchParams(location.search);if(params.get('room')){$('room-code').value=params.get('room').slice(0,6).toUpperCase();}
function loadVideo(url,announce=true){
 try{const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol))throw new Error();}catch{$('room-status').textContent='Нужна корректная ссылка на видео.';return;}
 videoUrl=url;const v=$('video');v.src=url;v.load();if(announce&&roomCode)sendSync();
}
$('load-video').onclick=()=>{const url=$('video-url').value.trim();if(!url)return;loadVideo(url);};
$('video').addEventListener('play',()=>{if(!remoteUpdate&&roomCode)sendSync();});
$('video').addEventListener('pause',()=>{if(!remoteUpdate&&roomCode)sendSync();});
$('video').addEventListener('seeked',()=>{if(!remoteUpdate&&roomCode)sendSync();});
$('video').addEventListener('timeupdate',()=>{if(!remoteUpdate&&roomCode){clearTimeout(syncTimer);syncTimer=setTimeout(sendSync,1200);}});
function addChat(name,text){const box=$('chat');const empty=box.querySelector('.chat-empty');if(empty)empty.remove();const p=document.createElement('p');p.className='chat-message';const b=document.createElement('b');b.textContent=name+': ';p.append(b,document.createTextNode(text));box.append(p);box.scrollTop=box.scrollHeight;}
$('send-chat').onclick=()=>{const text=$('chat-text').value.trim();if(!text||!roomCode)return;const name=user?.user_metadata?.nickname||user?.email?.split('@')[0]||'Гость';send({type:'chat',name,text});addChat('Ты',text);$('chat-text').value='';};
$('chat-text').addEventListener('keydown',e=>{if(e.key==='Enter')$('send-chat').click();});
$('menu').onclick=()=>{const nav=document.querySelector('.topbar nav');nav.style.display=nav.style.display==='flex'?'none':'flex';nav.style.position='absolute';nav.style.top='74px';nav.style.left='0';nav.style.right='0';nav.style.padding='18px 6%';nav.style.background='#100d18';nav.style.flexDirection='column';};
