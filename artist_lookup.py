"""Music data for a single artist, from anonymous public platform responses."""
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timezone, timedelta
from html import unescape
from urllib.parse import urlencode, urlsplit, parse_qs
from urllib.request import Request, build_opener, HTTPRedirectHandler
from threading import BoundedSemaphore
import json
import re
import unicodedata

from public_search import search_public_web
from platforms import SP, AM, SITES, apple_by_name, spotify, apple, mapping, discover_apple, discover_spotify, norm
from analysis_data import measure
from official import official

NET = '网易云音乐'
QQ = 'QQ音乐'
CN = timezone(timedelta(hours=8))
POOL = ThreadPoolExecutor(max_workers=16)
SLOTS = BoundedSemaphore(4)


def clean(s):
    return ' '.join(unescape(str(s or '')).split())


def key(s):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', clean(s))).casefold()


def allowed(host):
    return host in ('www.sina.cn','www.jvrmusic.com','open.spotify.com','itunes.apple.com','music.apple.com','music.163.com', '163cn.tv', 'y.qq.com', 'c6.y.qq.com',
                    'i.y.qq.com', 'i2.y.qq.com', 'm.music.163.com',
                    'u.y.qq.com', 'c.y.qq.com', 'www.songkick.com', 'songkick.com')


class MusicRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        u = urlsplit(newurl)
        if u.scheme != 'https' or not allowed(u.hostname) or u.port not in (443, None) or u.username:
            raise ValueError('分享链接跳转到了不支持的网站，请复制歌手主页。')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def read(url, kind='json'):
    try:
        return download(url, kind)
    except (OSError, json.JSONDecodeError):
        if kind != 'json':
            raise
        return download(url, kind)


def download(url, kind):
    req = Request(url, headers={'User-Agent': 'YinlangMusicDashboard/1.0',
                                'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5'})
    if kind=='music_html':
        req.add_header('Accept-Language','en-US,en;q=0.9')
    with build_opener(MusicRedirect()).open(req, timeout=8 if kind=='music_html' else 4) as res:
        if kind == 'url':
            return res.url
        raw = res.read(2_500_000).decode('utf8', 'replace')
        return json.loads(raw) if kind == 'json' else raw


def parallel(tasks, timeout=7):
    jobs = {k: POOL.submit(fn, *args) for k, (fn, *args) in tasks.items()}
    done, _ = wait(jobs.values(), timeout=timeout)
    results = {}
    for k, job in jobs.items():
        if job in done and not job.exception():
            results[k] = job.result()
        else:
            job.cancel()
    return results


def parse_home(url, expand=True):
    u = urlsplit(url.strip())
    if u.scheme not in ('http', 'https') or not allowed(u.hostname) or u.username or u.port not in (None, 443):
        raise ValueError('请粘贴支持的音乐平台艺人主页。')
    route = urlsplit(u.fragment) if u.fragment.startswith('/') else u
    params = {k.lower(): v[0] for k, v in parse_qs(route.query).items()}
    if u.hostname=='open.spotify.com':
        m=re.fullmatch(r'/(?:intl-[\w-]+/)?artist/([a-zA-Z0-9]{22})/?',route.path)
        if m:
            return SP,m[1]
    if u.hostname=='music.apple.com':
        m=re.fullmatch(r'/(?:[a-z]{2}/)?artist/(?:[^/]+/)?(?:id)?(\d{1,15})/?',route.path)
        if m:
            return AM,m[1]
    if u.hostname in ('music.163.com', 'm.music.163.com'):
        match = re.fullmatch(r'/(?:m/|share/)?artist(?:/(\d+))?/?', route.path)
        ident = (match[1] or params.get('id', '')) if match else ''
        if re.fullmatch(r'\d{1,18}', ident):
            return NET, ident
    elif u.hostname == 'y.qq.com' or u.hostname.endswith('.y.qq.com'):
        match = re.search(r'/(?:singer|singer_detail)/([a-zA-Z0-9]+)(?:\.html)?/?$', route.path)
        ident = match[1] if match else params.get('singermid') or params.get('singerid', '')
        if 'singer' in route.path.lower() and not ident:
            ident = params.get('mid', '')
        if re.fullmatch(r'[a-zA-Z0-9]{1,32}', ident):
            return QQ, ident
    if expand and (u.hostname in ('163cn.tv', 'c6.y.qq.com') or
                   (u.hostname == 'y.qq.com' and u.path.startswith('/n/ryqq/short/'))):
        return parse_home(read(u._replace(scheme='https').geturl(), 'url'), False)
    raise ValueError('未识别到艺人 ID，请复制艺人主页，或切换到按名字搜索。')


