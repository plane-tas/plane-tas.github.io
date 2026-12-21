// BNS name of a magnetic space group from its operations, by the definition
// of the BNS symbols, with the table of the 230 space groups only (no table
// of magnetic space groups).
//
//   Type I   (no time reversal):         the space-group symbol.
//   Type III (time reversal with some rotations): the symbol of the space
//            group of all operations, with a prime on each element whose
//            operation reverses time, e.g. P4_2'/mnm'.
//   Type IV  (time reversal with a translation): the symbol of the space
//            group of the operations without time reversal, the lattice
//            letter carrying the anti-translation, e.g. C_cmc2_1.
//
// The space group is identified exactly: a change of basis and origin must
// map every operation onto the standard setting (rotation and translation).
// When it cannot be done the result is null; nothing is guessed.  Of several
// equivalent spellings (axes that may be exchanged) one is chosen by a fixed
// rule, so the spelling may differ from the one in the tables.
//
// Operations: {R (3x3 integers in the basis of the cell), t (fractional),
// parity (+1, or -1 with time reversal)}, x' = R x + t.

const EPS=1e-5;
const mul=(A,B)=>A.map(r=>[0,1,2].map(j=>r[0]*B[0][j]+r[1]*B[1][j]+r[2]*B[2][j]));
const mv=(A,v)=>A.map(r=>r[0]*v[0]+r[1]*v[1]+r[2]*v[2]);
const det=M=>M[0][0]*(M[1][1]*M[2][2]-M[1][2]*M[2][1])-M[0][1]*(M[1][0]*M[2][2]-M[1][2]*M[2][0])+M[0][2]*(M[1][0]*M[2][1]-M[1][1]*M[2][0]);
const adj=M=>[[M[1][1]*M[2][2]-M[1][2]*M[2][1],M[0][2]*M[2][1]-M[0][1]*M[2][2],M[0][1]*M[1][2]-M[0][2]*M[1][1]],
  [M[1][2]*M[2][0]-M[1][0]*M[2][2],M[0][0]*M[2][2]-M[0][2]*M[2][0],M[0][2]*M[1][0]-M[0][0]*M[1][2]],
  [M[1][0]*M[2][1]-M[1][1]*M[2][0],M[0][1]*M[2][0]-M[0][0]*M[2][1],M[0][0]*M[1][1]-M[0][1]*M[1][0]]];
const inv=M=>{ const d=det(M); return adj(M).map(r=>r.map(x=>x/d)); };
const frac=x=>{ const f=x-Math.floor(x+EPS); return f<EPS ? 0 : f; };
const isInt=x=>Math.abs(x-Math.round(x))<1e-4;
const rkey=R=>R.flat().join(',');

export function metricOf(l){
  const ca=Math.cos(l.alpha*Math.PI/180), cb=Math.cos(l.beta*Math.PI/180), cg=Math.cos(l.gamma*Math.PI/180);
  return [[l.a*l.a,l.a*l.b*cg,l.a*l.c*cb],[l.a*l.b*cg,l.b*l.b,l.b*l.c*ca],[l.a*l.c*cb,l.b*l.c*ca,l.c*l.c]];
}

// A primitive basis (columns, right handed) of the lattice of the pure
// translations without time reversal, made of short vectors.
function primitiveBasis(ops,G){
  const T=ops.filter(o=>o.parity>0 && rkey(o.R)==='1,0,0,0,1,0,0,0,1').map(o=>o.t.map(frac));
  const seen=new Set(), list=[];
  const add=v=>{
    if(v.every(x=>Math.abs(x)<EPS)) return;
    const k=v.map(x=>Math.round(x*1e4)).join(','), kn=v.map(x=>Math.round(-x*1e4)).join(',');
    if(seen.has(k)||seen.has(kn)) return;
    seen.add(k); const g=mv(G,v); list.push({v,len:v[0]*g[0]+v[1]*g[1]+v[2]*g[2]});
  };
  const pure=[[0,0,0],...T];
  const uniq=new Set(pure.map(t=>t.map(x=>Math.round(x*1e4)).join(',')));
  for(const t of pure) for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) for(let k=-1;k<=1;k++) add([t[0]+i,t[1]+j,t[2]+k]);
  list.sort((a,b)=>a.len-b.len);
  const V=list.slice(0,48).map(x=>x.v), target=1/uniq.size;
  for(let i=0;i<V.length;i++) for(let j=i+1;j<V.length;j++) for(let k=j+1;k<V.length;k++){
    const B=[[V[i][0],V[j][0],V[k][0]],[V[i][1],V[j][1],V[k][1]],[V[i][2],V[j][2],V[k][2]]];
    const d=det(B);
    if(Math.abs(Math.abs(d)-target)>1e-4*target) continue;
    return d>0 ? B : B.map(r=>[r[0],r[1],-r[2]]);
  }
  return null;
}

