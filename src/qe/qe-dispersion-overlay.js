// Sample › Dispersion/Attenuation: a dispersion table, or a 2D slice saved
// with Save CSV in Resolution › Convolution or Correction, drawn on the
// single-crystal Q-E maps (not for powder, diffractometers or 4-circle).  It
// is independent of those tabs: one file at a time, read here and not kept
// after a reload.
//   dispersion table ([index] h k l E1 … En I1 … In): each branch as a line
//     coloured by its intensity -- on the Constant E map where it crosses
//     the ħω of the slice, on the Q vector–E map along the path;
//   2D slice: the convolved intensity (Convolution) or the transmission T
//     of the sample (Correction) as a colour map (its settings are put in
//     when it is read; changing the lattice or the scattering plane
//     afterwards unsets it).
// Colours: Viridis.  Intensities are relative to the maximum of the file;
// I min (at least 0.01) is also the threshold below which nothing is
// drawn.  T is absolute: T min / T max (in the places of I min / I max;
// empty: the smallest / largest T of the slice) set the colour range, and
// every value is drawn; outside the slice and where T has no value,
// nothing.
import {parseDispersionTable, createDispersionInterpolator} from '../convolution/convolution-core.js';
import {hklToQ} from '../core/hkl-utils.js';
import {dot} from '../core/tas-core.js';
import {$} from '../app/dom-utils.js';
import {PLOT_FONTS} from '../core/plot-fonts.js';
import {applyWhileTyping} from '../core/live-entry.js';

const LEVELS=32;
const MIN_FLOOR=0.01;
// Plotly's Viridis.
const VIRIDIS=[[0,'#440154'],[0.06274509803921569,'#48186a'],[0.12549019607843137,'#472d7b'],[0.18823529411764706,'#424086'],
  [0.25098039215686274,'#3b528b'],[0.3137254901960784,'#33638d'],[0.3764705882352941,'#2c728e'],[0.4392156862745098,'#26828e'],
  [0.5019607843137255,'#21918c'],[0.5647058823529412,'#1fa088'],[0.6274509803921569,'#28ae80'],[0.6901960784313725,'#3fbc73'],
  [0.7529411764705882,'#5ec962'],[0.8156862745098039,'#84d44b'],[0.8784313725490196,'#addc30'],[0.9411764705882353,'#d8e219'],[1,'#fde725']];

const state={kind:null,name:'',interp:null,nBranch:0,iMax:1,volume:null,expected:null,gridCache:null};
let deps={rerender:()=>{},parse2DText:null,applyFileSettings:null,parseAttenuation2DText:null};

const hexRgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
function viridis(t){
  t=Math.max(0,Math.min(1,t));
  for(let i=1;i<VIRIDIS.length;i++){
    const [t1,c1]=VIRIDIS[i];
    if(t<=t1){
      const [t0,c0]=VIRIDIS[i-1], f=(t-t0)/(t1-t0||1), a=hexRgb(c0), b=hexRgb(c1);
      return `rgb(${a.map((v,k)=>Math.round(v+f*(b[k]-v))).join(',')})`;
    }
  }
  return VIRIDIS.at(-1)[1];
}

// level: 'info' (blue note), 'warn' (yellow), 'error' (red).
function overlayMessage(text,level='info'){
  const box=$('dispersionMessage'); if(!box) return;
  box.textContent=text||''; box.dataset.level=level; box.classList.toggle('hidden',!text);
}
function showName(){
  const box=$('dispersionFileName'); if(box){ box.value=state.name||'No file selected'; box.title=state.name||''; }
  const unset=$('dispersionUnsetButton'); if(unset) unset.disabled=!state.kind;
}

