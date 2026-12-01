// Transmission of the sample (absorption): T = (1/V) ∫_V exp(−μi Lin −
// μf Lout) dV for a cuboid or a cylinder, in the frame of ki (ki = +x, kf in
// the x–y plane, z vertical), and the geometry it needs (paths to the
// surface, chords).  Used by Resolution › Correction (its worker), the
// absorption of calcResolution and the absorbing points of Eckold-Sobolev.
// Two unit vectors across the axis ax (x, y for a vertical axis).
function across(ax){
  const h=Math.abs(ax[0])<0.9 ? [1,0,0] : [0,1,0], d=h[0]*ax[0]+h[1]*ax[1]+h[2]*ax[2];
  const p1n=h.map((x,i)=>x-d*ax[i]), l1=Math.hypot(...p1n), p1=p1n.map(x=>x/l1);
  return [p1,[ax[1]*p1[2]-ax[2]*p1[1],ax[2]*p1[0]-ax[0]*p1[2],ax[0]*p1[1]-ax[1]*p1[0]]];
}
const sampleVolume=s=>s.shape==='box' ? s.edges.reduce((v,[,L])=>v*L,1) : Math.PI*s.diameter*s.diameter/4*s.length;

// Absorption.  Path from a point r of the sample to its surface along the
// unit vector d (frame of ki); box: edges [unit vector, length]; cylinder:
// axis, diameter, length.
function exitPath(sample,r,d){
  let t=Infinity;
  if(sample.shape==='box'){
    for(const [e,L] of sample.edges){
      const a=r[0]*e[0]+r[1]*e[1]+r[2]*e[2], de=d[0]*e[0]+d[1]*e[1]+d[2]*e[2];
      if(Math.abs(de)>1e-12) t=Math.min(t,((de>0 ? L/2 : -L/2)-a)/de);
    }
  }else{
    const ax=sample.axis, R=sample.diameter/2, h=sample.length/2;
    const ra=r[0]*ax[0]+r[1]*ax[1]+r[2]*ax[2], da=d[0]*ax[0]+d[1]*ax[1]+d[2]*ax[2];
    if(Math.abs(da)>1e-12) t=Math.min(t,((da>0 ? h : -h)-ra)/da);
    const rp=r.map((x,i)=>x-ra*ax[i]), dp=d.map((x,i)=>x-da*ax[i]);
    const A=dp[0]*dp[0]+dp[1]*dp[1]+dp[2]*dp[2], Bq=2*(rp[0]*dp[0]+rp[1]*dp[1]+rp[2]*dp[2]), C=rp[0]*rp[0]+rp[1]*rp[1]+rp[2]*rp[2]-R*R;
    if(A>1e-15){ const disc=Bq*Bq-4*A*C; if(disc>=0) t=Math.min(t,(-Bq+Math.sqrt(disc))/(2*A)); }
  }
  return Math.max(0,t);
}
// Chord of the line p0 + t d through the sample: [t0, t1] or null.
function chord(sample,p0,d){
  let t0=-Infinity, t1=Infinity;
  const slab=(a,da,half)=>{
    if(Math.abs(da)<1e-12){ if(Math.abs(a)>half) t0=Infinity; return; }
    const u=(-half-a)/da, v=(half-a)/da;
    t0=Math.max(t0,Math.min(u,v)); t1=Math.min(t1,Math.max(u,v));
  };
  const dotv=(x,y)=>x[0]*y[0]+x[1]*y[1]+x[2]*y[2];
  if(sample.shape==='box') for(const [e,L] of sample.edges) slab(dotv(p0,e),dotv(d,e),L/2);
  else{
    const ax=sample.axis, R=sample.diameter/2;
    slab(dotv(p0,ax),dotv(d,ax),sample.length/2);
    const ra=dotv(p0,ax), da=dotv(d,ax), rp=p0.map((x,i)=>x-ra*ax[i]), dp=d.map((x,i)=>x-da*ax[i]);
    const A=dotv(dp,dp), Bq=2*dotv(rp,dp), C=dotv(rp,rp)-R*R;
    if(A<1e-15){ if(C>0) t0=Infinity; }
    else{ const disc=Bq*Bq-4*A*C; if(disc<0) t0=Infinity; else{ const q=Math.sqrt(disc); t0=Math.max(t0,(-Bq-q)/(2*A)); t1=Math.min(t1,(-Bq+q)/(2*A)); } }
  }
  return t1>t0 ? [t0,t1] : null;
}
// ∫ exp(−g) over a step of length L where g goes linearly from ga to gb.
function expStep(L,ga,gb){
  const d=gb-ga;
  if(ga>745 && gb>745) return 0;
  return Math.abs(d)<1e-9 ? L*Math.exp(-ga) : L*Math.exp(-Math.min(ga,gb))*(-Math.expm1(-Math.abs(d)))/Math.abs(d);
}
// Where the exit face changes along a ray (cuboid): the steps are split
// there, so that g is linear on every step.
function exitBreaks(sample,ray,d){
  if(sample.shape!=='box') return null;
  const len=ray.t[ray.t.length-1], f=[];
  for(const [e,L] of sample.edges){
    const de=d[0]*e[0]+d[1]*e[1]+d[2]*e[2];
    if(Math.abs(de)<=1e-12) continue;
    // l(t) = ((±L/2) − (r0 + t x)·e)/de: a + b t
    const r0e=ray.x0*e[0]+ray.y*e[1]+ray.z*e[2];
    f.push([((de>0 ? L/2 : -L/2)-r0e)/de,-e[0]/de]);
  }
  const out=[];
  for(let i=0;i<f.length;i++) for(let j=i+1;j<f.length;j++){
    const db=f[i][1]-f[j][1]; if(Math.abs(db)<1e-15) continue;
    const t=(f[j][0]-f[i][0])/db; if(t>0 && t<len) out.push(t);
  }
  return out.length ? out : null;
}
// --------------------------------------------- transmission (cuboid) --
// A = (1/V) ∫_V exp(−μi Lin − μf Lout) dV in the frame of ki (ki = +x, kf =
// d in the x–y plane), as nested integrals: over z, over y, and along the
// ray (x).  Along the ray the exponent g = μi t + μf Lout is linear between
// the points where the exit face changes (found exactly), so exp(−g) is
// integrated exactly on each step.  Across the beam, adaptive Simpson
// integration between the places where the rays start to cross another
// face (corners of the cross-section, where the integrand has kinks): it
// refines where the integrand changes, so the thin layers that scatter in a
// strong absorber are followed, whatever μ.  (A horizontal cylinder is a
// stack of cuboids; any other cylinder: transmissionCylinder.)
function rayExp(sample,muI,muF,d,y,z){
  const c=chord(sample,[0,y,z],[1,0,0]);
  if(!c) return 0;
  const len=c[1]-c[0];
  const ts=[0,len];
  const br=exitBreaks(sample,{x0:c[0],y,z,t:[0,len]},d); if(br) ts.push(...br);
  ts.sort((a,b)=>a-b);
  let sum=0, gPrev=0, xPrev=0, first=true;
  for(const t of ts){
    if(!first && t-xPrev<=1e-15*len) continue;
    const g=muI*t+muF*exitPath(sample,[c[0]+t,y,z],d);
    if(!first) sum+=expStep(t-xPrev,gPrev,g);
    gPrev=g; xPrev=t; first=false;
  }
  return sum;
}
// Adaptive Simpson of f on [a, b] to the absolute tolerance tol.
function simpson(f,a,b,tol,depth=18,minDepth=3){
  const m=(a+b)/2, fa=f(a), fm=f(m), fb=f(b);
  const whole=(b-a)/6*(fa+4*fm+fb);
  const rec=(a,b,fa,fm,fb,whole,tol,depth)=>{
    const m=(a+b)/2, l=(a+m)/2, r=(m+b)/2, fl=f(l), fr=f(r);
    const left=(m-a)/6*(fa+4*fl+fm), right=(b-m)/6*(fm+4*fr+fb), both=left+right;
    // at least minDepth halvings (no false convergence on a few points)
    if(depth<=0 || (18-depth>=minDepth && Math.abs(both-whole)<=15*tol)) return both+(both-whole)/15;
    return rec(a,m,fa,fl,fm,left,tol/2,depth-1)+rec(m,b,fm,fr,fb,right,tol/2,depth-1);
  };
  return rec(a,b,fa,fm,fb,whole,tol,depth);
}
// Corners of the cuboid; the rim circles of the cylinder (n points each).
function boxCorners(sample){
  const [[e1,L1],[e2,L2],[e3,L3]]=sample.edges, out=[];
  for(const a of [-0.5,0.5]) for(const b of [-0.5,0.5]) for(const c of [-0.5,0.5]) out.push([0,1,2].map(i=>a*L1*e1[i]+b*L2*e2[i]+c*L3*e3[i]));
  return out;
}
// y where the cross-section at height z has corners (cuboid: where the
// plane cuts the edges; cylinder: where it cuts the rims, and the ends of
// the cross-section), sorted with the ends first and last; null: empty.
function sliceBreaks(sample,z){
  const ys=[];
  if(sample.shape==='box'){
    const C=boxCorners(sample), E=[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];
    for(const [i,j] of E){
      const a=C[i], b=C[j], da=a[2]-z, db=b[2]-z;
      if(Math.abs(b[2]-a[2])<1e-15){ if(Math.abs(da)<1e-15) ys.push(a[1],b[1]); continue; }
      if(da*db<=0){ const u=da/(a[2]-b[2]); ys.push(a[1]+u*(b[1]-a[1])); }
    }
  }else{
    // rims: c ax + R (cos u p1 + sin u p2), z fixed: a cos u + b sin u = z − c ax_z
    const ax=sample.axis, R=sample.diameter/2, h=sample.length/2, [p1,p2]=across(ax);
    for(const c of [-h,h]){
      const A=R*p1[2], B=R*p2[2], rhs=z-c*ax[2], r=Math.hypot(A,B);
      if(r<1e-15 || Math.abs(rhs)>r) continue;
      const base=Math.atan2(B,A), dlt=Math.acos(Math.max(-1,Math.min(1,rhs/r)));
      for(const u of [base+dlt,base-dlt]) ys.push(c*ax[1]+R*(Math.cos(u)*p1[1]+Math.sin(u)*p2[1]));
    }
    // ends: the side's ellipse in the plane at its extremes in y, where they
    // lie between the caps (else the ends are rim points).  Exact; it was a
    // search, whose upper end was taken wrongly (tilted cylinders came out
    // too low).
    if(Math.abs(ax[2])>1e-12){
      const k=ax[1]/ax[2], al=p1[1]-p1[2]*k, be=p2[1]-p2[2]*k, us=Math.atan2(be,al);
      for(const u of [us,us+Math.PI]){
        const c=(z-R*(Math.cos(u)*p1[2]+Math.sin(u)*p2[2]))/ax[2];
        if(Math.abs(c)<=h*(1+1e-12)) ys.push(z*k+R*(Math.cos(u)*al+Math.sin(u)*be));
      }
    }
  }
  if(ys.length<2) return null;
  const lo=Math.min(...ys), hi=Math.max(...ys);
  if(!(hi>lo)) return null;
  return [...new Set(ys.map(v=>Number(v.toPrecision(12))))].sort((a,b)=>a-b);
}
function zBreaks(sample){
  if(sample.shape==='box') return [...new Set(boxCorners(sample).map(c=>Number(c[2].toPrecision(12))))].sort((a,b)=>a-b);
  const ax=sample.axis, R=sample.diameter/2, h=sample.length/2, e=R*Math.sqrt(Math.max(0,1-ax[2]*ax[2]));
  return [...new Set([-h*ax[2]-e,-h*ax[2]+e,h*ax[2]-e,h*ax[2]+e].map(v=>Number(v.toPrecision(12))))].sort((a,b)=>a-b);
}
// Each piece; curved: in the variable s, y = a + (b − a)(1 − cos πs)/2,
// points close up at the ends, where a curved boundary gives the
// square-root behaviour of the chord (smooth in s): the height of a
// horizontal cylinder.
const piecewise=(cuts,f,tol,curved,minDepth=3)=>{
  let sum=0;
  if(!curved){ for(let k=0;k+1<cuts.length;k++) if(cuts[k+1]>cuts[k]) sum+=simpson(f,cuts[k],cuts[k+1],tol/(cuts.length-1),18,minDepth); return sum; }
  for(let k=0;k+1<cuts.length;k++){
    const a=cuts[k], w=cuts[k+1]-a; if(!(w>0)) continue;
    const g=s=>{ const y=a+w*(1-Math.cos(Math.PI*s))/2; return f(y)*w*Math.PI/2*Math.sin(Math.PI*s); };
    sum+=simpson(g,0,1,tol/(cuts.length-1),18,minDepth);
  }
  return sum;
};
// ------------------------------------------- transmission (cylinder) --
// Any cylinder but a horizontal one (which is exact as a stack of cuboids):
// over z and y adaptive Gauss–Kronrod (7–15) on the pieces between the
// corners of the cross-section (cosine substitution at their ends); along
// each ray, the pieces where the exit along kf changes between the side and
// a cap (roots of a quadratic), each in two steps with exponentially fitted
// Gauss (6 points): the linear part of the exponent as the weight, Gauss on
// the rest.  Scalar arithmetic; the rays of the first pass (the estimate of
// the integral) are kept for the second.  (Checked against Monte
// Carlo to about 0.2 %.)
const GL=(()=>{ const n=6, x=[], w=[];
  for(let i=1;i<=n;i++){
    let z=Math.cos(Math.PI*(i-0.25)/(n+0.5)), pp=0;
    for(let it=0;it<100;it++){ let p1=1,p2=0; for(let j=1;j<=n;j++){ const p3=p2; p2=p1; p1=((2*j-1)*z*p2-(j-1)*p3)/j; } pp=n*(z*p1-p2)/(z*z-1); const z1=z; z=z1-p1/pp; if(Math.abs(z-z1)<1e-15) break; }
    x.push((1-z)/2); w.push(1/((1-z*z)*pp*pp));
  }
  return {x,w}; })();
