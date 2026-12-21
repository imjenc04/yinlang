"""Anonymous comment aggregates and time series. Never save text or user details."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime
from urllib.parse import urlencode
import re

TOPICS = {
    '演出现场':'现场|演唱会|巡演|音乐节|live版',
    '怀旧回忆':'曾经|回忆|青春|小时候|那年|当年|怀念',
    '情感共鸣':'想念|遗憾|想你|失恋|分手|想起了|泪目',
    '循环收听':'单曲循环|一直在听|循环播放|百听不厌',
    '翻唱改编':'翻唱|原唱|改编|翻弹',
    '词与故事':'歌词|填词|作词|写词',
    '编曲制作':'编曲|混音|前奏|伴奏|制作人|间奏|吉他|钢琴|大提琴',
    '人声表现':'声音|音色|高音|唱功|和声|嗓音|转音',
    '旋律记忆':'旋律|副歌|洗脑|上头',
    '影视与短视频':'抖音|短视频|小红书|电影|电视剧|片尾曲|主题曲'
}


def comments(read, track):
    url='https://music.163.com/api/v1/resource/comments/R_SO_4_'+track['id']+'?limit=30&offset=0'
    result=read(url)
    total=result.get('total')
    if result.get('code')!=200 or type(total)!=int or total<0:
        return
    topics, mood = Counter(), Counter()
    for row in result.get('comments') or []:
        text=(row.get('content') or '').strip().lower()
        if not text:
            continue
        topics.update(k for k,v in TOPICS.items() if re.search(v,text))
        negative=re.search('不好听|难听|不喜欢|失望|跑调|听不下去|太吵',text)
        positive=re.search('(?<![不没])好听|(?<![不没])喜欢|太棒|完美|神曲|绝了|好爱|惊艳|好听哭了',text)
        mood['正向词' if positive and not negative else '负向词' if negative and not positive else '混合或未判定']+=1
    return dict(track,total=total,topics=dict(topics),mood=dict(mood),sample=sum(mood.values()))


def recent(read, profile, release):
    q=urlencode(dict(s=profile['name']+' '+release['name'],type=1,limit=15,offset=0))
    songs=read('https://music.163.com/api/search/get?'+q)['result']['songs']
    return [dict(id=str(s['id']),name=s['name'],date=release['date'],cover=release.get('cover'),
                 url='https://music.163.com/song?id='+str(s['id']),collab=len(s['artists'])>1)
            for s in songs if str(s['album']['id'])==release['albumId']
            and any(str(a.get('id'))==profile['id'] for a in s['artists'])][:2]


def song_dates(read, ids, zone):
    q=urlencode({'ids':'['+','.join(ids)+']'})
    songs=read('https://music.163.com/api/song/detail?'+q)['songs']
    return {str(s['id']):datetime.fromtimestamp(s['album']['publishTime']/1000,zone).date().isoformat()
            for s in songs if (s.get('album') or {}).get('publishTime',0)>0}


def measure(read, p, zone):
    tracks={x['id']:dict(x,rank=i+1) for i,x in enumerate(p['hot'][:5])}
    with ThreadPoolExecutor(max_workers=4) as pool:
        dates=pool.submit(song_dates,read,list(tracks),zone)
        jobs=[pool.submit(recent,read,p,row) for row in p['releases'][:2]]
        counts=[pool.submit(comments,read,t) for t in tracks.values()]
        wait(jobs,timeout=5)
        for job in jobs:
            if job.done() and not job.exception():
                for song in job.result():
                    if song['id'] in tracks:
                        continue
                    tracks[song['id']]=song
                    counts.append(pool.submit(comments,read,song))
        rows=[]
        for job in counts:
            if not job.exception() and job.result():
                rows.append(job.result())
        if not dates.exception():
            for t in rows:
                if t['id'] in dates.result():
                    t['date']=dates.result()[t['id']]
        return rows


def point(snapshot):
    if not snapshot or not snapshot.get('fetchedAt'):
        return
    at=snapshot['fetchedAt']
    values={}
    for p in snapshot['profiles']:
        if p.get('fetchedAt',at)!=at:
            continue
        site=p['platform']+'/'+p['id']
        if not p.get('fansTime') and isinstance(p.get('fans'),int):
            values[site]=p['fans']
        if not p.get('fansTime') and isinstance(p.get('listeners'),int):
            values[site]=p['listeners']
        if not p.get('tracksTime'):
            for t in p.get('tracks',[]):
                values['c/'+t['id']]=t['total']
        if not p.get('hotTime'):
            for t in p.get('hot',[]):
                if isinstance(t.get('plays'),int):
                    values['s/'+t['url'].split('/')[-1]]=t['plays']
    if values:
        return dict(at=at,values=values)


def history(old,new):
    rows=list((old or {}).get('history',[]))
    for snapshot in (old,new):
        item=point(snapshot)
        if item and (not rows or item['at']>rows[-1]['at']):
            rows.append(item)
    # Preserve actual timestamps. Keep at most one observation per two-hour bucket.
    return list({int(datetime.fromisoformat(r['at']).timestamp())//7200:r for r in rows}.values())[-600:]
