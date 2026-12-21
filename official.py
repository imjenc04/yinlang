"""Read verified public feeds without logins. Separate publishing dates from performances."""
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import date, datetime, timezone, timedelta
from html import unescape
import re
import unicodedata
from functools import lru_cache
from platforms import mapping

CN=timezone(timedelta(hours=8))
BASE='https://www.sina.cn'
JVR='https://www.jvrmusic.com/activity/list/1150822038412333056?lang=zh_CN'
# Cross-checked ID, displayed account and verification description on Sina.
ACCOUNTS={
 '王力宏':[('5171260598','王力宏工作室','工作室','王力宏工作室'),('1793285524','王力宏','本人','歌手导演演员王力宏')],
 '欧阳娜娜':[('5943076204','歐陽娜娜Nana工作室','工作室','歐陽娜娜官方工作室'),('2687827715','歐陽娜娜Nana','本人','大提琴演奏家')],
 '汪苏泷':[('5523180767','汪苏泷Studio','工作室','汪苏泷工作室'),('1625646585','汪苏泷','本人','歌手')],
 '单依纯':[('6026098745','单依纯官方工作室','工作室','单依纯工作室'),('5598574734','单依纯','本人','歌手')],
 '周杰伦':[('5948281315','杰威尔音乐官方微博','公司','杰威尔音乐官方微博')],
 '陈奕迅':[('7366658201','所长背后','巡演官微','陈奕迅 Fear and Dreams'),('2247657845','陳奕迅所長','本人','歌手陈奕迅')],
 '丁世光':[('1093345840','丁世光','本人','歌手/制作人'),('6363102567','月球唱片','公司','月球公司官方微博')],
 'Chace':[('3623041885','Chace','本人','音乐制作人')],
 'Laufey':[('7751606407','Laufey_Music','本人','中冰混血女歌手')]
}
# Reviewed schedules. Some pages truncate dates or only publish them in images.
def dated(name, city, venue, title, issuer, post, posted, days, note=''):
    return [dict(title=title,city=city,venue=venue,date=d,status='announced',sourceLabel=issuer,
                 url=BASE+'/news/detail/'+post+'.html',published=posted,note=note) for d in days.split()]

def dates(month,days):
    return ' '.join(month+'-%02d'%int(n) for n in days.split())

SHOWS={
 '欧阳娜娜':[
  *dated('欧阳娜娜','成都','成都金融城演艺中心','Playlist 嘉年华演唱会','歐陽娜娜Nana工作室','5346314519055863','2026-09-23','2026-10-31'),
  *dated('欧阳娜娜','南京','南京奥体中心国缘V9体育馆','Playlist 嘉年华演唱会','歐陽娜娜Nana工作室','5361160092124691','2026-11-03','2026-11-28'),
  *dated('欧阳娜娜','深圳','深圳湾体育中心“春茧”体育馆','Playlist 嘉年华 · 跨年特别场','歐陽娜娜Nana工作室','5374229894661561','2026-12-09','2026-12-31','12 月 9 日工作室公布已售罄')],
 '王力宏':[
  *dated('王力宏','温州','温州奥林匹克体育中心体育场','最好的地方 Ⅱ · 世界巡回演唱会','王力宏工作室','5365906586730725','2026-11-16',dates('2026-12','4 5 6')),
  *dated('王力宏','深圳','深圳大运中心体育场','最好的地方 Ⅱ · 世界巡回演唱会','王力宏工作室','5373482738385805','2026-12-07','2027-01-16 2027-01-17')],
 '单依纯':dated('单依纯','北京','国家体育馆','纯妹妹 2.0 演唱会','单依纯官方工作室','5376024070065338','2026-12-14',dates('2026-12','18 19 20')),
 'Chace':dated('Chace','澄迈','','漓岛音乐节 III','Chace','5361584877602990','2026-11-04','2026-12-18'),
 '丁世光':dated('丁世光','佛山','','7 时代音乐现场','丁世光','5334699078583639','2026-08-22','2026-09-27'),
 '汪苏泷':[
  *dated('汪苏泷','深圳','深圳大运中心体育场','明日世界 · 世界巡回演唱会','汪苏泷Studio','5372387567604891','2026-12-04',
         dates('2026-12','25 26 27 31')+' '+dates('2027-01','1 2'),'12 月 4 日工作室公布六场预售售罄'),
  *dated('汪苏泷','厦门','厦门奥体中心白鹭体育场','明日世界 · 厦门收官站','汪苏泷Studio','5378185685893300','2026-12-20',dates('2027-01','22 23 24'),'19:00 开演')],
 '陈奕迅':dated('陈奕迅','香港','香港演艺学院歌剧院','Recording Sessions with Mr. Eason Chan','所长背后','5374910004464421','2026-12-11',
         ' '.join([dates('2026-12','12 13 16 17 19 20 23 24 26 27'),dates('2027-01','6 7 9 10 23 24 27 28 30 31'),dates('2027-02','12 13 16 17 19 20')]),'20:00 开演')
}
TYPES=[
 ('重要通知',r'延期|取消演出|演出取消|改期|改址|退票|辟谣|声明|场地变更|暂停演出'),
 ('票务',r'开票|售罄|售票|预售|加场|開票|抢票|門票|票务|观演须知|入场须知'),
 ('品牌与周边',r'周边|代言|品牌|联名款|快闪|合作伙伴|品牌大使|代言人|乐高玩家|品牌挚友'),
 ('节目与舞台',r'声生不息|综艺|节目|播出|卫视|晚会|春晚|盛典|歌手20\d\d|直拍|舞台|播客|专访|录制|录音|Recording Sessions|花絮|彩排'),
 ('作品',r'新歌|新曲|新单曲|单曲|歌曲|新作|发行|上新|发布|上线|专辑|黑胶|作词|作曲|录音室|音源|MV\b|studio live|音乐录像|OST\b|首唱'),
 ('演出',r'演唱[会會]|音乐[会节]|音樂[會節]|巡演|巡回|演出|开唱|开演|音乐现场|音樂現場|concert|tour\b'),
 ('荣誉',r'颁奖|获奖|荣获|入围|最佳|奖项|提名|格莱美'),
 ('其他动态',r'红毯|封面|见面会|杂志|周年|活动|出道|公益|时装|公开行程|電影|电影|电视剧|庆典|收官')]