// Gauss–Kronrod 7–15 (nodes on [−1, 1]).
const XK=[0.991455371120812639,0.949107912342758525,0.864864423359769073,0.741531185599394440,0.586087235467691130,0.405845151377397167,0.207784955007898468,0];
const WK=[0.022935322010529225,0.063092092629978553,0.104790010322250184,0.140653259715525919,0.169004726639267903,0.190350578064785410,0.204432940075298892,0.209482141084727828];
const WG=[0,0.129484966168869693,0,0.279705391489276668,0,0.381830050505118945,0,0.417959183673469388];
function adaptGK(f,a,b,tol,depth=14){
  const c=(a+b)/2, h=(b-a)/2; let k=0, g=0;
  for(let i=0;i<7;i++){ const v=f(c-h*XK[i])+f(c+h*XK[i]); k+=WK[i]*v; g+=WG[i]*v; }
  const v0=f(c); k+=WK[7]*v0; g+=WG[7]*v0;
  if(Math.abs((k-g)*h)<=tol || depth<=0) return k*h;
  return adaptGK(f,a,c,tol/2,depth-1)+adaptGK(f,c,b,tol/2,depth-1);
}
// Pieces between the breaks, each in s with y = a + w(1 − cos πs)/2.
function pieces(cuts,f,tol){
  let sum=0; const n=cuts.length-1;
  for(let k=0;k<n;k++){
    const a=cuts[k], W=cuts[k+1]-a; if(!(W>0)) continue;
    sum+=adaptGK(u=>{ const sn=Math.sin(Math.PI*u); return sn<=0 ? 0 : f(a+W*(1-Math.cos(Math.PI*u))/2)*W*Math.PI/2*sn; },0,1,tol/n);
  }
  return sum;
}
// Cylinder (axis a, radius R, half length h); ki = +x, kf = d (x–y plane).
function transmissionCylinder(sample,phi0,muI,muF,{rel=1e-3}={}){
  const a=sample.axis, R=sample.diameter/2, R2=R*R, h=sample.length/2;
  const dx=Math.cos(phi0), dy=Math.sin(phi0);
  const da=dx*a[0]+dy*a[1];
  const dp=[dx-da*a[0],dy-da*a[1],-da*a[2]], A=dp[0]*dp[0]+dp[1]*dp[1]+dp[2]*dp[2];
  const cap=da>0 ? h : -h, capOK=Math.abs(da)>1e-12;
  const v=[1-a[0]*a[0],-a[0]*a[1],-a[0]*a[2]];         // x̂ − a_x a (ray direction across the axis)
  const vv=v[0]*v[0]+v[1]*v[1]+v[2]*v[2], vdp=v[0]*dp[0]+v[1]*dp[1]+v[2]*dp[2];
  const V=Math.PI*R2*2*h;
  const zmap=new Map();
  // Integral along the ray at (y, z).
  function ray(y,z){
    // chord along x: slab of the caps and the side
    const ra0=y*a[1]+z*a[2];                          // (0, y, z)·a
    let t0=-Infinity, t1=Infinity;
    if(Math.abs(a[0])>1e-12){ const u=(-h-ra0)/a[0], w=(h-ra0)/a[0]; t0=Math.min(u,w); t1=Math.max(u,w); }
    else if(Math.abs(ra0)>h) return 0;
    const r0=[-ra0*a[0],y-ra0*a[1],z-ra0*a[2]];       // (0,y,z) across the axis
    const qa=vv, qb=2*(r0[0]*v[0]+r0[1]*v[1]+r0[2]*v[2]), qc=r0[0]*r0[0]+r0[1]*r0[1]+r0[2]*r0[2]-R2;
    if(qa<1e-15){ if(qc>0) return 0; }
    else{ const disc=qb*qb-4*qa*qc; if(disc<=0) return 0; const q=Math.sqrt(disc); t0=Math.max(t0,(-qb-q)/(2*qa)); t1=Math.min(t1,(-qb+q)/(2*qa)); }
    if(!(t1>t0)) return 0;
    const len=t1-t0;
    // point P(t) = (t0 + t, y, z): along the axis ra(t) = ra0 + a_x (t0 + t);
    // across it rp(t) = r0 + (t0 + t) v.  Exit along d: side root, cap plane.
    const rpS=[r0[0]+t0*v[0],r0[1]+t0*v[1],r0[2]+t0*v[2]], raS=ra0+a[0]*t0;
    const b0=2*(rpS[0]*dp[0]+rpS[1]*dp[1]+rpS[2]*dp[2]), b1=2*vdp;
    const c0=rpS[0]*rpS[0]+rpS[1]*rpS[1]+rpS[2]*rpS[2]-R2, c1=2*(rpS[0]*v[0]+rpS[1]*v[1]+rpS[2]*v[2]), c2=vv;
    const lout=t=>{
      let L=Infinity;
      if(capOK) L=(cap-(raS+a[0]*t))/da;
      if(A>1e-15){ const B=b0+b1*t, C=c0+(c1+c2*t)*t, disc=B*B-4*A*C; if(disc>=0){ const s=(-B+Math.sqrt(disc))/(2*A); if(s<L) L=s; } }
      return L>0 ? L : 0;
    };
    // where the exit changes between cap and side: E(t) = P(t) + τ(t) d on the rim
    const cuts=[0];
    if(capOK && A>1e-15){
      // E⊥(t) = rp(t) + τ(t) dp, τ = (cap − ra(t))/da
      const tau0=(cap-raS)/da, tau1=-a[0]/da;
      const e0=[rpS[0]+tau0*dp[0],rpS[1]+tau0*dp[1],rpS[2]+tau0*dp[2]], e1=[v[0]+tau1*dp[0],v[1]+tau1*dp[1],v[2]+tau1*dp[2]];
      const QA=e1[0]*e1[0]+e1[1]*e1[1]+e1[2]*e1[2], QB=2*(e0[0]*e1[0]+e0[1]*e1[1]+e0[2]*e1[2]), QC=e0[0]*e0[0]+e0[1]*e0[1]+e0[2]*e0[2]-R2;
      if(QA>1e-18){ const disc=QB*QB-4*QA*QC; if(disc>0){ const q=Math.sqrt(disc); for(const t of [(-QB-q)/(2*QA),(-QB+q)/(2*QA)]) if(t>1e-12*len && t<len*(1-1e-12)) cuts.push(t); } }
    }
    cuts.push(len); if(cuts.length===4 && cuts[1]>cuts[2]){ const x=cuts[1]; cuts[1]=cuts[2]; cuts[2]=x; }
    let sum=0;
    for(let i=0;i+1<cuts.length;i++){
      const ta=cuts[i], tb=cuts[i+1];
      for(let k=0;k<2;k++){                              // two steps per piece
        const pa=ta+(tb-ta)*k/2, pb=ta+(tb-ta)*(k+1)/2, L=pb-pa; if(!(L>0)) continue;
        let ga=muI*pa+muF*lout(pa), gb=muI*pb+muF*lout(pb), s=(gb-ga)/L, flip=false, lo=pa;
        if(s<0){ flip=true; s=-s; const x=ga; ga=gb; gb=x; lo=pb; }
        const sL=s*L;
        let part=0;
        if(sL<1e-6){ for(let j=0;j<6;j++){ const t=pa+L*GL.x[j]; part+=GL.w[j]*Math.exp(-(muI*t+muF*lout(t))); } sum+=part*L; continue; }
        const F=-Math.expm1(-sL);
        for(let j=0;j<6;j++){
          const tp=-Math.log1p(-GL.x[j]*F)/s, t=flip ? pb-tp : pa+tp;
          part+=GL.w[j]*Math.exp(-(muI*t+muF*lout(t)-ga-s*tp));
        }
        sum+=Math.exp(-ga)*F/s*part;
      }
    }
    return sum;
  }
  const rayC=(y,z)=>{ let m=zmap.get(z); if(!m){ m=new Map(); zmap.set(z,m); } let r=m.get(y); if(r===undefined){ r=ray(y,z); m.set(y,r); } return r; };
  const inner=(z,tol)=>{ const cuts=sliceBreaks(sample,z); return cuts ? pieces(cuts,y=>rayC(y,z),tol) : 0; };
  const zc=zBreaks(sample);
  const vertical=Math.abs(Math.abs(a[2])-1)<1e-12;
  if(vertical){ const zm=0, H=2*h, est=inner(zm,Infinity)*H; if(!(est>0)) return 0; return inner(zm,rel*est/H)*H/V; }
  const H=zc[zc.length-1]-zc[0];
  const est=pieces(zc,z=>inner(z,Infinity),Infinity);
  if(!(est>0)) return 0;
  const tol=rel*est;
  return pieces(zc,z=>inner(z,tol/H),tol)/V;
}

