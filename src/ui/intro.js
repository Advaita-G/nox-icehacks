import {QuadraticBezierCurve,Vector2,MathUtils} from 'three'
import style from './intro.css?inline'

const root = document.querySelector('nox-intro').attachShadow({mode:'open'})
root.innerHTML = `<style>${style}</style>
<main>
<canvas id="sky" aria-hidden="true"></canvas><canvas id="flight" aria-hidden="true"></canvas>
<header><svg viewBox="0 0 36 36" aria-hidden="true"><path stroke-width="4.4" d="M4 29 12 8l12 20 8-21"/><circle cx="21.7" cy="8" r="3.65" fill="#9ebfff" stroke="none"/></svg>Nox<span>Physics studio</span></header>
<section class="copy">
<h1>Physics you can talk to.</h1>
<p>Describe an experiment or bring a sketch. Run it in 3D.</p>
<div class="actions">
<button id="talk"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 10v3 M6 6v11 M10 3v18 M14 8v7 M18 5v13 M22 10v3"/></svg>Talk to Nox</button>
<button id="type"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="5" width="22" height="14" rx="3"/><path d="M5 9h.2M8.5 9h.2M12 9h.2M15.5 9h.2M19 9h.2M5 12h.2M8.5 12h.2M12 12h.2M15.5 12h.2M19 12h.2M8 15h8"/></svg>Type instead</button>
</div>
</section>
<button id="demo"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.7"/><path d="M10 8.5 15.3 12 10 15.5Z" fill="currentColor" stroke-width="1"/></svg>Try the ramp</button>
<footer>
<label for="angle"><span>Angle</span><input id="angle" type="range" min="15" max="60" value="48"><strong id="degrees">48°</strong></label>
<span id="speed">20 m/s</span><output for="angle"><span>Range</span><strong id="distance" style="min-width:4em;text-align:left"></strong></output>
<button id="again"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.7 7.2M3 4v7h7"/></svg>Replay</button>
</footer>
</main>`

