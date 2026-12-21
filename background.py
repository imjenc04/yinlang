"""Local dashboard refresh queue. No browser session or model service is needed."""
from datetime import datetime
from pathlib import Path
import json
import os
import re
import threading
import time
import traceback

from artist_lookup import CN, key, lookup, parse_home
from music_data import refresh_music
from analysis_data import history
from artist_lookup import read
from official import official, merge_news

STATE = Path.home() / 'Library' / 'Application Support' / 'Yinlang' / 'refresh.json'
INTERVAL = 6 * 3600
RETRY = 30 * 60


def stamp():
    return datetime.now(CN).isoformat(timespec='seconds')


def normalize(rows):
    if not isinstance(rows, list) or len(rows) > 1000:
        raise ValueError('艺人列表格式不正确。')
    roster = {}
    for row in rows:
        name, ident = row['name'].strip(), row['id']
        if not 0 < len(name) <= 100 or not 0 < len(ident) <= 160:
            raise ValueError('缺少艺人名称或编号。')
        homes = {}
        for url in row.get('urls', [])[:4]:
            platform, code = parse_home(url, expand=False)
            homes[platform] = code
        roster[ident] = {'name': name, 'homes': homes}
    return roster


def preserve(old, fresh):
    """Retain each unavailable field with the timestamp of its own last good read."""
    if not old:
        old = {}
    fresh['official']=merge_news(old.get('official'),fresh.get('official'))
    fresh['history']=history(old,fresh)
    previous = {p['platform']: p for p in old.get('profiles', [])}
    for p in fresh['profiles']:
        p['fetchedAt'] = fresh['fetchedAt']
        prior = previous.pop(p['platform'], {})
        if not prior or prior['id'] != p['id']:
            continue
        for field, label in [('fans','fansTime'), ('releases','releaseTime'), ('hot','hotTime'), ('tracks','tracksTime')]:
            missing = p.get(field) is None if field == 'fans' else not p.get(field)
            if missing and (prior.get(field) is not None if field=='fans' else bool(prior.get(field))):
                p[field] = prior[field]
                p[label] = prior.get(label) or prior['fetchedAt']
        if (p.get('comments') is None and prior.get('comments') is not None and
                p.get('hot') and prior.get('hot') and p['hot'][0]['url'] == prior['hot'][0]['url']):
            p['comments'] = prior['comments']
            p['commentsTime'] = prior.get('commentsTime') or prior['fetchedAt']
    fresh['profiles'].extend(previous.values())
    fresh['events']=list({e['url']:e for e in [
        *[e for e in old.get('events',[]) if e.get('date','')<fresh['fetchedAt'][:10]],
        *fresh.get('events',[])]}.values())[-80:]
    if not fresh.get('eventsCheckedAt'):
        fresh['events'] = old.get('events', [])
        fresh['eventsCheckedAt'] = old.get('eventsCheckedAt')
    if not (fresh.get('research') or {}).get('resultCount') and old.get('research'):
        fresh['research'] = old['research']
    return fresh