def category(body):
    if re.search('荣获|获奖|最佳.{0,10}(歌手|单曲|专辑)|入围|提名',body):
        return '荣誉'
    if re.search('QQ音乐.{0,25}网易云音乐|新歌发布|新专辑上线',body):
        return '作品'
    return next((kind for kind,pat in TYPES if re.search(pat,body,re.I)),None)

def clean(raw):
    return ' '.join(unescape(re.sub(r'<[^>]+>',' ',raw)).replace('\u200b','').replace('\ufeff','').split())

def summary(body):
    text=re.sub(r'https?://\S+|#[^#]{1,25}\[超话\]#|@[\w-]+','',body)
    text=re.sub(r'#([^#]+)#',r' \1 ',text)
    text=re.sub(r'(?:QQ音乐|网易云音乐|酷我音乐|酷狗音乐|咪咕音乐)\s*[:：]\s*',' ',text)
    text=' '.join(text.split()).strip(' ,，!！。·')
    if not re.search(r'[a-zA-Z\u4e00-\u9fff]{2}',text):
        return ''
    return text[:65].rstrip()+('…' if len(text)>65 else '')

def feed(read,name,account):
    uid,author,role,verify=account
    url=BASE+'/media/'+uid
    page=read(url,'html')
    head,_,body=page.partition('<div class="feed">')
    tag=re.search(r'<div class="tags">\s*<span>([^<]+)',head)
    badge='yellow-v' if role=='本人' else 'blue-v'
    if ('<title>'+author+'的微博_新浪新闻</title>' not in head or not tag or
        verify not in clean(tag[1]) or 'class="verify '+badge+'"' not in head):
        raise ValueError('认证信息未匹配')
    now=datetime.now(CN)
    posts=[]
    # Parse each post independently. A pinned item need not be the newest.
    for part in body.split('class="post-link"')[1:]:
        mid=re.match(r'\s+href="/news/detail/(\d+)\.html"',part)
        stamp=re.search(r'class="time">(\d{4}-\d\d-\d\d \d\d:\d\d)',part)
        author_tag=re.search(r'class="uname">([^<]+)',part)
        content=re.search(r'class="post-text">([\s\S]*?)</div>',part)
        if not mid or not stamp or not content or not author_tag or clean(author_tag[1])!=author:
            continue
        try:
            when=datetime.fromisoformat(stamp[1]).replace(tzinfo=CN)
        except ValueError:
            continue
        if when>now or (now-when).days>250:
            continue
        text=clean(content[1]).split('//@')[0]
        if role=='公司' and name not in text:
            continue
        kind=category(text)
        if not kind or not summary(text):
            continue
        posts.append(dict(id=mid[1],author=author,role=role,published=stamp[1],kind=kind,
                          url=BASE+'/news/detail/'+mid[1]+'.html',text=summary(text),_body=text))
    if 'class="post-link"' not in body:
        raise ValueError('动态页未读到内容')
    return sorted(posts,key=lambda p:p['published'],reverse=True)

