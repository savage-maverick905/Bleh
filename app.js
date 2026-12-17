const $=s=>document.querySelector(s), VID=/\.(mp4|mkv|webm|m4v|mov|avi|wmv)$/i, DOC=/\.(pdf|txt)$/i;
const CATS=['Movies','TV Series','Documentaries','Courses','Lectures','Books','Textbooks','Lecture notes','Research papers','Manuals','Personal'];
const sorter=new Intl.Collator(undefined,{numeric:true}).compare;
let db,root,S={items:[],state:{}},cleanup=()=>{};
if(window.pdfjsLib)pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
const idb=(mode,fn)=>new Promise((ok,no)=>{const t=db.transaction('kv',mode),r=fn(t.objectStore('kv'));t.oncomplete=()=>ok(r.result);t.onerror=()=>no(t.error)});
const get=k=>idb('readonly',s=>s.get(k)), put=(k,v)=>idb('readwrite',s=>s.put(v,k));
const save=()=>put('lib',S), st=id=>S.state[id]??={};
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
const btn=(t,f)=>el('button',{textContent:t,onclick:f});

async function allowed(){
  if(!root)return false;
  const o={mode:'read'};
  return await root.queryPermission(o)==='granted'||await root.requestPermission(o)==='granted';
}
async function walk(dir,path,out){
  for await(const h of dir.values()){
    const p=path+h.name;
    if(h.kind==='directory'){if(!/^[.$]|System Volume/.test(h.name))await walk(h,p+'/',out)}
    else if(VID.test(h.name)||DOC.test(h.name)){
      const f=await h.getFile();
      out.push({id:p+'|'+f.size,path:p,size:f.size,added:f.lastModified});
    }
  }
}
async function scan(){
  try{
    if(!await allowed())return;
    $('#rescan').textContent='Scanning…';
    const out=[];await walk(root,'',out);
    S.items=out.sort((a,b)=>sorter(a.path,b.path));await save();render();
  }catch(e){console.error(e);alert('Could not read the folder. Reconnect the drive, then rescan.')}
  finally{$('#rescan').textContent='Rescan'}
}
async function fileOf(it){
  if(!await allowed())throw Error('Folder access was not granted');
  const parts=it.path.split('/'),name=parts.pop();let d=root;
  for(const p of parts)d=await d.getDirectoryHandle(p);
  return (await d.getFileHandle(name)).getFile();
}
const title=it=>it.path.split('/').pop().replace(/\.\w+$/,'').replace(/[._]+/g,' ');
function cat(it){
  if(st(it.id).cat)return st(it.id).cat;
  const hit=CATS.find(c=>it.path.toLowerCase().includes(c.toLowerCase()));
  if(hit)return hit;
  if(DOC.test(it.path))return 'Books';
  return /s\d+e\d+/i.test(it.path)?'TV Series':/course|lecture|week/i.test(it.path)?'Courses':'Movies';
}

const thumbs=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){thumbs.unobserve(e.target);queue=queue.then(()=>cover(e.target)).catch(console.warn)}}));
let queue=Promise.resolve();
async function cover(art){
  const it=art.item;let url=await get('thumb:'+it.id);
  if(!url){
    if(!root||await root.queryPermission({mode:'read'})!=='granted')return;
    if(VID.test(it.path)){url=await frame(await fileOf(it));await put('thumb:'+it.id,url)}
    else{
    const task=openPdf(await fileOf(it));
    try{
      const page=await(await task.promise).getPage(1),vp=page.getViewport({scale:220/page.getViewport({scale:1}).width});
      const c=el('canvas',{width:vp.width,height:vp.height});
      await page.render({canvasContext:c.getContext('2d'),viewport:vp}).promise;
      url=c.toDataURL('image/jpeg',.7);await put('thumb:'+it.id,url);
    }finally{await task.destroy()}
    }
  }
  art.style.backgroundImage=`url(${url})`;art.textContent='';
}
function frame(file){
  const src=URL.createObjectURL(file),v=el('video',{muted:true,preload:'auto'});let timer;
  return new Promise((ok,no)=>{
    timer=setTimeout(()=>no(Error('thumbnail timeout')),8000);
    v.onerror=()=>no(Error('unsupported video'));
    v.onloadedmetadata=()=>v.currentTime=Math.min(v.duration*.1,120)||1;
    v.onseeked=()=>{if(!v.videoWidth)return no(Error('no picture'));
      const c=el('canvas',{width:320,height:320*v.videoHeight/v.videoWidth});
      c.getContext('2d').drawImage(v,0,0,c.width,c.height);ok(c.toDataURL('image/jpeg',.7))};
    v.src=src;
  }).finally(()=>{clearTimeout(timer);v.removeAttribute('src');v.load();URL.revokeObjectURL(src)});
}
function openPdf(file){
  const t=new pdfjsLib.PDFDataRangeTransport(file.size,null);
  t.requestDataRange=async(a,b)=>t.onDataRange(a,new Uint8Array(await file.slice(a,b).arrayBuffer()));
  return pdfjsLib.getDocument({range:t,disableAutoFetch:true,disableStream:true,isEvalSupported:false});
}

