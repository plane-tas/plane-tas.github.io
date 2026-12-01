// Eckold–Sobolev resolution (G. Eckold, O. Sobolev, Nucl. Instrum. Methods
// Phys. Res. A 752 (2014) 54–64): the transmission of each component as a
// Gaussian of the wave-vector deviations and of the position of the
// scattering point in the sample, with the monochromator and analyzer
// orientation varying along the crystal (focusing).  The resolution of a
// point of the sample follows by integrating over the wave-vector components
// that leave Q and ħω unchanged; the sample is then integrated numerically
// over its volume, and the result represented by one 4D Gaussian with the
// same second moments (the paper fits a Gaussian to it).
//
// Built factor by factor from the linear relations of the paper rather than
// from its closed forms (Eqs. 15–24 incident, 30–36 vertical; the analyzer
// side by reversing the beam: θM → −θA, y → −y', Δkz → −Δkf,z), which give
// back its matrices A, B, C (Eqs. 26–28) term by term.  Every factor is
// exp[−4 ln2 (l·u / w)²]: w is a FWHM (angles in rad, sizes in m), and an
// infinite or missing w (open collimator) drops the factor.
//
// Variables u: 0–2 Δki (x along ki, y to the left, z up), 3–5 Δkf (x along
// kf), 6 Δk1,z (vertical, before the monochromator), 7 Δk4,z (vertical,
// after the analyzer), 8–10 the scattering point x, y, z (frame of ki).
import {zeros, inverse, matmul, transpose, logAbsDet, submatrix} from '../core/matrix.js';

const LN2X4=4*Math.log(2);
const NU=11, KX_I=0, KY_I=1, KZ_I=2, KX_F=3, KY_F=4, KZ_F=5, AUX_I=6, AUX_F=7, RX=8, RY=9, RZ=10;
const unit=i=>{ const v=Array(NU).fill(0); v[i]=1; return v; };
const comb=terms=>{ const v=Array(NU).fill(0); for(const [c,vec] of terms) if(c) vec.forEach((x,i)=>{ v[i]+=c*x; }); return v; };

function addFactor(Q,l,w){
  if(!(w>0) || !Number.isFinite(w)) return;
  const c=LN2X4/(w*w);
  for(let i=0;i<NU;i++){ if(!l[i]) continue; for(let j=0;j<NU;j++) if(l[j]) Q[i][j]+=c*l[i]*l[j]; }
}

// One arm: source (or detector) – collimator – crystal – collimator – sample.
//   k: nominal wave vector; theta: crystal angle (rad, signed);
//   Lfar: source–crystal (detector–crystal), Lnear: crystal–sample;
//   wFar, hFar: source (detector) width and height; wX, hX: crystal width
//   and height; invRho: 1/ρ' (ρ' = ρ|sin θ|, 0 flat); invRhoV: 1/ρv;
//   eta, etaV: crystal mosaic; aFar, aNear, bFar, bNear: horizontal and
//   vertical collimators (far side, sample side);
//   v: the arm's variables as vectors over u (kx, ky, kz, aux, s, z).
function addArm(Q,p,v){
  const {k,theta,Lfar,Lnear,wFar,hFar,wX,hX,invRho,invRhoV,eta,etaV,aFar,aNear,bFar,bNear}=p;
  const t=Math.tan(theta), sAbs=Math.abs(Math.sin(theta));
  // Horizontal (Eqs. 15–24).
  addFactor(Q,comb([[-1,v.s],[-2*t*Lfar/k,v.kx],[-(Lfar-Lnear)/k,v.ky]]),wFar);        // source / detector
  addFactor(Q,comb([[2*t/k,v.kx],[1/k,v.ky]]),aFar);                                   // far collimator
  addFactor(Q,comb([[1/k,v.ky]]),aNear);                                                // sample-side collimator
  addFactor(Q,comb([[-invRho,v.s],[-t/k,v.kx],[(Lnear*invRho-1)/k,v.ky]]),eta);         // mosaic, focusing
  addFactor(Q,comb([[1,v.s],[-Lnear/k,v.ky]]),wX*sAbs);                                 // crystal width
  // Vertical (Eqs. 30–36).
  addFactor(Q,comb([[1,v.z],[-Lnear/k,v.kz],[-Lfar/k,v.aux]]),hFar);
  addFactor(Q,comb([[1/k,v.aux]]),bFar);
  addFactor(Q,comb([[1/k,v.kz]]),bNear);
  addFactor(Q,comb([[1/(2*k*sAbs),v.kz],[-1/(2*k*sAbs),v.aux],[invRhoV,v.z],[-Lnear*invRhoV/k,v.kz]]),etaV);
  addFactor(Q,comb([[1,v.z],[-Lnear/k,v.kz]]),hX);
}