export function overlayActive(){ return !!state.kind; }
export function overlayKind(){ return state.kind; }
const isVolume=()=>state.kind==='conv2d' || state.kind==='atten2d';
const attenuation=()=>state.kind==='atten2d';
// The colour of a 2D slice: I / max, or T (absolute, 0 to 1).
const volumeLabel=()=>attenuation() ? 'T' : 'I / max';
// Hover: the colour maps of a 2D slice take none; the hover of the Q-E map
// (HKL, Q, ħω, angles) adds the value of the slice at that point with
// overlayValueText (one line, or '' where it has no value or is not drawn).
export function overlayValueText(cache,hkl,hw){
  if(!overlayDrawnFor(cache) || !isVolume()) return '';
  try{
    const V=state.volume, c=planeCoefficients(V.U,V.V)(hkl), be=overlayBracket(V.E,hw);
    if(!(c.off<1e-3) || !be) return '';
    const v=volumeAt(c.a,c.b,be.lo,be.t);
    if(!Number.isFinite(v)) return '';
    if(!attenuation() && v<overlayScale().min) return '';
    return `${volumeLabel()} = ${v.toPrecision(3)}`;
  }catch(_e){ return ''; }
}
// T min / T max: a typed end, or null (the smallest / largest T of the
// slice); a new slice starts from the data again.
const tLimit={min:null,max:null};
function tDataRange(){
  let lo=Infinity, hi=-Infinity;
  for(const v of state.volume?.I||[]) if(Number.isFinite(v)){ if(v<lo) lo=v; if(v>hi) hi=v; }
  return hi>=lo ? [lo,hi] : [0,1];
}
function tScale(){
  const [lo,hi]=tDataRange();
  const min=tLimit.min ?? lo, max0=tLimit.max ?? hi;
  const max=max0>min ? max0 : min+Math.max(1e-6,Math.abs(min)*1e-6);
  showTRange(min,max);
  // all: every value is drawn (no threshold, as for I).
  return {min,max,log:false,all:true,c:v=>v,c0:min,c1:max};
}
function showTRange(min,max){
  for(const [id,v] of [['attColorMinEntry',min],['attColorMaxEntry',max]]){
    const el=$(id); if(el && document.activeElement!==el) el.value=String(Number(v.toPrecision(3)));
  }
}

// Colour scale of the overlay: I min (threshold, >= 0.01) … I max (<= 1),
// linear or log10.
function overlayScale(){
  const read=(id,d)=>{ const v=Number($(id)?.value); return Number.isFinite(v) ? v : d; };
  const min=Math.max(MIN_FLOOR,Math.min(0.9999,read('dispColorMinEntry',MIN_FLOOR)));
  const max=Math.max(min+1e-4,Math.min(1,read('dispColorMaxEntry',1)));
  const log=!!$('dispColorLog')?.checked;
  const c=v=>log ? Math.log10(v) : v;
  return {min,max,log,c,c0:c(min),c1:c(max)};
}
// Labelled ticks with the minimum and maximum included, as the F_N / F_M
// colorbars (five, evenly spaced; log: 1, 2 and 5 times the powers of ten
// inside the range, and the two ends).
const tickLabel=v=>String(Number(v.toPrecision(3)));
function colorbar(title,bar,s){
  const base={title:{text:title,side:'right',font:{size:PLOT_FONTS.axis}},tickfont:{size:PLOT_FONTS.tick},
    thickness:16,len:bar.len,x:1.01,xanchor:'left',y:bar.y};
  if(!s.log){
    const vals=Array.from({length:5},(_,i)=>s.c0+(s.c1-s.c0)*i/4);
    return {...base,tickmode:'array',tickvals:vals,ticktext:vals.map(tickLabel)};
  }
  // Inner ticks too close to an end (under 8 % of the bar) are left out so
  // that the labels do not overlap.
  const span=s.c1-s.c0||1, vals=[s.c0];
  for(let n=Math.floor(s.c0)-1;n<=Math.ceil(s.c1);n++) for(const m of [1,2,5]){
    const c=Math.log10(m)+n;
    if(c>s.c0+0.08*span && c<s.c1-0.08*span) vals.push(c);
  }
  vals.push(s.c1);
  return {...base,tickmode:'array',tickvals:vals,ticktext:vals.map(c=>tickLabel(10**c))};
}
// The trace that carries the colorbar (Plotly drops the colorbar of an
// empty trace: one unplotted point).
function colorbarTrace(title,bar,s){
  return {type:'scatter',mode:'markers',x:[null],y:[null],hoverinfo:'skip',showlegend:false,meta:'dispersion-colorbar',
    marker:{color:[s.c0],colorscale:'Viridis',cmin:s.c0,cmax:s.c1,showscale:true,colorbar:colorbar(title,bar,s),size:0.1}};
}
const hasValue=z=>z.some(row=>row.some(v=>v!==null));
// Line pieces grouped by colour level: one trace per level (Plotly draws a
// line in one colour).  pieces: [{x0,y0,x1,y1,v}] with v = I / max.
function colouredLineTraces(pieces,s,hoverLabel){
  const groups=new Map();
  for(const p of pieces){
    if(!(p.v>=s.min)) continue;
    const t=(s.c(Math.min(p.v,s.max))-s.c0)/(s.c1-s.c0||1);
    const level=Math.round(Math.max(0,Math.min(1,t))*(LEVELS-1));
    if(!groups.has(level)) groups.set(level,{x:[],y:[],text:[]});
    const g=groups.get(level), label=`${hoverLabel} = ${p.v.toPrecision(3)}`;
    g.x.push(p.x0,p.x1,null); g.y.push(p.y0,p.y1,null); g.text.push(label,label,null);
  }
  return [...groups.entries()].sort((a,b)=>a[0]-b[0]).map(([level,g])=>({
    type:'scatter',mode:'lines',x:g.x,y:g.y,text:g.text,hovertemplate:'%{text}<extra></extra>',
    line:{color:viridis(level/(LEVELS-1)),width:2.4},showlegend:false,meta:'dispersion-lines',connectgaps:false
  }));
}