class RefreshQueue:
    def __init__(self):
        STATE.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.lock = threading.Lock()
        self.wake = threading.Event()
        self.boards = {}
        self.music = {}
        self.music_due = 0
        if STATE.exists():
            saved = json.loads(STATE.read_text(encoding='utf-8'))
            self.boards = saved['boards']
            for entries in self.boards.values():
                for entry in entries.values():
                    if (entry.get('snapshot',{}).get('official') or {}).get('version')!=2:
                        entry['newsDue']=0
                    if any(p.get('hotTime') and not p.get('hot') for p in entry.get('snapshot',{}).get('profiles',[])):
                        entry['due']=0
                    if 'history' not in entry.get('snapshot',{}) or (entry['artist']['homes'].get('网易云音乐')=='35111369' and 'Spotify' not in entry['artist']['homes']):
                        entry['due']=0
            self.music = saved.get('music', {})
            self.music_due = saved.get('musicDue', 0)

    def persist(self):
        temp = STATE.with_suffix('.tmp')
        payload = dict(boards=self.boards, music=self.music, musicDue=self.music_due)
        temp.write_text(json.dumps(payload, ensure_ascii=False), encoding='utf-8')
        os.chmod(temp, 0o600)
        temp.replace(STATE)

    def sync(self, request):
        board = request['board']
        if not re.fullmatch('[a-f0-9]{32}', board):
            raise ValueError('无效的看板编号。')
        roster = normalize(request['artists']) if 'artists' in request else None
        with self.lock:
            if roster is not None:
                existing = self.boards.get(board, {})
                entries = {}
                for ident, artist in roster.items():
                    old = existing.get(ident)
                    if old and old['artist'] != artist and old['artist']['name'] == artist['name'] and old.get('snapshot'):
                        known = {p['platform']: p['id'] for p in old['snapshot']['profiles']}
                        if all(known.get(k)==v for k,v in artist['homes'].items()) and artist['homes']:
                            artist['homes']=known
                        if known == artist['homes']:
                            old = dict(old, artist=artist)
                        elif known and all(artist['homes'].get(k)==v for k,v in known.items()):
                            old = dict(old,artist=artist,due=0)
                    if old and old['artist'] == artist:
                        entries[ident] = old
                    else:
                        entries[ident] = dict(artist=artist, due=0, updated=0)
                if entries != existing or board not in self.boards:
                    self.boards[board] = entries
                    self.persist()
                    self.wake.set()
            entries = self.boards.get(board)
            if entries is None:
                return {'register': True}
            known = request.get('known', {})
            changes = {}
            for ident, entry in entries.items():
                revision=max(entry['updated'],entry.get('revision',0))
                if entry['updated'] and revision != known.get(ident):
                    changes[ident] = dict(revision=revision,updated=entry['updated'], snapshot=entry.get('snapshot'),
                                          error=entry.get('error', ''))
            now = time.time()
            due = [x['due'] for x in entries.values()]
            music = None
            if self.music.get('checkedAt') != request.get('musicTime'):
                music = dict(self.music)
                for k in ('metrics', 'sources'):
                    music[k] = [x for x in music.get(k, []) if x['artistId'] in entries]
            return dict(changes=changes, interval=INTERVAL, count=len(entries), musicError=self.music.get('error',''),
                        waiting=sum(t <= now for t in due), next=min(due, default=None),
                        last=max((x['updated'] for x in entries.values()), default=0),
                        failed=sum(bool(x.get('error')) for x in entries.values()),
                        music=music)

    def refresh_artist(self, board, ident, entry):
        artist = entry['artist']
        try:
            result = lookup(name=artist['name'], known=artist['homes'])
            if not artist['homes'] and key(result['name']) != key(artist['name']):
                raise ValueError('艺人名字不一致')
            old = entry.get('snapshot')
            fresh = preserve(old, result)
            platforms = {p['platform'] for p in fresh['profiles']}
            partial = not set(artist['homes']).issubset(platforms) or any(
                p['fetchedAt'] != fresh['fetchedAt'] or p.get('fansTime') or
                p.get('releaseTime') or p.get('commentsTime') or p.get('hotTime') or p.get('tracksTime') or
                (p['platform'] in ('网易云音乐','QQ音乐') and p.get('fans') is None) or
                (p['platform'] == '网易云音乐' and p.get('hot') and p.get('comments') is None)
                for p in fresh['profiles'])
            message = '部分音乐数据未取得，将在 30 分钟后重试。' if partial else ''
        except Exception:
            fresh = None
            message = '本次自动更新失败，稍后会重试。'
        with self.lock:
            if self.boards.get(board, {}).get(ident) is not entry:
                return
            if fresh:
                entry['snapshot'] = fresh
                if fresh.get('official'):
                    entry['newsDue']=time.time()+3600
                entry['artist']['homes'].update({p['platform']:p['id'] for p in fresh['profiles']})
            entry['updated'] = time.time()
            entry['error'] = message
            entry['due'] = entry['updated'] + (RETRY if message else INTERVAL)
            self.persist()

    def refresh_news(self,board,ident,entry):
        artist=entry['artist']
        try:
            news=official(read,artist['name'],artist['homes'])
        except Exception:
            news=None
        with self.lock:
            if self.boards.get(board,{}).get(ident) is not entry:
                return
            now=time.time()
            old=entry.get('snapshot') or {}
            entry['newsDue']=now+(3600 if news and news['sources'] else INTERVAL)
            if news:
                entry['snapshot']=dict(old,official=merge_news(old.get('official'),news))
                entry['revision']=now
            self.persist()

    def cycle(self):
        with self.lock:
            queue = [(board, ident, obj) for board, entries in self.boards.items()
                     for ident, obj in entries.items()]
        if not queue:
            return
        for board, ident, entry in sorted(queue, key=lambda item: item[2]['due']):
            with self.lock:
                if self.boards.get(board, {}).get(ident) is not entry or entry['due'] > time.time():
                    continue
            self.refresh_artist(board, ident, entry)
        for board,ident,entry in queue:
            if entry.get('snapshot') and entry.get('newsDue',0)<=time.time():
                self.refresh_news(board,ident,entry)
        if time.time() >= self.music_due:
            roster = {(ident, entry['artist']['name']) for _, ident, entry in queue}
            music = refresh_music(roster=roster, previous=self.music)
            with self.lock:
                self.music = music
                self.music_due = time.time() + (RETRY if music.get('error') else INTERVAL)
                self.persist()

    def run(self):
        while True:
            self.wake.clear()
            try:
                self.cycle()
            except Exception:
                traceback.print_exc()
            self.wake.wait(60)

    def start(self):
        threading.Thread(target=self.run, daemon=True, name='yinlang-refresh').start()