function arms(p){
  return {
    inc:{k:p.ki,theta:p.thetaM,Lfar:p.L0,Lnear:p.L1,wFar:p.wSource,hFar:p.hSource,wX:p.wMono,hX:p.hMono,
      invRho:p.invRhoM,invRhoV:p.invRhoMv,eta:p.etaM,etaV:p.etaMv,aFar:p.a1,aNear:p.a2,bFar:p.b1,bNear:p.b2},
    // Analyzer side: the reversed beam (detector → analyzer → sample) is an
    // incident arm with θ → −θA, lateral position −y' = x sin φ − y cos φ and
    // vertical component −Δkf,z (Eq. 43 and the substitutions of Sect. 2.2).
    ana:{k:p.kf,theta:-p.thetaA,Lfar:p.L3,Lnear:p.L2,wFar:p.wDet,hFar:p.hDet,wX:p.wAna,hX:p.hAna,
      invRho:p.invRhoA,invRhoV:p.invRhoAv,eta:p.etaA,etaV:p.etaAv,aFar:p.a4,aNear:p.a3,bFar:p.b4,bNear:p.b3}};
}
const incVars={kx:unit(KX_I),ky:unit(KY_I),kz:unit(KZ_I),aux:unit(AUX_I),s:unit(RY),z:unit(RZ)};
const anaVars=phi0=>({kx:unit(KX_F),ky:unit(KY_F),kz:comb([[-1,unit(KZ_F)]]),aux:unit(AUX_F),
  s:comb([[Math.sin(phi0),unit(RX)],[-Math.cos(phi0),unit(RY)]]),z:unit(RZ)});

// Points of the sample (frame of ki) with their common volume dV.
//  box: edges [unit vector, length] (thickness, width, height: 13 × 13 × 9);
//  cylinder: axis (unit vector), diameter, length (17 × 17 in the disc,
//  9 along the axis).
// sample.lRef: the mean thickness of the sample along the beam (see below).
function samplePoints(sample){
  const pts=[];
  const grid=n=>Array.from({length:n},(_,i)=>-0.5+(i+0.5)/n);
  let dV;
  if(sample.shape==='box'){
    const [[e1,L1],[e2,L2],[e3,L3]]=sample.edges, g1=grid(13), g2=grid(13), g3=grid(9);
    dV=L1*L2*L3/(13*13*9);
    for(const a of g1) for(const b of g2) for(const c of g3)
      pts.push([0,1,2].map(i=>a*L1*e1[i]+b*L2*e2[i]+c*L3*e3[i]));
  }else{
    const n=17, R=sample.diameter/2, L=sample.length, ax=sample.axis, [p1,p2]=across(ax);
    const gz=grid(9);
    dV=4*R*R*L/(n*n*9);
    for(let a=0;a<n;a++) for(let b=0;b<n;b++){
      const x=(-1+(2*a+1)/n)*R, y=(-1+(2*b+1)/n)*R;
      if(x*x+y*y>R*R) continue;
      for(const c of gz) pts.push([0,1,2].map(i=>x*p1[i]+y*p2[i]+c*L*ax[i]));
    }
  }
  return {pts,dV,lRef:sample.lRef};
}
// Two unit vectors across the axis ax (x, y for a vertical axis).
function across(ax){
  const h=Math.abs(ax[0])<0.9 ? [1,0,0] : [0,1,0], d=h[0]*ax[0]+h[1]*ax[1]+h[2]*ax[2];
  const p1n=h.map((x,i)=>x-d*ax[i]), l1=Math.hypot(...p1n), p1=p1n.map(x=>x/l1);
  return [p1,[ax[1]*p1[2]-ax[2]*p1[1],ax[2]*p1[0]-ax[0]*p1[2],ax[0]*p1[1]-ax[1]*p1[0]]];
}
const sampleVolume=s=>s.shape==='box' ? s.edges.reduce((v,[,L])=>v*L,1) : Math.PI*s.diameter*s.diameter/4*s.length;

