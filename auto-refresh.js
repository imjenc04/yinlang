'use strict';
// A browser keeps its own list. Only send public names and canonical music URLs to localhost.
const localDashboard = ['127.0.0.1','localhost'].includes(location.hostname) && location.port==='8766';
const syncLabel = $('#sync-state');
const syncDetail = $('#sync-detail');
let boardId, lastRoster='', musicTime='', inProgress=false, needsSync=false, nextCheck=0;
const revisions = new Map();
const timeLabel = ms => new Date(ms).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
function identifyBoard() {
  let id=localStorage.getItem('yinlang-board-id');
  if(!/^[a-f0-9]{32}$/.test(id||'')){
    id=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
    localStorage.setItem('yinlang-board-id',id);
  }
  return id;
}
function registration(){
  return artists.map(a=>{
    const urls=[];
    for(const h of a.musicHome||[]){
      try{
        const link=catalog.home(h.url);
        if(link.id && !urls.includes(link.url))urls.push(link.url);
      }catch{}
    }
    return {id:a.id,name:a.name,urls:urls.slice(0,4)};
  });
}
function describeSync(state){
  const missing=state.failed;
  const date=state.next?timeLabel(state.next*1000):'';
  syncLabel.textContent=state.waiting?'正在检查全名单 · 剩余 '+state.waiting+' 位':
    state.count?'音乐每 6 小时 · 官微每小时 · '+state.count+' 位艺人':'添加艺人后自动更新';
  syncDetail.textContent=[
    state.last?'音乐检查 '+timeLabel(state.last*1000):'',
    state.waiting?'':date?'下次音乐检查 '+date:'',
    missing?missing+' 位待重试':'',
    state.musicError?'榜单或销量暂未更新':'',
    state.count?'本机登录且联网时运行':''
  ].filter(Boolean).join(' · ');
}
function updateMusic(music){
  if(!music?.checkedAt || music.checkedAt===musicTime) return false;
  musicTime=music.checkedAt;
  if(music.chartTime){
    data.metrics=data.metrics.filter(m=>m.platform!=='酷我音乐');
    data.sources=data.sources.filter(s=>s.platform!=='酷我音乐');
  }
  if(music.salesTime){
    data.sources=data.sources.filter(s=>!s.id.startsWith('qq-sales-leehom-'));
    data.metrics=data.metrics.filter(m=>m.metric!=='sales-come-what-may');
  }
  ingestMusic(music);
  return true;
}
async function pullUpdates(){
  if(!localDashboard) return;
  if(inProgress){needsSync=true;return;}
  inProgress=true;
  let delay=60000;
  try{
    boardId ||= identifyBoard();
    const roster=registration(), signature=JSON.stringify(roster);
    const payload={board:boardId,known:Object.fromEntries(revisions),musicTime};
    if(signature!==lastRoster)payload.artists=roster;
    const res=await fetch('/api/refresh',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload),signal:AbortSignal.timeout(12000),keepalive:signature.length<10000});
    if(!res.ok)throw Error();
    const state=await res.json();
    if(state.register){lastRoster='';needsSync=true;return;}
    lastRoster=signature;
    let changed=updateMusic(state.music);
    for(const [id,item] of Object.entries(state.changes)){
      const a=artists.find(x=>x.id===id);
      if(!a || pending.has(a.id))continue;
      revisions.set(id,item.revision||item.updated);
      const snapshot=item.snapshot;
      if(hasContent(snapshot) && matchProfile(a,snapshot) &&
         (!a.profileFetchedAt || Date.parse(snapshot.fetchedAt)>=Date.parse(a.profileFetchedAt))){
        attach(a,snapshot);
        changed=true;
      }
      if(snapshot?.official && a.snapshot && matchProfile(a,snapshot) && snapshot.official.checked>(a.snapshot.official?.checked||'')){
        attach(a,{...a.snapshot,official:snapshot.official});
        changed=true;
      }
      if(snapshot?.history?.length && a.snapshot && !a.snapshot.history?.length && matchProfile(a,snapshot)){
        a.snapshot.history=snapshot.history;
        changed=true;
      }
      const error=item.updated*1000>=Date.parse(a.profileFetchedAt||'1970-01-01')?item.error:'';
      if(a.autoError!==error){a.autoError=error;changed=true;}
    }
    if(changed){save();render();}
    describeSync(state);
    if(state.waiting || (state.last && Date.now()/1000-state.last<30))delay=5000;
    if(JSON.stringify(registration())!==signature)needsSync=true;
  }catch{
    syncLabel.textContent='后台暂未连接';
    syncDetail.textContent='保留上次资料，1 分钟后重新连接';
  }finally{
    inProgress=false;
    clearTimeout(nextCheck);
    nextCheck=setTimeout(pullUpdates,needsSync?100:delay);
    needsSync=false;
  }
}
function rosterChanged(){
  for(const id of revisions.keys())if(!artists.some(a=>a.id===id))revisions.delete(id);
  pullUpdates();
}
// Fetch a fixed public file. No names, personal roster or account IDs are sent.
let dailyTime = 0, nextDailyCheck = 0;
function dailyArtist(a) {
  return samples.find(item=>sameName(item.name,a.name) && matchProfile(a,item));
}

