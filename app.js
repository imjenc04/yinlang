'use strict';
const $=s=>document.querySelector(s);
const data=window.YINLANG_DATA||{artists:[],sources:[],metrics:[],works:[]};
function restoreImportedData(){try{const saved=JSON.parse(localStorage.getItem('yinlang-imported-v1')||'{}');for(const source of saved.sources||[])if(source?.id&&!data.sources.some(x=>x.id===source.id))data.sources.push(source);for(const work of saved.works||[])if(work?.artistId&&!data.works.some(x=>`${x.artistId}|${x.sourceId}|${x.name}`===`${work.artistId}|${work.sourceId}|${work.name}`))data.works.push(work);for(const metric of saved.metrics||[])if(metric?.artistId&&!data.metrics.some(x=>`${x.artistId}|${x.sourceId}|${x.metric}`===`${metric.artistId}|${metric.sourceId}|${metric.metric}`))data.metrics.push(metric);}catch{}}
restoreImportedData();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeURL=s=>{try{const u=new URL(s);return u.protocol==='https:'?u.href:null;}catch{return null;}};
const safeAsset=s=>typeof s==='string'&&/^(screenshots|assets)\/[a-zA-Z0-9_./-]+$/.test(s)&&!s.includes('..')?s:null;
let artists=data.artists.map(a=>({...a})),current='chace',view='overview',toastTimer;
try{let saved=JSON.parse(localStorage.getItem('yinlang-screenshot-artists'));if(!Array.isArray(saved)){saved=JSON.parse(localStorage.getItem('yinlang-v3'));}if(Array.isArray(saved)){for(const a of saved){if(typeof a.id==='string'&&typeof a.name==='string'&&!artists.some(x=>x.id===a.id||x.name===a.name))artists.push({...a});}}}catch{}
try{const roster=JSON.parse(localStorage.getItem('yinlang-roster-v1'));if(Array.isArray(roster))artists=roster.filter(a=>a&&typeof a.id==='string'&&typeof a.name==='string').map(a=>({...data.artists.find(x=>x.id===a.id),...a}));}catch{}
try{const selected=localStorage.getItem('yinlang-current-v1');if(artists.some(a=>a.id===selected))current=selected;}catch{}
if(!artists.some(a=>a.id===current))current=artists[0]?.id;
const active=()=>artists.find(a=>a.id===current);
const sourcesFor=a=>data.sources.filter(s=>s.artistId===a.id);
const sourceFor=r=>data.sources.find(s=>s.id===r.sourceId);
const metricsFor=a=>data.metrics.filter(r=>r.artistId===a.id&&r.platform!=='微博'&&sourceFor(r)?.artistId===a.id);
const dateLabel=s=>s?.kind==='web'?new Date(s.fetchedAt).toLocaleString('zh-CN',{hour12:false}):(s?.capturedAt||'日期未提供');
const sourceTime=s=>s?.kind==='web'?s.fetchedAt:(s?.capturedAt||'');
function notify(s){$('#toast').textContent=s;$('#toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').style.display='none',4000);}
function avatar(a,cls='avatar'){const path=safeAsset(a.photo)||safeURL(a.photo);return path?`<img class="${cls}" src="${esc(path)}" data-fallback="${esc(JSON.stringify(a.alternatives||[]))}" style="object-position:${esc(a.photoPosition||'50% 50%')}" alt="${esc(a.name)}来源头像" referrerpolicy="no-referrer">`:`<span class="${cls}">${esc(a.name.slice(0,1))}</span>`;}
document.addEventListener('error',e=>{if(e.target.tagName==='IMG'){
const fallback=JSON.parse(e.target.dataset.fallback||'[]');
if(fallback.length){e.target.src=fallback.shift();e.target.dataset.fallback=JSON.stringify(fallback);return;}
const span=document.createElement('span');span.className=e.target.className;span.textContent=e.target.alt.slice(0,1)||'♪';if(e.target.className==='hero-avatar')$('#photo-note').textContent='来源头像暂时无法加载';e.target.replaceWith(span);}},true);
function empty(title,copy){return `<div class="empty"><span>◎</span><h3>${esc(title)}</h3><p>${esc(copy)}</p></div>`;}
function renderList(){const q=$('#search').value.trim().toLocaleLowerCase();$('#count').textContent=artists.length;$('#artists').innerHTML=artists.filter(a=>a.name.toLocaleLowerCase().includes(q)).map(a=>`<button class="artist ${a.id===current?'selected':''}" data-artist="${esc(a.id)}" aria-pressed="${a.id===current}">${avatar(a)}<span><b>${esc(a.name)}</b><small>${esc(a.tagline||'艺人档案')}</small></span></button>`).join('')||'<p class="help">没有匹配的艺人，可以添加新艺人。</p>';}
function render(){const a=active();renderList();
$('#hero-photo').disabled=!a;$('#delete-artist').disabled=!a;$('#refresh-public').disabled=!a||pending.has(a.id);
if(!a){$('#artist-title').textContent='添加第一位艺人';$('#artist-sub').textContent='建立你的音乐观察列表';$('#hero-photo').innerHTML='';$('#photo-note').innerHTML='';$('#connection').hidden=true;$('#notice').hidden=true;for(const id of ['profile-card','metrics','music-platforms','latest-release','song-content','audience-content','source-content','event-content','overview-events','compare','performance','impact'])$('#'+id).innerHTML='';showView(view);return;}
$('#artist-title').textContent=a.name;$('#artist-sub').textContent=a.tagline||'艺人看板';$('#hero-photo').innerHTML=avatar(a,'hero-avatar');$('#photo-note').innerHTML='';$('#connection').hidden=true;const loading=pending.has(a.id);
$('#notice').hidden=!loading&&!a.publicError&&!a.autoError;
$('#notice').textContent=loading?'正在检索 '+a.name+' 的音乐资料和演出记录…':a.publicError||a.autoError||'';
$('#refresh-public').textContent=loading?'正在更新…':'更新数据';
renderWorks();renderSources();insights.draw(a);bulletins.draw(a);showView(view);}
function worksFor(a) {
  const rows=data.works.filter(w=>w.artistId===a.id && sourceFor(w)?.artistId===a.id);
  const liveNames=new Set(rows.filter(w=>w.generated).map(w=>catalog.compact(w.name)));
  const unique=new Map();
  for(const w of rows){
    if(!w.generated&&liveNames.has(catalog.compact(w.name)))continue;
    const key=catalog.compact(w.name)+'|'+(w.date||'');
    const previous=unique.get(key);
    unique.set(key,previous ? {...previous,cover:previous.cover||w.cover,credits:previous.credits||w.credits,genre:previous.genre||w.genre,links:combined([...(previous.links||[]),...(w.links||[])],l=>l.platform)} : w);
  }
  return [...unique.values()].sort((x,y)=>(y.date||'').localeCompare(x.date||''));
}
const external=(url,label)=>safeURL(url)?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`:'';
function renderWorks(){const artist=active(),works=worksFor(artist);$('#song-content').innerHTML=works.length?works.map((w,i)=>`<article class="release">${insights.cover(w)}<div><small>${esc(w.date||'发行日期未确认')} · ${esc(w.type)}</small><h3>${esc(w.name)}</h3><p>${esc([w.details,w.credits,w.genre].filter(Boolean).join(' · '))}</p><div class="release-links">${(w.links||[]).map(l=>external(l.url,l.platform)).join('')}<button class="source-link" data-source="${esc(w.sourceId)}">发行来源 ↗</button></div></div></article>`).join(''):artist?.profileSummary?`<div class="profile-summary"><h3>主页资料摘要</h3><p>${esc(artist.profileSummary)}</p>${(artist.musicHome||[]).map(x=>external(x.url,`${x.platform}主页`)).join(' · ')}</div>`:empty('暂无可核对的作品资料','可以先从艺人主页打开作品列表。');}
function showView(v){view=v;document.querySelectorAll('.panel').forEach(el=>el.hidden=el.id!==v);document.querySelectorAll('[data-view]').forEach(el=>{el.classList.toggle('active',el.dataset.view===v);el.setAttribute('aria-current',el.dataset.view===v?'page':'false');});}
$('#search').oninput=renderList;document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>showView(b.dataset.view));document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>document.getElementById(b.dataset.close).close());
$('#manage').onclick=()=>showView('sources');$('#show-sources').onclick=()=>showView('sources');

function ingestMusic(payload){for(const source of payload.sources||[]){if(!data.sources.some(s=>s.id===source.id))data.sources.push(source);}for(const metric of payload.metrics||[]){if(!data.metrics.some(m=>m.sourceId===metric.sourceId&&m.metric===metric.metric&&m.artistId===metric.artistId))data.metrics.push(metric);}}
ingestMusic(window.YINLANG_MUSIC||{});
let deleteTarget=null;
$('#delete-artist').onclick=()=>{deleteTarget=current;$('#delete-copy').textContent='将 '+active().name+' 从看板移除，之后可以通过添加艺人重新加入。';$('#delete-dialog').showModal();};
$('#confirm-delete').onclick=()=>{const removed=artists.find(a=>a.id===deleteTarget);for(const key of ['sources','metrics','events','works'])data[key]=(data[key]||[]).filter(r=>r.artistId!==deleteTarget||!r.generated);artists=artists.filter(a=>a.id!==deleteTarget);if(current===deleteTarget)current=artists[0]?.id;save();rosterChanged();$('#delete-dialog').close();render();notify('已删除 '+(removed?.name||'艺人'));};
const samples = window.YINLANG_EXAMPLES || [];
const sameName = (a,b) => catalog.compact(a)===catalog.compact(b);
const getSample = query=>samples.find(s=>query.url ? s.profiles.some(p=>{
  try{return catalog.home(p.url).url===query.url;}catch{return false;}
}) : sameName(s.name,query.name));
const hasContent = snapshot => snapshot?.profiles?.some(p=>p.hot?.length || p.releases?.length || p.fans>0 || Number.isInteger(p.listeners));
const combined = (list,key) => Array.from(new Map(list.map(item=>[key(item),item])).values());

function attach(a, snapshot) {
  const old = a.snapshot;
  const profiles = snapshot.profiles.map(p=>{
    const prev = old?.profiles?.find(x=>x.platform===p.platform && x.id===p.id);
    const updated = {...p, fetchedAt:p.fetchedAt || snapshot.fetchedAt};
    if(prev && Date.parse(prev.fetchedAt)>Date.parse(updated.fetchedAt))return prev;
    if(prev?.hot?.length && !p.hot?.length){
      updated.hot=prev.hot;
      updated.hotTime=prev.hotTime || prev.fetchedAt;
    }
    if(prev && !Number.isSafeInteger(p.comments) && Number.isSafeInteger(prev.comments) &&
       updated.hot?.[0]?.url===prev.hot?.[0]?.url){
      updated.comments=prev.comments;
      updated.commentsTime=prev.commentsTime || prev.fetchedAt;
    }
    if (prev && !Number.isSafeInteger(p.fans) && Number.isSafeInteger(prev.fans)) {
      updated.fans=prev.fans;
      updated.fansTime=prev.fansTime || prev.fetchedAt;
    }
    if (prev && !p.releases?.length && prev.releases?.length) {
      updated.releases=prev.releases;
      updated.releaseTime=prev.releaseTime || prev.fetchedAt;
    }
    if(prev?.tracks?.length && !p.tracks?.length){
      updated.tracks=prev.tracks;
      updated.tracksTime=prev.tracksTime||prev.fetchedAt;
    }
    return updated;
  });
  for(const p of old?.profiles || []) {
    if (!profiles.some(x=>x.platform===p.platform)) profiles.push(p);
  }
  const today = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  const retained=(old?.events||[]).filter(e=>!snapshot.eventsCheckedAt || e.date<today);
  const events = combined([...retained,...(snapshot.events||[])],e=>e.url);
  const official=[old?.official,snapshot.official].filter(Boolean).sort((x,y)=>String(y.checked).localeCompare(String(x.checked)))[0];
  if(official && old?.official && official!==old.official){
    const retained=old.official.shows.filter(x=>x.date<today);
    official.shows=combined([...retained,...official.shows],e=>e.city+'|'+e.date);
  }
  a.snapshot = {...snapshot,official,history:snapshot.history||old?.history||[],profiles,events,eventsCheckedAt:snapshot.eventsCheckedAt || old?.eventsCheckedAt,research:snapshot.research?.resultCount?snapshot.research:old?.research};
  a.musicHome = profiles.map(({platform,url})=>({platform,url}));
  a.profileFetchedAt = snapshot.fetchedAt;
  a.publicError='';
  a.autoError='';
  a.research = a.snapshot.research || a.research;
  const photos = [a.id==='ouyang' && a.localPhoto, ...(a.id==='chace'?['网易云音乐','Spotify','QQ音乐']:['Spotify','网易云音乐','QQ音乐']).map(k=>profiles.find(p=>p.platform===k)?.photo), a.localPhoto, a.photo];
  [a.photo,...a.alternatives]=[...new Set(photos.filter(x=>safeAsset(x)||safeURL(x)))];
  const bio = profiles.find(p=>p.bio)?.bio || '';
  a.profileSummary = bio.split(/(?<=[。！？])|\n/)[0].slice(0,160);
  const original = data.artists.find(x=>x.id===a.id);
  a.tagline = original?.tagline || profiles.find(p=>p.genre)?.genre || profiles.map(p=>p.platform).join(' / ');
  a.profileNote = (snapshot.notes || []).join('。');
  for(const k of ['metrics','works','sources','events']) {
    data[k]=(data[k]||[]).filter(x=>!(x.artistId===a.id && x.generated));
  }
  const add=(k,row)=>data[k].push({...row,artistId:a.id,generated:true});
  const releases = new Map();
  for(const p of profiles) {
    const id='lookup-'+a.id+'-'+p.platform+'-'+p.id;
    const source = (suffix,label,url,note,fetchedAt=p.fetchedAt)=>{
      add('sources',{id:id+suffix,kind:'web',platform:p.platform,label,url,fetchedAt,note});
      return id+suffix;
    };
    const main = source('','艺人主页',p.url,p.platform==='Spotify'?'月听众和热门曲目累计播放来自艺人页。':p.platform==='Apple Music'?'发行目录、署名与曲风来自 Apple Music · '+(p.country||'hk').toUpperCase():'艺人主页与音乐平台粉丝记录。各平台人数不合计。');
    if(p.tracks?.length)source('-tracks','评论统计',p.url,'公开评论计数及关键词抽样。各首原始链接见听众洞察。',p.tracksTime||p.fetchedAt);
    const metric = (metric,label,value,sourceId=main)=>{
      if(Number.isSafeInteger(value) && value>=0) add('metrics',{platform:p.platform,metric,label,value,displayValue:value.toLocaleString('zh-CN'),sourceId});
    };
    metric('listeners','月听众',p.listeners);
    metric('followers','音乐平台粉丝',p.fans,p.fansTime?source('-fans','上次粉丝记录',p.url,'本次暂未取得新粉丝数。',p.fansTime):main);
    if (p.hot?.length && Number.isSafeInteger(p.comments)) {
      const song=p.hot[0];
      metric('comments','《'+song.name+'》评论',p.comments,source('-comments',song.name+' · 评论区',song.url,'作品评论总数，含重复发言。',p.commentsTime||p.fetchedAt));
    }
    const releaseSource=p.releaseTime ? source('-previous','上次发行记录',p.releases[0].url,'本次未能读取发行目录。',p.releaseTime) : main;
    for(const w of p.releases || []) {
      if(!w.name || !safeURL(w.url) || !/^\d{4}-\d\d-\d\d$/.test(w.date)) continue;
      const key=catalog.compact(w.name)+'|'+w.date;
      const recordSource=w.observedAt && w.observedAt!==p.fetchedAt
        ? source('-album-'+w.albumId,'上次发行记录',w.url,'沿用上次核对的专辑资料。',w.observedAt)
        : releaseSource;
      if(!releases.has(key)) releases.set(key,{...w,links:[],sourceId:recordSource});
      for(const field of ['cover','credits','genre'])if(!releases.get(key)[field])releases.get(key)[field]=w[field];
      const row=releases.get(key);
      if(!row.links.some(l=>l.platform===p.platform)) row.links.push({platform:p.platform,url:w.url});
    }
  }
  for(const row of releases.values()) add('works',row);
  const officialShows=official?.shows||[];
  for(const event of officialShows)add('events',event);
  for(const event of events){
    if(!officialShows.some(x=>x.date===event.date&&x.city===event.city))add('events',event);
  }
}

function save() {
  try {
    const roster=artists.map(({id,name,snapshot,publicUid,publicName,photo,tagline,musicHome,profileSummary,research,audience})=>
      snapshot ? {id,name,snapshot:{...snapshot,history:snapshot.history?.slice(-180)}} : {id,name,publicUid,publicName,photo,tagline,musicHome,profileSummary,research,audience});
    localStorage.setItem('yinlang-roster-v1',JSON.stringify(roster));
    localStorage.setItem('yinlang-current-v1',current||'');
    $('#save-status').textContent='已保存到当前浏览器';
  } catch {
    $('#save-status').textContent='当前浏览器未能保存，关闭后可能丢失';
  }
}

function renderSources(){
  const a=active(), sources=sourcesFor(a).filter(s=>s.platform!=='微博');
  const entries=combined(sources.sort((a,b)=>String(sourceTime(a)).localeCompare(String(sourceTime(b)))),s=>s.generated?s.id:s.url||s.id);
  const row=(title,url,note,id='')=>'<article class="screenshot-source" id="source-'+esc(id)+'"><div class="section-heading"><h2>'+esc(title)+'</h2>'+external(url,'打开来源')+'</div><small class="help">'+esc(note)+'</small></article>';
  const leads=(a.research?.sections || []).flatMap(s=>s.results||[]);
  $('#source-content').innerHTML=entries.map(s=>row(s.platform+' · '+s.label,s.url,dateLabel(s)+'  '+(s.note||''),s.id)).join('')+
    (a.snapshot?.eventsCheckedAt?'<p class="help">演出日历核对于 '+esc(new Date(a.snapshot.eventsCheckedAt).toLocaleString('zh-CN'))+'</p>':'')+
    (a.snapshot?.events||[]).map(e=>row('Songkick · '+e.title,e.url,e.date)).join('')+
    (leads.length?'<h3>待核实网页</h3>'+combined(leads,r=>r.url).map(r=>row(r.title,r.url,r.domain+' · '+(a.research.fetchedAt||''))).join(''):'') || empty('暂无来源','点击更新数据重试。');
}

const pending=new Set();
const dialog=$('#artist-dialog'), form=$('#artist-form');
let request, linkMode=false;
function mode(link){
  linkMode=link;
  $('#name-mode').hidden=link;
  $('#link-mode').hidden=!link;
  $('#artist-query').disabled=link;
  $('#music-home-url').disabled=!link;
  $('#music-home-url').required=link;
  $('#link-error').hidden=true;
  document.querySelectorAll('[data-add-mode]').forEach(b=>{
    const selected=(b.dataset.addMode==='link')===link;
    b.classList.toggle('active',selected);
    b.setAttribute('aria-pressed',String(selected));
  });
  $(link?'#music-home-url':'#artist-query').focus();
}
function busy(value){
  form.setAttribute('aria-busy',String(value));
  $('#lookup-progress').hidden=!value;
  $('#resolve-music-home').disabled=value;
  $('#resolve-music-home').textContent=value?'正在整理…':'检索并添加';
  document.querySelectorAll('[data-add-mode]').forEach(b=>b.disabled=value);
  $('#artist-query').readOnly=$('#music-home-url').readOnly=value;
}
function queryFor(a){
  const url=a.snapshot?.profiles?.[0]?.url || a.musicHome?.[0]?.url;
  if(url) {
    try{return {url:catalog.home(url).url};}catch{}
  }
  return {name:a.name};
}
function matchProfile(a,result){
  const links=(a.snapshot?.profiles||a.musicHome||[]).map(h=>{
    try{return catalog.home(h.url);}catch{return null;}
  }).filter(Boolean);
  if(result.profiles.some(p=>links.some(h=>h.platform===p.platform && h.id===p.id))) return true;
  if(!sameName(a.name,result.name) || links.length)return false;
  return true;
}
async function fetchProfile(query,controller){
  const timeout=setTimeout(()=>controller.abort(),48000);
  try{
    const result=await catalog.find(query,controller.signal);
    if(!result.name || !hasContent(result)) throw Error('未查到足够的音乐资料，请换一个艺人主页重试。');
    return result;
  }catch(e){
    if(controller.signal.aborted) throw Error('检索超时，请稍后重试。');
    throw e;
  }finally{clearTimeout(timeout);}
}
function activate(a){
  current=a.id;
  view='overview';
  $('#search').value='';
  save();
  render();
  if(innerWidth<701) $('main').scrollIntoView({behavior:'smooth'});
}
function addResult(result,query,offline=false) {
  let artist=artists.find(a=>matchProfile(a,result));
  if(!artist) {
    const seed=data.artists.find(a=>!artists.some(x=>x.id===a.id)&&matchProfile(a,result));
    const primary=result.profiles[0];
    artist={...seed,id:seed?.id || primary.platform+'-'+primary.id,name:result.name};
    artists.push(artist);
  }
  const sample=getSample(query);
  if(sample && !artist.snapshot && matchProfile({...artist,musicHome:sample.profiles},result)) attach(artist,sample);
  attach(artist,result);
  artist.publicError=offline?'暂时无法实时检索，已显示上次保存的音乐资料。':'';
  activate(artist);
  rosterChanged();
  dialog.close();
  form.reset();
  notify((offline?'已打开保存的资料 · ':'已整理 ')+artist.name+' · '+worksFor(artist).length+' 项作品');
}
form.onsubmit=async e=>{
  e.preventDefault();
  if(request) return;
  const error=$('#link-error');
  error.hidden=true;
  let query;
  try{
    query=linkMode?{url:catalog.home($('#music-home-url').value).url}:{name:$('#artist-query').value.trim()};
    if(!query.name && !query.url) throw Error('请输入艺人名称。');
  }catch(e){error.textContent=e.message;error.hidden=false;return;}
  const controller=new AbortController();
  request=controller;
  busy(true);
  $('#progress-copy').textContent='正在匹配艺人、读取粉丝数和发行记录…';
  const timer=setTimeout(()=>$('#progress-copy').textContent='正在等待音乐平台和演出来源返回结果…',4000);
  try {
    let result,offline=false;
    try {result=await fetchProfile(query,controller);}
    catch(e){
      if(request!==controller) return;
      const previous=artists.find(a=>query.name?sameName(a.name,query.name):a.snapshot?.profiles.some(p=>p.url===query.url));
      result=previous?.snapshot || getSample(query);
      if(!hasContent(result)) throw e;
      offline=true;
    }
    if(request===controller && dialog.open) addResult(result,query,offline);
  }catch(e){
    error.textContent=e.message || '暂时没找到有效作品或指标，请稍后重试。';
    error.hidden=false;
  }finally{
    clearTimeout(timer);
    if(request===controller){request=null;busy(false);}
  }
};
dialog.addEventListener('close',()=>{request?.abort();request=null;busy(false);});
document.querySelectorAll('[data-add-mode]').forEach(b=>b.onclick=()=>mode(b.dataset.addMode==='link'));
$('#add').onclick=()=>{dialog.showModal();mode(linkMode);};
$('#local-link').hidden=!(catalog.isFile||catalog.isPages);
$('#service-mode').textContent=catalog.isPages?'静态版 · QQ 音乐直连':catalog.isFile?'本地文件 · 完整检索请打开「启动音浪.command」':'跨平台检索 · 无需登录';
document.addEventListener('click',e=>{
  const jump=e.target.closest('[data-jump]');
  if(jump)showView(jump.dataset.jump);
  const b=e.target.closest('[data-source]');
  if(b){
    showView('sources');
    document.getElementById('source-'+b.dataset.source)?.scrollIntoView({behavior:'smooth'});
  }
});
async function refreshMusic(a,explicit=false){
  if(!a || pending.has(a.id)) return;
  if(!explicit && hasContent(a.snapshot) && Date.now()-Date.parse(a.profileFetchedAt)<900000) return;
  const before=a.snapshot;
  pending.add(a.id);
  a.publicError='';
  render();
  try{
    const query=queryFor(a);
    if(catalog.isPages) {
      const q=a.snapshot?.profiles.find(p=>p.platform==='QQ音乐');
      if(q) query.url=q.url;
      else if(query.url){delete query.url;query.name=a.name;}
    }
    const result=await fetchProfile(query,new AbortController());
    if(!artists.includes(a) || a.snapshot!==before) return;
    if(!matchProfile(a,result)) throw Error('返回的艺人身份与原档案不一致，请粘贴艺人主页重新检索。');
    attach(a,result);
    save();
    if(explicit) rosterChanged();
    if(explicit && a===active())notify('已更新 '+a.name+' 的音乐资料。');
  }catch(e){
    if(a.snapshot===before) a.publicError=(hasContent(a.snapshot)?'保留上次资料。':'')+e.message;
  }finally{
    pending.delete(a.id);
    if(active()===a)render();
  }
}
$('#artists').onclick=e=>{
  const b=e.target.closest('[data-artist]');
  if(!b) return;
  current=b.dataset.artist;
  view='overview';
  save();
  render();
  if(!hasContent(active()?.snapshot))refreshMusic(active());
};
$('#refresh-public').onclick=()=>refreshMusic(active(),true);
for(const a of artists){
  const sample=getSample({name:a.name});
  const snapshot=sample && matchProfile(a,sample) && (!hasContent(a.snapshot)||Date.parse(sample.fetchedAt)>Date.parse(a.snapshot.fetchedAt))?sample:a.snapshot;
  if(sample&&snapshot!==sample&&matchProfile(a,sample)&&!snapshot?.profiles?.some(p=>p.platform==='Spotify'))attach(a,sample);
  if(snapshot) attach(a,sample?.official && matchProfile(a,sample) && !snapshot.official ? {...snapshot,official:sample.official}:snapshot);
}
if (!localStorageRosterExists()) {
  for(const sample of samples){
    if(artists.some(a=>matchProfile(a,sample))) continue;
    const first=sample.profiles[0];
    const artist={id:first.platform+'-'+first.id,name:sample.name};
    artists.push(artist);
    attach(artist,sample);
  }
}
function localStorageRosterExists(){
  try{return Boolean(localStorage.getItem('yinlang-roster-v1'));}catch{return true;}
}
render();
if(active() && !hasContent(active().snapshot)) refreshMusic(active());