// Integrate the k-like variables (kIdx) of exp(−uᵀQu) at fixed r:
// ∫ = π^{n/2} / sqrt(det Qkk) · exp(−rᵀPr); mean of k = −Qkk⁻¹ Qkr r.
function reduce(Q,kIdx){
  const rIdx=[RX,RY,RZ];
  const Qkk=submatrix(Q,kIdx,kIdx), Qkr=submatrix(Q,kIdx,rIdx), Qrr=submatrix(Q,rIdx,rIdx);
  const Qi=inverse(Qkk);
  const P=Qrr.map((row,i)=>row.map((x,j)=>x-Qkr.reduce((s,_,a)=>s+Qkr[a][i]*Qi[a].reduce((t,qa,b)=>t+qa*Qkr[b][j],0),0)));
  const mean=matmul(Qi,Qkr).map(row=>row.map(x=>-x));
  return {Qi,P,mean,lnNorm:kIdx.length/2*Math.log(Math.PI)-0.5*logAbsDet(Qkk)};
}
// Weights exp(−rᵀPr) of the points, times att[n] when given.
const wsum=(pts,P,att=null)=>{
  let W=0, m=[0,0,0]; const ws=[];
  pts.forEach((r,n)=>{ const w=Math.exp(-r.reduce((s,ri,i)=>s+ri*P[i].reduce((t,pij,j)=>t+pij*r[j],0),0))*(att ? att[n] : 1); ws.push(w); W+=w; m=m.map((x,i)=>x+w*r[i]); });
  return {W,ws,m:m.map(x=>x/(W||1))};
};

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
// Points of an absorbing sample (frame of ki) with weights q such that
// Σ q f(r) ≈ ∫_V exp(−μi Lin − μf Lout) f(r) dV: rays along ki on a grid
// across the beam, and on each ray points spaced as the incident beam
// decays (importance sampling of exp(−μi t) from where it enters), so
// that the thin layer that scatters in a strongly absorbing sample is
// resolved for any μ.  Lout along kf (at phi0 from ki in the plane); μ in 1/m.
// incidentPoints: the points and their weights w with the incident part
// only (Σ w f ≈ ∫ exp(−μi Lin) f dV); absorbingPoints adds exp(−μf Lout).
function incidentPoints(sample,muI,{ny=31,nz=11,nk=8}={}){
  const corners=[];
  if(sample.shape==='box'){
    const [[e1,L1],[e2,L2],[e3,L3]]=sample.edges;
    for(const a of [-0.5,0.5]) for(const b of [-0.5,0.5]) for(const c of [-0.5,0.5]) corners.push([0,1,2].map(i=>a*L1*e1[i]+b*L2*e2[i]+c*L3*e3[i]));
  }else{
    const ax=sample.axis, R=sample.diameter/2, [p1,p2]=across(ax);
    for(const c of [-0.5,0.5]) for(let k=0;k<36;k++){ const t=2*Math.PI*k/36; corners.push([0,1,2].map(i=>R*Math.cos(t)*p1[i]+R*Math.sin(t)*p2[i]+c*sample.length*ax[i])); }
  }
  const ys=corners.map(c=>c[1]), zs=corners.map(c=>c[2]);
  const y0=Math.min(...ys), y1=Math.max(...ys), z0=Math.min(...zs), z1=Math.max(...zs);
  const dy=(y1-y0)/ny, dz=(z1-z0)/nz, dA=dy*dz, ki=[1,0,0];
  const pts=[], w=[];
  let vRays=0;
  for(let a=0;a<ny;a++) for(let b=0;b<nz;b++){
    const p0=[0,y0+(a+0.5)*dy,z0+(b+0.5)*dz], c=chord(sample,p0,ki);
    if(!c) continue;
    const len=c[1]-c[0], f=muI*len>1e-9 ? -Math.expm1(-muI*len) : 0;
    vRays+=dA*len;
    const mass=muI*len>1e-9 ? f/muI : len;            // ∫0^len exp(−μi t) dt
    for(let k=0;k<nk;k++){
      const u=(k+0.5)/nk, t=muI*len>1e-9 ? -Math.log1p(-u*f)/muI : u*len;
      pts.push([p0[0]+c[0]+t,p0[1],p0[2]]); w.push(dA*mass/nk);
    }
  }
  // The rays hold the volume vRays of the grid across the beam: scaled to the
  // volume of the sample (no absorption: exactly the volume).
  const s=vRays>0 ? sampleVolume(sample)/vRays : 0;
  return {pts,w:w.map(x=>x*s)};
}
// The weights are scaled so that Σ q = A V with the transmission A of
// sampleTransmission (the grid of points gives the distribution over the
// sample, the adaptive integral its total).
function absorbingPoints(sample,phi0,muI,muF,opts){
  const {pts,w}=incidentPoints(sample,muI,opts), out=[Math.cos(phi0),Math.sin(phi0),0];
  const q=w.map((x,k)=>x*Math.exp(-muF*exitPath(sample,pts[k],out)));
  const sum=q.reduce((s,x)=>s+x,0), A=sampleTransmission(sample,phi0,muI,muF);
  const f=sum>0 && A>0 ? A*sampleVolume(sample)/sum : 1;
  return {pts,q:q.map(x=>x*f)};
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
// ------------------------------------------------ transmission (adaptive) --
// A = (1/V) ∫_V exp(−μi Lin − μf Lout) dV in the frame of ki (ki = +x, kf =
// d in the x–y plane), as nested integrals: over z, over y, and along the
// ray (x).  Along the ray the exponent g = μi t + μf Lout is linear between
// the points where the exit face changes (cuboid: found exactly, so the
// integral along the ray is exact; cylinder: the steps also follow the
// incident decay), and exp(−g) is integrated exactly on each step.  Across
// the beam, adaptive Simpson integration between the places where the
// rays start to cross another face (corners of the cross-section, where
// the integrand has kinks): it refines where the integrand changes, so the
// thin layers that scatter in a strong absorber are followed, whatever μ.
function rayExp(sample,muI,muF,d,y,z,nt){
  const c=chord(sample,[0,y,z],[1,0,0]);
  if(!c) return 0;
  const len=c[1]-c[0];
  let ts;
  if(sample.shape==='box'){
    ts=[0,len];
    const br=exitBreaks(sample,{x0:c[0],y,z,t:[0,len]},d); if(br) ts.push(...br);
  }else{
    ts=[];
    for(let k=0;k<=nt;k++) ts.push(len*k/nt);
    if(muI*len>1e-9){ const f=-Math.expm1(-muI*len); for(let k=1;k<nt;k++) ts.push(-Math.log1p(-f*k/nt)/muI); }
    // a strongly attenuated exit: steps also close to the far end
    if(muF*len>1){ for(let k=1;k<nt;k++){ const u=k/nt; ts.push(len*(1-u*u*u)); } }
  }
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
// Each piece in the variable s, y = a + (b − a)(1 − cos πs)/2: points close
// up at the ends, where a curved boundary gives the square-root behaviour of
// the chord (smooth in s).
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
// the integral) are kept for the second.  About 6× faster than the
// adaptive Simpson of the cuboid, and closer to Monte Carlo.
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

export function sampleTransmissionAdaptive(sample,phi0,muI,muF,{rel=2e-3,nt=10}={}){
  if(sample.shape==='cylinder' && Math.abs(sample.axis[2])>=1e-12) return transmissionCylinder(sample,phi0,muI,muF,{rel:rel/2});
  const d=[Math.cos(phi0),Math.sin(phi0),0], V=sampleVolume(sample);
  const zc=zBreaks(sample);
  // Height dependence: none for a vertical prism (cuboid with a vertical
  // edge, vertical cylinder): one slice.
  const vertical=sample.shape==='box' ? sample.edges.some(([e])=>Math.abs(Math.abs(e[2])-1)<1e-12) : Math.abs(Math.abs(sample.axis[2])-1)<1e-12;
  const curved=sample.shape!=='box';
  // A horizontal cylinder: each horizontal slice is a rectangle (length
  // along the axis, width 2√(R² − z²)), so the slice is a cuboid as far as
  // horizontal rays go (exact along the ray, as for a cuboid).
  const flat=curved && Math.abs(sample.axis[2])<1e-12;
  const sliceAt=z=>{
    if(!flat) return sample;
    const ax=sample.axis, R=sample.diameter/2, w=Math.sqrt(Math.max(0,R*R-z*z)), n=Math.hypot(ax[0],ax[1]);
    return {shape:'box',edges:[[ax,sample.length],[[-ax[1]/n,ax[0]/n,0],2*w],[[0,0,1],4*(R+sample.length)]]};
  };
  const inner=(z,tol)=>{
    const s=sliceAt(z), cuts=sliceBreaks(s,z);
    return cuts ? piecewise(cuts,y=>rayExp(s,muI,muF,d,y,z,nt),tol,curved && !flat) : 0;
  };
  // tolerance: relative to an estimate of the integral (the first pass)
  const zm=(zc[0]+zc[zc.length-1])/2, H=zc[zc.length-1]-zc[0];
  // Tolerance: rel times a first estimate (Simpson on each piece once).
  const est=vertical ? inner(zm,Infinity)*H : piecewise(zc,z=>inner(z,Infinity),Infinity,curved,1);
  if(!(est>0)) return 0;
  const tol=rel*est;
  if(vertical) return inner(zm,tol/H)*H/V;
  return piecewise(zc,z=>inner(z,tol/H),tol,curved,2)/V;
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

// p: {ki, kf, thetaM, thetaA, phi0 (rad: 2θS), L0..L3, source / crystal /
// detector sizes, focusing, mosaic and collimator FWHM, sample}, B: the 4×6
// map from (Δki, Δkf) to (Q∥, Q⊥, Qz, ħω) of calcResolution.
// Returns Minv (covariance of Q∥, Q⊥, Qz, ħω) and the transmission relative
// to the Cooper-Nathans limit (see below).
export function eckoldSobolev(p,B){
  const Q=zeros(NU,NU), Qinc=zeros(NU,NU);
  const {inc,ana}=arms(p);
  addArm(Q,inc,incVars); addArm(Qinc,inc,incVars); addArm(Q,ana,anaVars(p.phi0));

  const all=reduce(Q,[KX_I,KY_I,KZ_I,KX_F,KY_F,KZ_F,AUX_I,AUX_F]);
  // The uniform grid of the sample; with absorption (p.absorption = {muI,
  // muF} in 1/m) the points and weights of absorbingPoints, which weight
  // each point by the attenuation of the incident and scattered beams.
  const grid=samplePoints(p.sample), {dV,lRef}=grid;
  const ab=p.absorption ? absorbingPoints(p.sample,p.phi0,p.absorption.muI,p.absorption.muF) : null;
  const pts=ab ? ab.pts : grid.pts;
  const {W,ws,m}=wsum(pts,all.P,ab ? ab.q : null);
  const Wvol=ab ? W : W*dV;                            // ∫ (weight) dV
  if(!(W>0)) throw new Error('Not calculable: the sample is outside the beam.');
  // Second moments of the scattering point (weighted by the intensity it
  // gives), then of (Q, ħω): the spread of a point's resolution plus the
  // spread of its centre over the sample.
  const Cr=zeros(3,3);
  pts.forEach((r,n)=>{ const d=r.map((x,i)=>x-m[i]); for(let i=0;i<3;i++) for(let j=0;j<3;j++) Cr[i][j]+=ws[n]*d[i]*d[j]/W; });
  const k6=[0,1,2,3,4,5];
  const cov6=submatrix(all.Qi,k6,k6).map(row=>row.map(x=>x/2));   // (2Qkk)⁻¹
  const L6=submatrix(all.mean,k6,[0,1,2]);
  const shiftCov=matmul(matmul(L6,Cr),transpose(L6));
  const covK=cov6.map((row,i)=>row.map((x,j)=>x+shiftCov[i][j]));
  const Minv=matmul(matmul(B,covK),transpose(B));

  // Intensity per monitor count, relative to Cooper-Nathans:
  //   T / T_CN × fraction,
  // T = ∫∫ Wi Wf / ∫ Wi over the sample (unit-peak Gaussians): the
  // transmission of the spectrometer per neutron reaching the sample;
  // T_CN: the same in the Cooper-Nathans limit (point sample, flat crystals,
  // unlimited sizes; collimators p.cnColl);
  // fraction = ∫_V Wi dV / (lRef ∫ Wi dy dz): the part of the monitored
  // beam (all of it, at the sample position) that meets the sample, with
  // the path length in units of the mean thickness lRef (1 for a beam
  // inside the sample, the area fraction for a beam larger than it).
  // calcResolution multiplies the result by the Cooper-Nathans prefactor,
  // so the two share one normalisation (reflectivities, monitor).
  let relative=null;
  try{
    const kAll=[KX_I,KY_I,KZ_I,KX_F,KY_F,KZ_F,AUX_I,AUX_F], kInc=[KX_I,KY_I,KZ_I,AUX_I];
    const incR=reduce(Qinc,kInc);
    const Wi=wsum(grid.pts,incR.P).W;
    const Pyz=[[incR.P[1][1],incR.P[1][2]],[incR.P[2][1],incR.P[2][2]]];
    const beam=Math.PI/Math.sqrt(Pyz[0][0]*Pyz[1][1]-Pyz[0][1]*Pyz[1][0]);   // ∫ Wi dy dz / ∫ Wi dk
    const lnT=all.lnNorm-incR.lnNorm+Math.log(Wvol/(lRef*beam));
    const lim={...p,wSource:Infinity,hSource:Infinity,wMono:Infinity,hMono:Infinity,wAna:Infinity,hAna:Infinity,
      wDet:Infinity,hDet:Infinity,invRhoM:0,invRhoMv:0,invRhoA:0,invRhoAv:0,...p.cnColl};
    const Ql=zeros(NU,NU), Qlinc=zeros(NU,NU);
    const {inc:i2,ana:a2}=arms(lim);
    addArm(Ql,i2,incVars); addArm(Qlinc,i2,incVars); addArm(Ql,a2,anaVars(p.phi0));
    const lnTlim=reduce(Ql,kAll).lnNorm-reduce(Qlinc,kInc).lnNorm;
    const v=Math.exp(lnT-lnTlim);
    relative=Number.isFinite(v) ? v : null;
  }catch(_e){ relative=null; }
  return {Minv,relative};
}
