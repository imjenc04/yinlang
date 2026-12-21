"""Refresh the nine curated artists only. No browser state, accounts or model calls."""
from datetime import datetime
import json
import os
from pathlib import Path
from urllib.parse import urlencode

from artist_lookup import CN, NET, album_rows, lookup, read
from background import preserve
from music_data import refresh_music, read_cache
from official import official, merge_news
from platforms import DIRECTORY, SITES, SP

ROOT = Path(__file__).resolve().parent
NAMES = ('王力宏', 'Chace', '欧阳娜娜', '单依纯', '周杰伦', '丁世光', '陈奕迅', '汪苏泷', 'Laufey')
HOMES = {row[0]: {k: v for k, v in zip(SITES, row[1:5]) if v}
         for row in DIRECTORY if row[0] in NAMES}


def read_js(filename):
    return json.loads((ROOT / filename).read_text(encoding='utf8').split('=', 1)[1].strip().rstrip(';'))


def validate(rows):
    if len(rows) != len(NAMES) or {a['name'] for a in rows} != set(NAMES):
        raise ValueError('预设名单异常')
    for artist in rows:
        profiles = artist['profiles']
        expected = HOMES[artist['name']]
        if len(profiles) != len(expected) or {p['platform']: p['id'] for p in profiles} != expected:
            raise ValueError('平台身份不匹配')
        for p in profiles:
            datetime.fromisoformat(p['fetchedAt'])
            if not p.get('url', '').startswith('https://'):
                raise ValueError('主页无效')
        if not any(p.get('hot') or p.get('releases') for p in profiles):
            raise ValueError('未取得有效作品')


def supplement_albums(profile, prior, name, stamp):
    # Search is ranked by relevance. Don't erase unconfirmed catalog records.
    query = urlencode(dict(s=name, type=10, limit=50, offset=0))
    results = read('https://music.163.com/api/search/get?' + query)['result']['albums']
    hits = album_rows(a for a in results if str((a.get('artist') or {}).get('id')) == profile['id'])
    if not hits:
        return
    merged = {r['albumId']: dict(r, observedAt=r.get('observedAt') or prior.get('releaseTime')
                                or prior['fetchedAt']) for r in prior['releases']}
    merged.update({r['albumId']: dict(r, observedAt=stamp) for r in hits})
    profile['releases'] = sorted(merged.values(), key=lambda r: r['date'], reverse=True)[:12]
    profile['albumSearch'] = True


def refresh_one(old):
    name = old['name']
    known = HOMES[name]
    try:
        result = lookup(name=name, known=known, research=False)
        result.pop('research', None)
        valid = []
        for p in result['profiles']:
            if p['platform'] not in known or known[p['platform']] != p['id']:
                continue
            # A response with just a name is not a new music observation.
            if not (p.get('hot') or p.get('releases') or p.get('fans') or p.get('listeners')):
                continue
            for field in ('fans', 'listeners', 'comments'):
                if type(p.get(field)) is not int or p[field] < 0:
                    p.pop(field, None)
            if p['platform'] == NET and not p.get('releases'):
                prior = next(x for x in old['profiles'] if x['platform'] == NET)
                try:
                    supplement_albums(p, prior, name, result['fetchedAt'])
                except (OSError, ValueError, TypeError, KeyError, AttributeError, OverflowError):
                    pass
                if p.get('albumSearch'):
                    result['notes'].append('网易云发行目录由已核对署名的专辑搜索与历史记录补充')
            valid.append(p)
        if not valid or result['name'] != name:
            raise ValueError('未取得可核对的音乐数据')
        result['profiles'] = valid
        updated = [p['platform'] for p in valid]
        fresh = preserve(old, result)
        # Keep the seed identity stable when a platform is temporarily unavailable.
        fresh['profiles'].sort(key=lambda p: SITES.index(p['platform']))
        for p in fresh['profiles']:
            if p['platform'] == SP and p.get('listeners') is None:
                prior = next(x for x in old['profiles'] if x['platform'] == SP)
                if prior.get('listeners') is not None:
                    p['listeners'] = prior['listeners']
                    p['fansTime'] = prior.get('fansTime') or prior['fetchedAt']
        fresh['history'] = fresh['history'][-90:]
        return fresh, updated
    except Exception as exc:
        print(f'::warning::{name} 音乐资料沿用上次记录 ({type(exc).__name__})')
        try:
            news = merge_news(old.get('official'), official(read, name, known))
            return dict(old, official=news), []
        except Exception:
            return old, []


def collect(previous):
    rows = previous['artists']
    validate(rows)
    ids = {a['name']: a['id'] for a in read_js('data.js')['artists']}
    artists, roster, summary = [], [], []
    success = 0
    for old in rows:
        name = old['name']
        first = old['profiles'][0]
        roster.append((ids.get(name, first['platform'] + '-' + first['id']), name))
        fresh, sites = refresh_one(old)
        artists.append(fresh)
        success += bool(sites)
        sources = (fresh.get('official') or {}).get('sources', [])
        feeds = sum(bool(s.get('ok')) for s in sources) if fresh.get('official') != old.get('official') else 0
        if any(p.get('releaseTime') or p.get('hotTime') or p.get('fansTime') or
               p.get('tracksTime') or p.get('commentsTime') or p['fetchedAt'] != fresh['fetchedAt']
               for p in fresh['profiles']):
            print(f'::warning::{name} 部分字段沿用之前的记录')
        line = f"{name} | {'、'.join(sites) or '沿用上次记录'} | {feeds}/{len(sources)}"
        print(line, flush=True)
        summary.append(line)
    validate(artists)
    if not success:
        raise RuntimeError('所有音乐平台均未返回可核对数据，保留上次发布版本')
    music = refresh_music(roster=roster, previous=previous['music'])
    if music['error']:
        print('::warning::' + music['error'] + '，保留上次记录')
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a', encoding='utf8') as out:
            print('艺人 | 本次读到资料的平台 | 成功读取的官方渠道\n---|---|---', *summary, sep='\n', file=out)
    return dict(version=1, checkedAt=datetime.now(CN).isoformat(timespec='seconds'),
                updated=success, artists=artists, music=music)


if __name__ == '__main__':
    previous = Path('previous.json')
    initial = (json.loads(previous.read_text(encoding='utf8')) if previous.exists()
               else dict(artists=read_js('offline.js'), music=read_cache()))
    payload = json.dumps(collect(initial), ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    Path('next.json').write_text(payload, encoding='utf8')