function card(it){
  const s=st(it.id),doc=DOC.test(it.path);
  const art=el('div',{className:'art',textContent:title(it),item:it});
  if(/pdf$/i.test(it.path)||VID.test(it.path))thumbs.observe(art);
  return el('button',{className:'item'+(doc?' doc':''),onclick:()=>open(it)},art,
    el('div',{className:'bar2',style:`width:${(s.frac||0)*100}%`}),
    el('small',{textContent:(s.fav?'★ ':'')+title(it)}),
    el('small',{textContent:`${cat(it)}, ${(it.size/1048576).toFixed(1)} MB${s.total?`, ${s.page}/${s.total} pages`:''}${s.done?', finished':''}`}));
}
function render(){
  thumbs.disconnect();const home=$('#home'),q=$('#q').value.toLowerCase(),f=$('#filter').value;
  home.replaceChildren();
  const row=(name,list)=>list.length&&home.append(el('h2',{textContent:name}),el('div',{className:'row'},...list.map(card)));
  if(!S.items.length)return home.append(el('p',{textContent:'Choose the folder on your drive that holds your videos and documents.'}));
  if(q||f!=='All'){
    const list=S.items.filter(i=>(i.path+' '+cat(i)).toLowerCase().includes(q)&&(f==='All'||(f==='Favourites'?st(i.id).fav:cat(i)===f)));
    return list.length?row('Results',list.slice(0,300)):home.append(el('p',{textContent:'Nothing matches. Try another word or filter.'}));
  }
  const going=S.items.filter(i=>st(i.id).seen&&!st(i.id).done).sort((a,b)=>st(b.id).seen-st(a.id).seen);
  row('Continue watching',going.filter(i=>VID.test(i.path)));
  row('Continue reading',going.filter(i=>DOC.test(i.path)));
  row('Recently added',[...S.items].sort((a,b)=>b.added-a.added).slice(0,12));
  CATS.forEach(c=>row(c,S.items.filter(i=>cat(i)===c).slice(0,60)));
}

