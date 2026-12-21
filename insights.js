'use strict';
const insights=(()=>{
  const DAY=86400000, SP='Spotify', NET='网易云音乐', QQ='QQ音乐', AM='Apple Music';
  const prof=(a,k)=>a.snapshot?.profiles?.find(p=>p.platform===k);
  const profiles=a=>a.snapshot?.profiles||[];
  const fmt=n=>Number.isFinite(n)?n.toLocaleString('zh-CN'):'—';
  const sign=n=>(n>0?'+':'')+fmt(n);
  const when=t=>new Date(t).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  const date=t=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(t);
  const midnight=d=>Date.parse(d+'T00:00:00+08:00');
  const heading=(label,hint='')=>'<div class="section-heading"><h2>'+esc(label)+'</h2><span>'+esc(hint)+'</span></div>';
  const note=s=>'<p class="fine">'+esc(s)+'</p>';
  const box=s=>'<article class="box insight">'+s+'</article>';
  const key=p=>p.platform+'/'+p.id;
  const known=t=>Number.isSafeInteger(t)&&t>=0;
  const value=p=>p?.platform===SP?p.listeners:p?.fans;
  const fans=a=>[NET,QQ,SP].map(k=>prof(a,k)).filter(p=>known(value(p)));
  const tracks=a=>prof(a,NET)?.tracks||[];
  function cover(w){
    let src=safeURL(w.cover);
    if(src?.includes('mzstatic.com/'))src=src.replace('100x100bb.jpg','500x500bb.jpg');
    return src?'<img loading="lazy" class="cover" referrerpolicy="no-referrer" src="'+esc(src)+'" alt="">':'<span class="cover">♪</span>';
  }
  function points(a,k){
    return (a.snapshot?.history||[]).filter(r=>known(r.values[k])).map(r=>({x:Date.parse(r.at),y:r.values[k]}));
  }
  function nearest(a,k,x){
    return points(a,k).filter(r=>Math.abs(r.x-x)<=7*3600000).sort((u,v)=>Math.abs(u.x-x)-Math.abs(v.x-x))[0];
  }
  function change(a,k,y,at,d){
    const then=Date.parse(at)-d*DAY,base=nearest(a,k,then);
    if(!base){
      const first=points(a,k)[0];
      const missing=first?Math.ceil((first.x-then)/DAY):d;
      return missing>0?'还需约 '+Math.min(d,missing)+' 天':'同期缺测';
    }
    const n=y-base.y;
    return '<span class="'+(n>0?'up':n<0?'down':'')+'" title="对比 '+when(base.x)+' · '+fmt(base.y)+'">'+sign(n)+(base.y?' ('+(n*100/base.y).toFixed(2)+'%)':'')+'</span>';
  }
  function stats(a){
    let html=fans(a).map(p=>{
      const at=p.fansTime||p.fetchedAt;
      return '<article class="metric" data-site="'+esc(p.platform)+'"><div class="metric-name">'+external(p.url,p.platform)+'<small>'+(p.platform===SP?'月听众':'粉丝')+'</small></div><div class="value">'+fmt(value(p))+'</div>'+
        [7,30].map(d=>'<div class="delta"><b>'+d+' 天</b><span>'+change(a,key(p),value(p),at,d)+'</span></div>').join('')+
        '<small class="stamp">'+(at!==a.profileFetchedAt?'沿用 ':'')+when(at)+'</small></article>';
    }).join('');
    const other=new Map();
    for(const m of metricsFor(a)){
      if(['followers','listeners'].includes(m.metric) && fans(a).some(p=>p.platform===m.platform))continue;
      const k=m.metric+m.platform,old=other.get(k);
      if(!old||String(sourceTime(sourceFor(old)))<String(sourceTime(sourceFor(m))))other.set(k,m);
    }
    $('#metrics').innerHTML=html||(!other.size?note('未取得可核对的人数。可在数据来源打开平台原页。'):'');
    const extras=[...other.values()].map(m=>'<button class="extra" data-source="'+esc(m.sourceId)+'"><small>'+esc(m.platform)+' · '+esc(m.label)+' ↗</small><b>'+esc(m.displayValue)+'</b><small>'+esc(m.chartDate||dateLabel(sourceFor(m)))+'</small></button>').join('');
    return extras?'<div class="extras">'+extras+'</div>':'';
  }
  function sorted(map){return Object.entries(map).sort((u,v)=>v[1]-u[1]);}
  function aggregate(rows,field){
    const map={};
    for(const row of rows)for(const [k,n] of Object.entries(row[field]||{}))map[k]=(map[k]||0)+n;
    return sorted(map);
  }
  function mix(a){
    const apple=prof(a,AM), rows=(apple?.releases||[]).filter(t=>t.genre&&midnight(t.date)<=Date.now());
    const map={};
    for(const t of rows)map[t.genre]=(map[t.genre]||0)+1;
    return {rows,genres:sorted(map)};
  }
  function meter(label,n,max,tail){
    return '<div class="meter"><div><span>'+label+'</span><strong>'+esc(tail||fmt(n))+'</strong></div><i><b style="width:'+Math.min(100,n*100/(max||1))+'%"></b></i></div>';
  }
  function overlaps(a){
    const byTitle=new Map();
    for(const p of profiles(a))for(const t of (p.hot||[]).slice(0,10)){
      const id=catalog.compact(t.name);
      if(!byTitle.has(id))byTitle.set(id,{name:t.name,sites:new Set()});
      byTitle.get(id).sites.add(p.platform);
    }
    return [...byTitle.values()].filter(x=>x.sites.size>1).sort((a,b)=>b.sites.size-a.sites.size);
  }
  function focus(a){
    const shared=overlaps(a), topics=aggregate(tracks(a),'topics'),{genres,rows}=mix(a);
    const sp=prof(a,SP), hits=sp?.hot?.filter(t=>known(t.plays))||[];
    const cards=[];
    const growth=fans(a).map(p=>{
      const base=nearest(a,key(p),Date.parse(p.fansTime||p.fetchedAt)-7*DAY);
      return base?.y?{p,rate:(value(p)/base.y-1)*100}:null;
    }).filter(Boolean);
    const diff=growth.filter(x=>x.p.platform!==SP).sort((x,y)=>y.rate-x.rate);
    if(diff.length===2)cards.push(['增长',diff.map(x=>x.p.platform+' 近 7 天粉丝变化 '+x.rate.toFixed(2)+'%').join('，')+'。可对照同期发歌和演出安排。','events']);
    if(shared.length)cards.push(['选歌','《'+shared[0].name+'》出现在 '+[...shared[0].sites].join('、')+' 的热门前十中。可用这首歌串联新作试听。','songs']);
    if(topics[0]?.[1]>=3)cards.push(['内容',topics[0][1]+' 条抽样评论提到「'+topics[0][0]+'」相关词。可围绕这一主题试发一条短视频。','audience']);
    if(hits.length>1){
      const top=[...hits].sort((x,y)=>y.plays-x.plays)[0], sum=hits.reduce((n,t)=>n+t.plays,0);
      if(sum)cards.push(['曲库','《'+top.name+'》占 Spotify 所列 '+hits.length+' 首热门曲目累计播放的 '+(100*top.plays/sum).toFixed(1)+'%。可搭配另一首歌测试导流效果。','songs']);
    }
    if(genres.length)cards.push(['曲风','Apple Music 近期 '+rows.length+' 首有分类的作品中，'+genres[0][1]+' 首标为「'+genres[0][0]+'」。可对照近期选曲方向。','audience']);
    if(!cards.length && a.profileSummary)cards.push(['简介',a.profileSummary,'sources']);
    return cards.length?'<article class="brief"><div class="brief-title">A&R <span>观察</span></div><div>'+cards.slice(0,3).map(([k,v,to])=>'<button data-jump="'+to+'"><b>'+k+'</b><span>'+esc(v)+'</span><em>↗</em></button>').join('')+'</div></article>':'';
  }
  function overview(a){
    const extra=stats(a);
    $('#profile-card').innerHTML=focus(a)+extra;
    const seen=new Set();
    const works=worksFor(a).filter(w=>{
      const id=catalog.compact(w.name);
      if(!w.date||midnight(w.date)>Date.now()||seen.has(id))return false;
      seen.add(id);
      return true;
    }).slice(0,14);
    const shelf=$('#latest-release');
    shelf.hidden=!works.length;
    shelf.innerHTML='<div class="section-heading"><h2>近期发行</h2><button class="source-link" data-jump="songs">全部作品 ↗</button></div><div class="shelf">'+works.map(w=>'<a target="_blank" rel="noopener noreferrer" href="'+esc(safeURL(w.links?.[0]?.url)||safeURL(w.url)||safeURL(sourceFor(w)?.url)||'#')+'">'+cover(w)+'<b>'+esc(w.name)+'</b><small>'+esc(w.date)+'</small></a>').join('')+'</div>';
    $('#music-platforms').innerHTML=profiles(a).map(p=>{
      const isApple=p.platform===AM,list=isApple?p.releases:p.hot;
      if(!list?.length)return '';
      return box('<div class="section-heading"><h2>'+esc(p.platform)+'</h2>'+external(p.url,'主页')+'</div>'+
        note((isApple?'近期发行':p.platform===SP?'热门歌曲 · 累计播放':'热门歌曲')+' · '+when((isApple?p.releaseTime:p.hotTime)||p.fetchedAt))+
        list.slice(0,5).map((t,i)=>'<div class="song-line"><small>0'+(i+1)+'</small>'+external(t.url,t.name)+'<strong>'+esc(isApple?t.date:known(t.plays)?fmt(t.plays):'')+'</strong></div>').join(''));
    }).join('');
  }
  function table(cols,rows){
    return '<div class="table-scroll"><table><thead><tr>'+cols.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  }
  function median(ns){
    if(!ns.length)return null;
    const a=[...ns].sort((x,y)=>x-y),i=Math.floor(a.length/2);
    return (a[i]+a[a.length-1-i])/2;
  }
  function frequency(p){
    const dates=[...new Set((p?.releases||[]).map(r=>r.date).filter(d=>midnight(d)<=Date.now()))].sort().reverse();
    const gap=median(dates.slice(1).map((d,i)=>(midnight(dates[i])-midnight(d))/DAY));
    return {dates,gap};
  }
  function windowGrowth(a,t,d){
    if(!t.date)return '无日期';
    const start=midnight(t.date),end=start+d*DAY;
    const k='c/'+t.id,begin=points(a,k).find(r=>r.x>=start&&r.x<=start+7*3600000);
    if(!begin)return start>Date.now()?'未发行':'首日缺测';
    if(end>Date.now())return '观察中';
    const finish=nearest(a,k,end);
    return finish?'<span title="'+when(begin.x)+' 至 '+when(finish.x)+'">'+sign(finish.y-begin.y)+'</span>':'缺测';
  }
  function lifecycle(a,t,at){
    const k='c/'+t.id,now=Date.parse(at),week=nearest(a,k,now-7*DAY),prior=nearest(a,k,now-14*DAY);
    const age=(now-midnight(t.date))/DAY;
    if(age>=0 && age<=30)return '发行首月';
    if(!week||!prior)return '积累中';
    const inc=t.total-week.y, prev=week.y-prior.y;
    if(inc>prev&&inc>0)return age>=180?'旧作讨论回升':'讨论加快';
    return inc===prev?'持平':'增量放缓';
  }
  function performance(a){
    const net=prof(a,NET),at=net?.tracksTime||net?.fetchedAt,rows=tracks(a),hot=rows.filter(t=>t.rank).sort((x,y)=>y.total-x.total);
    const sum=hot.reduce((n,t)=>n+t.total,0),cross=overlaps(a);
    const sp=prof(a,SP),streams=(sp?.hot||[]).filter(t=>known(t.plays));
    const cards=[];
    if(hot.length>1&&sum)cards.push(box(heading('热门歌曲的评论分布','网易云音乐')+
      hot.map(t=>meter(external(t.url,t.name),t.total,sum,fmt(t.total)+' · '+(100*t.total/sum).toFixed(1)+'%')).join('')+
      note('取热门前五中读到的 '+hot.length+' 首，合计 '+fmt(sum)+' 条累计评论。占比仅针对这组歌曲。')));
    if(streams.length){
      const total=streams.reduce((n,t)=>n+t.plays,0);
      cards.push(box(heading('热门歌曲的播放分布',SP)+streams.map(t=>meter(external(t.url,t.name),t.plays,total,fmt(t.plays)+(total?' · '+(100*t.plays/total).toFixed(1)+'%':''))).join('')+note('所列歌曲累计播放。发行时间不同，累计数不代表近期增速。')));
    }
    let out='<div class="grid-two">'+cards.join('')+'</div>';
    if(cross.length)out+=box(heading('跨平台热门交集','每个平台最多取前 10 首')+cross.map(x=>'<div class="song-line"><b>'+esc(x.name)+'</b><small>'+esc([...x.sites].join(' · '))+'</small></div>').join('')+note('按歌名匹配，同名作品可能有不同版本。'));
    if(rows.length){
      const ordered=[...rows].sort((x,y)=>(y.date||'').localeCompare(x.date||''));
      out+=box(heading('单曲评论变化','网易云音乐 · '+when(at))+
        table(['歌曲 / 专辑发行日','累计评论','近 7 天','首 24h','首 7 天','首 30 天','阶段'],ordered.map(t=>[external(t.url,t.name)+'<small>'+esc(t.date||'')+'</small>',fmt(t.total),change(a,'c/'+t.id,t.total,at,7),...[1,7,30].map(d=>windowGrowth(a,t,d)),lifecycle(a,t,at)]))+
        note('追踪热门前五及最近两张发行各至多两首。首发窗口以专辑发行日北京时间零点为参考，比较最初 7 小时内的首次记录和截止点附近的评论净变化。首日缺测无法回溯。')+
        note('近 7 天与前一周相比，超过 180 天的作品若评论净增为正且高于前一周，标为旧作讨论回升。'));
      const groups=[true,false].map(c=>rows.filter(t=>t.collab===c));
      if(groups.every(g=>g.length))out+=box(heading('合作与独唱','网易云音乐 · 当前抽样')+
        table(['署名','样本数','累计评论中位数'],groups.map((g,i)=>[i?'单人署名':'多人署名',g.length,fmt(median(g.map(t=>t.total)))]))+
        note('仅比较本次收录歌曲。发行时间与曝光不同，无法从差异推断合作带来的增量。'));
    }
    if(streams.length)out+=box(heading('热门歌曲播放增量','Spotify · '+when(sp.hotTime||sp.fetchedAt))+
      table(['歌曲','累计播放','近 24h','近 7 天','近 30 天'],streams.map(t=>[external(t.url,t.name),fmt(t.plays),...[1,7,30].map(d=>change(a,'s/'+t.url.split('/').pop(),t.plays,sp.hotTime||sp.fetchedAt,d))])));
    const gaps=profiles(a).filter(p=>p.releases?.length).map(p=>{
      const {dates,gap}=frequency(p);
      return [external(p.url,p.platform),dates[0]||'—',dates.length,gap==null?'—':gap+' 天'];
    });
    if(gaps.length)out+=box(heading('发行节奏','按平台最近收录的作品')+table(['平台','最近发行','不同发行日','间隔中位数'],gaps)+note('同一天的多首新歌算一次。网易云按专辑，QQ 音乐和 Apple Music 按歌曲，各平台目录长度不同。'));
    $('#performance').innerHTML=out;
  }
  function audience(a){
    const rows=tracks(a),topics=aggregate(rows,'topics'),moods=aggregate(rows,'mood'),n=rows.reduce((s,t)=>s+t.sample,0);
    const {genres,rows:genreRows}=mix(a),net=prof(a,NET);
    let out=heading('听众在讨论什么','本机关键词统计');
    if(n){
      out+=box('<div class="sample-head"><div><strong>'+fmt(n)+'</strong> 条评论</div><span>网易云音乐 · '+rows.filter(t=>t.sample).length+' 首歌 · '+when(net.tracksTime||net.fetchedAt)+'</span></div>'+
        note('每首最多取平台本次返回的 30 条公开评论，不保存用户名或评论原文。每条可命中多个主题，同一主题只计一次。')+
        '<div class="grid-two"><div><h3>讨论主题</h3>'+topics.map(([k,v])=>meter(esc(k),v,n,v+' 条')).join('')+(topics.length?'':note('未命中当前主题词。'))+'</div>'+
        '<div><h3>表达倾向</h3>'+moods.map(([k,v])=>meter(esc(k),v,n,v+' 条')).join('')+
        note('按「喜欢」「好听」「失望」「跑调」等词计数，混合、反讽或语义不明时可能误判。样本无法代表所有听众。')+'</div></div>');
      out+=box(heading('逐曲反馈','点击歌名查看原评论区')+table(['歌曲','样本量','最常出现的主题','正向词','负向词'],rows.map(t=>[external(t.url,t.name),t.sample,sorted(t.topics).slice(0,2).map(([k,v])=>esc(k)+' '+v).join(' · ')||'—',t.mood['正向词']||0,t.mood['负向词']||0])));
    }else out+=note('暂无可核对的评论样本。不会据此猜测听众年龄、性别或地区。');
    if(genres.length)out+=box(heading('近期作品的曲风','Apple Music · '+genreRows.length+' 首有分类的作品')+genres.map(([k,v])=>meter(esc(k),v,genreRows.length,v+' 首')).join('')+note('按平台曲风标签计数，仅用于分析选曲方向。听众实际偏好还需结合收听数据。'));
    const shared=overlaps(a);
    if(shared.length)out+=box(heading('不同平台共同热门的歌')+note(shared.slice(0,5).map(x=>'《'+x.name+'》').join('、')+'出现在多个平台的热门前十，可作为跨平台试听歌单候选。'));
    $('#audience-content').innerHTML=out;
  }
  let peerId;
  function comparison(a){
    const others=artists.filter(x=>x.id!==a.id);
    const b=others.find(x=>x.id===peerId)||others[0];
    if(!b){$('#compare').innerHTML=empty('再添加一位艺人','加入观察名单后即可比较同一平台的表现。');return;}
    const pair=[a,b],rows=[];
    for(const site of [NET,QQ,SP]){
      const p=pair.map(x=>prof(x,site));
      if(!p.some(x=>known(value(x))))continue;
      const label=site+(site===SP?' 月听众':' 粉丝');
      const max=Math.max(...p.map(x=>value(x)||0));
      rows.push([label,...p.map(x=>known(value(x))?meter(external(x.url,when(x.fansTime||x.fetchedAt)),value(x),max):'—')]);
      for(const d of [7,30])rows.push([site+' · '+d+' 天净变化',...p.map((x,i)=>known(value(x))?change(pair[i],key(x),value(x),x.fansTime||x.fetchedAt,d):'—')]);
    }
    for(const site of [AM,NET,QQ]){
      const gaps=pair.map(x=>frequency(prof(x,site)).gap);
      if(gaps.some(g=>g!=null))rows.push([site+' · 发行间隔中位数',...gaps.map(g=>g==null?'—':g+' 天')]);
    }
    for(const site of [NET,SP])rows.push([site+' · 热门前五'+(site===NET?'评论':'播放')+'中位数',...pair.map(x=>{
      const values=site===NET?tracks(x).filter(t=>t.rank).map(t=>t.total):(prof(x,SP)?.hot||[]).slice(0,5).map(t=>t.plays);
      return values.length===5?fmt(median(values)):'—';
    })]);
    $('#compare').innerHTML='<div class="section-heading"><h2>'+esc(a.name)+' <small>VS</small></h2><select aria-label="选择对标艺人" id="peer">'+others.map(x=>'<option value="'+esc(x.id)+'" '+(b===x?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></div>'+
      box(table(['同平台比较',a.name,b.name],rows)+note('条形长度按同一行较大值计算。粉丝、月听众和播放各自独立。破折号表示缺少可比记录。'));
    $('#peer').onchange=e=>{peerId=e.target.value;comparison(a);};
  }
  function impact(a){
    const events=(data.events||[]).filter(e=>e.artistId===a.id&&e.date&&['ended','listed','announced'].includes(e.status)&&e.url);
    const dates=[...events.map(e=>[e.date,e.city+' · '+e.title]),...worksFor(a).filter(w=>w.date).map(w=>[w.date,'发行 · '+w.name])];
    const rows=[];
    for(const [d,title] of dates){
      const t=midnight(d);
      if(!(t<=Date.now()))continue;
      for(const p of fans(a)){
        const [pre,mid,post]=[-7,0,7].map(n=>nearest(a,key(p),t+n*DAY));
        if(pre&&mid&&post)rows.push([esc(d)+'<small>'+esc(title)+'</small>',esc(p.platform),sign(mid.y-pre.y),sign(post.y-mid.y)]);
      }
    }
    $('#impact').innerHTML=box(heading('演出与发行前后','各 7 天')+(rows.length?table(['事件','平台','之前净变化','之后净变化'],rows):note('暂时没有前后各 7 天记录完整的场次或发行。开始追踪前的历史数据不会补估。'))+note('以事件日期零点为界，比较各平台粉丝或 Spotify 月听众的净变化。同期变化不能证明因果。未官宣线索不计入。'));
  }
  let last='';
  function draw(a){
    const ap=prof(a,AM);
    $('#artist-sub').textContent=[ap?.genre||a.tagline,profiles(a).length?profiles(a).length+' 个音乐平台':''].filter(Boolean).join('  /  ');
    $('#hero-photo').onclick=()=>portraits.open(a);
    overview(a);performance(a);audience(a);comparison(a);impact(a);
    $('#source-content').insertAdjacentHTML('afterbegin',heading('音乐平台与统计口径')+note('所有时间以北京时间为准。'+(catalog.isPages?'预设艺人每天检查一次，未取得的数据沿用上次记录。':'本机服务每 6 小时检查音乐资料，平台可能延迟。')+'变化值只使用目标时刻前后 7 小时内最近一次成功记录。粉丝数不跨平台相加。')+
      (a.profileNote?note(a.profileNote):'')+(a.profileSummary?'<details><summary>艺人简介</summary>'+note(a.profileSummary)+'</details>':''));
    if(last!==a.id&& !matchMedia('(prefers-reduced-motion: reduce)').matches){
      for(const el of document.querySelectorAll('.hero-avatar, #artist-title, #metrics .value'))el.animate?.([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'translateY(0)'}],{duration:360,easing:'ease-out'});
    }
    last=a.id;
  }
  return {draw,cover};
})();
