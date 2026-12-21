'use strict';
const bulletins=(()=>{
  let filter='全部',artistId='',limit=8;
  const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
  const stamp=x=>x?x.slice(0,16).replace('T',' '):'';
  const link=(url,label)=>external(url,label);
  function group(rows){
    const map=new Map();
    for(const e of rows){
      const id=[e.city,e.title,e.url,e.status].join('|');
      if(!map.has(id))map.set(id,{...e,dates:[]});
      const days=map.get(id).dates;
      if(!days.includes(e.date))days.push(e.date);
    }
    return [...map.values()];
  }
  function calendar(e){
    const months=new Map();
    for(const d of [...e.dates].sort()){
      const m=d.slice(0,7);
      if(!months.has(m))months.set(m,[]);
      months.get(m).push(String(Number(d.slice(-2))));
    }
    return [...months].map(([m,days])=>m.slice(0,4)+' 年 '+Number(m.slice(-2))+' 月 '+days.join('、')+' 日').join('<br>');
  }
  function showCard(e){
    const past=e.date<today(),alert=e.status==='review',state=alert?'需核对变动':past?'已结束':e.date===today()?'今天':e.status==='listed'?'日历收录':'已官宣';
    return '<article class="show-card '+(alert?'review':past?'archive':'')+'"><div class="show-top"><b>'+esc(e.city)+'</b><span>'+state+'</span></div><h3>'+esc(e.title)+'</h3><div class="dates">'+calendar(e)+'</div>'+
      (e.venue?'<div class="venue">'+esc(e.venue)+'</div>':'')+(e.note&&e.status!=='listed'?'<p>'+esc(e.note)+'</p>':'')+
      '<div class="byline">'+link(e.url,e.sourceLabel||'来源')+'<small>'+esc(e.published?e.published+' 发布':'')+'</small></div></article>';
  }
  function message(p){
    return '<article class="post"><div class="post-info"><b>'+esc(p.kind)+'</b><small>'+esc(p.published)+'</small></div><p>'+esc(p.text)+'</p><div class="byline"><span>'+esc(p.role)+' · '+esc(p.author)+'</span>'+link(p.url,'原文')+'</div></article>';
  }
  function draw(a){
    if(artistId!==a.id){filter='全部';artistId=a.id;limit=8;}
    const news=a.snapshot?.official||{},posts=news.posts||[],accounts=news.sources||[];
    const rows=(data.events||[]).filter(e=>e.artistId===a.id&&/^\d{4}-\d\d-\d\d$/.test(e.date));
    const sorted=rows.sort((a,b)=>a.date.localeCompare(b.date));
    const upcoming=group(sorted.filter(e=>e.date>=today()));
    const old=group(sorted.filter(e=>e.date<today()).reverse());
    const groups=[...new Set(posts.map(p=>p.kind))];
    if(!groups.includes(filter))filter='全部';
    const recent=posts.filter(p=>Date.now()-Date.parse(p.published.slice(0,10)+'T00:00:00+08:00')<31*86400000);
    const time=news.checked?stamp(news.checked):'';
    const warning=accounts.filter(x=>!x.ok);
    const heading=(h,r)=>'<div class="section-heading"><h2>'+esc(h)+'</h2><span>'+esc(r)+'</span></div>';
    const archive='<details class="news-archive"><summary>历史场次 · '+old.reduce((n,x)=>n+x.dates.length,0)+' 场</summary><div class="show-grid">'+old.map(showCard).join('')+'</div></details>';
    const active=upcoming.length?'<div class="show-grid">'+upcoming.map(showCard).join('')+'</div>':'<p class="fine">当前来源没有已核对的后续场次。</p>';
    const sources=accounts.length?'<div class="account-row">'+accounts.map(s=>link(s.url,s.name+(s.ok?'':' · 待重试'))).join('')+'</div>':'<p class="fine">暂未匹配可核实的艺人或工作室官微。</p>';
    const collapsed=$('#event-content details')?.open && $('#event-content').dataset.artist===a.id;
    $('#event-content').dataset.artist=a.id;
    $('#event-content').innerHTML=heading('演出日历','按演出日期排列')+active+(old.length?archive:'')+
      '<div class="news-head">'+heading('官方动态',time?'最近检查 '+time:'')+sources+
      (warning.length?'<p class="fine">部分来源本次未能更新，已保留上次成功记录。</p>':'')+
      (posts.length&&!recent.length?'<p class="fine">近 30 天未读到相关动态，以下为较早记录。</p>':'')+
      (posts.length?'<div class="chips">'+['全部',...groups].map(g=>'<button data-kind="'+esc(g)+'" aria-pressed="'+(filter===g)+'">'+esc(g)+'</button>').join('')+'</div>':'')+'</div><div id="posts"></div>';
    if(collapsed && $('#event-content details'))$('#event-content details').open=true;
    function list(){
      const filtered=posts.filter(p=>filter==='全部'||filter===p.kind);
      $('#posts').innerHTML=filtered.slice(0,limit).map(message).join('')+
        (filtered.length>limit?'<button id="more-news">显示更多动态</button>':'')+
        (posts.length?'<p class="fine">按发帖时间排列，展示节选。同一账号同日同类动态只展示一条。分类由本地关键词生成，以原文为准。</p>':'');
      $('#event-content').querySelectorAll('[data-kind]').forEach(btn=>{
        btn.setAttribute('aria-pressed',String(btn.dataset.kind===filter));
        btn.onclick=()=>{filter=btn.dataset.kind;limit=8;list();};
      });
      if($('#more-news'))$('#more-news').onclick=()=>{limit+=8;list();};
    }
    list();
    const highlights=upcoming.length||recent.length;
    $('#overview-events').innerHTML=highlights?'<div class="section-heading"><h2>行程与动态</h2><button class="source-link" data-jump="events">查看全部 ↗</button></div><div class="show-grid">'+
      upcoming.slice(0,1).map(showCard).join('')+recent.slice(0,upcoming.length?1:2).map(message).join('')+'</div>':'';
    if(accounts.length)$('#source-content').insertAdjacentHTML('beforeend','<h3>官微与演出官网</h3>'+accounts.map(s=>'<article class="screenshot-source">'+link(s.url,s.role+' · '+s.name)+'<p class="fine">'+esc(s.ok?'读取于 '+stamp(s.checked):'暂未更新'+(s.lastGood?' · 上次成功 '+stamp(s.lastGood):''))+'</p></article>').join('')+'<p class="fine">仅收录可核对的账号。动态与场次均可点击查看来源。官微页面可能延迟，图片中的日期不会自动识别。</p>');
  }
  return {draw};
})();