// Colorbars on the right of a Q-E map: nuclear, magnetic and this overlay,
// top to bottom, sharing the height.
export function qeColorbarSlots({nuclear=true,magnetic=false,overlay=false}={}){
  const keys=[nuclear&&'nuclear',magnetic&&'magnetic',overlay&&'overlay'].filter(Boolean);
  const layouts={1:[{len:0.62,y:0.52}],2:[{len:0.34,y:0.74},{len:0.34,y:0.23}],3:[{len:0.25,y:0.85},{len:0.25,y:0.5},{len:0.25,y:0.15}]};
  const out={nuclear:{len:0.62,y:0.52},magnetic:{len:0.34,y:0.23},overlay:{len:0.62,y:0.52}};
  (layouts[keys.length]||[]).forEach((slot,i)=>{ out[keys[i]]=slot; });
  return out;
}

// The overlay is drawn on single-crystal TAS maps only (and a 2D slice only
// with the lattice and plane it was calculated with).
export function overlayDrawnFor(cache){
  return !!state.kind && !!cache && !cache.powder && !cache.analyzerFree && !cache.fourCircle && stillValid();
}

// A 2D slice belongs to the lattice and scattering plane it was calculated
// with: when either is changed, it is unset (and the reason said).
const LATTICE_IDS=['a','b','c','alpha','beta','gamma'], PLANE_IDS=['Uh','Uk','Ul','Vh','Vk','Vl'];
const snapshot=()=>[...LATTICE_IDS,...PLANE_IDS].map(id=>Number($(id)?.value));
function stillValid(){
  if(!isVolume() || !state.expected) return true;
  const now=snapshot();
  const same=now.every((v,i)=>Number.isFinite(v) && v.toFixed(3)===state.expected[i].toFixed(3));
  if(same) return true;
  // (Called while a map is drawn: that drawing goes on without it.)
  unset('Unset: lattice or plane changed.',{rerender:false,level:'warn'});
  return false;
}