// The group in a primitive basis: one operation per (rotation, parity),
// translations modulo the lattice.
function canonical(ops,G){
  const B=primitiveBasis(ops,G); if(!B) return null;
  const Bi=inv(B), map=new Map();
  for(const o of ops){
    const R=mul(mul(Bi,o.R),B);
    if(!R.flat().every(isInt)) return null;
    const Ri=R.map(r=>r.map(Math.round)), t=mv(Bi,o.t).map(frac), key=rkey(Ri)+';'+o.parity;
    const old=map.get(key);
    if(old){ if(old.t.some((x,i)=>{ const d=Math.abs(x-t[i]); return Math.min(d,1-d)>1e-4; })) return null; }
    else map.set(key,{R:Ri,t,parity:o.parity});
  }
  const list=[...map.values()];
  // Rotations of high order first: they decide a change of basis fastest.
  const tr=o=>o.R[0][0]+o.R[1][1]+o.R[2][2];
  list.sort((a,b)=>Math.abs(tr(a))-Math.abs(tr(b)));
  const num=new Map(list.map(o=>[numKey(o.R,o.parity),o]));
  return {B,ops:list,map,num};
}
function fingerprint(ops){
  const set=new Set();
  for(const o of ops) set.add(`${rkey(o.R)};${o.parity}`);
  const anti=set.has('1,0,0,0,1,0,0,0,1;-1');
  const parts=[...set].map(k=>{ const [r,p]=k.split(';'), m=r.split(',').map(Number);
    const R=[m.slice(0,3),m.slice(3,6),m.slice(6,9)]; return `${Math.round(det(R))}${m[0]+m[4]+m[8]}${p}`; }).sort();
  return (anti?'IV':'')+parts.join('|');
}

// Solve A p = c modulo 1 (A: integer rows) by integer row and column operations.
function solveModulo(A,c){
  A=A.map(r=>r.slice()); c=c.slice();
  const m=A.length, V=[[1,0,0],[0,1,0],[0,0,1]];
  let rank=0;
  for(let k=0;k<3 && k<m;k++){
    for(;;){
      let pi=-1,pj=-1,best=Infinity;
      for(let i=k;i<m;i++) for(let j=k;j<3;j++){ const a=Math.abs(A[i][j]); if(a>0 && a<best){ best=a; pi=i; pj=j; } }
      if(pi<0) break;
      [A[k],A[pi]]=[A[pi],A[k]]; [c[k],c[pi]]=[c[pi],c[k]];
      if(pj!==k){ for(const r of A) [r[k],r[pj]]=[r[pj],r[k]]; for(const r of V) [r[k],r[pj]]=[r[pj],r[k]]; }
      let clean=true;
      const d=A[k][k];
      for(let i=k+1;i<m;i++) if(A[i][k]!==0){ const q=Math.round(A[i][k]/d); for(let j=0;j<3;j++) A[i][j]-=q*A[k][j]; c[i]-=q*c[k]; if(A[i][k]!==0) clean=false; }
      for(let j=k+1;j<3;j++) if(A[k][j]!==0){ const q=Math.round(A[k][j]/d); for(const r of A) r[j]-=q*r[k]; for(const r of V) r[j]-=q*r[k]; if(A[k][j]!==0) clean=false; }
      if(clean){ rank=k+1; break; }
    }
    if(rank!==k+1) break;
  }
  const y=[0,0,0], zero=x=>{ const f=Math.abs(x-Math.round(x)); return f<1e-4; };
  for(let i=0;i<m;i++){
    if(i<rank) y[i]=c[i]/A[i][i];
    else if(!zero(c[i])) return null;
  }
  return mv(V,y);
}

