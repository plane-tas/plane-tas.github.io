// Commensurate magnetic structure exporter. The displayed spins, not the
// parent crystallographic space group, determine the retained magnetic group.
import {parseCifDocument, parseCifStructure} from './cif-structure.js';
import {collinearSignAmbiguous, modulatedMoment, symmetryPhaseShift} from '../magnetic/magnetic-reflections.js';
import {cross, dot} from '../core/tas-core.js';

const wrap=x=>((x%1)+1)%1;
// Identity of an expanded atom that does not depend on the order in which a
// symmetry expansion lists the atoms: element and position in the cell.
export function atomSiteKey(atom){
  const w=v=>{let x=wrap(Number(v)); if(x>1-5e-5) x=0; return x.toFixed(4);};
  return `${atom?.element||''}@${w(atom?.x)},${w(atom?.y)},${w(atom?.z)}`;
}
const near=(a,b,tol=2e-5)=>Math.abs(a-b)<=tol;
const nearFrac=(a,b,tol=2e-5)=>Math.abs(wrap(a-b+0.5)-0.5)<=tol;
const det=R=>R[0][0]*(R[1][1]*R[2][2]-R[1][2]*R[2][1])-R[0][1]*(R[1][0]*R[2][2]-R[1][2]*R[2][0])+R[0][2]*(R[1][0]*R[2][1]-R[1][1]*R[2][0]);
const matVec=(R,v)=>R.map(r=>r.reduce((s,a,j)=>s+a*v[j],0));
const clean=n=>Math.abs(n)<1e-10?0:Number(n.toFixed(9));
function parseNumber(raw){
  const str=String(raw??'').trim();
  const parts=str.split('/');
  if(parts.length===2)return Number(parts[0])/Number(parts[1]);
  return Number(str);
}
function parseLinear(expr){
  const R=[0,0,0]; let t=0;
  const terms=String(expr).toLowerCase().replace(/\s/g,'').replace(/[−–—]/g,'-').replace(/-/g,'+-').replace(/^\+/,'').split('+').filter(Boolean);
  for(const term of terms){
    const m=term.match(/[xyz]/);
    if(m){const i='xyz'.indexOf(m[0]);const c=term.replace(m[0],''); R[i]+=c===''?1:c==='-'?-1:parseNumber(c);}
    else t+=parseNumber(term.replace(/(\d)t$/,'$1'));   // '2/3t': a translation written with a trailing t
  }
  if(![...R,t].every(Number.isFinite))throw new Error(`Invalid symmetry expression: ${expr}`);
  return {R,t};
}
function parseSpatialOperations(source, fallback=[]){
  const doc=parseCifDocument(source);
  const names=['_space_group_symop_operation_xyz','_symmetry_equiv_pos_as_xyz'];
  let entries=[];
  for(const loop of doc.loops){const name=names.find(n=>loop.tags.includes(n));if(name){entries=loop.rows.map(r=>r[name]);break;}}
  if(!entries.length){for(const name of names) if(doc.scalar[name]){entries=[doc.scalar[name]];break;}}
  if(!entries.length) entries=fallback.length?fallback:['x,y,z'];
  const out=[];
  for(const entry of entries){
    const p=String(entry).split(','); if(p.length!==3)continue;
    try{const parts=p.map(parseLinear);const R=parts.map(x=>x.R),t=parts.map(x=>x.t);if(Math.abs(det(R))!==1)continue;out.push({R,t});}catch(_e){}
  }
  if(!out.some(op=>op.R.every((r,i)=>r.every((x,j)=>x===(i===j?1:0)))&&op.t.every(x=>nearFrac(x,0)))) out.unshift({R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0]});
  return out;
}
// Same rule as the magnetic-reflection calculator (rationalDenominator):
// k must be an exact fraction with denominator <= 24 (enter e.g. 1/3, not 0.33).
export function rationalApprox(q,maxDenom=24,tol=1e-6){
  let best=null;
  for(let d=1;d<=maxDenom;d++){
    const n=Math.round(q*d),err=Math.abs(q-n/d);
    if(err<=tol && (!best||d<best.d||d===best.d&&err<best.err))best={n,d,err};
  }
  if(!best) throw new Error(`k = ${q}: enter an exact fraction (denominator ≤ ${maxDenom}).`);
  return best;
}
// Data values (cell, coordinates, occupancy, moments) must be plain decimals:
// CIF readers such as VESTA do not evaluate "13/100" and would read 13.
function dec(x){
  const n=clean(Number(x));
  return String(Number(n.toFixed(8)));
}
// Rational form, only for symmetry-operation strings and the k vector.
function fmt(x){
  const n=clean(x);
  for(let d=1;d<=192;d++){const p=Math.round(n*d);if(Math.abs(n-p/d)<1e-8)return d===1?String(p):`${p}/${d}`;}
  return String(n);
}
function opText(op){
  const expr=op.R.map((row,i)=>{
    let s='';
    row.forEach((c,j)=>{if(Math.abs(c)<1e-10)return;const tok=`${Math.abs(c)===1?'':fmt(Math.abs(c))}${'xyz'[j]}`;s+=(c<0?'-':s?'+':'')+tok;});
    const shift=wrap(op.t[i]);
    if(Math.abs(shift)>1e-9)s+=(s?'+':'')+fmt(shift);
    return s||'0';
  });
  return `${expr.join(',')},${op.parity>0?'+1':'-1'}`;
}
function spinMatch(a,b,tol=0.0002){return a.every((x,i)=>near(x,b[i],tol*Math.max(1,Math.abs(x),Math.abs(b[i]))));}
function findSite(sites,pos,element,occ){
  return sites.findIndex(s=>s.element===element && near(s.occupancy,occ,1e-5) && s.pos.every((v,i)=>nearFrac(v,pos[i])));
}
// Sites by position (cells of 1/500), so that a site is found without going
// through the whole list (large magnetic cells).
const GRID=500;
function siteIndex(sites){
  const map=new Map();
  sites.forEach((s,i)=>{
    const k=s.pos.map(v=>Math.floor(wrap(v)*GRID)%GRID).join(',');
    if(!map.has(k)) map.set(k,[]);
    map.get(k).push(i);
  });
  return map;
}
function findIndexed(sites,index,pos,element,occ){
  const c=pos.map(v=>Math.floor(wrap(v)*GRID)%GRID);
  for(let i=-1;i<=1;i++) for(let j=-1;j<=1;j++) for(let k=-1;k<=1;k++){
    const list=index.get(`${(c[0]+i+GRID)%GRID},${(c[1]+j+GRID)%GRID},${(c[2]+k+GRID)%GRID}`);
    if(!list) continue;
    for(const n of list){ const s=sites[n]; if(s.element===element && near(s.occupancy,occ,1e-5) && s.pos.every((v,m)=>nearFrac(v,pos[m]))) return n; }
  }
  return -1;
}
function validOperation(sites,op,index){
  const factor=op.parity*det(op.R);
  for(const s of sites){
    const to=matVec(op.R,s.pos).map((v,i)=>wrap(v+op.t[i]));
    const idx=index ? findIndexed(sites,index,to,s.element,s.occupancy) : findSite(sites,to,s.element,s.occupancy);
    if(idx<0 || !spinMatch(matVec(op.R,s.moment).map(x=>x*factor),sites[idx].moment))return false;
  }
  return true;
}
function basis(l){
  const a=Number(l.a),b=Number(l.b),c=Number(l.c),alpha=l.alpha*Math.PI/180,beta=l.beta*Math.PI/180,gamma=l.gamma*Math.PI/180;
  const A=[a,0,0],B=[b*Math.cos(gamma),b*Math.sin(gamma),0];
  const cx=c*Math.cos(beta),cy=c*(Math.cos(alpha)-Math.cos(beta)*Math.cos(gamma))/Math.sin(gamma);
  return [A,B,[cx,cy,Math.sqrt(Math.max(0,c*c-cx*cx-cy*cy))]];
}
function toCrystal(cart,l){
  const [A,B,C]=basis(l).map(v=>{const len=Math.hypot(...v);return v.map(x=>x/len);});
  const volume=dot(A,cross(B,C));
  if(Math.abs(volume)<1e-10)throw new Error('Invalid cell metric.');
  return [dot(cart,cross(B,C)),dot(cart,cross(C,A)),dot(cart,cross(A,B))].map(x=>x/volume);
}
function catalogOps(sites,parentOps,N){
  const candidates=[];
  const unique=new Set();
  const index=siteIndex(sites);
  for(const parent of parentOps){
    const R=parent.R.map((row,i)=>row.map((x,j)=>x*N[j]/N[i]));
    if(R.some(row=>row.some(x=>!near(x,Math.round(x),1e-8))))continue;
    const seed=sites[0];
    for(const match of sites){
      if(match.element!==seed.element || !near(match.occupancy,seed.occupancy,1e-5))continue;
      const Rpos=matVec(R,seed.pos);
      const t=match.pos.map((v,i)=>wrap(v-Rpos[i]));
      for(const parity of [1,-1]){
        const op={R,t,parity};const key=R.flat().join(',')+';'+t.map(x=>Math.round(x*1e7)).join(',')+';'+parity;
        if(unique.has(key))continue; unique.add(key);
        if(validOperation(sites,op,index))candidates.push(op);
      }
    }
  }
  // Always include identity, even when the CIF omits its operation loop.
  if(!candidates.some(o=>o.parity===1&&o.R.every((r,i)=>r.every((x,j)=>near(x,i===j?1:0)))&&o.t.every(t=>nearFrac(t,0)))) candidates.unshift({R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0],parity:1});
  return candidates;
}
// Keep the parent crystallographic symmetry separate from magnetic symmetry.
// The child cell can be a non-standard supercell, so do NOT assign the
// parent's IT number to the magnetic child group.
function parentSpaceGroupMetadata(source){
  const {scalar}=parseCifDocument(source);
  const first=(...keys)=>keys.map(k=>scalar[k.toLowerCase()]).find(v=>v!=null && String(v).trim() && !['?','.'].includes(String(v).trim()));
  const n=first('_space_group_IT_number','_space_group.it_number','_symmetry_Int_Tables_number');
  const hm=first('_space_group_name_H-M_alt','_space_group.name_H-M_alt','_symmetry_space_group_name_H-M');
  const lines=[];
  if(n!=null && Number.isInteger(Number(n)) && Number(n)>=1 && Number(n)<=230) lines.push(`_parent_space_group.IT_number ${Number(n)}`);
  if(hm!=null) lines.push(`_parent_space_group.name_H-M_alt '${String(hm).replace(/'/g,"''")}'`);
  return lines;
}
function nuclearOperationsFromMagnetic(ops){
  // Spatial projection of magnetic group (time reversal omitted). It describes
  // the nuclear arrangement in the enlarged child-cell coordinates.
  const unique=new Map();
  for(const op of ops){
    const key=op.R.flat().join(',')+';'+op.t.map(v=>Math.round(wrap(v)*1e8)).join(',');
    if(!unique.has(key)) unique.set(key,opText({...op,parity:1}).split(',').slice(0,3).join(','));
  }
  return [...unique.values()];
}
export function exportCommensurateMcif({source,structure,settings,individualSettings=null,q=[0,0,0],mode='collinear',axis=[0,0,1],chirality='CCW',fallbackOperations=[],p1Only=false,nameGroup=null}){
  if(structure?.magnetic)throw new Error('For an imported mCIF use the existing moment-update export.');
  if(!Array.isArray(structure?.atoms)||!structure.atoms.length)throw new Error('CIF atomic sites are missing.');
  if(!Array.isArray(q)||q.length!==3||q.some(x=>!Number.isFinite(x)))throw new Error('Invalid propagation vector.');
  const approx=q.map(v=>rationalApprox(v));
  const N=approx.map(p=>p.d);
  const size=N.reduce((a,b)=>a*b,1);
  if(size>128||structure.atoms.length*size>12000)throw new Error(`Magnetic supercell ${N.join('×')} is too large to export.`);
  const lattice={...structure.lattice,a:structure.lattice.a*N[0],b:structure.lattice.b*N[1],c:structure.lattice.c*N[2]};
  const norm=Math.hypot(...axis);
  const u=norm>1e-10?axis.map(x=>x/norm):[0,0,1];
  const sites=[];
  let ambiguousSites=0;
  const chosen=q.map((v,i)=>approx[i].n/approx[i].d);
  for(let ix=0;ix<N[0];ix++)for(let iy=0;iy<N[1];iy++)for(let iz=0;iz<N[2];iz++){
    for(const [atomIndex,atom] of structure.atoms.entries()){
      const individual=individualSettings?.[`${ix},${iy},${iz}:${atomSiteKey(atom)}`];
      if(individualSettings && !individual) throw new Error(`No spin for atom ${atomIndex} in cell (${ix},${iy},${iz}).`);
      const setting=individualSettings ? individual : (settings[atom.sourceSiteIndex]||{enabled:false,mx:0,my:0,mz:0});
      const pos0=[atom.x+ix,atom.y+iy,atom.z+iz];
      const pos=pos0.map((v,i)=>wrap(v/N[i]));
      let moment=setting.enabled?[setting.mx,setting.my,setting.mz].map(Number):[0,0,0];
      if(moment.some(v=>!Number.isFinite(v)))throw new Error(`Invalid moment for ${atom.sourceLabel}.`);
      if(setting.enabled && !individualSettings){
        // Same convention as the magnetic-reflection calculator and the
        // viewer: the phase is 2*pi*k.(R + T + w + r_s), see symmetryPhaseShift.
        const T=symmetryPhaseShift(atom);
        const kr=chosen[0]*(pos0[0]+T[0])+chosen[1]*(pos0[1]+T[1])+chosen[2]*(pos0[2]+T[2]);
        if(mode==='collinear' && collinearSignAmbiguous(kr)) ambiguousSites++;
        moment=modulatedMoment(moment,kr,{mode,axis:u,chirality});
      }
      sites.push({pos,element:atom.element,occupancy:atom.occupancy,Biso:Number(atom.Biso)||0,Uaniso:atom.Uaniso||null,moment:toCrystal(moment,lattice),sourceLabel:atom.sourceLabel});
    }
  }
  // Merge duplicate crystallographic atoms; reject incompatible spin assignments.
  const dedup=[];
  for(const s of sites){
    const ix=findSite(dedup,s.pos,s.element,s.occupancy);
    if(ix>=0){if(!spinMatch(dedup[ix].moment,s.moment))throw new Error(`Conflicting moments on one ${s.element} site: use per-atom spins.`);}
    else dedup.push(s);
  }
  const parentGroup=parentSpaceGroupMetadata(source);
  const written=writeMagneticCell({sites:dedup,lattice,parentOps:parseSpatialOperations(source,fallbackOperations),N,p1Only,nameGroup,
    comment:'# Commensurate magnetic supercell generated from user-entered moments.',
    parentLines:[...parentGroup,
      // magCIF child_transform records the actual magnetic supercell relative
      // to the nuclear parent. _cell_length_* remains the child-cell lattice.
      ...(parentGroup.length ? [
        "_parent_space_group.transform_Pp_abc 'a,b,c;0,0,0'",
        `_parent_space_group.child_transform_Pp_abc '${N.map((n,i)=>n===1?['a','b','c'][i]:`${n}${['a','b','c'][i]}`).join(',')};0,0,0'`
      ] : [])],
    kComment:`# Original k: ${q.join(' ')}`,
    kLines:[`k1 [${q.map(fmt).join(' ')}]`]});
  return {...written,supercell:N,approximatedQ:chosen,ambiguousSites};
}
// Write a magnetic cell (sites: every atom of the cell with its moment along
// the normalized cell axes) as an mCIF.  Magnetic symmetry: the candidate
// operations (parentOps, in the cell with N parent cells; with or without
// time reversal, and the translations of the magnetic cell) that keep every
// atom and moment.  Nothing is inferred beyond this check; P1 on request
// (p1Only).  The BNS name follows from these operations (nameGroup,
// magnetic-group-name.js); none when it cannot be decided.  The file is read
// back and compared with the sites before it is returned.
function writeMagneticCell({sites:dedup,lattice,parentOps,N=[1,1,1],p1Only=false,nameGroup=null,comment='',kComment='',parentLines=[],kLines=[]}){
  const ops=p1Only ? [{R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0],parity:1}] :
    catalogOps(dedup,parentOps,N);
  const isP1=ops.length===1;
  let group=null;
  if(!isP1 && typeof nameGroup==='function'){
    try{ group=nameGroup(ops.map(o=>({R:o.R.map(r=>r.map(Math.round)),t:o.t.slice(),parity:o.parity})),lattice)||null; }catch(_e){ group=null; }
  }
  const seen=new Set(),reps=[];
  for(let i=0;i<dedup.length;i++){
    if(seen.has(i))continue;
    const site=dedup[i];reps.push(site);
    for(const op of ops){const pos=matVec(op.R,site.pos).map((v,j)=>wrap(v+op.t[j]));const k=findSite(dedup,pos,site.element,site.occupancy);if(k>=0)seen.add(k);}
  }
  const nuclearOperations=nuclearOperationsFromMagnetic(ops);
  // CIF2 header and MAGNDATA-style layout so that FullProf (mCIF_to_PCR),
  // VESTA and other magCIF readers accept the file.
  const lines=['#\\#CIF_2.0',`data_generated_magnetic_structure`, comment, '# Magnetic symmetry operators were checked against every decorated atomic site.',...(kComment ? [kComment] : []),
    `_cell_length_a ${dec(lattice.a)}` ,`_cell_length_b ${dec(lattice.b)}` ,`_cell_length_c ${dec(lattice.c)}`,
    `_cell_angle_alpha ${dec(lattice.alpha)}`,`_cell_angle_beta ${dec(lattice.beta)}`,`_cell_angle_gamma ${dec(lattice.gamma)}`,
    ...parentLines,
    ...(isP1 ? ["_space_group_IT_number 1", "_space_group_name_H-M_alt 'P 1'"] : []),
    // Magnetic P1 is BNS 1.1.  Other groups: the BNS name built from the
    // operations (no serial number), or '?' when it could not be decided.
    ...(isP1 ? ['_space_group_magn.number_BNS 1.1','_space_group_magn.name_BNS "P1"']
      : [`_space_group_magn.name_BNS ${group?.name ? `"${group.name}"` : "'?'"}`]),'',
    // Explicit ordinary-space-group operations let non-magnetic CIF readers
    // retain the nuclear symmetry instead of silently falling back to P1.
    'loop_', '_space_group_symop_id', '_space_group_symop_operation_xyz',
    ...nuclearOperations.map((op,i)=>`${i+1} ${op}`), '',
    ...(kLines.length ? ['loop_', '_parent_propagation_vector.id', '_parent_propagation_vector.kxkykz', ...kLines, ''] : []),
    // Unquoted operators and an explicit centering loop, as in MAGNDATA files.
    'loop_','_space_group_symop_magn_operation.id','_space_group_symop_magn_operation.xyz',...ops.map((o,i)=>`${i+1} ${opText(o)}`),'',
    'loop_','_space_group_symop_magn_centering.id','_space_group_symop_magn_centering.xyz','1 x,y,z,+1','',
    'loop_','_atom_site_label','_atom_site_type_symbol','_atom_site_fract_x','_atom_site_fract_y','_atom_site_fract_z','_atom_site_occupancy','_atom_site_B_iso_or_equiv'];
  // Labels must identify the element, and the moment loop must reference
  // exactly the same labels.  Symmetry splitting may turn one parent O1
  // orbit into several inequivalent O sites in the magnetic cell.
  const labelCounts=new Map();
  const repLabels=reps.map(s=>{
    const element=String(s.element||'X');
    const next=(labelCounts.get(element)||0)+1;
    labelCounts.set(element,next);
    return `${element}${next}`;
  });
  // Biso (and U^ij) travel with each site: the supercell keeps the parent
  // thermal parameters (U^ij are given along the normalized a*, b*, c*, whose
  // directions a diagonal supercell does not change).
  reps.forEach((s,i)=>lines.push(`${repLabels[i]} ${s.element} ${s.pos.map(dec).join(' ')} ${dec(s.occupancy)} ${dec(s.Biso||0)}`));
  const aniso=reps.map((s,i)=>({label:repLabels[i],U:s.Uaniso})).filter(r=>Array.isArray(r.U));
  if(aniso.length){
    lines.push('','loop_','_atom_site_aniso_label','_atom_site_aniso_U_11','_atom_site_aniso_U_22','_atom_site_aniso_U_33','_atom_site_aniso_U_12','_atom_site_aniso_U_13','_atom_site_aniso_U_23');
    for(const {label,U} of aniso) lines.push(`${label} ${[U[0][0],U[1][1],U[2][2],U[0][1],U[0][2],U[1][2]].map(dec).join(' ')}`);
  }
  lines.push('','loop_','_atom_site_moment.label','_atom_site_moment.crystalaxis_x','_atom_site_moment.crystalaxis_y','_atom_site_moment.crystalaxis_z');
  reps.forEach((s,i)=>{if(s.moment.some(x=>Math.abs(x)>1e-8))lines.push(`${repLabels[i]} ${s.moment.map(dec).join(' ')}`);});
  const text=lines.join('\n')+'\n';
  const check=parseCifStructure(text);
  if(check.atoms.length!==dedup.length)throw new Error(`Export check failed: ${dedup.length} atoms written, ${check.atoms.length} read.`);
  for(const site of dedup){
    const found=check.atoms.find(a=>a.element===site.element&&near(a.occupancy,site.occupancy,1e-5)&&site.pos.every((v,i)=>nearFrac(v,[a.x,a.y,a.z][i])));
    if(!found)throw new Error(`Export check failed: a ${site.element} position was lost.`);
    const moment=found.magneticMoment||[0,0,0];
    if(!spinMatch(moment,site.moment,0.0003))throw new Error(`Export check failed: ${site.element} moment differs.`);
  }
  const momentCount=reps.filter(s=>s.moment.some(x=>Math.abs(x)>1e-8)).length;
  return {text,atomCount:dedup.length,representatives:reps.length,momentCount,operationCount:ops.length,
    groupName:isP1 ? 'P1' : (group?.name||null),groupNames:isP1 ? ['P1'] : (group?.names||[])};
}
// A loaded commensurate mCIF written again from its own magnetic cell: the
// candidate operations are those of the file (with or without time
// reversal), so nothing depends on rebuilding the parent structure (origin
// choice, non-diagonal magnetic cells, several k).  atoms: every atom of the
// magnetic cell {x,y,z,element,occupancy,Biso,Uaniso,sourceLabel,moment}
// (moment along the normalized cell axes).
export function exportMagneticCellMcif({source,lattice,atoms,p1Only=false,nameGroup=null}){
  const doc=parseCifDocument(source);
  const column=tag=>{ for(const loop of doc.loops){ const name=loop.tags.find(t=>t.toLowerCase()===tag); if(name) return loop.rows.map(r=>String(r[name])); } return []; };
  const parse=entry=>{ const p=String(entry).split(','); if(p.length<3) return null;
    try{ const parts=p.slice(0,3).map(parseLinear); const R=parts.map(x=>x.R), t=parts.map(x=>x.t); return Math.abs(det(R))===1 ? {R,t} : null; }catch(_e){ return null; } };
  const base=column('_space_group_symop_magn_operation.xyz').map(parse).filter(Boolean);
  const centering=column('_space_group_symop_magn_centering.xyz').map(parse).filter(Boolean);
  if(!base.length) base.push({R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0]});
  if(!centering.length) centering.push({R:[[1,0,0],[0,1,0],[0,0,1]],t:[0,0,0]});
  const parentOps=[];
  for(const c of centering) for(const o of base) parentOps.push({R:o.R,t:o.t.map((v,i)=>wrap(v+c.t[i]))});
  const sites=[];
  for(const atom of atoms){
    const s={pos:[atom.x,atom.y,atom.z].map(wrap),element:atom.element,occupancy:atom.occupancy,Biso:Number(atom.Biso)||0,
      Uaniso:atom.Uaniso||null,moment:atom.moment.map(Number),sourceLabel:atom.sourceLabel};
    if(s.moment.some(v=>!Number.isFinite(v))) throw new Error(`Invalid moment for ${atom.sourceLabel}.`);
    if(findSite(sites,s.pos,s.element,s.occupancy)<0) sites.push(s);
  }
  // Parent structure and propagation vectors as in the file.
  const lines=String(source).split(/\r?\n/);
  const parentLines=lines.filter(l=>/^_parent_space_group\.(name_H-M_alt|IT_number|transform_Pp_abc|child_transform_Pp_abc)\s/i.test(l)).map(l=>l.trim());
  const kLines=lines.filter(l=>/^\s*k\d+\s+\[[^\]]*\]\s*$/.test(l)).map(l=>l.trim());
  return writeMagneticCell({sites,lattice,parentOps,N:[1,1,1],p1Only,nameGroup,
    comment:'# Commensurate magnetic structure of a loaded mCIF, written from its magnetic cell.',parentLines,kLines});
}
