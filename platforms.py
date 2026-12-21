"""Read public music catalogs. The crosswalk stores stable artist IDs only."""
from collections import defaultdict
from html import unescape
from urllib.parse import urlencode
import re
import unicodedata

# NetEase, QQ, Spotify, Apple. Cross-checked against artist credits and discographies.
DIRECTORY = [
    ('Laufey','35111369','003O9AXE2fz50u','7gW0r5CkdEUMm42w9XpyZO','1504424880','Laufey'),
    ('王力宏','5346','001JDzPT3JdvqK','2F5W6Rsxwzg0plQ0w8dSyt','117741179','Leehom Wang'),
    ('Chace','1041027','002qtlsd2c0c4t','5kPhAZL6iV8iDywUmIPC3g','207633892','Chace'),
    ('欧阳娜娜','1087140','0003R3WI40ZZYG','22JbAaWA5Abf5esf6N4PHY','1095505181','Nana Ou-Yang'),
    ('单依纯','29802127','002ug9Ha2zYM1y','7rXM91kSsqGzvYANukdQJD','1546181214','單依純'),
    ('周杰伦','','0025NhlN2yWrP4','2elBjNSdBE2Y3f0j1mjrql','300117743','Jay Chou'),
    ('丁世光','12894239','001FxEQc3yXriv','6dUdiLuCRuJ7FiuIntTPEJ','289040724','Dean Ting'),
    ('汪苏泷','5538','001z2JmX09LLgL','0PdNEiQ3MsJGCEgE13Tz60','657686835','Silence Wang'),
    ('陈奕迅','2116','003Nz2So3XXYek','2QcZxAgcs2I1q7CtCkl6MI','137938148','Eason Chan')
]
SP, AM = 'Spotify', 'Apple Music'
SITES = ('网易云音乐','QQ音乐',SP,AM)


def mapping(homes):
    ids = [(SITES.index(k)+1,str(v)) for k,v in homes.items() if k in SITES and v]
    return next((r for r in DIRECTORY if ids and all(r[i] == value for i,value in ids)), None)


def norm(value):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', value)).casefold()


def spotify(read, ident):
    url = 'https://open.spotify.com/artist/' + ident
    page = read(url, 'music_html')
    def meta(prop):
        m = re.search(r'<meta property="og:'+prop+r'" content="([^"]+)"',page)
        return unescape(m[1]) if m else ''
    if not meta('title') or meta('url').rstrip('/') != url:
        raise ValueError()
    count = re.search(r'data-testid="monthly-listeners-label"[^>]*>([\d,]+) monthly listeners',page)
    tracks = []
    pattern = (r'id="listrow-title-track-spotify:track:([a-zA-Z0-9]{22})-\d+"[^>]*>'
               r'<span[^>]*>([^<]+)</span></p></span><div[^>]*><span[^>]*>([\d,]+)</span>')
    for code, title, plays in re.findall(pattern, page):
        tracks.append(dict(name=unescape(title), plays=int(plays.replace(',','')),
                           url='https://open.spotify.com/track/'+code))
    if not tracks and not count:
        raise ValueError()
    return dict(platform=SP, id=ident, name=meta('title'), url=url, photo=meta('image'),
                listeners=int(count[1].replace(',','')) if count else None, aliases=[], hot=tracks[:10], releases=[])


def apple(read, ident, country='hk'):
    query = urlencode(dict(id=ident,country=country,entity='song',limit=25,sort='recent'))
    rows = read('https://itunes.apple.com/lookup?'+query)['results']
    a = rows[0]
    if str(a.get('artistId')) != ident or a.get('wrapperType') != 'artist':
        raise ValueError()
    releases = []
    for r in rows[1:]:
        if not r.get('trackName') or not r.get('trackViewUrl') or not r.get('releaseDate'):
            continue
        releases.append(dict(name=r['trackName'], date=r['releaseDate'][:10], type='歌曲',
                             details=r.get('collectionName',''), credits=r.get('artistName',''),
                             genre=r.get('primaryGenreName',''), cover=r.get('artworkUrl100',''),
                             url=r['trackViewUrl']))
    return dict(platform=AM,id=ident,name=a['artistName'],url=a['artistLinkUrl'],aliases=[],
                genre=a.get('primaryGenreName',''),country=country,hot=[],releases=releases)


def discover_apple(read, name, titles):
    for country in ['hk','us']:
        q = urlencode(dict(term=name,country=country,entity='song',limit=40))
        hits = defaultdict(set)
        for song in read('https://itunes.apple.com/search?'+q).get('results',[]):
            if norm(song.get('artistName','')) == norm(name) and norm(song.get('trackName','')) in titles:
                hits[str(song['artistId'])].add(norm(song['trackName']))
        matches = [i for i,v in hits.items() if len(v)>=2]
        if len(matches)==1:
            return apple(read,matches[0],country)


def discover_spotify(read, name, titles):
    from public_search import _search_one
    links = _search_one('site:open.spotify.com/artist/ "'+name+'"')['results']
    ids = [m[1] for x in links if (m:=re.fullmatch(r'https://open\.spotify\.com/(?:intl-[\w-]+/)?artist/(\w{22})/?',x['url']))]
    for ident in ids[:2]:
        profile = spotify(read,ident)
        if norm(profile['name']) == norm(name) and len({norm(t['name']) for t in profile['hot']} & titles)>=2:
            return profile



def apple_by_name(read, name):
    """Require one exact artist result. A name alone cannot verify a cross-platform link."""
    for country in ('hk','us'):
        q=urlencode(dict(term=name,country=country,entity='musicArtist',limit=12))
        matches=[s for s in read('https://itunes.apple.com/search?'+q).get('results',[])
                 if s.get('artistId') and norm(s.get('artistName',''))==norm(name)]
        if len(matches)>1:
            break
        if len(matches)==1:
            return apple(read,str(matches[0]['artistId']),country)
    raise ValueError('没有找到唯一匹配，请粘贴艺人主页。')