// Transmission A (volume average) for scattering from ki (+x) to kf (at
// phi0 from ki in the plane); μ in 1/m.  rel: relative tolerance.
export function sampleTransmissionAdaptive(sample,phi0,muI,muF,{rel=2e-3}={}){
  if(sample.shape==='cylinder' && Math.abs(sample.axis[2])>=1e-12) return transmissionCylinder(sample,phi0,muI,muF,{rel:rel/2});
  // A cuboid, or a horizontal cylinder: each horizontal slice of it is a
  // rectangle (length along the axis, width 2√(R² − z²)), so the slice is a
  // cuboid as far as horizontal rays go (exact along the ray, as for a
  // cuboid).
  const d=[Math.cos(phi0),Math.sin(phi0),0], V=sampleVolume(sample);
  const zc=zBreaks(sample);
  const flat=sample.shape==='cylinder';
  // Height dependence: none for a cuboid with a vertical edge: one slice.
  const vertical=!flat && sample.edges.some(([e])=>Math.abs(Math.abs(e[2])-1)<1e-12);
  const sliceAt=z=>{
    if(!flat) return sample;
    const ax=sample.axis, R=sample.diameter/2, w=Math.sqrt(Math.max(0,R*R-z*z)), n=Math.hypot(ax[0],ax[1]);
    return {shape:'box',edges:[[ax,sample.length],[[-ax[1]/n,ax[0]/n,0],2*w],[[0,0,1],4*(R+sample.length)]]};
  };
  const inner=(z,tol)=>{
    const s=sliceAt(z), cuts=sliceBreaks(s,z);
    return cuts ? piecewise(cuts,y=>rayExp(s,muI,muF,d,y,z),tol,false) : 0;
  };
  // Tolerance: rel times a first estimate (Simpson on each piece once).
  const zm=(zc[0]+zc[zc.length-1])/2, H=zc[zc.length-1]-zc[0];
  const est=vertical ? inner(zm,Infinity)*H : piecewise(zc,z=>inner(z,Infinity),Infinity,flat,1);
  if(!(est>0)) return 0;
  const tol=rel*est;
  if(vertical) return inner(zm,tol/H)*H/V;
  return piecewise(zc,z=>inner(z,tol/H),tol,flat,2)/V;
}
// Transmission of the sample for scattering from ki to kf, averaged over its
// volume (uniform illumination; the usual absorption factor A).
export function sampleTransmission(sample,phi0,muI,muF){
  return sampleTransmissionAdaptive(sample,phi0,muI,muF);
}
// The sample turned by ang (rad) about z (vectors of box edges or the axis).
export function rotateSampleZ(sample,ang){
  const c=Math.cos(ang), s=Math.sin(ang), r=v=>[c*v[0]-s*v[1],s*v[0]+c*v[1],v[2]];
  return sample.shape==='box'
    ? {...sample,edges:sample.edges.map(([e,L])=>[r(e),L])}
    : {...sample,axis:r(sample.axis)};
}
// Transmission A at nodes [psi, tt] (deg) of a sample given in its own frame
// (the U–V plane is x–y): ki along psi from x, the scattering angle tt (2θ,
// unsigned) turned by sign (the sample scattering sign) from ki.  A vertical
// cylinder looks the same from every psi: one value per tt.
export function transmissionNodes(sample,muI,muF,sign,nodes){
  const out=new Float64Array(nodes.length), D2R=Math.PI/180;
  const round=sample.shape==='cylinder' && Math.abs(Math.abs(sample.axis[2])-1)<1e-12, byTT=new Map();
  nodes.forEach(([psi,tt],k)=>{
    if(round && byTT.has(tt)){ out[k]=byTT.get(tt); return; }
    const v=sampleTransmissionAdaptive(rotateSampleZ(sample,-(round ? 0 : psi)*D2R),sign*tt*D2R,muI,muF);
    if(round) byTT.set(tt,v);
    out[k]=v;
  });
  return out;
}

export {across, sampleVolume, exitPath, chord};