// Physical plane coordinates of h k l = u U + v V (the Constant E map).
function overlayPlaneBasis(cache){
  const Qu=hklToQ(cache.rl,cache.U), Qv=hklToQ(cache.rl,cache.V);
  const ux=dot(Qu,cache.ex), uy=dot(Qu,cache.ey), vx=dot(Qv,cache.ex), vy=dot(Qv,cache.ey);
  const det=ux*vy-vx*uy;
  return {ux,uy,vx,vy,det,
    xy:(u,v)=>[u*ux+v*vx,u*uy+v*vy],
    uv:(x,y)=>[(x*vy-y*vx)/det,(ux*y-uy*x)/det]};
}
// h k l -> (a, b) with h k l = a U + b V (least squares) and the distance
// out of the plane.
function planeCoefficients(U,V){
  const uu=dot(U,U), vv=dot(V,V), uvp=dot(U,V), det=uu*vv-uvp*uvp;
  return hkl=>{
    const pu=dot(hkl,U), pv=dot(hkl,V);
    const a=(vv*pu-uvp*pv)/det, b=(uu*pv-uvp*pu)/det;
    const off=Math.hypot(...hkl.map((x,i)=>x-a*U[i]-b*V[i]));
    return {a,b,off};
  };
}
// Bracketing index and fraction on a sorted axis (null outside).
function overlayBracket(axis,x){
  const n=axis.length;
  if(!(x>=axis[0]-1e-9 && x<=axis[n-1]+1e-9)) return null;
  let lo=0, hi=n-1;
  while(hi-lo>1){ const m=(lo+hi)>>1; if(axis[m]<=x) lo=m; else hi=m; }
  const t=axis[hi]>axis[lo] ? (x-axis[lo])/(axis[hi]-axis[lo]) : 0;
  return {lo,hi,t:Math.max(0,Math.min(1,t))};
}
// Value / max (intensity) or T at (a, b) and the energy index ei (linear in
// E when et > 0): trilinear over the corners that have a value, their
// weights renormalised, so the colour reaches the edge of the points with a
// value instead of stopping one cell short (NaN when no corner has one).
function volumeAt(a,b,ei,et=0){
  const V=state.volume, nA=V.A.length, nE=V.E.length;
  const ba=overlayBracket(V.A,a), bb=overlayBracket(V.B,b);
  if(!ba || !bb) return NaN;
  const e1=Math.min(ei+1,nE-1);
  let sum=0, w=0;
  for(const [ia,wa] of [[ba.lo,1-ba.t],[ba.hi,ba.t]]) for(const [ib,wb] of [[bb.lo,1-bb.t],[bb.hi,bb.t]])
    for(const [ie,we] of [[ei,1-et],[e1,et]]){
      const ww=wa*wb*we; if(!(ww>0)) continue;
      const v=V.I[(ib*nA+ia)*nE+ie];
      if(Number.isFinite(v)){ sum+=ww*v; w+=ww; }
    }
  return w>1e-9 ? sum/w/state.iMax : NaN;
}
// Inside the Accessible Q region (one or more polygons, parted by null or
// non-finite points) for every point of the grid xs × ys (row-major, y
// outer): the crossings of each row with the edges, filled even-odd.
// (Also used for the hover grid of the Constant E map.)
export function insideGrid(region,xs,ys){
  const loops=[]; let cur=[];
  for(const p of region||[]){
    if(!p || !Number.isFinite(Number(p[0])) || !Number.isFinite(Number(p[1]))){ if(cur.length>2) loops.push(cur); cur=[]; continue; }
    cur.push([Number(p[0]),Number(p[1])]);
  }
  if(cur.length>2) loops.push(cur);
  const nx=xs.length, out=new Uint8Array(nx*ys.length);
  ys.forEach((y,j)=>{
    const cross=[];
    for(const poly of loops) for(let a=0,b=poly.length-1;a<poly.length;b=a++){
      const [xa,ya]=poly[a], [xb,yb]=poly[b];
      if((ya>y)!==(yb>y)) cross.push(xa+(y-ya)*(xb-xa)/(yb-ya));
    }
    cross.sort((p,q)=>p-q);
    for(let k=0;k+1<cross.length;k+=2){
      for(let i=0;i<nx;i++) if(xs[i]>=cross[k] && xs[i]<cross[k+1]) out[j*nx+i]=1;
    }
  });
  return out;
}

