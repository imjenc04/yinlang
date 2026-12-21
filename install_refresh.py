"""Install the user-level local dashboard service on macOS."""
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys

LABEL = 'com.yinlang.refresh'
APP = Path.home() / 'Library' / 'Application Support' / 'Yinlang'
AGENT = Path.home() / 'Library' / 'LaunchAgents' / (LABEL + '.plist')
ROOT = Path(__file__).resolve().parent
DOMAIN = 'gui/' + str(os.getuid())
FILES = ('server.py','artist_lookup.py','analysis_data.py','official.py','platforms.py','public_search.py','background.py','music_data.py',
         'screenshots/yinlang.png','screenshots/yinlang.svg',
         'index.html','style.css','design.css','insights.js','portraits.js','news.js','app.js','catalog.js','auto-refresh.js','offline.js',
         'data.js','music-data.js','music-data.json')


def install():
    APP.mkdir(mode=0o700, parents=True, exist_ok=True)
    AGENT.parent.mkdir(exist_ok=True)
    (APP / 'screenshots').mkdir(exist_ok=True)
    for name in FILES:
        shutil.copy2(ROOT / name, APP / name)
    photos = APP / 'screenshots' / 'avatars'
    photos.mkdir(parents=True, exist_ok=True)
    for photo in (ROOT / 'screenshots' / 'avatars').glob('*.jpg'):
        shutil.copy2(photo, photos / photo.name)
    plist = dict(Label=LABEL, ProgramArguments=['/usr/bin/python3','-B',str(APP / 'server.py')],
                 RunAtLoad=True, KeepAlive=True, ThrottleInterval=30,
                 WorkingDirectory=str(APP), ProcessType='Background',
                 StandardErrorPath=str(APP / 'errors.log'))
    AGENT.write_bytes(plistlib.dumps(plist))
    print('已安装音浪本机后台服务', flush=True)


if __name__ == '__main__':
    if sys.platform != 'darwin':
        raise SystemExit('仅支持 macOS')
    if '--stop' in sys.argv:
        subprocess.run(['launchctl', 'bootout', DOMAIN + '/' + LABEL], check=True)
        AGENT.unlink(missing_ok=True)
    else:
        install()
        if '--prepare' not in sys.argv:
            if subprocess.run(['launchctl','print',DOMAIN + '/' + LABEL], stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL).returncode == 0:
                subprocess.run(['launchctl','bootout',DOMAIN + '/' + LABEL], check=True)
            subprocess.run(['launchctl','bootstrap',DOMAIN,str(AGENT)], check=True)
