/* Modo canasta para el editor de PDF de Agenda Staff.
 *
 * Uso (unas pocas líneas en el editor):
 *   const canasta = ModoCanasta.init({
 *     root: document.querySelector('#zona-editor'),     // área central del editor
 *     dropzone: '#dropzone-pdf',                       // recuadro punteado (selector o elemento)
 *     onFiles: files => cargarPDFs(files),             // la función de carga que ya existe
 *     playerSrc: chrome.runtime.getURL('jugador.png'), // el jugador (opcional)
 *   });
 *   barra.insertBefore(canasta.button, botonModoClaro); // botón "Modo canasta"
 *
 * Apagado no hace nada: los archivos siguen su camino normal.
 * Encendido: los PDF que se arrastran o se eligen caen al suelo; al encestar se abren en el editor (onFiles).
 * No necesita permisos nuevos ni código en línea (válido para Manifest V3).
 */
(function(){
'use strict';
const G=2000,R=22,STEP=1/120,MAXPULL=130,HALF=58;
const NS='http://www.w3.org/2000/svg';

function init(opts){
  const o=Object.assign({playerSrc:null,accept:f=>/\.pdf$/i.test(f.name)||f.type==='application/pdf',inputSelector:null,light:false,storageKey:'modoCanasta'},opts);
  const resolve=x=>typeof x==='string'?document.querySelector(x):x;
  let on=false,tokens=[],geo=null,raf=0,last=0,dragging=false;

  /* ---------- capa ---------- */
  const ov=document.createElement('div');ov.className='mc-overlay';ov.hidden=true;
  ov.innerHTML=
    `<img class="mc-player" alt="" hidden draggable="false"><div class="mc-tag" hidden></div><svg class="mc-layer mc-back"></svg><div class="mc-files"></div><svg class="mc-layer mc-front"></svg><svg class="mc-layer mc-aim"></svg>`+
    `<div class="mc-hint">Suelta aquí tus PDF y lánzalos a canasta</div>`+
    `<button type="button" class="mc-skip" hidden>Cargar sin tirar</button>`;
  document.body.appendChild(ov);
  const back=ov.querySelector('.mc-back'),front=ov.querySelector('.mc-front'),aim=ov.querySelector('.mc-aim'),
    filesEl=ov.querySelector('.mc-files'),
    hint=ov.querySelector('.mc-hint'),player=ov.querySelector('.mc-player'),tag=ov.querySelector('.mc-tag'),skip=ov.querySelector('.mc-skip');
  if(o.light)ov.classList.add('mc-light');
  if(o.playerSrc){player.src=o.playerSrc;player.hidden=false}
  /* jugador: idle / carga / lanza / celebra / falla */
  let playerTimer=0;
  function act(state,ms){if(!o.playerSrc)return;clearTimeout(playerTimer);player.className='mc-player mc-p-'+state;
    if(ms)playerTimer=setTimeout(()=>{player.className='mc-player'},ms)}

  /* ---------- botón ---------- */
  const button=document.createElement('button');button.type='button';button.id='btnModoCanasta';button.className='toolbar-btn secondary mc-toggle';button.setAttribute('aria-pressed','false');button.setAttribute('aria-label','Modo canasta');button.title='Modo canasta';
  button.innerHTML=`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M5.6 5.6c3.5 3 3.5 9.8 0 12.8M18.4 5.6c-3.5 3-3.5 9.8 0 12.8"/></svg>`;
  button.addEventListener('click',()=>set(!on));

  /* ---------- guardar preferencia ---------- */
  const store={
    get(cb){try{if(window.chrome&&chrome.storage&&chrome.storage.local){chrome.storage.local.get(o.storageKey,r=>cb(!!(r&&r[o.storageKey])));return}}catch(e){}
      try{cb(localStorage.getItem(o.storageKey)==='1')}catch(e){cb(false)}},
    set(v){try{if(window.chrome&&chrome.storage&&chrome.storage.local){chrome.storage.local.set({[o.storageKey]:v});return}}catch(e){}
      try{localStorage.setItem(o.storageKey,v?'1':'0')}catch(e){}}};

  function set(v,silent){
    if(v===on)return;on=v;button.setAttribute('aria-pressed',String(on));ov.hidden=!on;if(!silent)store.set(on);
    if(on){measure();drawHoop();last=performance.now();raf=requestAnimationFrame(step)}
    else{cancelAnimationFrame(raf);flushAll()}}

  /* ---------- geometría: el aro cuelga del recuadro punteado ---------- */
  function measure(){
    const root=resolve(o.root)||document.body,r=root.getBoundingClientRect(),z=resolve(o.dropzone),zr=z&&z.getBoundingClientRect();
    ov.style.left=r.left+'px';ov.style.top=r.top+'px';ov.style.width=r.width+'px';ov.style.height=r.height+'px';
    let cx=r.width/2,by=80;const zv=!!(zr&&zr.width>0&&zr.height>0&&z.offsetParent!==null);
    if(zv){cx=zr.left-r.left+zr.width/2;by=zr.bottom-r.top-58}
    ov.style.visibility=(zv||tokens.length||dragging)?'':'hidden';
    const g={W:r.width,H:r.height,cx,by,rimY:by+68,floor:r.height-150,left:r.left,top:r.top};
    g.K=Math.max(16,Math.sqrt(2*G*(g.floor-g.rimY+170))/(MAXPULL-30));
    const changed=!geo||Math.abs(geo.cx-g.cx)>.5||Math.abs(geo.by-g.by)>.5||Math.abs(geo.W-g.W)>.5||Math.abs(geo.H-g.H)>.5;
    geo=g;if(changed){drawHoop();place()}}
  function place(){
    hint.style.left=geo.cx+'px';hint.style.top=(geo.rimY+92)+'px';hint.style.opacity=tokens.length?0:1}
  function drawHoop(){if(!geo)return;const{cx,by,rimY}=geo,L=cx-HALF,Rr=cx+HALF;
    back.innerHTML=`<rect class="mc-board" x="${cx-48}" y="${by}" width="96" height="60" rx="3" fill="var(--mc-card)" stroke="#ee6a2b" stroke-width="2.5"/>`+
      `<rect x="${cx-22}" y="${by+16}" width="44" height="30" rx="1" fill="none" stroke="#ee6a2b" stroke-width="1.5" opacity=".5"/>`+
      `<rect x="${cx-8}" y="${by+58}" width="16" height="9" rx="1" fill="#ee6a2b"/>`+
      `<ellipse cx="${cx}" cy="${rimY}" rx="${HALF}" ry="6" fill="none" stroke="#c4521c" stroke-width="4"/>`;
    const n=8,top=[],bot=[],mid=[];for(let i=0;i<=n;i++){top.push([L+2+112*i/n,rimY+2+Math.sin(Math.PI*i/n)*4]);bot.push([cx-34+68*i/n,rimY+68])}
    top.forEach((p,i)=>mid.push([(p[0]+bot[i][0])/2,rimY+35]));let d='';
    for(let i=0;i<n;i++)d+=`M${top[i]}L${mid[i+1]}M${top[i+1]}L${mid[i]}M${mid[i]}L${bot[i+1]}M${mid[i+1]}L${bot[i]}`;
    d+=`M${mid[0]}L${mid[n]}M${bot[0]}L${bot[n]}`;
    front.innerHTML=`<g class="mc-net" style="transform-origin:${cx}px ${rimY}px" stroke="var(--mc-net)" stroke-width="1.5" fill="none"><path d="${d}"/></g>`+
      `<path d="M${L} ${rimY} A${HALF} 6 0 0 0 ${Rr} ${rimY}" fill="none" stroke="#ee6a2b" stroke-width="5" stroke-linecap="round"/>`}

  /* ---------- física ---------- */
  function collide(b,spin){for(const px of [geo.cx-HALF,geo.cx+HALF]){const dx=b.x-px,dy=b.y-geo.rimY,d=Math.hypot(dx,dy);
    if(d<R&&d>0){const nx=dx/d,ny=dy/d;b.x=px+nx*R;b.y=geo.rimY+ny*R;const vn=b.vx*nx+b.vy*ny;
      if(vn<0){b.vx-=1.6*vn*nx;b.vy-=1.6*vn*ny;if(spin)b.vr+=(Math.random()-.5)*500}}}}
  const through=(py,b)=>py<geo.rimY&&b.y>=geo.rimY&&b.vy>0&&b.x>geo.cx-HALF+8&&b.x<geo.cx+HALF-8;
  function predict(x,y,vx,vy){const b={x,y,vx,vy},pts=[];let ok=false;
    for(let i=0;i<300;i++){const py=b.y;b.vy+=G*STEP;b.x+=b.vx*STEP;b.y+=b.vy*STEP;collide(b,false);
      if(through(py,b)){ok=true;pts.push([b.x,b.y]);break}
      if(b.y<R){b.y=R;b.vy=Math.abs(b.vy)*.4}
      if(b.x<R||b.x>geo.W-R||(b.y>geo.floor&&b.vy>0))break;if(i%6===0)pts.push([b.x,b.y])}
    return{pts,ok}}
  /* la trayectoria aparece después del primer fallo con ese PDF */
  const HELP_AFTER=1;
  function drawAim(ax,ay,x,y,vx,vy,help,from){const f=from||{x,y},{pts,ok}=help?predict(f.x,f.y,vx,vy):{pts:[],ok:false},c=ok?'#22a06b':'#ee6a2b',n=pts.length;
    let s=`<line x1="${ax}" y1="${ay}" x2="${x}" y2="${y}" stroke="var(--mc-line)" stroke-width="3" stroke-linecap="round" stroke-dasharray="2 6"/><circle cx="${ax}" cy="${ay}" r="5" fill="none" stroke="var(--mc-line)" stroke-width="2"/>`;
    pts.forEach((p,i)=>{s+=`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${(4.5-2.5*i/n).toFixed(2)}" fill="${c}" opacity="${(1-.6*i/n).toFixed(2)}"/>`});
    if(ok&&n){const e=pts[n-1];s+=`<text x="${e[0]}" y="${e[1]-14}" text-anchor="middle" font-size="13" font-weight="700" fill="${c}">¡Entra!</text>`}
    aim.innerHTML=s}

  /* ---------- archivos en el suelo ---------- */
  function addFiles(files,at){
    files.forEach((f,i)=>{
      const el=document.createElement('div');el.className='mc-file mc-flying';
      el.innerHTML=`<div class="mc-doc"><i></i><i></i><i></i><span class="mc-badge">PDF</span></div><div class="mc-label"></div>`;
      el.querySelector('.mc-label').textContent=f.name;filesEl.appendChild(el);
      const x=at?Math.min(geo.W-40,Math.max(40,at.x+i*30)):Math.min(geo.W-40,(o.playerSrc?200:60)+(tokens.length+i)*70);
      const y=at?Math.min(geo.floor,Math.max(40,at.y)):geo.floor-140;
      const t={el,file:f,x,y,vx:at?0:40,vy:at?0:-200,rot:0,vr:0,mode:'fall',scored:false,misses:0,shot:false,op:1,sc:1,acc:0};
      tokens.push(t);
      if(o.playerSrc){t.x=at?t.x:geo.W/2;t.y=at?t.y:geo.floor;toHand(t,i*.12)}else bindDrag(t);
      render(t)});
    sync()}
  /* ---------- con jugador: el PDF va a la mano de César y sale de ahí ---------- */
  const HAND={x:.72,y:.13};
  function hand(){return{x:player.offsetLeft+player.offsetWidth*HAND.x,y:player.offsetTop+player.offsetHeight*HAND.y}}
  function toHand(t,delay){t.mode='toHand';t.from={x:t.x,y:t.y,rot:t.rot};t.age=-(delay||0);t.el.classList.add('mc-flying')}
  const held=()=>tokens.filter(t=>t.mode==='held');
  function syncTag(){if(!o.playerSrc)return;const h=[...tokens.filter(t=>t.mode==='aim'),...held()];tag.hidden=!h.length;
    if(h.length){tag.textContent=h[0].file.name+(h.length>1?`  ·  ${h.length-1} más`:'');
      tag.style.left=(player.offsetLeft+player.offsetWidth/2)+'px';tag.style.top=(player.offsetTop-30)+'px'}}
  if(o.playerSrc){let cur=null,start={x:0,y:0},pull={x:0,y:0};
    const pt=e=>({x:e.clientX-geo.left,y:e.clientY-geo.top});
    player.addEventListener('pointerdown',e=>{const h=held();if(!h.length)return;e.preventDefault();player.setPointerCapture(e.pointerId);
      cur=h[0];cur.mode='aim';start=pt(e);pull={x:0,y:0};act('carga');syncTag()});
    player.addEventListener('pointermove',e=>{if(!cur)return;const p=pt(e);let dx=p.x-start.x,dy=p.y-start.y;const d=Math.hypot(dx,dy);
      if(d>MAXPULL){dx*=MAXPULL/d;dy*=MAXPULL/d}pull={x:dx,y:dy};const a=hand();
      drawAim(a.x,a.y,a.x+dx,a.y+dy,-dx*geo.K,-dy*geo.K,cur.misses>=HELP_AFTER,a)});
    const up=()=>{if(!cur)return;const t=cur;cur=null;aim.innerHTML='';
      if(Math.hypot(pull.x,pull.y)<15){t.mode='held';act('idle',1);syncTag();return}
      const a=hand();t.x=a.x;t.y=a.y;t.rot=0;t.op=1;t.sc=1;t.el.style.visibility='';
      t.vx=-pull.x*geo.K;t.vy=-pull.y*geo.K;t.vr=t.vx*.4;t.mode='fly';t.shot=true;t.acc=0;t.age=0;act('lanza',450);render(t);syncTag()};
    player.addEventListener('pointerup',up);player.addEventListener('pointercancel',up)}
  function render(t){t.el.style.transform=`translate(${t.x-27}px,${t.y-34}px) rotate(${t.rot}deg) scale(${t.sc})`;t.el.style.opacity=t.op}
  function removeTok(t){t.el.remove();tokens=tokens.filter(x=>x!==t);sync()}
  function sync(){const left=tokens.filter(t=>!t.scored).length;skip.hidden=!left;skip.textContent=`Cargar sin tirar (${left})`;hint.style.opacity=tokens.length?0:1;syncTag()}
  function flushAll(){const fs=tokens.filter(t=>!t.scored).map(t=>t.file);tokens.slice().forEach(t=>{if(!t.scored)removeTok(t)});if(fs.length)o.onFiles(fs)}
  skip.addEventListener('click',flushAll);

  function bindDrag(t){let ax=0,ay=0,start={x:0,y:0};
    const pt=e=>({x:e.clientX-geo.left,y:e.clientY-geo.top});
    t.el.addEventListener('pointerdown',e=>{if(t.mode!=='rest')return;e.preventDefault();t.el.setPointerCapture(e.pointerId);
      t.mode='drag';t.el.classList.add('mc-drag','mc-flying');ax=t.x;ay=t.y;start=pt(e);act('carga')});
    t.el.addEventListener('pointermove',e=>{if(t.mode!=='drag')return;const p=pt(e);let dx=p.x-start.x,dy=p.y-start.y;const d=Math.hypot(dx,dy);
      if(d>MAXPULL){dx*=MAXPULL/d;dy*=MAXPULL/d}t.x=ax+dx;t.y=Math.min(geo.H-34,ay+dy);t.rot=dx*.12;render(t);
      drawAim(ax,ay,t.x,t.y,-(t.x-ax)*geo.K,-(t.y-ay)*geo.K,t.misses>=HELP_AFTER)});
    const up=()=>{if(t.mode!=='drag')return;t.el.classList.remove('mc-drag');aim.innerHTML='';
      const dx=t.x-ax,dy=t.y-ay;if(Math.hypot(dx,dy)<15){t.x=ax;t.y=ay;t.rot=0;t.mode='rest';t.el.classList.remove('mc-flying');render(t);act('idle',1);return}
      t.vx=-dx*geo.K;t.vy=-dy*geo.K;t.vr=t.vx*.4;t.mode='fly';t.shot=true;act('lanza',450);t.acc=0;t.age=0};
    t.el.addEventListener('pointerup',up);t.el.addEventListener('pointercancel',up)}

  function landed(t){t.mode='rest';t.el.classList.remove('mc-flying');if(!t.shot)return;t.shot=false;t.misses++;act('falla',900);
    if(t.misses===HELP_AFTER){const p=document.createElement('div');p.className='mc-pop mc-help';p.textContent='Te enseño la trayectoria';
      const at=o.playerSrc?hand():t;p.style.left=at.x+'px';p.style.top=(at.y-60)+'px';ov.appendChild(p);setTimeout(()=>p.remove(),1800)}
    if(o.playerSrc){tokens=[t,...tokens.filter(x=>x!==t)];toHand(t,.35)}}
  function score(t){t.scored=true;act('celebra',1300);
    const net=front.querySelector('.mc-net');net.classList.remove('mc-swish');void net.getBoundingClientRect();net.classList.add('mc-swish');
    /* mensaje grande: va fuera de la capa para que se siga viendo cuando se abre el CV */
    const p=document.createElement('div');p.className='mc-fichado';p.textContent='FICHADO PARA LA PLANTILLA';
    p.style.left=(geo.left+geo.W/2)+'px';p.style.top=(geo.top+geo.H*0.42)+'px';document.body.appendChild(p);setTimeout(()=>p.remove(),2200);
    setTimeout(()=>o.onFiles([t.file]),450);sync()}

  function step(now){
    const dt=Math.min((now-last)/1000,1/30);last=now;measure();
    for(const t of tokens.slice()){
      if(t.mode==='fly'&&t.scored){t.vy+=G*dt;t.vx*=.8;t.x+=(geo.cx-t.x)*.18;if(t.y>geo.rimY+3)t.vy=Math.min(t.vy,360);t.rot*=.9;
        if(t.y>geo.rimY+18)t.sc=Math.max(.75,t.sc-dt*1.2);if(t.y>geo.rimY+63)t.op=Math.max(0,t.op-dt*3.5);
        t.x+=t.vx*dt;t.y+=t.vy*dt;render(t);if(t.op<=0)removeTok(t);continue}
      if(t.mode==='toHand'){t.age+=dt;if(t.age<0)continue;const k=Math.min(1,t.age/.5),e=1-Math.pow(1-k,3),a=hand();
        t.x=t.from.x+(a.x-t.from.x)*e;t.y=t.from.y+(a.y-t.from.y)*e-Math.sin(Math.PI*k)*60;t.rot=t.from.rot*(1-e);t.sc=1-.4*e;render(t);
        if(k>=1){t.mode='held';t.el.style.visibility='hidden';t.sc=1;syncTag()}continue}
      if(t.mode!=='fly'&&t.mode!=='fall')continue;
      t.age=(t.age||0)+dt;t.acc+=dt;
      while(t.acc>=STEP&&!t.scored){t.acc-=STEP;const py=t.y;t.vy+=G*STEP;t.x+=t.vx*STEP;t.y+=t.vy*STEP;t.rot+=t.vr*STEP;
        if(t.mode==='fly'){collide(t,true);if(through(py,t))score(t)}}
      if(!t.scored){
        if(t.x<R){t.x=R;t.vx=Math.abs(t.vx)*.6}if(t.x>geo.W-R){t.x=geo.W-R;t.vx=-Math.abs(t.vx)*.6}
        if(t.y<R){t.y=R;t.vy=Math.abs(t.vy)*.4}
        if(t.y>geo.floor&&t.vy>=0){t.y=geo.floor;t.vy=-t.vy*.4;t.vx*=.7;t.vr*=.5;
          if(Math.abs(t.vy)<90){t.vy=0;if(Math.abs(t.vx)<25){t.vx=0;t.vr=0;t.rot=0;landed(t)}}}
        if(t.age>6&&t.mode!=='rest'){t.y=geo.floor;t.vx=t.vy=t.vr=t.rot=0;landed(t)}}
      render(t)}
    raf=requestAnimationFrame(step)}

  /* ---------- desviar archivos solo cuando el modo está encendido ---------- */
  const pdfsOf=list=>{const fs=[...(list||[])];return fs.length&&fs.every(o.accept)?fs:null};
  const inside=e=>e.clientX>=geo.left&&e.clientX<=geo.left+geo.W&&e.clientY>=geo.top&&e.clientY<=geo.top+geo.H;
  window.addEventListener('dragover',e=>{if(!on||!e.dataTransfer||![...e.dataTransfer.types].includes('Files'))return;measure();
    dragging=true;if(inside(e)){e.preventDefault();ov.classList.add('mc-over')}else ov.classList.remove('mc-over')},true);
  window.addEventListener('dragleave',e=>{if(on&&!e.relatedTarget){ov.classList.remove('mc-over');dragging=false}},true);
  window.addEventListener('drop',e=>{ov.classList.remove('mc-over');dragging=false;if(!on)return;measure();const fs=pdfsOf(e.dataTransfer&&e.dataTransfer.files);
    if(!fs||!inside(e))return;e.preventDefault();e.stopImmediatePropagation();addFiles(fs,{x:e.clientX-geo.left,y:e.clientY-geo.top})},true);
  window.addEventListener('change',e=>{if(!on)return;const inp=e.target;if(!(inp instanceof HTMLInputElement)||inp.type!=='file')return;
    const ok=o.inputSelector?inp.matches(o.inputSelector):/pdf/i.test(inp.accept||'');if(!ok)return;
    const fs=pdfsOf(inp.files);if(!fs)return;e.stopImmediatePropagation();inp.value='';measure();addFiles(fs,null)},true);

  store.get(v=>{if(v)set(true,true)});
  return{button,enable:()=>set(true),disable:()=>set(false),isOn:()=>on,setLight:v=>ov.classList.toggle('mc-light',!!v)};
}
window.ModoCanasta={init};
})();