def net_search(name):
    query = urlencode(dict(s=name, type=100, limit=10, offset=0))
    return read('https://music.163.com/api/search/get?' + query)['result']['artists']


def qq_search(name):
    query = urlencode(dict(key=name, format='json'))
    return read('https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?' + query)['data']['singer']['itemlist']


def net_profile(ident):
    raw = read('https://music.163.com/api/v1/artist/' + ident)
    a = raw['artist']
    if str(a['id']) != ident or not clean(a['name']):
        raise ValueError('未能核对网易云艺人 ID。')
    hot = [{'id':str(s['id']), 'collab':len(s['ar'])>1, 'cover':(s.get('al') or {}).get('picUrl'), 'name': clean(s['name']), 'url': 'https://music.163.com/song?id=' + str(s['id'])}
           for s in raw.get('hotSongs', [])[:15]
           if any(str(ar.get('id')) == ident for ar in s.get('ar', []))]
    return dict(platform=NET, id=ident, name=clean(a['name']), aliases=a.get('alias') or [],
                photo=a.get('img1v1Url'), bio=clean(a.get('briefDesc'))[:450], hot=hot,
                url='https://music.163.com/artist?id=' + ident,
                songs=a.get('musicSize'), albums=a.get('albumSize'), releases=[])


def net_releases(ident):
    raw = read('https://music.163.com/api/artist/albums/' + ident + '?offset=0&limit=12')
    if str(raw['artist']['id']) != ident:
        return []
    return album_rows(raw.get('hotAlbums', []))


def album_rows(albums):
    rows = []
    for a in albums:
        if not a.get('publishTime') or not a.get('name'):
            continue
        day = datetime.fromtimestamp(a['publishTime'] / 1000, CN).date().isoformat()
        rows.append(dict(name=clean(a['name']), date=day, type={'Single':'单曲'}.get(a.get('type'), a.get('type') or '专辑'),
                         albumId=str(a['id']), cover=a.get('picUrl'), details=clean(a.get('company')), url='https://music.163.com/album?id=' + str(a['id'])))
    return rows


def qq_profile(ident):
    def tracks(sort):
        param = dict(sort=sort, sin=0, num=15)
        param['singerid' if ident.isdigit() else 'singermid'] = int(ident) if ident.isdigit() else ident
        return dict(module='music.web_singer_info_svr', method='get_singer_detail_info', param=param)
    data = dict(hot=tracks(5), recent=tracks(2))
    query = urlencode(dict(format='json', data=json.dumps(data, separators=(',', ':'))))
    raw = read('https://u.y.qq.com/cgi-bin/musicu.fcg?' + query)
    hot = raw['hot']['data']
    a = hot['singer_info']
    mid = a['mid']
    if ident not in (str(a['id']), mid) or not clean(a['name']):
        raise ValueError('未能核对 QQ 音乐艺人 ID。')
    def rows(section):
        result = []
        for song in section.get('songlist', []):
            if not any(s.get('mid') == mid for s in song.get('singer', [])):
                continue
            album = song.get('album') or {}
            result.append(dict(name=clean(song['name']), date=song.get('time_public') or album.get('time_public') or '',
                               type='歌曲', details=clean(album.get('name')),
                               credits=' / '.join(clean(s['name']) for s in song['singer']),
                               cover=('https://y.gtimg.cn/music/photo_new/T002R500x500M000'+album['mid']+'.jpg') if album.get('mid') else '',
                               url='https://y.qq.com/n/ryqq/songDetail/' + song['mid']))
        return result
    return dict(platform=QQ, id=mid, name=clean(a['name']), aliases=[],
                photo='https://y.gtimg.cn/music/photo_new/T001R300x300M000' + mid + '.jpg',
                url='https://y.qq.com/n/ryqq/singer/' + mid, bio=clean(hot.get('singer_brief'))[:450],
                songs=hot.get('total_song'), albums=hot.get('total_album'), fans=a.get('fans'),
                hot=rows(hot), releases=rows(raw.get('recent', {}).get('data') or {}))


