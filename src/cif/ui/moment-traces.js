// Magnetic moment arrows and propagation-vector selection for the viewer.
// Part of the CIF/Structure UI (see ../cif-ui.js for how the parts are wired).

import {rationalDenominator} from '../../magnetic/magnetic-reflections.js';

export function installMomentTraces(ctx){
  const {deps:{
    $, PI
  }, state:cifState, fn}=ctx;
  Object.assign(fn,{
    bindStructureK1Inputs, effectivePropagationVectorForStructure, magneticStructureTraces, updateStructureEditorKNote, formatStructureKComponent,
    refreshMomentPropagationVectorSelect, structureMomentRotationAxisVector
  });
function atomMomentSetting(atom,settings,structure){
  if(fn.spinEditingIsIncommensurate(structure)) return fn.incommensurateSettingForAtom(atom,settings);
  if(fn.spinEditingIsIndividual(structure)) return fn.individualSettingForAtom(atom,structure,settings);
  const sourceIndex=Number.isInteger(atom.sourceSiteIndex)?atom.sourceSiteIndex:null;
  if(sourceIndex!==null){
    const site=(structure?.asymmetricSites||[])[sourceIndex];
    if(site) return settings.get(fn.momentKey({...site,siteIndex:sourceIndex}))||null;
  }
  const candidates=[...settings.entries()];
  const label=String(atom.sourceLabel||"");
  if(label){ const hit=candidates.find(([key])=>key.endsWith(`:${label}`)); if(hit) return hit[1]; }
  return null;
}
function appendSolidArrowHead(mesh,tip,dir,headLength,color){
  const length=Math.max(0.01,Number(headLength)||0.5);
  const radius=length*0.42;
  const baseCenter=fn.vecSub(tip,fn.vecScale(dir,length));
  const helper=Math.abs(dir[2])<0.9?[0,0,1]:[0,1,0];
  const p1=fn.vecNormalize(fn.vecCross(dir,helper));
  const p2=fn.vecNormalize(fn.vecCross(dir,p1));
  const segments=10;
  const baseStart=mesh.x.length;
  for(let n=0;n<segments;n++){
    const a=2*PI*n/segments;
    const p=fn.vecAdd(baseCenter,fn.vecAdd(fn.vecScale(p1,radius*Math.cos(a)),fn.vecScale(p2,radius*Math.sin(a))));
    mesh.x.push(p[0]); mesh.y.push(p[1]); mesh.z.push(p[2]);
  }
  const tipIndex=mesh.x.length;
  mesh.x.push(tip[0]); mesh.y.push(tip[1]); mesh.z.push(tip[2]);
  const centerIndex=mesh.x.length;
  mesh.x.push(baseCenter[0]); mesh.y.push(baseCenter[1]); mesh.z.push(baseCenter[2]);
  for(let n=0;n<segments;n++){
    const a=baseStart+n, b=baseStart+((n+1)%segments);
    mesh.i.push(a); mesh.j.push(b); mesh.k.push(tipIndex);
    mesh.i.push(centerIndex); mesh.j.push(b); mesh.k.push(a);
  }
  mesh.color=color;
  return baseCenter;
}
function structureMomentRotationAxisVector(basis){
  const key=["a","b","c"].includes(String(cifState.structureMomentRotationAxis||"")) ? String(cifState.structureMomentRotationAxis) : "c";
  return fn.vecNormalize(basis?.[key]||basis?.c||[0,0,1]);
}
function effectivePropagationVectorForStructure(){
  const qs=fn.enabledPropagationVectorsForStructure();
  if(!qs.length) return {h:0,k:0,l:0,index:0,count:0};
  let q=qs.find(item=>item.index===cifState.structureMomentPropagationIndex);
  if(!q){
    q=qs[0];
    cifState.structureMomentPropagationIndex=q.index;
  }
  return {h:q.h,k:q.k,l:q.l,index:q.index,count:qs.length,snapped:q.snapped||null,raw:q.raw||null,exact:q.exact||null};
}
// k as used for the structure: fractions for snapped/commensurate components.
function formatStructureKComponent(v){
  for(let d=1;d<=24;d++){ const n=Math.round(v*d); if(Math.abs(v*d-n)<=1e-8*d) return d===1?String(n):`${n}/${d}`; }
  return String(Number(v.toPrecision(6)));
}
// Note shown above the spin table: which k is actually used when a
// decimal was replaced by a fraction, and why spins cannot be drawn when k is
// incommensurate (the same message is shown with the reflections).
function updateStructureEditorKNote(){
  // Shown in the Spins panel, between the k / mode controls and the spin table.
  const table=document.querySelector('#structurePanel [data-structure-config-panel="spins"] .structure-spin-table-wrap');
  const section=document.querySelector('#structurePanel .structure-config-section');
  if(!table && !section) return;
  let note=$('cifStructureEditorNote');
  if(!note){
    note=document.createElement('div');
    note.id='cifStructureEditorNote';
    note.className='cif-structure-editor-note';
    note.setAttribute('aria-live','polite');
  }
  // Above the Magnetic space group row, which sits just above the table.
  const anchor=(table && $('cifMagneticGroupRow')?.parentElement===table.parentElement) ? $('cifMagneticGroupRow') : table;
  if(table){ if(note.nextElementSibling!==anchor) table.parentElement.insertBefore(note,anchor); }
  else if(note.parentElement!==section) section.appendChild(note);
  const lines=[];
  const q=effectivePropagationVectorForStructure();
  const momentsOn=[...(fn.currentMomentSettings?.().values?.()||[])].some(x=>x?.enabled);
  const icm=fn.spinEditingIsIncommensurate?.(fn.currentStructureForViewer?.()?.structure||null);
  // Meaning of the moment entries: Polar or a, b, c (always a, b, c for the
  // Incommensurate type, whose M0, M1, M2 are a, b, c components).
  const cartesian=icm || cifState.structureMomentDirectionMode!=='polar';
  lines.push({text:cartesian
    ? 'a, b, c: components (μB) along the a, b, c axes, as in mCIF.'
    : 'Polar: (θ, φ) = (0, 0) is parallel to c (to c* when α or β ≠ 90°) and (90, 0) to a; φ turns from a toward b.',cls:'info'});
  if(icm && !q.count){
    lines.push({text:'Incommensurate: enter a propagation vector k.',cls:'warn'});
  }else if(!icm && q.count && (!fn.sourceIsMagneticCif?.() || fn.currentStructureForViewer?.()?.mcifSource)){
    const idx=q.index||1, comps=[q.h,q.k,q.l];
    if(q.snapped){
      const entered=['h','k','l'].map(a=>q.raw?.[a]||'').join(', ');
      lines.push({text:`k${idx} = (${entered}) is calculated as (${comps.map(formatStructureKComponent).join(', ')}): the nearest fraction with denominator ≤ 24.`,cls:'info'});
    }
    let commensurate=true;
    try{ comps.forEach(v=>rationalDenominator(v)); }catch(_e){ commensurate=false; }
    if(!commensurate && momentsOn)
      lines.push({text:`k${idx} = (${comps.map(v=>String(Number(v.toPrecision(6)))).join(', ')}) is not a fraction with denominator ≤ 24, which Collinear, Helical and Sinusoidal need: choose the Incommensurate structure type (k is used as entered), or enter k as a fraction (e.g. 1/3).`,cls:'warn'});
  }
  if(cifState.magneticModelError && !lines.some(l=>l.cls==='warn'))
    lines.push({text:`Spins not drawn: ${cifState.magneticModelError}`,cls:'warn'});
  note.replaceChildren(...lines.map(l=>{ const p=document.createElement('p'); p.className=l.cls; p.textContent=l.text; return p; }));
  note.hidden=!lines.length;
}
// Sidebar k1 is the single source of truth. Structure input fields mirror it
// in both directions; the sidebar's existing listeners handle calculations and
// its localStorage persistence, so no competing draft is introduced.
const STRUCTURE_K1_SIDES={h:'cifMomentK1H',k:'cifMomentK1K',l:'cifMomentK1L'};
function syncStructureK1FromSidebar(){
  for(const [axis,id] of Object.entries(STRUCTURE_K1_SIDES)){
    const target=$(id),sidebar=$(`q1_${axis}`);
    // No k1 in the sidebar (no propagation vector): the boxes are empty too.
    const value=sidebar ? sidebar.value : '';
    if(target && target!==document.activeElement && target.value!==value)
      target.value=value;
  }
  try{ updateStructureEditorKNote(); }catch(_e){}
}
function bindStructureK1Inputs(){
  for(const [axis,id] of Object.entries(STRUCTURE_K1_SIDES)){
    const target=$(id);
    if(!target || target.dataset.k1Bound)continue;
    target.dataset.k1Bound='1';
    const commit=event=>{
      let sidebar=$(`q1_${axis}`);
      // Typing k1 here without any propagation vector adds k1 in the sidebar.
      if(!sidebar && String(target.value).trim()){
        const add=$('addPropagationVector');
        if(add){ add.dataset.quiet='1'; try{ add.click(); }finally{ delete add.dataset.quiet; } }
        sidebar=$(`q1_${axis}`);
      }
      if(!sidebar)return;
      sidebar.value=target.value;
      // Delegate to the existing propagation-vector handlers, including the
      // input/change persistence and magnetic/Structure recalculation paths.
      sidebar.dispatchEvent(new Event(event.type,{bubbles:true}));
    };
    target.addEventListener('input',commit);
    target.addEventListener('change',commit);
  }
  const host=$('propagationVectors');
  if(host && !host.dataset.structureK1Bound){
    host.dataset.structureK1Bound='1';
    host.addEventListener('input',syncStructureK1FromSidebar);
    host.addEventListener('change',syncStructureK1FromSidebar);
    // The sidebar rebuilds q1 on file import and saved-state restoration.
    if(typeof MutationObserver==='function') new MutationObserver(syncStructureK1FromSidebar)
      .observe(host,{childList:true,subtree:true});
  }
  syncStructureK1FromSidebar();
}
function refreshMomentPropagationVectorSelect(){
  syncStructureK1FromSidebar();
  const select=$("cifMomentPropagationVector");
  if(!select) return;
  const qs=fn.enabledPropagationVectorsForStructure();
  const previous=cifState.structureMomentPropagationIndex;
  select.replaceChildren();
  if(!qs.length){
    const option=document.createElement("option");
    option.value="0"; option.textContent="None (k = 0, 0, 0)";
    select.appendChild(option);
    select.value="0"; select.disabled=true;
    cifState.structureMomentPropagationIndex=0;
    return;
  }
  select.disabled=false;
  for(const q of qs){
    const option=document.createElement("option");
    option.value=String(q.index);
    option.textContent=`k${q.index}`;
    select.appendChild(option);
  }
  const chosen=qs.some(q=>q.index===previous)?previous:qs[0].index;
  cifState.structureMomentPropagationIndex=chosen;
  if(fn.sourceIsMagneticCif() && !cifState.importedMagneticEditMode){
    const imported=document.createElement("option");
    imported.value="mcif"; imported.textContent="mCIF";
    select.prepend(imported);
    select.value="mcif";
  }else select.value=String(chosen);
}
function magneticStructureTraces(atoms,basis,structure){
  cifState.collinearAmbiguousDisplayed=0;
  cifState.magneticModelError='';
  const settings=fn.currentMomentSettings();
  if(!settings.size) return [];
  // Incommensurate (Fourier) mCIF moments are evaluated per displayed atom;
  // every commensurate case reads the shared magnetic model, so the arrows
  // are exactly the moments used for the reflections and the P1 export.
  const fourier=structure?.magnetic && !cifState.importedMagneticEditMode &&
    (structure.atoms||[]).some(atom=>atom.magneticFourier);
  let momentAt=null;
  if(!fourier){
    let model=null;
    try{ model=fn.currentMagneticModel(); }
    catch(err){ cifState.magneticModelError=err?.message||String(err); return []; }
    if(!model) return [];
    cifState.collinearAmbiguousDisplayed=model.ambiguousSites||0;
    momentAt=fn.magneticMomentLookup(model);
  }
  const groups=new Map();
  for(const atom of atoms){
    // The setting supplies the arrow colour only; whether and how a spin is
    // drawn is decided by the model (disabled sites carry a zero moment).
    const setting=atomMomentSetting(atom,settings,structure);
    const frac=[Number.isFinite(atom.phaseX)?atom.phaseX:atom.x,Number.isFinite(atom.phaseY)?atom.phaseY:atom.y,Number.isFinite(atom.phaseZ)?atom.phaseZ:atom.z];
    // mCIF crystalaxis components are mapped to Cartesian with the magnetic
    // cell vectors exactly once (as in Sunny).
    const moment=fourier
      ? ((Array.isArray(atom.magneticMoment)||atom.magneticFourier) ? fn.mcifCrystalAxisToCartesian(basis,fn.atomCrystalMoment(atom,frac)) : null)
      : momentAt(atom.element,frac);
    if(!moment) continue;
    const mnorm=fn.vecNorm(moment);
    if(!(mnorm>1e-12)) continue;
    const dir=fn.vecNormalize(moment);
    // Length is only a display multiplier. The original Cartesian moment
    // (including its magnitude in mu_B) stays unchanged for mCIF export.
    // Using the norm here preserves relative arrow lengths between distinct
    // magnetic ions: e.g. 2 mu_B and 1 mu_B display at a 2:1 ratio.
    const displayMultiplier=Number(cifState.structureMomentGlobalLength);
    const length=(Number.isFinite(displayMultiplier) ? Math.max(0.05,displayMultiplier) : 1)*mnorm;
    if(!(length>1e-12)) continue;
    const width=Math.max(1,Number(cifState.structureMomentGlobalWidth)||10);
    // Avoid a fixed arrowhead minimum that could dwarf small moments.
    const headLength=Math.min(Math.max(0.01,Number(cifState.structureMomentGlobalHeadSize)||0.51),2*length*0.95);
    const center=fn.fractionalToCartesian(basis,frac);
    // Length is the center-to-end (half-length) setting.  The displayed arrow
    // is symmetric about the atom position: tail = center - L*dir,
    // tip = center + L*dir, so the atom sits at the arrow midpoint.
    const start=fn.vecSub(center,fn.vecScale(dir,length));
    const tip=fn.vecAdd(center,fn.vecScale(dir,length));
    const color=setting?.color||fn.elementColor(atom.element);
    const key=`${color}|${width}`;
    if(!groups.has(key)) groups.set(key,{color,width,x:[],y:[],z:[],mesh:{x:[],y:[],z:[],i:[],j:[],k:[],color}});
    const g=groups.get(key);
    const shaftEnd=appendSolidArrowHead(g.mesh,tip,dir,headLength,color);
    g.x.push(start[0],shaftEnd[0],null);
    g.y.push(start[1],shaftEnd[1],null);
    g.z.push(start[2],shaftEnd[2],null);
  }
  const traces=[];
  for(const g of groups.values()){
    if(g.x.length) traces.push({type:"scatter3d",mode:"lines",x:g.x,y:g.y,z:g.z,name:"Magnetic moments",hoverinfo:"skip",showlegend:false,line:{color:g.color,width:g.width}});
    if(g.mesh.x.length) traces.push({type:"mesh3d",x:g.mesh.x,y:g.mesh.y,z:g.mesh.z,i:g.mesh.i,j:g.mesh.j,k:g.mesh.k,color:g.color,flatshading:true,opacity:1,hoverinfo:"skip",showscale:false,showlegend:false,name:"Magnetic moment heads"});
  }
  return traces;
}
}