// -------------------------------------------------------- Constant E map --
// Branch energies and intensities on a (u, v) grid over the part of the
// table in the plane (kept while the plane and the window are the same).
function dispersionGrid(cache,basis,Q){
  const key=`${cache.U}|${cache.V}|${cache.ex}|${cache.ey}|${Q.toFixed(4)}|${state.name}`;
  if(state.gridCache?.key===key) return state.gridCache;
  // (u, v) of the window corners and of the table box, intersected.
  const win=[[-Q,-Q],[Q,-Q],[-Q,Q],[Q,Q]].map(([x,y])=>basis.uv(x,y));
  const r=state.interp.ranges, box=[];
  for(const h of [r[0].min,r[0].max]) for(const k of [r[1].min,r[1].max]) for(const l of [r[2].min,r[2].max]) box.push([h,k,l]);
  const coef=planeCoefficients(cache.U,cache.V);
  const tb=box.map(p=>{ const c=coef(p); return [c.a,c.b]; });
  const lim=(pts,i)=>[Math.min(...pts.map(p=>p[i])),Math.max(...pts.map(p=>p[i]))];
  const [wu0,wu1]=lim(win,0), [wv0,wv1]=lim(win,1), [tu0,tu1]=lim(tb,0), [tv0,tv1]=lim(tb,1);
  const u0=Math.max(wu0,tu0), u1=Math.min(wu1,tu1), v0=Math.max(wv0,tv0), v1=Math.min(wv1,tv1);
  const N=241, nB=state.nBranch;
  const grid={key,N,u0,u1,v0,v1,E:new Float64Array(N*N*nB).fill(NaN),I:new Float64Array(N*N*nB).fill(NaN),ok:u1>u0 && v1>v0};
  if(grid.ok){
    for(let j=0;j<N;j++){
      const v=v0+(v1-v0)*j/(N-1);
      for(let i=0;i<N;i++){
        const u=u0+(u1-u0)*i/(N-1);
        const hkl=cache.U.map((x,k)=>u*x+v*cache.V[k]);
        const res=state.interp.evaluate(hkl[0],hkl[1],hkl[2]);
        if(!res) continue;
        const base=(j*N+i)*nB;
        for(let b=0;b<nB;b++){ grid.E[base+b]=res.E[b]; grid.I[base+b]=res.I[b]; }
      }
    }
  }
  state.gridCache=grid;
  return grid;
}
// Where each branch crosses ħω: marching squares on E − ħω, each piece
// coloured by the intensity at its middle.
function dispersionContourPieces(cache,hw,Q){
  const basis=overlayPlaneBasis(cache);
  if(!(Math.abs(basis.det)>1e-12)) return [];
  const g=dispersionGrid(cache,basis,Q);
  if(!g.ok) return [];
  const {N,u0,u1,v0,v1}=g, nB=state.nBranch, pieces=[];
  const du=(u1-u0)/(N-1), dv=(v1-v0)/(N-1);
  for(let b=0;b<nB;b++){
    const f=(i,j)=>g.E[(j*N+i)*nB+b]-hw, w=(i,j)=>g.I[(j*N+i)*nB+b];
    for(let j=0;j<N-1;j++) for(let i=0;i<N-1;i++){
      const c=[[i,j],[i+1,j],[i+1,j+1],[i,j+1]];
      const fv=c.map(([a,bb])=>f(a,bb));
      if(fv.some(x=>!Number.isFinite(x))) continue;
      const cross=[];
      for(let e=0;e<4;e++){
        const p=c[e], q=c[(e+1)%4], fp=fv[e], fq=fv[(e+1)%4];
        if((fp<0)===(fq<0)) continue;
        const t=fp/(fp-fq);
        const iu=p[0]+t*(q[0]-p[0]), jv=p[1]+t*(q[1]-p[1]);
        const I=w(p[0],p[1])+t*(w(q[0],q[1])-w(p[0],p[1]));
        cross.push({u:u0+iu*du,v:v0+jv*dv,I});
      }
      for(let k=0;k+1<cross.length;k+=2){
        const a=cross[k], z=cross[k+1];
        const [x0,y0]=basis.xy(a.u,a.v), [x1,y1]=basis.xy(z.u,z.v);
        pieces.push({x0,y0,x1,y1,v:0.5*(a.I+z.I)/state.iMax});
      }
    }
  }
  return pieces;
}
// The 2D slice at ħω (linear between its energies) as a colour map on a
// fine rectangular (x, y) grid over the part of the slice in the Accessible
// Q region, interpolated: only accessible points are coloured; accessible
// points without a value (outside the slice, or below I min) keep the yellow
// of Accessible Q.
// Nothing to colour (ħω outside the slice, or every point below I min):
// the colorbar alone, so that it stays while ħω moves.
// Inside any of the polygons (the dark angles of a slice), for the grid
// xs × ys: each polygon on its own, then together.
export function insideAnyGrid(polygons,xs,ys){
  const out=new Uint8Array(xs.length*ys.length);
  for(const poly of polygons||[]){
    const m=insideGrid(poly,xs,ys);
    for(let k=0;k<m.length;k++) if(m[k]) out[k]=1;
  }
  return out;
}
function convolutionHeatmap(cache,hw,s,bar,region,dark){
  const V=state.volume, basis=overlayPlaneBasis(cache), label=volumeLabel();
  const barOnly=()=>[colorbarTrace(label,bar,s)];
  if(!(Math.abs(basis.det)>1e-12)) return barOnly();
  const be=overlayBracket(V.E,hw);
  if(!be) return barOnly();
  const corners=[[V.A[0],V.B[0]],[V.A.at(-1),V.B[0]],[V.A[0],V.B.at(-1)],[V.A.at(-1),V.B.at(-1)]].map(([a,b])=>basis.xy(a,b));
  // The box of the slice, cut to the box of the region.
  const pts=(region||[]).filter(p=>p && Number.isFinite(Number(p[0])) && Number.isFinite(Number(p[1])));
  if(pts.length<3) return barOnly();
  const x0=Math.max(Math.min(...corners.map(p=>p[0])),Math.min(...pts.map(p=>Number(p[0]))));
  const x1=Math.min(Math.max(...corners.map(p=>p[0])),Math.max(...pts.map(p=>Number(p[0]))));
  const y0=Math.max(Math.min(...corners.map(p=>p[1])),Math.min(...pts.map(p=>Number(p[1]))));
  const y1=Math.min(Math.max(...corners.map(p=>p[1])),Math.max(...pts.map(p=>Number(p[1]))));
  if(!(x1>x0 && y1>y0)) return barOnly();
  // Square cells of 1/300 of the larger side of that box.
  const d=Math.max(x1-x0,y1-y0)/300;
  const nx=Math.max(2,Math.ceil((x1-x0)/d)+1), ny=Math.max(2,Math.ceil((y1-y0)/d)+1);
  const xs=Array.from({length:nx},(_,i)=>x0+(x1-x0)*i/(nx-1)), ys=Array.from({length:ny},(_,j)=>y0+(y1-y0)*j/(ny-1));
  // Accessible, and not in a dark angle (the beam is blocked there: the
  // dark angle keeps its own colour, not mixed with the map).
  const inside=insideGrid(region,xs,ys), blocked=insideAnyGrid(dark,xs,ys);
  const z=[];
  ys.forEach((y,j)=>{
    const zr=[];
    xs.forEach((x,i)=>{
      if(!inside[j*nx+i] || blocked[j*nx+i]){ zr.push(null); return; }
      const [a,b]=basis.uv(x,y);
      const v=volumeAt(a,b,be.lo,be.t);
      zr.push(Number.isFinite(v) && (s.all || v>=s.min) ? s.c(Math.min(v,s.max)) : null);
    });
    z.push(zr);
  });
  if(!hasValue(z)) return barOnly();
  return [{type:'heatmap',x:xs,y:ys,z,zauto:false,zmin:s.c0,zmax:s.c1,colorscale:'Viridis',
    showscale:true,colorbar:colorbar(label,bar,s),hoverongaps:false,meta:'dispersion-map',
    hoverinfo:'skip',showlegend:false}];
}
// Traces for the Constant E map at ħω (inserted above Accessible Q);
// region: the Accessible Q polygon of this ħω (the colour map is cut to it).
// dark: the dark-angle polygons of this ħω (left uncoloured).
export function constantEOverlayTraces(cache,hw,Q,bar,region,dark=[]){
  if(!overlayDrawnFor(cache)) return [];
  const s=attenuation() ? tScale() : overlayScale();
  try{
    if(state.kind==='dispersion'){
      const pieces=dispersionContourPieces(cache,hw,Q);
      return [...colouredLineTraces(pieces,s,'S / max'),colorbarTrace('S / max',bar,s)];
    }
    return convolutionHeatmap(cache,hw,s,bar,region,dark);
  }catch(err){ console.warn('Dispersion overlay:',err); return []; }
}