function close(){cleanup();cleanup=()=>{};$('#view').hidden=true;$('#stage').replaceChildren();$('#stage').className='';save();render()}
async function open(it){
  let file;
  try{file=await fileOf(it)}catch(e){return alert('File unavailable. Reconnect the drive and try again.')}
  cleanup();const s=st(it.id),tools=$('#tools'),stage=$('#stage');s.seen=Date.now();
  stage.replaceChildren();$('#view').hidden=false;
  const move=el('select',{ariaLabel:'Category',onchange:e=>{s.cat=e.target.value;save()}},...CATS.map(c=>el('option',{textContent:c})));move.value=cat(it);
  const fav=btn(s.fav?'★ Favourite':'☆ Favourite',()=>{s.fav=!s.fav;fav.textContent=s.fav?'★ Favourite':'☆ Favourite';save()});
  tools.replaceChildren(btn('Back',close),el('span',{textContent:title(it)}),fav,move,
    btn('Mark finished',()=>{s.done=true;s.frac=1;save()}),
    btn('Remove from continue',()=>{delete s.seen;close();delete s.seen}));
  try{
    if(VID.test(it.path))video(it,file,s,tools,stage);
    else if(/txt$/i.test(it.path))stage.append(el('pre',{textContent:await file.slice(0,2e6).text()}));
    else await pdf(file,s,tools,stage);
  }catch(e){console.error(e);stage.append(el('pre',{textContent:'This file could not be opened. It may be damaged or password protected.'}))}
}
function video(it,file,s,tools,stage){
  const url=URL.createObjectURL(file),v=el('video',{src:url,controls:true,autoplay:true});
  const group=i=>i.path.split('/').slice(0,-1).slice(0,2).join('/');
  const list=S.items.filter(i=>VID.test(i.path)&&group(i)===group(it));
  const go=d=>{const n=list[list.findIndex(i=>i.id===it.id)+d];if(n)open(n)};
  const speed=el('select',{ariaLabel:'Speed',onchange:e=>v.playbackRate=+e.target.value},...[.25,.5,1,1.25,1.5,2,3].map(n=>el('option',{value:n,textContent:n+'×'})));speed.value=1;
  tools.append(btn('Previous',()=>go(-1)),btn('Next',()=>go(1)),speed);
  let last=0,sub,subUrl,offset=0;
  const addSubs=async f=>{
    let t=await f.text();
    if(!/^\uFEFF?WEBVTT/.test(t))t='WEBVTT\n\n'+t.replace(/\r/g,'').replace(/(\d\d:\d\d:\d\d),(\d{3})/g,'$1.$2');
    if(!v.isConnected)return;
    sub?.remove();URL.revokeObjectURL(subUrl);offset=0;
    subUrl=URL.createObjectURL(new Blob([t],{type:'text/vtt'}));
    sub=el('track',{kind:'subtitles',label:f.name,src:subUrl,default:true});v.append(sub);sub.track.mode='showing';
  };
  const picker=el('input',{type:'file',accept:'.srt,.vtt',hidden:true,onchange:e=>e.target.files[0]&&addSubs(e.target.files[0])});
  const shift=d=>{const cues=[...sub?.track.cues||[]];if(!cues.length)return;offset+=d;cues.forEach(c=>{c.startTime+=d;c.endTime+=d});delayText.textContent=`Subtitle delay ${offset.toFixed(1)} s`};
  const delayText=el('span');
  const done=list.filter(i=>st(i.id).done).length;
  tools.append(btn('Load subtitles',()=>picker.click()),picker,btn('Subtitles earlier',()=>shift(-.5)),btn('Subtitles later',()=>shift(.5)),delayText,
    el('span',{textContent:`${done} of ${list.length} finished (${Math.round(done/list.length*100)||0}%)`}));
  (async()=>{
    const parts=it.path.split('/'),base=parts.pop().replace(/\.\w+$/,'');let d=root;
    for(const p of parts)d=await d.getDirectoryHandle(p);
    for(const ext of ['.srt','.vtt','.en.srt']){
      try{return await addSubs(await(await d.getFileHandle(base+ext)).getFile())}catch(e){if(e.name!=='NotFoundError')throw e}
    }
  })().catch(console.warn);
  v.onloadedmetadata=()=>{if(s.time&&!s.done)v.currentTime=s.time};
  v.ontimeupdate=()=>{if(!v.duration)return;s.time=v.currentTime;s.frac=v.currentTime/v.duration;s.done=s.frac>=.95;if(Date.now()-last>5000){last=Date.now();save()}};
  v.onended=()=>go(1);
  v.onerror=()=>{if(v.getAttribute('src'))alert('This browser cannot play this video format. MP4 and WebM work best.')};
  const keys=e=>{
    if(/INPUT|SELECT|BUTTON/.test(e.target.tagName))return;
    const k=e.key.toLowerCase(),acts={' ':()=>v.paused?v.play():v.pause(),arrowleft:()=>v.currentTime-=10,arrowright:()=>v.currentTime+=10,
      arrowup:()=>v.volume=Math.min(1,v.volume+.1),arrowdown:()=>v.volume=Math.max(0,v.volume-.1),m:()=>v.muted=!v.muted,n:()=>go(1),p:()=>go(-1),
      f:()=>document.fullscreenElement?document.exitFullscreen():stage.requestFullscreen()};
    if(acts[k]){e.preventDefault();acts[k]()}
  };
  addEventListener('keydown',keys,true);stage.append(v);
  cleanup=()=>{removeEventListener('keydown',keys,true);v.pause();v.removeAttribute('src');v.load();URL.revokeObjectURL(url);URL.revokeObjectURL(subUrl);save()};
}
async function pdf(file,s,tools,stage){
  const task=openPdf(file);let dead=false,job,turn=0;
  cleanup=()=>{dead=true;onkeydown=null;task.destroy()};
  const doc=await task.promise;if(dead)return;
  let n=Math.min(s.page||1,doc.numPages),zoom=1.3;s.marks??=[];s.total=doc.numPages;
  const num=el('input',{type:'number',min:1,max:doc.numPages,style:'width:70px',ariaLabel:'Page',onchange:e=>show(+e.target.value)});
  const jump=el('select',{ariaLabel:'Contents and bookmarks',onchange:async e=>{
    let d=e.target.value;if(d[0]==='b')return show(+d.slice(1));
    d=JSON.parse(d);if(typeof d==='string')d=await doc.getDestination(d);
    if(d)show(1+(typeof d[0]==='object'?await doc.getPageIndex(d[0]):d[0]))}});
  const outline=await doc.getOutline()||[];
  const fill=()=>{jump.replaceChildren(el('option',{textContent:'Contents and bookmarks',disabled:true,selected:true}),
    ...s.marks.map(p=>el('option',{value:'b'+p,textContent:'Bookmark, page '+p})));
    const add=(l,d)=>l.forEach(o=>{if(o.dest)jump.append(el('option',{value:JSON.stringify(o.dest),textContent:'— '.repeat(d)+o.title}));add(o.items,d+1)});add(outline,0)};
  async function show(p){
    n=Math.max(1,Math.min(doc.numPages,p||1));const my=++turn;
    const page=await doc.getPage(n),text=await page.getTextContent();
    if(my!==turn||dead)return;job?.cancel();
    const vp=page.getViewport({scale:zoom}),c=el('canvas',{width:vp.width,height:vp.height}),layer=el('div',{className:'tl'}),box=el('div',{id:'page'},c,layer);
    layer.style.setProperty('--scale-factor',zoom);stage.replaceChildren(box);
    job=page.render({canvasContext:c.getContext('2d'),viewport:vp});
    pdfjsLib.renderTextLayer({textContentSource:text,container:layer,viewport:vp,textDivs:[]});
    num.value=n;s.page=n;s.frac=n/doc.numPages;if(n===doc.numPages)s.done=true;save();
    await job.promise.catch(()=>{});
  }
  const find=el('input',{placeholder:'Find in document, press Enter',onkeydown:async e=>{
    const q=e.target.value.toLowerCase();if(e.key!=='Enter'||!q)return;
    for(let i=1;i<=doc.numPages&&!dead;i++){
      const p=(n-1+i)%doc.numPages+1,t=await(await doc.getPage(p)).getTextContent();
      if(t.items.map(x=>x.str).join(' ').toLowerCase().includes(q)){await show(p);$('.tl').querySelectorAll('span').forEach(x=>{if(x.textContent.toLowerCase().includes(q))x.style.background='#e8b04b66'});return}
    }
    alert('No match in this document.')}});
  tools.append(btn('Previous page',()=>show(n-1)),num,el('span',{textContent:'of '+doc.numPages}),btn('Next page',()=>show(n+1)),
    btn('Zoom out',()=>{zoom=Math.max(.5,zoom-.2);show(n)}),btn('Zoom in',()=>{zoom=Math.min(4,zoom+.2);show(n)}),
    btn('Dark pages',()=>stage.classList.toggle('dark')),btn('Bookmark',()=>{s.marks=s.marks.includes(n)?s.marks.filter(p=>p!==n):[...s.marks,n].sort((a,b)=>a-b);fill();save()}),jump,find);
  onkeydown=e=>{if(/INPUT|SELECT/.test(e.target.tagName))return;if(e.key==='ArrowRight')show(n+1);if(e.key==='ArrowLeft')show(n-1)};
  fill();await show(n);
}

$('#filter').append(...['All','Favourites',...CATS].map(c=>el('option',{textContent:c})));
$('#q').oninput=$('#filter').onchange=()=>render();
$('#add').onclick=async()=>{
  if(!window.showDirectoryPicker)return alert('Open OBLIVION in Chrome or Edge on your PC.');
  try{root=await showDirectoryPicker();await put('root',root);await scan()}catch(e){if(e.name!=='AbortError')console.error(e)}
};
$('#rescan').onclick=()=>root?scan():$('#add').click();
$('#fs').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
const req=indexedDB.open('oblivion',1);
req.onupgradeneeded=()=>req.result.createObjectStore('kv');
req.onsuccess=async()=>{db=req.result;S=await get('lib')||S;root=await get('root');render()};
navigator.serviceWorker?.register('sw.js');