const sky=root.querySelector('#sky'),flight=root.querySelector('#flight')
const range=root.querySelector('#angle'),reduced=matchMedia('(prefers-reduced-motion:reduce)')
const panel=root.querySelector('main')
// The bright center path uses the selected angle. Fainter paths vary launch speed and angle.
const g=9.81,speed=20
let frame=0,paths=[],startTime,ctx,w,h,delay
function context(canvas){
 const scale=Math.min(devicePixelRatio,2)
 canvas.width=canvas.clientWidth*scale;canvas.height=canvas.clientHeight*scale
 const c=canvas.getContext('2d');c.setTransform(scale,0,0,scale,0,0)
 return c
}
function bloom(c,x,y,r,color,opacity=1){
 const glow=c.createRadialGradient(x,y,0,x,y,r)
 for(const [p,a] of [[0,1],[.07,.86],[.21,.39],[.54,.12],[1,0]])glow.addColorStop(p,'rgba('+color+','+a*opacity+')')
 c.fillStyle=glow;c.fillRect(x-r,y-r,r*2,r*2)
}
function draw(){
 if (!panel.clientWidth) return
 cancelAnimationFrame(frame)
 const c=context(sky), W=sky.clientWidth,H=sky.clientHeight
 ctx=context(flight);w=flight.clientWidth;h=flight.clientHeight
 const base=flight.offsetTop+h
 const a=+range.value
 const dist=speed**2*Math.sin(2*a*Math.PI/180)/g
 root.querySelector('#degrees').textContent=a+'°'
 root.querySelector('#distance').textContent=dist.toFixed(1)+' m'
 range.setAttribute('aria-valuetext',a+' degrees')
 MathUtils.seededRandom(571)
 const rand=()=>MathUtils.seededRandom()
 for(let i=0;i<W*H/1800;i++){
   const x=rand()*W,y=rand()*base
   if(y<Math.max(75,.043*H+50)||(y<.43*H&&x>W*.2&&x<W*.8)||(W<740&&y<.52*H&&x>W*.1&&x<W*.9))continue
   const r=rand()**5
   if(r>.62)bloom(c,x,y,5+r*5,'129,164,255',.45*r)
   c.fillStyle='rgba(199,219,255,'+(.21+.7*r)+')'
   c.beginPath();c.arc(x,y,.45+r*1.12,0,Math.PI*2);c.fill()
 }
 c.save();c.translate(0,base);c.beginPath();c.rect(0,-base,W,base);c.clip()
 c.globalCompositeOperation='lighter'
 const strips=170
 const center=w*.085,span=w*.83
 paths=[]
 for(let i=0;i<=strips;i++){
   const f=i/strips
   const theta=(a+(f-.5)*14)*Math.PI/180
   const v=speed*(.897+f*.206)
   const d=v*v*Math.sin(2*theta)/g
   const rise=h*.87*(v/speed)**2*Math.sin(theta)**2
   const x=center+(f-.5)*w*.144, end=x+span*(d*g/speed**2)
   const curve=new QuadraticBezierCurve(new Vector2(x,0),new Vector2((x+end)/2,-rise*2),new Vector2(end,0))
   paths.push({curve,time:2*v*Math.sin(theta)/g})
   const hot=Math.exp(-(((f-.5)*9)**2))
   const wave=(.5+.5*Math.cos(f*36+4))**4
   const l=(.037+hot*.15+.14*wave+.035*rand())*Math.min(1,w/h*.48)*Math.min(1,(a/45)**.75)
   c.beginPath();c.moveTo(x,0);c.quadraticCurveTo((x+end)/2,-rise*2,end,0)
   c.strokeStyle='rgba('+Math.round(24+100*f)+','+Math.round(145-84*f)+',255,'+l+')'
   c.lineWidth=1.15;c.stroke()
   for(let j=0;j<46;j++){
    const pt=curve.getPoint(rand());pt.y+=(rand()-.5)*h*.13*rand()
    c.fillStyle='rgba(151,196,255,'+(.34*rand()+.25*hot)+')'
    c.fillRect(pt.x,pt.y,.45+rand()*1.05,.65+rand()*.8)
   }
 }
 const mid=paths[85].curve
 const power=Math.min(1,w/h*.37)*Math.min(1,(a/45)**1.4)
 for(let i=0;i<=54;i++){
  const pt=mid.getPoint(i/54)
  bloom(c,pt.x,pt.y,h*.51,'35,74,210',.16*power)
  bloom(c,pt.x,pt.y,h*.16,'30,97,255',.22*power)
 }
 for(const [width,alpha] of [[.165,.011],[.09,.015],[.047,.03],[.025,.06],[.015,.12],[.007,.29],[.003,.98]]){
   c.lineWidth=Math.max(1,h*width);c.strokeStyle='rgba(88,158,255,'+alpha+')'
   c.beginPath();c.moveTo(mid.v0.x,0);c.quadraticCurveTo(mid.v1.x,mid.v1.y,mid.v2.x,0);c.stroke()
 }
 c.strokeStyle='#d6eeff';c.lineWidth=1.25;c.stroke()
 for(const x of [center,mid.v2.x]){bloom(c,x,0,Math.min(w*.15,h*.9),'52,100,255',.93);bloom(c,x,0,40,'179,216,255')}
 const rim=c.createLinearGradient(0,0,w,0)
 for(const [p,col] of [[0,'#285ca5'],[.085,'#fff'],[.5,'#38519b'],[.91,'#bbdeff'],[1,'#28407a']])rim.addColorStop(p,col)
 c.fillStyle=rim;c.fillRect(0,-1,w,1)
 c.restore()
}
function animate(now){
 ctx.clearRect(0,0,w,h)
 const elapsed=(now-startTime)/1000
 if(!panel.clientWidth||document.hidden||reduced.matches)return
 ctx.globalCompositeOperation='lighter'
 for(let i=0;i<paths.length;i+=5){
  const {curve,time}=paths[i]
  const t=elapsed/time
  if(t>=1)continue
  let p=curve.getPoint(t)
  ctx.beginPath();ctx.moveTo(p.x,p.y+h)
  for(let j=1;j<=8;j++){
    p=curve.getPoint(Math.max(0,t-j*.006));ctx.lineTo(p.x,p.y+h)
  }
  ctx.lineWidth=w<740?1:1.3;ctx.strokeStyle='rgba(119,191,255,'+(w<740?.26:.52)*Math.sin(Math.PI*i/(paths.length-1))**2+')';ctx.stroke()
 }
 const path=paths[85],p=path.curve.getPoint(Math.min(1,elapsed/path.time))
 const radius=Math.max(5.5,w*.0057)
 bloom(ctx,p.x,h+p.y,10*radius,'65,130,255')
 bloom(ctx,p.x,h+p.y,3*radius,'215,243,255')
 ctx.globalCompositeOperation='source-over'
 ctx.beginPath();ctx.arc(p.x,h+p.y,radius,0,Math.PI*2);ctx.lineWidth=radius*.32;ctx.strokeStyle='#16459d';ctx.stroke();ctx.fillStyle='#fff';ctx.fill()
 if(elapsed<paths.at(-1).time)frame=requestAnimationFrame(animate)
}
function launch(){
 if (!panel.clientWidth) return
 cancelAnimationFrame(frame)
 startTime=performance.now()
 if(!reduced.matches)frame=requestAnimationFrame(animate)
 else{
  const mid=paths[85].curve
  ctx.clearRect(0,0,w,h)
  for(let i=1;i<8;i++){
   const p=mid.getPoint(i/8)
   ctx.fillStyle='white';ctx.beginPath();ctx.arc(p.x,p.y+h,3,0,Math.PI*2);ctx.fill()
  }
 }
}
range.oninput=()=>{cancelAnimationFrame(delay);delay=requestAnimationFrame(draw)}
range.onchange=()=>requestAnimationFrame(launch)
const again=root.querySelector('#again')
function preference(){
 again.lastChild.textContent=reduced.matches?'Reset angle':'Replay'
 draw();launch()
}
again.onclick=()=>{if(reduced.matches){range.value=48;draw()}launch()}
new ResizeObserver(()=>{if(panel.clientWidth){draw();launch()}}).observe(panel)
reduced.onchange=preference;preference()
