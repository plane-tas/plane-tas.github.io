// Resolution › Instrument details › Sample: the sample shape in the frame of
// its directions, X = U, Y in the scattering plane (on the side of V), Z = W,
// drawn as an SVG (orthographic, depth-sorted faces).  Drag to rotate (the
// shape follows the pointer, as a trackball, also from a view along Z); the
// buttons look along X, Y or Z (the first view is oblique).  V is drawn in the X–Y plane
// (Y is labelled V when V is perpendicular to U).  The angles θ (from Z) and
// φ (from X towards Y) of the cuboid normal or the cylinder axis are marked.
// Part of the Resolution tab UI (see ../resolution-ui.js for how the parts are wired).
import {sampleFrameCoordinates} from '../resolution-core.js';
import {cross, scale} from '../../core/tas-core.js';

const NS='http://www.w3.org/2000/svg';
const D2R=Math.PI/180;
const W=300, H=190, CX=150, CY=100, SCALE=72;
// Views: [direction towards the viewer, screen up].
const VIEWS={X:[[1,0,0],[0,0,1]],Y:[[0,1,0],[0,0,1]],Z:[[0,0,1],[0,1,0]],
  '3D':[[Math.cos(22*D2R)*Math.cos(35*D2R),Math.cos(22*D2R)*Math.sin(35*D2R),Math.sin(22*D2R)],[0,0,1]]};
const AXIS_COLORS={X:'#c0392b',Y:'#2e8b57',Z:'#1f5fa8'};

const dot3=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const addv=(...vs)=>[0,1,2].map(i=>vs.reduce((s,v)=>s+v[i],0));
const normalizeOrSame=a=>{ const l=Math.hypot(...a); return l>0 ? a.map(x=>x/l) : a; };
const fromAngles=(th,ph)=>[Math.sin(th*D2R)*Math.cos(ph*D2R),Math.sin(th*D2R)*Math.sin(ph*D2R),Math.cos(th*D2R)];

