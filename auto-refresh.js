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
  syncLabel.textContent='网页打开期间自动检查';
  syncDetail.textContent='关闭网页后持续更新，请使用本机完整版';
  if(catalog.isFile){
    syncLabel.innerHTML='<a href="http://127.0.0.1:8766/">打开本机完整版 ↗</a>';
    syncDetail.textContent='自动更新和历史对比请使用本机完整版';
  }
  let running=false;
  async function refreshVisibleList(){
    if(running || document.hidden)return;
    running=true;
    try{
      for(const artist of [...artists]){
        if(document.hidden)break;
        if(!artists.includes(artist))continue;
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