// ----------------------------------------------------- Q vector–E map --
// samples: [{x, hkl}] along the path; accessible: the Accessible Q–E grid
// of the map (rows: cache.hwList, columns: samples; 1 = accessible).  A 2D
// slice is drawn on that grid, interpolated in ħω, and only where it is 1.
export function vectorOverlayTraces(cache,samples,bar,accessible=null){
  if(!overlayDrawnFor(cache)) return [];
  const s=attenuation() ? tScale() : overlayScale(), label=volumeLabel();
  try{
    if(state.kind==='dispersion'){
      const nB=state.nBranch, pieces=[];
      const at=samples.map(p=>{ const r=state.interp.evaluate(p.hkl[0],p.hkl[1],p.hkl[2]); return r ? {E:Array.from(r.E),I:Array.from(r.I)} : null; });
      for(let b=0;b<nB;b++){
        for(let k=0;k+1<samples.length;k++){
          const p=at[k], q=at[k+1];
          if(!p || !q || !Number.isFinite(p.E[b]) || !Number.isFinite(q.E[b])) continue;
          pieces.push({x0:samples[k].x,y0:p.E[b],x1:samples[k+1].x,y1:q.E[b],v:0.5*(p.I[b]+q.I[b])/state.iMax});
        }
      }
      return [...colouredLineTraces(pieces,s,'S / max'),colorbarTrace('S / max',bar,s)];
    }
    const V=state.volume, coef=planeCoefficients(V.U,V.V);
    const ab=samples.map(p=>{ const c=coef(p.hkl); return c.off<1e-3 ? c : null; });
    const hwList=Array.from(cache.hwList||[]), z=[];
    hwList.forEach((hw,row)=>{
      const be=overlayBracket(V.E,hw), zr=[];
      ab.forEach((c,col)=>{
        const ok=!!be && !!c && (!accessible || accessible[row]?.[col]===1);
        const v=ok ? volumeAt(c.a,c.b,be.lo,be.t) : NaN;
        zr.push(Number.isFinite(v) && (s.all || v>=s.min) ? s.c(Math.min(v,s.max)) : null);
      });
      z.push(zr);
    });
    // (Nothing to colour along the path: the colorbar alone.)
    if(!hasValue(z)) return [colorbarTrace(label,bar,s)];
    return [{type:'heatmap',x:samples.map(p=>p.x),y:hwList,z,zauto:false,zmin:s.c0,zmax:s.c1,
      colorscale:'Viridis',showscale:true,colorbar:colorbar(label,bar,s),hoverongaps:false,meta:'dispersion-map',
      hoverinfo:'skip',showlegend:false}];
  }catch(err){ console.warn('Dispersion overlay:',err); return []; }
}