@lru_cache(maxsize=128)
def schedule_text(read,url,uid,posted,hour):
    page=read(url,'html')
    match=re.search(r'<article class="article-content">\s*<p>([\s\S]*?)</p>',page)
    if not match or ('weibo.com/u/'+uid+'"') not in page.replace('\\','') or posted[2:]+'</span>' not in page:
        return ''
    return clean(match[1]).split('//@')[0]

def extract(post,name):
    """Only explicit, complete performance dates and a venue. Ignore sale times."""
    body=unicodedata.normalize('NFKC',post['_body'])
    if re.search(r'取消|改期|延期|暂缓|另行通知|待定|回顾|辟谣|变更',body):
        return []
    venue=re.search(r'演出(?:地点|场馆|场地)\s*:?\s*([\u4e00-\u9fffA-Za-z0-9·“”()]{3,35}(?:剧院|体育场|体育馆|音乐厅|中心|会馆|公园|剧场))',body)
    times=re.search(r'演出(?:时间|日期)\s*:?\s*((?:20\d\d)[^🎫#🏟📍⏰]{5,120})',body)
    if not venue or not times:
        return []
    city=re.search(r'(北京|上海|深圳|成都|广州|重庆|天津|温州|佛山|厦门|武汉|南京|杭州|长沙|香港|澳门|台北|苏州|西安|青岛|沈阳|宁波|合肥|郑州|济南|福州|南昌|南宁|昆明|太原|大连|贵阳|哈尔滨|无锡|海口|三亚)',venue[1])
    if not city:
        return []
    section=re.split(r'票价|预售|开售|开票|售票|预约|演出地点|场地',times[1])[0]
    title=re.search(r'[「《]([^》」]{2,30})[」》]',body)
    shows=[]
    for y,m,d,last in re.findall(r'(20\d\d)[年/.-](\d{1,2})[月/.-](\d{1,2})(?:日?[-至~—](\d{1,2}))?(?:日|\s|$)',section.strip()):
        if not int(d)<=int(last or d)<=int(d)+6:
            continue
        for day in range(int(d),int(last or d)+1):
            try:
                event=date(int(y),int(m),day)
            except ValueError:
                continue
            if not 0<=(event-date.fromisoformat(post['published'][:10])).days<470:
                continue
            shows.append(dict(title=(title[1] if title else name)+' · 演出',city=city[1],venue=venue[1],
                              date=event.isoformat(),published=post['published'][:10],url=post['url'],
                              sourceLabel=post['author'],status='announced',note='从官微的演出时间及场馆字段提取'))
    return shows

def jvr(read):
    page=read(JVR,'html')
    rows=[]
    for block in page.split('<div class="item">')[1:]:
        stamp=re.search(r'class="pub-date" data-value="([^"]+)"',block)
        if not stamp:
            continue
        day=datetime.fromisoformat(re.sub(r'\.\d{7}', '',stamp[1])).astimezone(CN).date().isoformat()
        for title in re.findall(r'<p class="title concert">([^<]+)</p>',block):
            name=clean(title)
            if name.startswith(('周杰伦','周杰倫')):
                rows.append(dict(title=name,city=name.split()[-1],venue='',date=day,url=JVR,status='announced',
                                 sourceLabel='杰威尔音乐官网',note='官网当月活动行程'))
    if 'calendar-header' not in page or not rows:
        raise ValueError()
    return rows

def discover(read,name):
    from public_search import _search_one
    results=_search_one('site:www.sina.cn/media/ "'+name+'工作室" 的微博')['results']
    ids=[m[1] for x in results if (m:=re.fullmatch(r'https://www\.sina\.cn/media/(\d{5,15})/?',x['url']))]
    accounts=[]
    for uid in ids[:3]:
        page=read(BASE+'/media/'+uid,'html')
        title=re.search(r'<title>([^<]+)的微博_新浪新闻</title>',page)
        tag=re.search(r'<div class="tags">\s*<span>([^<]+)',page)
        if not title or not tag:
            continue
        if title[1] in [name+'工作室',name+'Studio',name+'官方工作室'] and re.fullmatch(re.escape(name)+r'(官方)?工作室(官方微博)?',tag[1]):
            accounts.append((uid,title[1],'工作室',tag[1]))
        elif title[1]==name and name in tag[1] and re.search('歌手|音乐人|音乐制作人',tag[1]):
            accounts.append((uid,name,'本人',tag[1]))
    return accounts