let unimodular=null;
// Integer matrices of determinant +1 with entries from -2 to 2, simplest
// first; each with its inverse (18 numbers per matrix).
function unimodularList(){
  if(unimodular) return unimodular;
  const out=[], v=[-2,-1,0,1,2], m=new Array(9);
  const rec=i=>{
    if(i===9){
      const d=m[0]*(m[4]*m[8]-m[5]*m[7])-m[1]*(m[3]*m[8]-m[5]*m[6])+m[2]*(m[3]*m[7]-m[4]*m[6]);
      if(d===1) out.push({q:m.slice(),w:m.reduce((s,x)=>s+x*x,0)});
      return;
    }
    for(const x of v){ m[i]=x; rec(i+1); }
  };
  rec(0); out.sort((a,b)=>a.w-b.w);
  const flat=new Int8Array(out.length*18);
  out.forEach(({q},n)=>{
    const Q=[q.slice(0,3),q.slice(3,6),q.slice(6,9)], Qi=adj(Q);
    flat.set(q,n*18); flat.set(Qi.flat(),n*18+9);
  });
  unimodular={flat,count:out.length};
  return unimodular;
}
// Number of (rotation, parity): entries from -3 to 3 (else -1).
function numKey(R,parity){
  let k=0;
  for(let i=0;i<3;i++) for(let j=0;j<3;j++){ const x=R[i][j]; if(x<-3||x>3) return -1; k=k*7+x+3; }
  return k*2+(parity<0 ? 1 : 0);
}
// Key of Qi R Q, without allocation.
function conjKey(f,o,r,parity){
  let k=0;
  for(let i=0;i<3;i++){
    const a=f[o+9+3*i], b=f[o+10+3*i], c=f[o+11+3*i];
    const u0=a*r[0]+b*r[3]+c*r[6], u1=a*r[1]+b*r[4]+c*r[7], u2=a*r[2]+b*r[5]+c*r[8];
    for(let j=0;j<3;j++){
      const x=u0*f[o+j]+u1*f[o+3+j]+u2*f[o+6+j];
      if(x<-3||x>3) return -1;
      k=k*7+x+3;
    }
  }
  return k*2+(parity<0 ? 1 : 0);
}

// Change of basis and origin taking the group M onto the table entry E (both
// canonical), or null.
function matchEntry(M,E,each=null){
  if(M.ops.length!==E.ops.length) return null;
  const {flat,count}=unimodularList();
  const flatR=M.ops.map(o=>o.R.flat()), n=M.ops.length;
  for(let q=0;q<count;q++){
    const off=q*18;
    let ok=true; const pairs=[];
    for(let i=0;i<n;i++){
      const e=E.num.get(conjKey(flat,off,flatR[i],M.ops[i].parity));
      if(!e){ ok=false; break; }
      pairs.push([M.ops[i],e]);
    }
    if(!ok) continue;
    const Q=[[flat[off],flat[off+1],flat[off+2]],[flat[off+3],flat[off+4],flat[off+5]],[flat[off+6],flat[off+7],flat[off+8]]];
    const Qi=[[flat[off+9],flat[off+10],flat[off+11]],[flat[off+12],flat[off+13],flat[off+14]],[flat[off+15],flat[off+16],flat[off+17]]];
    // E.t = Qi (t + (R - 1) p)  (mod 1)   ->   (R - 1) p = Q E.t - t
    const A=[], c=[];
    for(const [o,e] of pairs){
      const rhs=mv(Q,e.t);
      for(let i=0;i<3;i++){ A.push([o.R[i][0]-(i===0),o.R[i][1]-(i===1),o.R[i][2]-(i===2)]); c.push(rhs[i]-o.t[i]); }
    }
    const p=solveModulo(A,c);
    if(!p) continue;
    const exact=pairs.every(([o,e])=>{
      const Rp=mv(o.R,p), s=mv(Qi,[o.t[0]+Rp[0]-p[0],o.t[1]+Rp[1]-p[1],o.t[2]+Rp[2]-p[2]]);
      return s.every((x,i)=>{ const d=Math.abs(frac(x)-e.t[i]); return Math.min(d,1-d)<1e-4; });
    });
    if(exact){ if(!each) return {Q,p}; if(each({Q,p})===false) return null; }
  }
  return null;
}