// ------------------------------------------------------------- loading --
function unset(note='',{rerender=true,level='info'}={}){
  state.kind=null; state.name=''; state.interp=null; state.volume=null; state.expected=null; state.gridCache=null;
  showName(); overlayMessage(note,level);
  if(rerender) deps.rerender();
}
async function loadOverlayFile(file){
  if(!file) return;
  let text;
  try{ text=await file.text(); }catch(err){ overlayMessage(`${file.name}: ${err.message||err}`,'error'); return; }
  const head=String(text).split(/\r?\n/).find(l=>l.trim())||'';
  try{
    if(/^\s*#\s*PLANE-TAS convolution:\s*1D/i.test(head)) throw new Error('A 1D cut cannot be shown on the Q-E maps; save a 2D slice.');
    if(/^\s*#\s*PLANE-TAS transmission/i.test(head)){
      if(!deps.parseAttenuation2DText) throw new Error('2D slices of Absorption cannot be read here.');
      const v=deps.parseAttenuation2DText(text);
      if(!v.volume.I.some(Number.isFinite)) throw new Error('The slice has no transmission.');
      Object.assign(state,{kind:'atten2d',name:file.name,interp:null,nBranch:0,iMax:1,gridCache:null,
        volume:v.volume,expected:snapshot()});
      tLimit.min=null; tLimit.max=null;
      showName();
      overlayMessage(v.hasSettings ? `Loaded with its settings.${v.notes.length?' '+v.notes.join(' '):''}` : 'No settings in the file: drawn with the current lattice and scattering plane.');
      deps.rerender();
      return;
    }
    if(/^\s*#\s*PLANE-TAS convolution:\s*2D/i.test(head)){
      if(!deps.parse2DText) throw new Error('2D slices cannot be read here.');
      const v=deps.parse2DText(text);
      // The settings of the calculation are put in first (as Load CSV does).
      // (Its notes, except which dispersion file Convolution has.)
      const notes=(v.settings && deps.applyFileSettings ? deps.applyFileSettings(v.settings) : []).filter(n=>!/^Calculated with /.test(n));
      let iMax=0; for(const x of v.I) if(Number.isFinite(x) && x>iMax) iMax=x;
      if(!(iMax>0)) throw new Error('The slice has no intensity.');
      Object.assign(state,{kind:'conv2d',name:file.name,interp:null,nBranch:0,iMax,gridCache:null,
        volume:{A:v.A,B:v.B,E:v.E,I:v.I,U:v.U,V:v.V},expected:snapshot()});
      showName();
      overlayMessage(v.settings ? `Loaded with its settings.${notes.length?' '+notes.join(' '):''}` : 'No settings in the file: drawn with the current lattice and scattering plane.');
    }else{
      const data=parseDispersionTable(text,'block');
      const interp=createDispersionInterpolator(data);
      let iMax=0; for(const p of data.points) for(const x of p.I) if(Number.isFinite(x) && x>iMax) iMax=x;
      if(!(iMax>0)) throw new Error('The table has no intensity.');
      Object.assign(state,{kind:'dispersion',name:file.name,interp,nBranch:data.nBranch,iMax,volume:null,expected:null,gridCache:null});
      showName();
      overlayMessage('');
    }
  }catch(err){
    overlayMessage(`${file.name}: ${err.message||err}`,'error');
    return;
  }
  deps.rerender();
}

// Set on Q-E (Convolution or Correction › 2D slice): the 2D slice shown
// there, copied.  It must belong to the present lattice and scattering plane
// (those of its settings, else the present ones are assumed).
// kind: 'conv2d' (intensity) or 'atten2d' (transmission).
export function setOverlayVolume({kind='conv2d',name,volume,settings}){
  if(!volume?.A?.length || !volume?.B?.length || !volume?.E?.length) return false;
  const inst=settings?.instrument||{};
  const ids=[...LATTICE_IDS,...PLANE_IDS];
  const expected=ids.every(id=>Number.isFinite(Number(inst[id]))) ? ids.map(id=>Number(inst[id])) : snapshot();
  const now=snapshot();
  if(!now.every((v,i)=>Number.isFinite(v) && v.toFixed(3)===expected[i].toFixed(3))){
    overlayMessage('Not set: calculated with another lattice or plane.','warn');
    return false;
  }
  const atten=kind==='atten2d';
  let iMax=0; for(const x of volume.I) if(Number.isFinite(x) && x>iMax) iMax=x;
  if(!(iMax>0)){ overlayMessage(`Not set: the slice has no ${atten ? 'transmission' : 'intensity'}.`,'warn'); return false; }
  Object.assign(state,{kind:atten ? 'atten2d' : 'conv2d',name:name||`2D slice (${atten ? 'Absorption' : 'Convolution'})`,interp:null,nBranch:0,
    iMax:atten ? 1 : iMax,gridCache:null,
    volume:{A:volume.A,B:volume.B,E:volume.E,I:Float64Array.from(volume.I),U:volume.U,V:volume.V},expected:now});
  if(atten){ tLimit.min=null; tLimit.max=null; }
  showName(); overlayMessage(`Set from ${atten ? 'Absorption' : 'Convolution'}.`);
  deps.rerender();
  return true;
}

// Section shown only where a convolution exists: single crystal, TAS.
export function updateDispersionSection(cache){
  const powder=$('sampleMode')?.value==='powder';
  const hide=powder || !!(cache && (cache.analyzerFree || cache.fourCircle));
  $('sampleDispersionSection')?.classList.toggle('hidden',hide);
}

export function initDispersionOverlay(d){
  deps={...deps,...d};
  const input=$('dispersionFileInput');
  $('dispersionSelectButton')?.addEventListener('click',()=>input?.click());
  input?.addEventListener('change',()=>{ const f=input.files?.[0]; input.value=''; loadOverlayFile(f); });
  $('dispersionUnsetButton')?.addEventListener('click',()=>unset());
  $('sampleMode')?.addEventListener('change',()=>updateDispersionSection(null));
  // Colour scale: I min (>= 0.01) < I max (<= 1).
  const tidy=source=>{
    const lo=$('dispColorMinEntry'), hi=$('dispColorMaxEntry'); if(!lo||!hi) return;
    const r=(el,d)=>{ const v=Number(el.value); return Number.isFinite(v) && el.value.trim()!=='' ? v : d; };
    let min=Math.max(MIN_FLOOR,Math.min(0.9999,r(lo,MIN_FLOOR))), max=Math.max(MIN_FLOOR+1e-4,Math.min(1,r(hi,1)));
    if(max-min<1e-4){ if(source==='max') min=Math.max(MIN_FLOOR,max-1e-4); else max=Math.min(1,min+1e-4); }
    lo.value=String(Number(min.toFixed(4))); hi.value=String(Number(max.toFixed(4)));
  };
  const usable=()=>{ const lo=Number($('dispColorMinEntry')?.value), hi=Number($('dispColorMaxEntry')?.value);
    return Number.isFinite(lo) && Number.isFinite(hi) && lo>=MIN_FLOOR && hi<=1 && hi-lo>=1e-4; };
  for(const [id,source] of [['dispColorMinEntry','min'],['dispColorMaxEntry','max']]){
    const field=$(id); if(!field) continue;
    field.addEventListener('focus',()=>field.select());
    field.addEventListener('keydown',ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); field.blur(); } });
    field.addEventListener('change',()=>{ tidy(source); if(state.kind) deps.rerender(); });
    applyWhileTyping(field,()=>{ if(state.kind) deps.rerender(); },{valid:usable});
  }
  $('dispColorLog')?.addEventListener('change',()=>{ if(state.kind) deps.rerender(); });
  // T min / T max: a value typed sets that end; empty is the data again.
  for(const end of ['min','max']){
    const el=$(end==='min' ? 'attColorMinEntry' : 'attColorMaxEntry'); if(!el) continue;
    const apply=()=>{ const v=Number.parseFloat(el.value); tLimit[end]=el.value.trim()==='' || !Number.isFinite(v) ? null : v; if(attenuation()) deps.rerender(); };
    el.addEventListener('focus',()=>el.select());
    el.addEventListener('change',apply);
    el.addEventListener('keydown',ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); apply(); el.blur(); } });
    el.addEventListener('blur',()=>{ if(el.value.trim()==='' && attenuation()) deps.rerender(); });
    applyWhileTyping(el,apply,{allowEmpty:true});
  }
  showName();
  updateDispersionSection(null);
}
