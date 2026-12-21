'use strict';
// Individually reviewed compositions, keyed by exact artist ID.
const portraits=(()=>{
  const sets={
"7gW0r5CkdEUMm42w9XpyZO":[["https://i.scdn.co/image/ab6761610000e5ebc751deb23ed62e7cadfb669a", "Spotify 艺人照"], ["https://p2.music.126.net/tedpH1POSlSdZKHx4fk-iQ==/109951168700371329.jpg", "网易云音乐 艺人照"], ["https://y.gtimg.cn/music/photo_new/T001R300x300M000003O9AXE2fz50u.jpg", "QQ音乐 艺人照"]],
  "2QcZxAgcs2I1q7CtCkl6MI": [
    [
      "https://i.scdn.co/image/ab6761610000e5eb438e5730e9e86121f329d2dd",
      "Spotify 艺人照"
    ],
    [
      "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/3c/10/da/3c10dad9-ce9a-ec05-341b-2bc911c2bde8/15UMGIM25147.rgb.jpg/800x800bb.jpg",
      "《再等幾天 (Live)》封面"
    ],
    [
      "https://p1.music.126.net/fnIWRjAzY_fm4BibWn9KcA==/109951171779212274.jpg",
      "《FEAR and DREAMS》封面"
    ]
  ],
  "5kPhAZL6iV8iDywUmIPC3g": [
    [
      "https://p1.music.126.net/ON51PsoKSxjefXW03iDZwg==/109951171782574595.jpg",
      "网易云音乐 艺人照"
    ],
    [
      "https://i.scdn.co/image/ab6761610000e5ebf75bb8d64c3d43282ad006f7",
      "Spotify 艺人照"
    ],
    [
      "https://p1.music.126.net/cZBZI_L-Q3Rvp6L1pVgJ4Q==/109951173513171483.jpg",
      "《Up in Flames》封面"
    ]
  ],
  "22JbAaWA5Abf5esf6N4PHY": [
    [
      "screenshots/avatars/ouyang-portrait-20260920.jpg",
      "艺人肖像"
    ],
    [
      "https://p1.music.126.net/bOV9q3csbmyzYXEno_Hvkw==/109951168764331667.jpg",
      "网易云音乐 艺人照"
    ],
    [
      "https://p2.music.126.net/gb8cdl5I2ZZkqJ_-HreATw==/109951171496477348.jpg",
      "《我的爱没前奏》封面"
    ]
  ],
  "7rXM91kSsqGzvYANukdQJD": [
    [
      "https://i.scdn.co/image/ab6761610000e5eb9ed73fd826c1d85b7c1cb610",
      "Spotify 艺人照"
    ],
    [
      "https://p2.music.126.net/F2WLjlvqSG7u4zPDnagEug==/109951171511702332.jpg",
      "网易云音乐 艺人照"
    ],
    [
      "https://p2.music.126.net/enCR0Xjm0a2jL7Cse6lZ5Q==/109951172511719245.jpg",
      "《执》封面"
    ]
  ],
  "6dUdiLuCRuJ7FiuIntTPEJ": [
    [
      "https://i.scdn.co/image/ab6761610000e5ebacd781044a633038cc5726ac",
      "Spotify 艺人照"
    ],
    [
      "https://p2.music.126.net/vHgX5LPws_TSNzjeTGt_sQ==/109951163087231653.jpg",
      "《神经志》封面"
    ],
    [
      "https://p2.music.126.net/IlaRWkJIqUgO11YUfmLcuw==/109951170249247598.jpg",
      "网易云音乐 艺人照"
    ]
  ],
  "2F5W6Rsxwzg0plQ0w8dSyt": [
    [
      "https://i.scdn.co/image/ab6761610000e5eb3409d48fb56c0efe3845e9d1",
      "Spotify 艺人照"
    ],
    [
      "https://p1.music.126.net/bM06VHfs1ivzKegl3nMPsg==/109951169421841547.jpg",
      "网易云音乐 艺人照"
    ],
    [
      "https://p2.music.126.net/T5eZ-cn4-_JAdsnB_WtHzQ==/109951170336953174.jpg",
      "网易云音乐 艺人照"
    ]
  ],
  "2elBjNSdBE2Y3f0j1mjrql": [
    [
      "https://i.scdn.co/image/ab6761610000e5eb87fbbe9ed03fbb500595e720",
      "Spotify 艺人照"
    ],
    [
      "https://y.gtimg.cn/music/photo_new/T002R500x500M0000041WVfh2vtlJE.jpg",
      "《西西里》封面"
    ],
    [
      "https://y.gtimg.cn/music/photo_new/T002R500x500M0000024bjiL2aocxT.jpg",
      "《发如雪》封面"
    ]
  ],
  "0PdNEiQ3MsJGCEgE13Tz60": [
    [
      "https://i.scdn.co/image/ab6761610000e5ebe031c2c433fefe3fd10f5caa",
      "Spotify 艺人照"
    ],
    [
      "https://p1.music.126.net/rr0okZOQwSxTlVeLj8bKcQ==/109951172494698800.jpg",
      "网易云音乐 艺人照"
    ],
    [
      "https://y.gtimg.cn/music/photo_new/T001R300x300M000001z2JmX09LLgL.jpg",
      "QQ音乐 艺人照"
    ]
  ]
};
  let revision=0;
  const loadImage=src=>new Promise(resolve=>{
    const img=new Image();
    img.referrerPolicy='no-referrer';
    img.onload=()=>resolve(img.naturalWidth>=200?img:null);
    img.onerror=()=>resolve(null);
    img.src=src;
  });
  async function signature(img){
    try{
      const sample=new Image();
      sample.crossOrigin='anonymous';
      sample.referrerPolicy='no-referrer';
      sample.src=img.src;
      await sample.decode();
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=16;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      ctx.drawImage(sample,0,0,16,16);
      const px=ctx.getImageData(0,0,16,16).data;
      return Array.from({length:256},(_,i)=>(px[i*4]*.3+px[i*4+1]*.59+px[i*4+2]*.11));
    }catch{return null;}
  }
  function similar(a,b){
    if(!a||!b)return false;
    const mean=x=>x.reduce((m,v)=>m+v,0)/x.length;
    const ma=mean(a),mb=mean(b);
    let xy=0,xx=0,yy=0;
    for(let i=0;i<a.length;i++){
      const x=a[i]-ma,y=b[i]-mb;
      xy+=x*y;xx+=x*x;yy+=y*y;
    }
    return xy/Math.sqrt(xx*yy)>.80;
  }
  function open(a){
    const hero=$('#hero-photo img');
    if(!hero)return;
    const dlg=$('#zoom'),figure=$('#zoom div'),strip=document.createElement('div'),label=document.createElement('p');
    const k=++revision;
    const profiles=a.snapshot?.profiles||[];
    const set=sets[profiles.find(p=>p.platform==='Spotify')?.id];
    const original=hero.currentSrc||hero.src;
    const primary=set?.find(([url])=>new URL(url,location.href).href===original);
    const options=primary?set.filter(x=>x!==primary):profiles.filter(p=>safeURL(p.photo)&&p.photo!==original).map(p=>[p.photo,p.platform+' 艺人照']);
    const images=[{img:hero.cloneNode(),label:primary?.[1]||a.name}];
    let current=0;
    strip.className='portraits';
    label.className='portrait-caption';
    const main=hero.cloneNode();
    main.removeAttribute('data-fallback');
    figure.replaceChildren(main,label,strip);
    function show(i){
      current=(i+images.length)%images.length;
      main.src=images[current].img.src;
      main.alt=a.name+' · '+images[current].label;
      label.textContent=images[current].label+(images.length>1?'     '+(current+1)+' / '+images.length:'');
      strip.hidden=images.length<2;
      [...strip.children].forEach((el,index)=>el.setAttribute('aria-pressed',String(index===current)));
    }
    function thumb(item){
      const btn=document.createElement('button'),image=item.img.cloneNode(),pos=strip.children.length;
      image.className='mini';image.alt='';image.removeAttribute('data-fallback');
      btn.setAttribute('aria-label','查看'+item.label);
      btn.append(image);btn.onclick=()=>show(pos);strip.append(btn);
    }
    thumb(images[0]);show(0);
    dlg.onkeydown=e=>{
      if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(current+(e.key==='ArrowLeft'?-1:1));}
    };
    let start;
    main.ontouchstart=e=>{start=e.touches[0].clientX;};
    main.ontouchend=e=>{const dx=e.changedTouches[0].clientX-start;if(Math.abs(dx)>42)show(current+(dx<0?1:-1));};
    main.onclick=()=>show(current+1);
    dlg.onclick=e=>{if(e.target===dlg)dlg.close();};
    dlg.showModal();
    (async()=>{
      const signatures=primary?[]:[await signature(hero)];
      if(!primary&&!signatures[0])return;
      for(const [url,text] of options){
        const img=await loadImage(url);
        if(!dlg.open||k!==revision)return;
        if(!img||images.some(item=>item.img.src===img.src))continue;
        if(!primary){
          const sig=await signature(img);
          if(!sig||signatures.some(s=>similar(s,sig)))continue;
          signatures.push(sig);
        }
        const item={img,label:text};
        images.push(item);thumb(item);show(current);
      }
    })();
  }
  return {open};
})();