def songkick(name):
    base = 'https://www.songkick.com'
    html = read(base + '/search?' + urlencode({'query': name, 'type':'artists'}), 'html')
    matches = re.findall(r'<a href="(/artists/\d+[^"]*)"[^>]+class="search-link">\s*<strong>(.*?)</strong>', html, re.S)
    paths = {path for path, label in matches if key(re.sub('<[^>]+>', '', label)) == key(name)}
    if len(paths) != 1:
        raise ValueError('无法匹配演出日历。')
    page = base + paths.pop()
    html = read(page, 'html')
    if 'property="og:title"' not in html:
        raise ValueError('演出日历未返回艺人页面。')
    events = {}
    for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S):
        try:
            records = json.loads(block)
        except ValueError:
            continue
        for event in records if isinstance(records, list) else [records]:
            if not isinstance(event, dict) or event.get('@type') != 'MusicEvent':
                continue
            if not any(p.get('sameAs', '').split('?')[0] == page for p in event.get('performer', []) if isinstance(p, dict)):
                continue
            url = event.get('url', '').split('?')[0]
            day = event.get('startDate', '')[:10]
            place = event.get('location') or {}
            city = (place.get('address') or {}).get('addressLocality')
            if not url.startswith(base + '/') or not city or not day or not event.get('eventStatus','').endswith('EventScheduled'):
                continue
            events[url] = dict(city=city, venue=place.get('name'), date=day, title=event.get('name') or name,
                               status='listed', url=url, sourceLabel='Songkick', note='演出日历收录，场次以主办方为准。')
    return list(events.values())[:12]


def exact(rows, name):
    matches = [row for row in rows if key(name) in [key(row.get('name')), *[key(x) for x in row.get('alias') or []]]]
    return matches[0] if len(matches) == 1 else None