function nominalMetric(number){
  const l=number<=2 ? {a:1,b:1.21,c:1.47,alpha:82,beta:98,gamma:104}
    : number<=15 ? {a:1.13,b:1,c:1.31,alpha:90,beta:104,gamma:90}
    : number<=74 ? {a:1,b:1.19,c:1.43,alpha:90,beta:90,gamma:90}
    : number<=142 ? {a:1,b:1,c:1.37,alpha:90,beta:90,gamma:90}
    : number<=194 ? {a:1,b:1,c:1.41,alpha:90,beta:90,gamma:120}
    : {a:1,b:1,c:1,alpha:90,beta:90,gamma:90};
  return metricOf(l);
}
// "x+1/2,-y,z" -> {R,t}
function parseXyz(text){
  const R=[], t=[];
  for(const part of String(text).split(',').slice(0,3)){
    const row=[0,0,0]; let shift=0;
    for(const m of part.replace(/\s+/g,'').matchAll(/([+-]?)(\d+\/\d+|\d*\.?\d+|)([xyz]?)/g)){
      if(!m[0]) continue;
      const sign=m[1]==='-' ? -1 : 1;
      const value=m[2]==='' ? 1 : m[2].includes('/') ? Number(m[2].split('/')[0])/Number(m[2].split('/')[1]) : Number(m[2]);
      if(m[3]) row['xyz'.indexOf(m[3])]+=sign*value; else shift+=sign*value;
    }
    R.push(row); t.push(shift);
  }
  return {R,t,parity:1};
}
const identity=R=>rkey(R)==='1,0,0,0,1,0,0,0,1';
const power=(P,n)=>{ let M=[[1,0,0],[0,1,0],[0,0,1]]; for(let i=0;i<n;i++) M=mul(M,P); return M; };
function orderOf(P){ for(let n=1;n<=6;n++) if(identity(power(P,n))) return n; return 0; }
// Symmetry directions of the positions of a Hermann-Mauguin symbol.
function directions(number){
  if(number<=74) return [[1,0,0],[0,1,0],[0,0,1]];
  if(number<=142) return [[0,0,1],[1,0,0],[1,1,0]];
  if(number<=194) return [[0,0,1],[1,0,0],[2,1,0]];
  return [[1,0,0],[1,1,1],[1,1,0]];
}
// Parity of the operation of one element of the symbol: a rotation of order
// n about d ('rot'), its product with the inversion ('inv'), or a mirror or
// glide plane normal to d ('mir').  null: no such operation.
function elementParity(ops,kind,n,d){
  for(const o of ops){
    const dt=Math.round(det(o.R));
    if((kind==='rot')!==(dt===1)) continue;
    const P=o.R.map(r=>r.map(x=>x*dt));
    if(n>1){ const v=mv(P,d); if(v.some((x,i)=>x!==d[i])) continue; }
    if(orderOf(P)!==(kind==='mir' ? 2 : n)) continue;
    return o.parity;
  }
  return null;
}
const screw=s=>s.replace(/^(-?\d)(\d)$/,'$1_$2');
function symbolTokens(group){
  const parts=String(group.xhm).split(':')[0].trim().split(/\s+/), n=group.number;
  const all=parts.slice(1).map((tok,i)=>({tok,i}));
  // The "1" of monoclinic symbols (P 1 2 1) is not written; that of the
  // trigonal ones (P312, P-31m) is.
  return {lattice:parts[0],tokens:all.filter(({tok})=>!(tok==='1' && n>2 && !(n>=143 && n<=167)))};
}
// Symbol of the space group `group` with the primes of `ops` (standard setting).
function primedSymbol(group,ops){
  const {lattice,tokens}=symbolTokens(group), n=group.number;
  const dirs=n<=2 ? [[0,0,1]] : directions(n);
  let out=lattice;
  for(const {tok,i} of tokens){
    const d=dirs[Math.min(i,dirs.length-1)];
    const pieces=tok.split('/');
    for(let j=0;j<pieces.length;j++){
      const part=pieces[j];
      if(j) out+='/';
      if(part==='1'){ out+='1'; continue; }
      const parity=/^[mabcnde]/.test(part) ? elementParity(ops,'mir',2,d)
        : part[0]==='-' ? elementParity(ops,'inv',Number(part[1]),d)
        : elementParity(ops,'rot',Number(part[0]),d);
      if(parity===null) return null;
      out+=screw(part)+(parity<0 ? "'" : '');
    }
  }
  return out;
}
// Letter of the black-white lattice: lattice letter of the space group and
// the anti-translations (standard setting, as multiples of 1/12).
function antiTranslationLetter(number,lattice,anti){
  const has=(x,y,z)=>anti.has(`${x},${y},${z}`);
  if(number<=2 || lattice==='F') return 'S';
  if(lattice==='R') return 'I';
  if(lattice==='P'){
    if(anti.size!==1) return null;
    return has(6,0,0) ? 'a' : has(0,6,0) ? 'b' : has(0,0,6) ? 'c' : has(0,6,6) ? 'A' : has(6,0,6) ? 'B' : has(6,6,0) ? 'C' : has(6,6,6) ? 'I' : null;
  }
  if(lattice==='C') return has(0,0,6) ? 'c' : has(6,0,0) ? 'a' : has(0,6,6) ? 'A' : null;
  if(lattice==='A') return has(0,6,0) ? 'b' : has(6,0,0) ? 'a' : has(6,0,6) ? 'B' : null;
  if(lattice==='I') return has(0,0,6) ? 'c' : has(0,6,0) ? 'b' : has(6,0,0) ? 'a' : null;
  return null;
}
function latticeSymbol(group,ops){
  const anti=new Set();
  for(const o of ops) if(o.parity<0 && identity(o.R)){
    const v=o.t.map(x=>Math.round(frac(x)*12)%12);
    if(o.t.some((x,i)=>Math.abs(frac(x)*12-Math.round(frac(x)*12))>1e-3)) return null;
    anti.add(v.join(','));
  }
  const {lattice,tokens}=symbolTokens(group);
  const letter=antiTranslationLetter(group.number,lattice,anti);
  if(!letter) return null;
  return `${lattice}_${letter}`+tokens.map(({tok})=>tok.split('/').map(screw).join('/')).join('');
}

