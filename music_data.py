"""Music metrics from ordinary, credential-free platform pages."""
from pathlib import Path
from datetime import datetime, timezone
from urllib.request import Request, urlopen
import html, json, re, threading
ROOT=Path(__file__).resolve().parent
CHART_URL='https://m.kuwo.cn/newh5app/ranklist_detail/154'
SALES_URL='https://i2.y.qq.com/n3/m/digitalbum/pages/sale/index.html?mid=000S79v91L2U6W'
LOCK=threading.Lock()

def chart_metrics(raw, stamp, roster=None):
    # Read visible ranking rows, not embedded executable scripts or hidden APIs.
    dates=re.findall(r'(\d{4}-\d{2}-\d{2})\s*更新',raw)
    if not dates: raise ValueError('榜单更新时间缺失')
    rows=re.findall(r'class="number(?:Top)?[^\"]*"[^>]*>(\d+)</div>\s*<div[^>]*>\s*<div class="wordBody_title[^\"]*"[^>]*>(.*?)</div>.*?<span class="small wordType"[^>]*>(.*?)</span>',raw,re.S)
    if len(rows)!=20: raise ValueError('榜单可见行结构变化')
    sources=[];metrics=[]
    for ident,name in roster or [('leehom','王力宏'),('chace','Chace'),('ouyang','欧阳娜娜'),('shanyi','单依纯'),('jay','周杰伦'),('ding','丁世光')]:
        sid='kuwo-154-'+ident+'-'+re.sub(r'\D','',stamp)
        matching=[]
        for rank,title,credit in rows:
            credit=html.unescape(re.sub('<[^>]+>','',credit));performers=credit.split('-',1)[0].split('&')
            if name not in performers: continue
            title=html.unescape(re.sub('<[^>]+>','',title));number=int(rank)
            matching.append(dict(artistId=ident,platform='酷我音乐',metric='chart-154-'+title,label=title+' · 综艺榜',displayValue='#'+str(number),value=number,exact=True,sourceId=sid,chartDate=dates[0],direction='lower-is-better'))
        if matching:
            sources.append(dict(id=sid,artistId=ident,kind='web',platform='酷我音乐',label='酷我综艺榜',url=CHART_URL,fetchedAt=stamp,capturedAt=dates[0],note='榜单日期 '+dates[0]+'；仅核对页面可见前 20 名。榜位不是播放量；合唱作品不计作个人独唱。'))
            metrics.extend(matching)
    return sources,metrics

def sales_metrics(raw,stamp):
    text=re.sub('<script\\b[^>]*>.*?</script>','',raw,flags=re.S)
    text=html.unescape(re.sub('<[^>]+>',' ',text))
    if 'Come What May' not in text or '王力宏' not in text: raise ValueError('数字作品身份无法核对')
    found=re.search(r'数字专辑已售\s*([\d,]+)\s*张',text)
    if not found: raise ValueError('销量数值未提供')
    count=int(found[1].replace(',',''));sid='qq-sales-leehom-'+re.sub(r'\D','',stamp)
    return [dict(id=sid,artistId='leehom',kind='web',platform='QQ音乐',label='Come What May',url=SALES_URL,fetchedAt=stamp,capturedAt=stamp[:10],note='数字销量按张计数，不等于独立购买人数；页面计数可能存在同步延迟。')],[dict(artistId='leehom',platform='QQ音乐',metric='sales-come-what-may',label='Come What May · 数字销量',displayValue=f'{count:,} 张',value=count,exact=True,sourceId=sid)]

def read_cache():
    try: return json.loads((ROOT/'music-data.json').read_text())
    except (OSError,ValueError): return {'sources':[],'metrics':[]}

def refresh_music(roster=None, previous=None):
    # Keep personal rosters and the current chart out of the published source files.
    with LOCK:
        result = dict(previous or read_cache())
        errors = []
        stamp = datetime.now(timezone.utc).isoformat()
        for url, parser, platform in [(CHART_URL, chart_metrics, '酷我音乐'), (SALES_URL, sales_metrics, 'QQ音乐')]:
            try:
                req = Request(url, headers={'User-Agent':'YinlangMusicDashboard/1.0'})
                with urlopen(req, timeout=8) as response:
                    raw = response.read(2_000_000).decode('utf-8')
                sources, metrics = parser(raw, stamp, roster) if parser is chart_metrics else parser(raw, stamp)
                result['sources'] = [r for r in result.get('sources',[]) if r['platform'] != platform] + sources
                result['metrics'] = [r for r in result.get('metrics',[]) if r['platform'] != platform] + metrics
                result['chartTime' if parser is chart_metrics else 'salesTime'] = stamp
            except Exception:
                errors.append(platform)
        result['error'] = '、'.join(errors)+'暂未更新' if errors else ''
        result['checkedAt'] = stamp
        return result