def lookup(name='', url='', known=None, *, research=True):
    known = dict(known or {})
    name = clean(name)
    if not url and (not name or len(name) > 100 or '://' in name):
        raise ValueError('请输入艺人名字，或切换到粘贴音乐主页。')
    profiles = {}
    primary = None
    if url:
        primary, ident = parse_home(url)
        try:
            profiles[primary] = {NET:net_profile, QQ:qq_profile, SP:lambda i:spotify(read,i), AM:lambda i:apple(read,i)}[primary](ident)
            known[primary] = profiles[primary]['id']
        except Exception as exc:
            raise ValueError('平台没有返回该 ID 的艺人资料，请核对主页或用艺人名字搜索。') from exc
        name = profiles[primary]['name']
    ref = mapping(known)
    if ref:
        name = ref[0]
        known.update({k:v for k,v in zip(SITES,ref[1:5]) if v})
    found = parallel({NET: (net_search, name), QQ: (qq_search, name)})
    net = exact(found.get(NET, []), name)
    qq = exact(found.get(QQ, []), name)
    tasks = {}
    nid = known.get(NET) or (str(net['id']) if net else '')
    qid = known.get(QQ) or (qq['mid'] if qq else '')
    if ref and not ref[1]:
        nid=''
    if NET not in profiles and nid:
        tasks[NET] = (net_profile, nid)
    if QQ not in profiles and qid:
        tasks[QQ] = (qq_profile, qid)
    if NET in profiles:
        nid = profiles[NET]['id']
    if nid:
        tasks['releases'] = (net_releases, nid)
    for site,fn in [(SP,spotify),(AM,apple)]:
        if site in known and site not in profiles:
            tasks[site]=(fn,read,known[site])
    if not profiles and not tasks:
        tasks[AM]=(apple_by_name,read,name)
    results = parallel(tasks,timeout=9)
    for platform in SITES:
        if platform in results:
            profiles[platform] = results[platform]
    if known:
        primary = next((platform for platform in known if platform in profiles), None)
        if not primary:
            raise ValueError('未取得已绑定平台的数据。')
    if not profiles:
        raise ValueError('暂时没有读到作品和音乐指标，请稍后重试。')
    notes = []
    if NET in profiles:
        p = profiles[NET]
        p['releases'] = results.get('releases', [])
        match = next((r for r in found.get(NET, []) if str(r['id']) == p['id']), None)
        if match:
            p['fans'] = match.get('fansSize')
    primary = primary or next(iter(profiles))
    main = profiles[primary]
    name = ref[0] if ref else main['name']
    if primary in (SP,AM) and not ref:
        base={norm(t['name']) for t in main['hot']+main['releases']}
        for other in (NET,QQ):
            if other in profiles and other not in known:
                p=profiles[other]
                if len(base & {norm(t['name']) for t in p['hot']+p['releases']})<2:
                    del profiles[other]
    if all(k in profiles for k in (NET,QQ)) and primary in (NET,QQ) and not all(k in known for k in (NET,QQ)):
        other = NET if primary == QQ else QQ
        def titles(profile):
            return {key(w['name']) for w in profile['hot'] + profile['releases'] if w['name']}
        if len(titles(main).intersection(titles(profiles[other])))<2 and not mapping({k:p["id"] for k,p in profiles.items()}):
            del profiles[other]
            notes.append(other + '同名艺人的作品未匹配，暂未合并')
    for platform in (NET, QQ):
        if platform not in profiles and not any(s.startswith(platform) for s in notes):
            notes.append(platform + '暂未找到匹配资料')
    aliases = [n for p in profiles.values() for n in p['aliases'] if re.search('[A-Za-z]', n)]
    if not aliases:
        alias = re.search(r'[（(]([A-Za-z][A-Za-z .-]+)[）)]', main.get('bio', ''))
        if alias:
            aliases.append(alias[1])
    stage = aliases[0] if aliases and not name.isascii() else name
    tasks = {'concerts': (songkick, stage)}
    if research:
        tasks['research'] = (search_public_web, name)
    ref = mapping({k:p['id'] for k,p in profiles.items()})
    titles={norm(t['name']) for p in profiles.values() for t in p['hot']+p['releases']}
    for site,fn,detect,idx in [(SP,spotify,discover_spotify,3),(AM,apple,discover_apple,4)]:
        if site not in profiles and site not in known:
            tasks[site]=(fn,read,ref[idx]) if ref else (detect,read,name,titles)
    if NET in profiles and profiles[NET]['hot']:
        tasks['tracks'] = (measure,read,profiles[NET],CN)
    tasks['official']=(official,read,name,{k:p['id'] for k,p in profiles.items()})
    extra = parallel(tasks, timeout=12)
    for site in (SP,AM):
        if extra.get(site):
            profiles[site]=extra[site]
    for site in (SP, AM):
        if site not in profiles:
            notes.append(site+' 未取得可核对的主页数据')
    if extra.get('tracks'):
        p=profiles[NET]
        p['tracks']=extra['tracks']
        first=next((t for t in p['tracks'] if t.get('rank')==1),None)
        if first:
            p['comments']=first['total']
    if not any(p['releases'] or p['hot'] or p.get('fans') or p.get('listeners') for p in profiles.values()):
        raise ValueError('只识别到了名字，未取得作品或粉丝资料。请稍后重试。')
    return dict(name=name, profiles=list(profiles.values()), events=extra.get('concerts', []),
                eventsCheckedAt=datetime.now(CN).isoformat(timespec='seconds') if 'concerts' in extra else None,
                official=extra.get('official'), research=extra.get('research'), notes=notes, fetchedAt=datetime.now(CN).isoformat(timespec='seconds'))