function mergeDaily(a,snapshot){
  const old=a.snapshot;
  if(!old){attach(a,snapshot);return;}
  const later=(x,y)=>x && (!y || Date.parse(x)>Date.parse(y));
  const keepEvents=later(old.eventsCheckedAt,snapshot.eventsCheckedAt);
  const history=combined([...(old.history||[]),...(snapshot.history||[])],x=>x.at)
    .sort((x,y)=>Date.parse(x.at)-Date.parse(y.at)).slice(-180);
  const profiles=snapshot.profiles.map(p=>{
    const saved=old.profiles.find(q=>q.platform===p.platform && q.id===p.id);
    if(!saved || !later(p.fetchedAt,saved.fetchedAt))return p;
    const merged={...p};
    for(const [key,time] of [['fans','fansTime'],['listeners','fansTime'],['hot','hotTime'],['tracks','tracksTime'],['releases','releaseTime']]){
      if(saved[key]!=null && later(saved[time]||saved.fetchedAt,p[time]||p.fetchedAt)){
        merged[key]=saved[key];
        merged[time]=saved[time]||saved.fetchedAt;
      }
    }
    return merged;
  });
  attach(a,{...snapshot,profiles,history,
    fetchedAt:later(old.fetchedAt,snapshot.fetchedAt)?old.fetchedAt:snapshot.fetchedAt,
    events:keepEvents?old.events:snapshot.events,
    eventsCheckedAt:keepEvents?old.eventsCheckedAt:snapshot.eventsCheckedAt});
}

async function readDaily(){
  const urls=[
    'https://raw.githubusercontent.com/imjenc04/yinlang/daily-data/daily.json',
    'https://api.github.com/repos/imjenc04/yinlang/contents/daily.json?ref=daily-data'
  ];
  for(const url of urls){
    try{
      const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-cache',
        headers:{Accept:'application/vnd.github.raw+json'},signal:AbortSignal.timeout(12000)});
      if(!response.ok)continue;
      const doc=await response.json();
      if(doc.version!==1 || !Date.parse(doc.checkedAt) || doc.artists.length!==9 ||
          !doc.music?.metrics || !doc.music?.sources || samples.length!==9)continue;
      const valid=samples.every(seed=>{
        const row=doc.artists.find(r=>r.name===seed.name);
        return hasContent(row) && Date.parse(row.fetchedAt) && row.profiles.length===seed.profiles.length &&
          seed.profiles.every(p=>row.profiles.some(q=>q.platform===p.platform && q.id===p.id && Date.parse(q.fetchedAt)));
      });
      if(valid){
        try{localStorage.setItem('yinlang-daily-v1',JSON.stringify(doc));}catch{}
        return doc;
      }
    }catch{}
  }
  const last=JSON.parse(localStorage.getItem('yinlang-daily-v1') || 'null');
  if(last?.version===1 && last.artists?.length===9)return {...last,cached:true};
  throw Error('暂时无法读取每日数据');
}

async function refreshDaily(){
  if(Date.now()<nextDailyCheck)return;
  syncLabel.textContent='正在检查预设艺人数据…';
  try{
    const doc=await readDaily();
    if(Date.parse(doc.checkedAt)>dailyTime){
      samples.splice(0,samples.length,...doc.artists);
      for(const a of artists){
        const sample=dailyArtist(a);
        if(sample)mergeDaily(a,sample);
      }
      updateMusic(doc.music);
      render();
      dailyTime=Date.parse(doc.checkedAt);
    }
    const stale=Date.now()-dailyTime>36*3600000;
    syncLabel.textContent=doc.cached?'暂时离线 · 上次记录':stale?'预设艺人数据待更新':'预设艺人 · 每日更新';
    const date=new Date(dailyTime).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
    syncDetail.textContent='最近检查 '+date+'（北京时间） · 已获取 '+doc.updated+'/9 位艺人的音乐资料 · 各项以标注时间为准';
    nextDailyCheck=Date.now()+(doc.cached?1:15)*60000;
  }catch{
    syncLabel.textContent='暂时无法读取每日更新';
    syncDetail.textContent='显示已有资料 · 各项以标注时间为准';
    nextDailyCheck=Date.now()+60000;
  }
}

if(localDashboard){
  pullUpdates();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)pullUpdates();});
  window.addEventListener('online',pullUpdates);
  window.addEventListener('pageshow',e=>{if(e.persisted)pullUpdates();});
  window.addEventListener('storage',e=>{
    if(e.key==='yinlang-roster-v1' && !dialog.open && e.newValue){
      try{
        const incoming=JSON.parse(e.newValue);
        if(incoming.map(a=>a.id).join('|')!==artists.map(a=>a.id).join('|'))location.reload();
      }catch{}
    }
  });
}else{
  syncLabel.textContent=catalog.isPages?'预设艺人 · 每日更新':'网页打开期间自动检查';
  syncDetail.textContent=catalog.isPages?'各项以标注时间为准':'关闭网页后持续更新，请使用本机完整版';
  if(catalog.isFile){
    syncLabel.innerHTML='<a href="http://127.0.0.1:8766/">打开本机完整版 ↗</a>';
    syncDetail.textContent='自动更新和历史对比请使用本机完整版';
  }
  let running=false;
  async function refreshVisibleList(){
    if(running || (document.hidden && (!catalog.isPages || dailyTime)))return;
    running=true;
    try{
      if(catalog.isPages)await refreshDaily();
      for(const artist of [...artists]){
        if(document.hidden)break;
        if(!artists.includes(artist) || (catalog.isPages && dailyArtist(artist)))continue;
        if(!artist.profileFetchedAt || Date.now()-Date.parse(artist.profileFetchedAt)>=21600000){
          await refreshMusic(artist);
        }
      }
    }finally{running=false;}
  }
  refreshVisibleList();
  setInterval(refreshVisibleList,1800000);
  document.addEventListener('visibilitychange',refreshVisibleList);
}