// Of equivalent spellings (axes that may be exchanged), the one of the tables.
//   Type IV: the letter of the anti-translation, in the order below.
//   Type III: primes on the first elements; but for the orthorhombic classes
//   222 and mmm with only a and b exchangeable, x x' z' rather than x' x z'.
function preferredSpelling(names,number,typeIV){
  if(names.length<2) return names[0];
  if(typeIV){
    const order=number<=15 ? 'abcCABIS' : 'cbaCBAIS';
    const rank=s=>{ const i=order.indexOf(s[2]); return i<0 ? 99 : i; };
    return names.slice().sort((a,b)=>rank(a)-rank(b))[0];
  }
  const flags=s=>[...s.slice(1).matchAll(/(-?\d(?:_\d)?|[mabcnde])('?)/g)].map(m=>m[2] ? 1 : 0);
  const keyed=names.map(n=>({n,f:flags(n).join('')})).sort((a,b)=>a.f<b.f ? 1 : a.f>b.f ? -1 : 0);
  const ortho=(number>=16 && number<=24) || (number>=47 && number<=74);
  if(ortho && keyed.some(k=>k.f==='101') && keyed.some(k=>k.f==='011') && !keyed.some(k=>k.f==='110')) return keyed.find(k=>k.f==='011').n;
  return keyed[0].n;
}

export function createMagneticGroupNamer(spaceGroups){
  const entries=(spaceGroups||[]).map(g=>({group:g,ops:null,fp:null,canon:undefined}));
  const byFingerprint=new Map();
  let indexed=false;
  const index=()=>{
    if(indexed) return; indexed=true;
    for(const e of entries){
      e.ops=e.group.operations.map(parseXyz); e.fp=fingerprint(e.ops);
      if(!byFingerprint.has(e.fp)) byFingerprint.set(e.fp,[]);
      byFingerprint.get(e.fp).push(e);
    }
  };
  // ops in the basis of the cell `lattice` ({a,b,c,alpha,beta,gamma}).
  // Result: {name, number, type ('I','III','IV'), names (every spelling found)} or null.
  // number (optional): only that space-group type is tried.
  function name(ops,lattice,number=null){
    index();
    if(!Array.isArray(ops) || !ops.length) return null;
    const typeIV=ops.some(o=>o.parity<0 && identity(o.R));
    const primed=ops.some(o=>o.parity<0);
    // Type IV: the operations without time reversal; else all, as a space group.
    const spatial=typeIV ? ops.filter(o=>o.parity>0) : ops.map(o=>({R:o.R,t:o.t,parity:1}));
    const list=(byFingerprint.get(fingerprint(spatial))||[]).filter(e=>number==null || e.group.number===number);
    if(!list.length) return null;
    const M=canonical(spatial,metricOf(lattice)); if(!M) return null;
    for(const e of list){
      if(e.canon===undefined) e.canon=canonical(e.ops,nominalMetric(e.group.number));
      if(!e.canon) continue;
      const names=new Set();
      const BEi=inv(e.canon.B);
      matchEntry(M,e.canon,({Q,p})=>{
        // cell -> standard setting: x = P x' + o
        const P=mul(mul(M.B,Q),BEi), Pi=inv(P), o=mv(M.B,p);
        const std=[];
        for(const g of ops){
          const R=mul(mul(Pi,g.R),P);
          if(!R.flat().every(isInt)) return true;
          const Ro=mv(g.R,o), t=mv(Pi,[g.t[0]+Ro[0]-o[0],g.t[1]+Ro[1]-o[1],g.t[2]+Ro[2]-o[2]]);
          std.push({R:R.map(r=>r.map(Math.round)),t,parity:g.parity});
        }
        const s=typeIV ? latticeSymbol(e.group,std) : primedSymbol(e.group,std);
        if(s) names.add(s);
        // One spelling is enough when no axes can be exchanged (triclinic).
        return !(e.group.number<=2 && names.size);
      });
      if(names.size){
        const list=[...names].sort();
        return {name:preferredSpelling(list,e.group.number,typeIV),names:list,number:e.group.number,type:typeIV ? 'IV' : primed ? 'III' : 'I'};
      }
    }
    return null;
  }
  // Every name that can be built (standard settings): types I, III (each
  // way of putting time reversal on half of the rotations) and IV (each
  // anti-translation), with the equivalent spellings.  For the entry list.
  let all=null;
  function candidates(){
    if(all) return all;
    index();
    const base=new Set();
    const put=s=>base.add(s);
    for(const e of entries){
      const g=e.group, ops=e.ops;
      const rot=new Map();
      for(const o of ops){ const k=rkey(o.R); if(!rot.has(k)) rot.set(k,o.R); }
      const keys=[...rot.keys()], n=keys.length;
      const product=keys.map(a=>keys.map(b=>keys.indexOf(rkey(mul(rot.get(a),rot.get(b))))));
      // Generators of the point group.
      const gens=[]; let closed=new Set([keys.indexOf('1,0,0,0,1,0,0,0,1')]);
      const close=()=>{ let grew=true; while(grew){ grew=false; for(const a of [...closed]) for(const b of gens){ const c=product[a][b]; if(!closed.has(c)){ closed.add(c); grew=true; } } } };
      for(let i=0;i<n && closed.size<n;i++) if(!closed.has(i)){ gens.push(i); close(); }
      const type1=primedSymbol(g,ops); if(type1) put(type1);
      for(let mask=1;mask<(1<<gens.length);mask++){
        // Sign of every rotation from those of the generators.
        const sign=new Array(n).fill(0); sign[keys.indexOf('1,0,0,0,1,0,0,0,1')]=1;
        let grew=true;
        while(grew){ grew=false; for(let a=0;a<n;a++) if(sign[a]) gens.forEach((b,j)=>{ const c=product[a][b]; if(!sign[c]){ sign[c]=sign[a]*((mask>>j)&1 ? -1 : 1); grew=true; } }); }
        let ok=true;
        for(let a=0;a<n && ok;a++) for(let b=0;b<n;b++) if(sign[product[a][b]]!==sign[a]*sign[b]){ ok=false; break; }
        if(!ok) continue;
        const s=primedSymbol(g,ops.map(o=>({R:o.R,t:o.t,parity:sign[keys.indexOf(rkey(o.R))]})));
        if(s) put(s);
      }
      // Anti-translations: half translations kept by every rotation.
      const centring=ops.filter(o=>identity(o.R)).map(o=>o.t.map(frac));
      const inLattice=v=>centring.some(c=>v.every((x,i)=>{ const d=Math.abs(frac(x-c[i])); return Math.min(d,1-d)<1e-6; }));
      for(let m=1;m<8;m++){
        const t0=[(m&1)/2,((m>>1)&1)/2,((m>>2)&1)/2];
        if(inLattice(t0)) continue;
        if(![...rot.values()].every(R=>{ const v=mv(R,t0); return inLattice([v[0]-t0[0],v[1]-t0[1],v[2]-t0[2]]); })) continue;
        const s=latticeSymbol(g,centring.map(c=>({R:[[1,0,0],[0,1,0],[0,0,1]],t:[c[0]+t0[0],c[1]+t0[1],c[2]+t0[2]],parity:-1})));
        if(s) put(s);
      }
    }
    all=[...base].sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
    return all;
  }
  return {name,candidates};
}
