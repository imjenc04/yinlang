"""Local dashboard + public webpage reader. No account credentials."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote, parse_qs
import json, mimetypes, os
from artist_lookup import lookup, SLOTS
from music_data import read_cache
from background import RefreshQueue

queue = None

ROOT = Path(__file__).resolve().parent

class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        host = self.headers.get('Host')
        if (queue is None or self.path != '/api/refresh' or
                host not in ('127.0.0.1:8766', 'localhost:8766') or
                self.headers.get('Origin') != 'http://' + host or
                self.headers.get_content_type() != 'application/json'):
            self.send_error(403)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 1024 * 1024:
                raise ValueError()
            self.respond_json(queue.sync(json.loads(self.rfile.read(length))))
        except (AttributeError, KeyError, TypeError, ValueError):
            self.respond_json({'error':'无法同步看板名单。'}, 400)
        except OSError:
            self.respond_json({'error':'无法写入本机缓存。'}, 503)

    def do_GET(self):
        configured_hosts=os.environ.get('APP_HOSTS','')
        hosts=set(x.strip() for x in configured_hosts.split(',') if x.strip()) if configured_hosts else ({'*'} if os.environ.get('PORT') else {'127.0.0.1:8766','localhost:8766'})
        if '*' not in hosts and self.headers.get('Host') not in hosts:
            self.send_error(403);return
        origin=self.headers.get('Origin')
        local_file = (origin == 'null' and self.headers.get('Host') == '127.0.0.1:8766'
                      and urlsplit(self.path).path == '/api/music/artist' and not os.environ.get('PORT'))
        if local_file:
            self.file_request = True
        elif origin:
            origin_host=urlsplit(origin).netloc
            allowed_origins=set(x.strip() for x in os.environ.get('ALLOWED_ORIGINS','').split(',') if x.strip())
            if origin_host!=self.headers.get('Host') and origin not in allowed_origins:
                self.send_error(403);return
        parts=urlsplit(self.path)
        if parts.path == '/api/music/artist':
            query = parse_qs(parts.query)
            if not SLOTS.acquire(blocking=False):
                self.respond_json({'error': '检索请求较多，请稍后重试。'}, 429)
                return
            try:
                artist = lookup(query.get('name', [''])[0], query.get('url', [''])[0])
                self.respond_json({'artist': artist})
            except ValueError as exc:
                self.respond_json({'error': str(exc)}, 400)
            except Exception:
                self.respond_json({'error': '暂时无法连接音乐平台，已有资料已保留。'}, 502)
            finally:
                SLOTS.release()
            return
        if parts.path=='/api/music':
            self.respond_json((queue.music if queue else None) or read_cache());return
        name=unquote(parts.path).lstrip('/') or 'index.html';path=(ROOT/name).resolve()
        allowed=name in {'index.html','style.css','design.css','insights.js','portraits.js','news.js','app.js','data.js','catalog.js','auto-refresh.js','offline.js','music-data.js'} or name.startswith('screenshots/')
        if not allowed or ROOT not in path.parents or not path.is_file():self.send_error(404);return
        self.respond(path.read_bytes(),mimetypes.guess_type(path)[0] or 'application/octet-stream')
    def respond_json(self, payload, status=200):
        self.respond(json.dumps(payload, ensure_ascii=False).encode(), 'application/json; charset=utf-8', status)

    def respond(self,raw,mime,status=200):
        self.send_response(status)
        if getattr(self, 'file_request', False):
            self.send_header('Access-Control-Allow-Origin','null')
        self.send_header('Content-Type',mime);self.send_header('Content-Length',str(len(raw)));self.send_header('Cache-Control','no-cache');self.end_headers();self.wfile.write(raw)
    def log_message(self,*_):pass
if __name__=='__main__':
    port=int(os.environ.get('PORT','8766'));host='0.0.0.0' if os.environ.get('PORT') else '127.0.0.1'
    import sys, webbrowser
    launch = '--open' in sys.argv
    url = f'http://{host}:{port}/'
    try:
        server = ThreadingHTTPServer((host,port),Handler)
    except OSError as exc:
        if launch and exc.errno in (48, 98):
            from urllib.request import urlopen
            with urlopen(url, timeout=3) as response:
                if '音浪' in response.read(2048).decode('utf8', 'ignore'):
                    webbrowser.open(url)
                    sys.exit(0)
        raise
    if host == '127.0.0.1':
        queue = RefreshQueue()
        queue.start()
    print('音浪音乐看板 ' + url, flush=True)
    if launch:
        webbrowser.open(url)
    server.serve_forever()