export function installSampleOrientation(ctx){
  const {deps:{$, RLRes, latticeParams, num}, fn}=ctx;
  const svg=$('sampleOrientationView');
  if(!svg) return;
  // Camera: right, up and towards the viewer (c), orthonormal, right × up = c.
  const lookFrom=([c,up0])=>{ const cc=normalizeOrSame(c), right=normalizeOrSame(cross(up0,cc)); return {c:cc,right,up:cross(cc,right)}; };
  let cam0=lookFrom(VIEWS['3D']), pending=false;
  Object.assign(fn,{renderSampleOrientation:()=>{ if(pending) return; pending=true; requestAnimationFrame(()=>{ pending=false; drawSampleOrientation(); }); }});

  const camera=()=>cam0;
  // Rodrigues rotation of v about the unit axis k by ang.
  const rot=(v,k,ang)=>{ const c=Math.cos(ang), s=Math.sin(ang), kv=cross(k,v), kd=dot3(k,v); return [0,1,2].map(i=>v[i]*c+kv[i]*s+k[i]*kd*(1-c)); };
  const el=(tag,attrs,text)=>{ const e=document.createElementNS(NS,tag); for(const [k,v] of Object.entries(attrs)) e.setAttribute(k,v); if(text!==undefined) e.textContent=text; return e; };

  function drawSampleOrientation(){
    const cam=camera(), P=p=>[CX+SCALE*dot3(p,cam.right),CY-SCALE*dot3(p,cam.up)], depth=p=>dot3(p,cam.c);
    const pts=a=>a.map(p=>P(p).map(x=>x.toFixed(1)).join(',')).join(' ');
    svg.replaceChildren();
    // Shape: sizes from the inputs (cm), the largest half-extent 0.6.
    const cyl=$('sampleShape')?.value==='cylinder';
    const [th,ph]=fn.sampleAngles ? fn.sampleAngles(cyl ? 'A' : 'N') : [cyl ? 0 : 90,0];
    const size=(id,def)=>{ const v=Number($(id)?.value); return v>0 ? v : def; };
    const axis=fromAngles(th,ph);
    const faces=[];
    let ok=true;
    if(cyl){
      const D=size('sampleDcm',1), L=size('sampleHcm',2), s=0.6/Math.max(D/2,L/2);
      const R=D/2*s, hl=L/2*s;
      const h=Math.abs(axis[0])<0.9 ? [1,0,0] : [0,1,0];
      const p1=normalizeOrSame(addv(h,scale(axis,-dot3(h,axis)))), p2=cross(axis,p1), N=32;
      const ring=z=>Array.from({length:N},(_,i)=>{ const t=2*Math.PI*i/N; return addv(scale(p1,R*Math.cos(t)),scale(p2,R*Math.sin(t)),scale(axis,z)); });
      const top=ring(hl), bot=ring(-hl);
      for(let i=0;i<N;i++){ const j=(i+1)%N; const n=normalizeOrSame(addv(top[i],top[j],scale(axis,-2*hl))); faces.push({p:[bot[i],bot[j],top[j],top[i]],n,side:true}); }
      faces.push({p:top,n:axis},{p:bot,n:scale(axis,-1)});
    }else{
      const Wd=size('sampleVcm',2), Hd=size('sampleHcm',2), T=size('sampleUcm',0.5), s=0.6/Math.max(Wd,Hd,T)*2;
      const n=axis, wRaw=cross([0,0,1],n);
      if(Math.hypot(...wRaw)<1e-3) ok=false;
      else{
        const w=normalizeOrSame(wRaw), hh=cross(n,w);
        const e=[scale(w,Wd*s/2),scale(hh,Hd*s/2),scale(n,T*s/2)];
        for(let k=0;k<3;k++) for(const sg of [1,-1]){
          const a=e[(k+1)%3], b=e[(k+2)%3], c=scale(e[k],sg);
          faces.push({p:[addv(c,a,b),addv(c,a,scale(b,-1)),addv(c,scale(a,-1),scale(b,-1)),addv(c,scale(a,-1),b)],n:normalizeOrSame(c)});
        }
      }
    }
    // Faces back to front, shaded by the angle to the view.
    faces.map(f=>({...f,d:f.p.reduce((s,p)=>s+depth(p),0)/f.p.length})).sort((a,b)=>a.d-b.d).forEach(f=>{
      // The yellow of Accessible Q (the axes keep red, green and blue), the
      // edges in a darker gold.
      const lit=0.55+0.45*Math.abs(dot3(f.n,cam.c)), c=[255,238,170].map(x=>Math.round(x*lit+255*(1-lit)*0.25));
      svg.appendChild(el('polygon',{points:pts(f.p),fill:`rgb(${c})`,'fill-opacity':'0.75',stroke:f.side ? `rgb(${c})` : '#b8961e','stroke-width':f.side ? '0.6' : '1.3','stroke-linejoin':'round'}));
    });
    // Axes X (U), Y, Z (W) and V.
    // An arrow from the origin; the label beyond its tip, or beside it
    // (side: the direction may lie along an axis).  An arrow towards or away
    // from the viewer is a circle (⊙ / ⊗) with its label below left.
    // Axis labels: bold, in the colour of their arrow, with a white halo.
    const labelStyle=color=>({'font-size':'14','font-weight':'700',fill:color,stroke:'#fff','stroke-width':'3.5','stroke-linejoin':'round','paint-order':'stroke'});
    const arrow=(v,len,color,label,{dash=false,side=false}={})=>{
      const a=P([0,0,0]), b=P(scale(v,len));
      const dx=b[0]-a[0], dy=b[1]-a[1], l=Math.hypot(dx,dy);
      if(l<8){
        svg.appendChild(el('circle',{cx:a[0],cy:a[1],r:5,fill:'none',stroke:color,'stroke-width':'1.4'}));
        if(depth(v)>0) svg.appendChild(el('circle',{cx:a[0],cy:a[1],r:1.6,fill:color}));
        else svg.appendChild(el('path',{d:`M${a[0]-3},${a[1]-3}L${a[0]+3},${a[1]+3}M${a[0]-3},${a[1]+3}L${a[0]+3},${a[1]-3}`,stroke:color,'stroke-width':'1.2'}));
        svg.appendChild(el('text',{x:a[0]-8,y:a[1]+(side ? -9 : 17),'text-anchor':'end',...labelStyle(color)},label));
        return;
      }
      svg.appendChild(el('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],stroke:color,'stroke-width':'2',...(dash ? {'stroke-dasharray':'4 3'} : {})}));
      const ux=dx/l, uy=dy/l;
      svg.appendChild(el('polygon',{points:`${b[0]},${b[1]} ${b[0]-7*ux+3.5*uy},${b[1]-7*uy-3.5*ux} ${b[0]-7*ux-3.5*uy},${b[1]-7*uy+3.5*ux}`,fill:color}));
      const off=side ? [-uy*11,ux*11] : [ux*10,uy*10];
      const anchor=side ? (Math.abs(off[0])<4 ? 'middle' : off[0]>0 ? 'start' : 'end') : (Math.abs(ux)<0.3 ? 'middle' : ux>0 ? 'start' : 'end');
      svg.appendChild(el('text',{x:b[0]+off[0],y:b[1]+off[1]+5,'text-anchor':anchor,...labelStyle(color)},label));
    };
    let vAlongY=false, v=null;
    try{
      // (Not buildResolutionLattice: it asks for this drawing.)
      const lc={...latticeParams(),sv1:['Uh','Uk','Ul'].map(num),sv2:['Vh','Vk','Vl'].map(num)};
      v=sampleFrameCoordinates(lc,RLRes(lc),lc.sv2);
      vAlongY=Math.hypot(v[0],v[1]-1,v[2])<1e-3;
    }catch(_e){ v=null; }
    // The Y view button is named as the Y axis: Y (V) when V is along Y.
    const yButton=document.querySelector('#sampleOrientation [data-sample-view="Y"]');
    if(yButton) yButton.textContent=vAlongY ? 'Y (V)' : 'Y';
    arrow([1,0,0],1,AXIS_COLORS.X,'X (U)');
    arrow([0,1,0],1,AXIS_COLORS.Y,vAlongY ? 'Y (V)' : 'Y');
    arrow([0,0,1],1,AXIS_COLORS.Z,'Z (W)');
    if(v && !vAlongY) arrow(v,0.85,'#555','V',{dash:true});
    // The direction (cuboid normal / cylinder axis) and its angles.
    const dirColor='#000';
    arrow(axis,1.05,dirColor,'',{side:true});
    const arc=(f,n)=>pts(Array.from({length:n+1},(_,i)=>f(i/n)));
    const r=0.55;
    // θ and φ: thick arcs and large bold labels in the colour of the
    // direction, with a white halo so they stay legible over the shape.
    const angleLabel=(m,text)=>svg.appendChild(el('text',{x:m[0],y:m[1]+5,'text-anchor':'middle','font-size':'15','font-weight':'700',
      fill:dirColor,stroke:'#fff','stroke-width':'3.5','stroke-linejoin':'round','paint-order':'stroke'},text));
    const angleArc=points=>svg.appendChild(el('polyline',{points,fill:'none',stroke:dirColor,'stroke-width':'2.2','stroke-linecap':'round'}));
    if(th>0.5){
      angleArc(arc(t=>fromAngles(th*t,ph).map(x=>x*r),24));
      angleLabel(P(fromAngles(th/2,ph).map(x=>x*(r+0.14))),'θ');
    }
    if(Math.sin(th*D2R)>0.05 && Math.abs(ph)>0.5){
      // Projection of the direction onto the scattering plane.
      const a=P([0,0,0]), b=P([Math.cos(ph*D2R)*Math.sin(th*D2R),Math.sin(ph*D2R)*Math.sin(th*D2R),0]);
      svg.appendChild(el('line',{x1:a[0],y1:a[1],x2:b[0],y2:b[1],stroke:dirColor,'stroke-width':'2','stroke-dasharray':'4 3'}));
      angleArc(arc(t=>[r*Math.cos(ph*t*D2R),r*Math.sin(ph*t*D2R),0],24));
      angleLabel(P([(r+0.14)*Math.cos(ph/2*D2R),(r+0.14)*Math.sin(ph/2*D2R),0]),'φ');
    }
    if(!ok) svg.appendChild(el('text',{x:W/2,y:H-8,'text-anchor':'middle','font-size':'11',fill:'#000'},'Mount θ = 0° or 180°: use a cylinder'));
  }

  // Drag to rotate (azimuth, elevation); the wheel scrolls the panel.
  let drag=null;
  svg.addEventListener('pointerdown',e=>{ drag={x:e.clientX,y:e.clientY}; svg.setPointerCapture(e.pointerId); svg.classList.add('dragging'); });
  svg.addEventListener('pointermove',e=>{
    if(!drag) return;
    const dx=e.clientX-drag.x, dy=e.clientY-drag.y, d=Math.hypot(dx,dy);
    drag.x=e.clientX; drag.y=e.clientY;
    if(d<0.5) return;
    // The shape turns about the screen axis perpendicular to the drag (the
    // camera the other way); renormalized against drift.
    const axis=normalizeOrSame(addv(scale(cam0.up,dx),scale(cam0.right,dy))), ang=-d*0.6*D2R;
    const c=normalizeOrSame(rot(cam0.c,axis,ang)), up=rot(cam0.up,axis,ang);
    const right=normalizeOrSame(cross(up,c));
    cam0={c,right,up:cross(c,right)};
    fn.renderSampleOrientation();
  });
  const end=e=>{ if(!drag) return; drag=null; svg.classList.remove('dragging'); try{ svg.releasePointerCapture(e.pointerId); }catch(_e){} };
  svg.addEventListener('pointerup',end); svg.addEventListener('pointercancel',end);
  for(const b of document.querySelectorAll('[data-sample-view]'))
    b.addEventListener('click',()=>{ cam0=lookFrom(VIEWS[b.dataset.sampleView]); fn.renderSampleOrientation(); });
  // Redraw on the inputs it shows.
  const ids=['sampleShape','sampleUcm','sampleVcm','sampleDcm','sampleHcm','sampleThetaN','samplePhiN','sampleThetaA','samplePhiA'];
  for(const id of ids){ $(id)?.addEventListener('input',fn.renderSampleOrientation); $(id)?.addEventListener('change',fn.renderSampleOrientation); }
  fn.renderSampleOrientation();
}
