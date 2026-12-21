"""Best-effort public web search for the local artist dashboard.

Searches only public result pages. It does not log in, access private APIs,
or treat search snippets as verified platform metrics.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import date
from html.parser import HTMLParser
from threading import Lock
from time import monotonic
from urllib.parse import parse_qs, urlencode, urljoin, urlsplit
from urllib.request import Request, urlopen

SEARCH_URL = 'https://html.duckduckgo.com/html/'
TTL = 900
_CACHE = {}
_LOCK = Lock()


class SearchPageParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.results = []
        self.anchor = None
        self.snippet = None
        self.snippet_depth = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = set((attrs.get('class') or '').split())
        if tag == 'a' and 'result__a' in classes:
            self.anchor = {'url': attrs.get('href', ''), 'text': []}
        if 'result__snippet' in classes:
            self.snippet = []
            self.snippet_depth = 1
        elif self.snippet is not None:
            self.snippet_depth += 1

    def handle_data(self, value):
        if self.anchor is not None:
            self.anchor['text'].append(value)
        if self.snippet is not None:
            self.snippet.append(value)

    def handle_endtag(self, tag):
        if tag == 'a' and self.anchor is not None:
            row = {
                'url': self.anchor['url'],
                'title': ' '.join(' '.join(self.anchor['text']).split()),
                'snippet': '',
            }
            self.results.append(row)
            self.anchor = None
        if self.snippet is not None:
            self.snippet_depth -= 1
            if self.snippet_depth <= 0:
                if self.results:
                    self.results[-1]['snippet'] = ' '.join(' '.join(self.snippet).split())
                self.snippet = None


def _resolve_result_url(raw):
    absolute = urljoin(SEARCH_URL, raw)
    parts = urlsplit(absolute)
    if parts.hostname and parts.hostname.endswith('duckduckgo.com'):
        redirected = parse_qs(parts.query).get('uddg', [''])[0]
        if redirected:
            absolute = redirected
    parts = urlsplit(absolute)
    if parts.scheme != 'https' or not parts.hostname:
        return None
    return absolute


def _search_one(query):
    key = query.casefold().strip()
    with _LOCK:
        cached = _CACHE.get(key)
        if cached and monotonic() - cached[0] < TTL:
            return cached[1]
    params = urlencode({'q': query, 'kl': 'cn-zh'})
    request = Request(
        SEARCH_URL + '?' + params,
        headers={
            'User-Agent': 'Mozilla/5.0 (compatible; YinlangPublicResearch/1.0)',
            'Accept': 'text/html',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5',
        },
    )
    try:
        with urlopen(request, timeout=5) as response:
            raw = response.read(1_500_000).decode('utf-8', 'replace')
        parser = SearchPageParser()
        parser.feed(raw)
        rows = []
        seen = set()
        for item in parser.results:
            url = _resolve_result_url(item['url'])
            title = item['title']
            if not url or not title or url in seen:
                continue
            seen.add(url)
            rows.append({
                'title': title[:240],
                'url': url,
                'snippet': item['snippet'][:700],
                'domain': urlsplit(url).hostname or '',
            })
            if len(rows) == 6:
                break
        result = {'results': rows, 'error': '' if rows else '搜索页没有返回可解析的公开结果。'}
    except Exception:
        result = {'results': [], 'error': '暂时无法读取公开搜索结果。'}
    with _LOCK:
        if result['results']:
            if len(_CACHE) >= 128:
                _CACHE.pop(next(iter(_CACHE)))
            _CACHE[key] = (monotonic(), result)
    return result


def search_public_web(artist_name):
    """Search several public-data topics and return cited result snippets."""
    year = date.today().year
    queries = [
        ('events', '演出线索', f'"{artist_name}" 演唱会 OR 音乐节 OR 巡演 {year}'),
        ('audience', '音乐访谈', f'"{artist_name}" 音乐 创作 专访'),
    ]
    sections = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {pool.submit(_search_one, query): (ident, title, query) for ident, title, query in queries}
        results = {}
        for job in as_completed(jobs):
            results[jobs[job]] = job.result()
    for ident, title, query in queries:
        result = results[(ident, title, query)]
        rows = [r for r in result['results'] if artist_name.casefold() in (r['title'] + r['snippet']).casefold()]
        sections.append({
            'id': ident,
            'title': title,
            'query': query,
            'searchUrl': SEARCH_URL + '?' + urlencode({'q': query, 'kl': 'cn-zh'}),
            'results': rows[:4],
            'error': result['error'],
        })
    return {
        'provider': 'DuckDuckGo 公共网页搜索',
        'fetchedAt': date.today().isoformat(),
        'sections': sections,
        'resultCount': sum(len(section['results']) for section in sections),
        'note': '这是公开搜索结果线索，不等于全网完整数据；摘要和搜索片段不能单独作为平台指标依据。请打开来源核对原文。',
    }