def official(read,name,homes):
    ref=mapping(homes)
    name=ref[0] if ref else name
    accounts=ACCOUNTS.get(name,[]) if ref else discover(read,name)
    jobs={}
    sources=[]
    posts=[]
    events={}
    checked=datetime.now(CN).isoformat(timespec='seconds')
    with ThreadPoolExecutor(max_workers=3) as pool:
        for account in accounts:
            uid,label,role,_=account
            jobs[pool.submit(feed,read,name,account)]=(label,role,BASE+'/media/'+uid)
        if ref and name=='周杰伦':
            jobs[pool.submit(jvr,read)]=('杰威尔音乐','官网',JVR)
        for job,(label,role,url) in jobs.items():
            ok=job.exception() is None
            sources.append(dict(name=label,role=role,url=url,ok=ok,checked=checked))
            if not ok:
                continue
            if url==JVR:
                for item in job.result():
                    events[item['city'],item['date']]=item
            else:
                posts.extend(job.result()[:45])
        expanded={}
        pinned={e['url'] for e in SHOWS.get(name,[])}
        for p in sorted(posts,key=lambda x:x['published'],reverse=True):
            if p['url'] in pinned or not re.search('演出时间|演出地点|演出日期|开票|预售时间|正式官宣|公布场次|巡演日程',p['_body']):
                continue
            uid=next(a[0] for a in accounts if a[1]==p['author'])
            hour=datetime.now(CN).strftime('%Y%m%d%H')
            expanded[pool.submit(schedule_text,read,p['url'],uid,p['published'],hour)]=p
            if len(expanded)>=3:
                break
        for job,p in expanded.items():
            if not job.exception() and job.result():
                p['_body']=job.result()
    posts.sort(key=lambda x:x['published'],reverse=True)
    for post in posts:
        for item in extract(post,name):
            events.setdefault((item['city'],item['date']),item)
    if ref:
        for item in SHOWS.get(name,[]):
            events[item['city'],item['date']]=item
    changes=[p for p in posts if p['kind']=='重要通知']
    for k,row in list(events.items()):
        change=next((p for p in changes if row['city'] in p['_body'] and p['published'][:10]>=row.get('published','')
                     and re.search('演唱会|场次|演出|巡演',p['_body']) and re.search('取消|延期|改期|场地变更',p['_body'])),None)
        if change and row['date']>=change['published'][:10]:
            events[k]=dict(row,status='review',note='有新的变动通知，请核对原文',url=change['url'],sourceLabel=change['author'])
    selected=[]
    seen=set()
    for p in posts:
        p.pop('_body',None)
        k=(p['author'],p['published'][:10],p['kind'])
        if k in seen or any(x['text']==p['text'] for x in selected):
            continue
        seen.add(k)
        selected.append(p)
    return dict(version=2,checked=checked,sources=sources,posts=selected[:32],shows=list(events.values()))

def merge_news(previous,fresh):
    if not fresh or (not fresh['sources'] and previous and previous.get('sources')):
        return previous
    if not previous:
        return fresh
    by_url={s['url']:s for s in previous.get('sources',[])}
    failed=set()
    for source in fresh['sources']:
        if not source['ok']:
            failed.add(source['name'])
            old=by_url.get(source['url'],{})
            source['lastGood']=old.get('checked') if old.get('ok') else old.get('lastGood')
    retained=[p for p in previous['posts'] if p['author'] in failed]
    fresh['posts']=sorted(fresh['posts']+retained,key=lambda p:p['published'],reverse=True)[:36]
    today=datetime.now(CN).date().isoformat()
    shows={(r['city'],r['date']):r for r in previous.get('shows',[]) if r['date']<today or r.get('sourceLabel') in failed or (r.get('sourceLabel')!='杰威尔音乐官网' and r.get('status')!='review')}
    shows.update({(r['city'],r['date']):r for r in fresh['shows']})
    fresh['shows']=sorted(shows.values(),key=lambda r:r['date'])[-120:]
    return fresh
