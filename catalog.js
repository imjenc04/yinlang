'use strict';
const catalog = (() => {
  const local = 'http://127.0.0.1:8766';
  const isFile = location.protocol === 'file:';
  const isPages = location.hostname.endsWith('.github.io');
  const compact = s => String(s || '').normalize('NFKC').replace(/\s/g, '').toLowerCase();
  const qq = 'QQ音乐', net = '网易云音乐';

  function home(input) {
    const raw = input.match(/https?:\/\/[^\s<>【】「」“”]+/i)?.[0].replace(/[，。；！、）)]+$/, '');
    if (!raw) throw Error('请粘贴完整的艺人主页网址。');
    const u = new URL(raw);
    const route = u.hash.startsWith('#/') ? new URL(u.hash.slice(1), u.origin) : u;
    const fields = Object.fromEntries([...route.searchParams].map(([k,v]) => [k.toLowerCase(), v]));
    const host = u.hostname;
    let id;
    if(host==='open.spotify.com'){
      id=route.pathname.match(/^\/(?:intl-[\w-]+\/)?artist\/([a-zA-Z0-9]{22})\/?$/)?.[1];
      if(id)return {platform:'Spotify',id,url:'https://open.spotify.com/artist/'+id};
    }
    if(host==='music.apple.com'){
      id=route.pathname.match(/^\/(?:[a-z]{2}\/)?artist\/(?:[^/]+\/)?(?:id)?(\d{1,15})\/?$/)?.[1];
      if(id)return {platform:'Apple Music',id,url:'https://music.apple.com/hk/artist/'+id};
    }
    if (['music.163.com','m.music.163.com'].includes(host)) {
      const m = route.pathname.match(/^\/(?:m\/|share\/)?artist(?:\/(\d+))?\/?$/);
      id = m && (m[1] || fields.id);
      if (/^\d{1,18}$/.test(id)) return {platform:net, id, url:'https://music.163.com/artist?id='+id};
    } else if (host === 'y.qq.com' || host.endsWith('.y.qq.com')) {
      id = route.pathname.match(/\/(?:singer|singer_detail)\/([a-zA-Z0-9]+)(?:\.html)?\/?$/)?.[1] ||
        fields.singermid || fields.singerid || (/singer/i.test(route.pathname) ? fields.mid : '');
      if (id && /^[a-zA-Z0-9]{1,32}$/.test(id)) return {platform:qq, id, url:'https://y.qq.com/n/ryqq/singer/'+id};
    }
    if (['163cn.tv','c6.y.qq.com'].includes(host) || (host === 'y.qq.com' && u.pathname.startsWith('/n/ryqq/short/'))) {
      return {url:'https://'+host+u.pathname+u.search};
    }
    throw Error('请使用歌手主页链接。歌曲、专辑和歌单链接无法定位唯一艺人。');
  }

  // The static site can query QQ Music directly when the local service isn't available.
  let seq = 0;
  function qqJSONP(search, params, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      const cb = 'ylMusic' + Date.now() + (++seq);
      const url = new URL(search ? 'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg' : 'https://u.y.qq.com/cgi-bin/musicu.fcg');
      url.search = new URLSearchParams({...params,format:'jsonp',[search?'jsonpCallback':'callback']:cb});
      const script = document.createElement('script');
      const finish = (fn, result) => {
        clearTimeout(timer);
        script.remove();
        delete window[cb];
        signal.removeEventListener('abort',abort);
        fn(result);
      };
      const abort = () => finish(reject,signal.reason);
      const fail = () => finish(reject,Error('QQ 音乐暂时没有响应，请稍后重试。'));
      const timer = setTimeout(fail, 9000);
      signal.addEventListener('abort',abort,{once:true});
      window[cb] = value => finish(resolve,value);
      script.onerror = fail;
      script.referrerPolicy = 'no-referrer';
      script.src = url.href;
      document.head.append(script);
    });
  }

  async function direct({name,url},signal) {
    let link = url ? home(url) : null;
    if(link?.platform===net){
      const sample=window.YINLANG_EXAMPLES?.find(a=>a.profiles.some(p=>p.url===url));
      const alt=sample?.profiles.find(p=>p.platform===qq);
      if(alt) link=home(alt.url);
    }
    if (link && link.platform !== qq) {
      throw Error('读取这个链接需要本机完整版。请双击项目中的「启动音浪.command」，或改用艺人名字搜索 QQ 音乐。');
    }
    let id = link?.id;
    if (!id) {
      const res = await qqJSONP(true,{key:name},signal);
      const choices = (res?.data?.singer?.itemlist || []).filter(x=>compact(x.name)===compact(name));
      if (choices.length !== 1) throw Error('QQ 音乐没有唯一匹配，请粘贴歌手主页重试。');
      id = choices[0].mid;
    }
    const section = sort => ({module:'music.web_singer_info_svr',method:'get_singer_detail_info',
      param:{sort,sin:0,num:15,...(/^\d+$/.test(id)?{singerid:Number(id)}:{singermid:id})}});
    const res = await qqJSONP(false,{data:JSON.stringify({hot:section(5),recent:section(2)})},signal);
    const hot = res?.hot?.data, info = hot?.singer_info;
    if (!info?.name || !info.mid || ![String(info.id),info.mid].includes(id)) throw Error('QQ 音乐未返回匹配的艺人资料。');
    const rows = data => (data?.songlist || []).filter(s=>s.singer?.some(a=>a.mid===info.mid)).map(s=>({
      name:s.name, date:s.time_public || s.album?.time_public || '',type:'歌曲',details:s.album?.name || '',
      url:'https://y.qq.com/n/ryqq/songDetail/'+s.mid
    }));
    return {name:info.name, fetchedAt:new Date().toISOString(), notes:['本次仅查询了 QQ 音乐，跨平台检索请打开本机完整版'],
      profiles:[{platform:qq,id:info.mid,name:info.name,url:'https://y.qq.com/n/ryqq/singer/'+info.mid,
        photo:'https://y.gtimg.cn/music/photo_new/T001R300x300M000'+info.mid+'.jpg',bio:hot.singer_brief,
        fans:info.fans,songs:hot.total_song,albums:hot.total_album,hot:rows(hot),releases:rows(res.recent?.data)}]};
  }

  async function find(query,signal) {
    if (!isPages) {
      let response;
      try {
        response = await fetch((isFile?local:'')+'/api/music/artist?'+new URLSearchParams(query),{signal,credentials:'omit'});
      } catch(e) {
        if (signal.aborted) throw e;
      }
      if (response?.headers.get('content-type')?.includes('application/json')) {
        const payload = await response.json();
        if (!response.ok) throw Error(payload.error || '音乐服务暂不可用，请稍后重试。');
        if (payload.artist?.profiles?.length) return payload.artist;
      }
    }
    return direct(query,signal);
  }

  return {find,home,compact,isFile,isPages,local};
})();
