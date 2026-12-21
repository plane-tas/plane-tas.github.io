// Per-site atom colours, sizes and visibility, and the structure passed to the viewer.
// Part of the CIF/Structure UI (see ../cif-ui.js for how the parts are wired).
import {parentIndexingFromMcif} from '../../magnetic/magnetic-reflections.js';

export function installAtomAppearance(ctx){
  const {deps:{
    $, getSelectedCifFileName, getSelectedCifStructure, getSelectedCifText
  }, state:cifState, fn}=ctx;
  Object.assign(fn,{
    atomDisplayColor, atomDisplaySize, atomIsVisible, atomSiteKey, complementaryAtomOutlineColor,
    currentStructureForViewer, elementRadius, magneticCellMultiplicity, mcifParentStructure, parentAppearanceOrbits, sitesOf
  });
// Site-level presentation overrides are separate from crystallographic data.
// Using sourceSiteIndex keeps symmetry-generated mates together with their site.
cifState.atomSiteColors=new Map(); cifState.atomSiteSizes=new Map(); cifState.atomSiteVisibility=new Map();
cifState.expandedAtomElements=new Set();
// Appearance in an mCIF is grouped by PARENT crystallographic orbits;
// magnetic moments and their sourceSiteIndex remain in the original magnetic
// supercell. This makes Ni(1) refer to all symmetry-equivalent Ni positions.
const appearanceOrbitCache=new WeakMap();
function applyParentSymmetryOperation(operation,xyz){
  const parts=String(operation).split(',');
  if(parts.length!==3)return null;
  const fraction=t=>{
    if(t==='-'||t==='+')return t==='-'?-1:1;
    if(!t)return 1;
    const bits=t.split('/');
    const result=bits.length===2?Number(bits[0])/Number(bits[1]):Number(t);
    return Number.isFinite(result)?result:NaN;
  };
  return parts.map(expr=>{
    let value=0;
    for(const term of String(expr).replace(/\s/g,'').replace(/-/g,'+-').split('+').filter(Boolean)){
      const m=term.match(/[xyz]/i);
      if(m) value+=fraction(term.replace(m[0],''))*xyz['xyz'.indexOf(m[0].toLowerCase())];
      else value+=fraction(term);
    }
    return ((value%1)+1)%1;
  });
}
function parentAppearanceOrbits(structure){
  const m=fileAppearanceOrbits(structure);
  // Elements changed in Positions (withEditorElements): the parent sites too.
  const at=structure?.editorElementAt;
  if(!m || !at) return m;
  const rename=s=>{ const el=at([s.x,s.y,s.z]); if(!el || el===s.element) return s;
    return {...s,element:el,label:typeof s.label==='string' && s.label.startsWith(s.element) ? el+s.label.slice(s.element.length) : s.label}; };
  return {...m,sites:m.sites.map(rename),manualSites:m.manualSites.map(rename)};
}
function fileAppearanceOrbits(structure){
  const selected=getSelectedCifStructure();
  if(!structure?.magnetic || !selected ||
      sitesOf(structure)!==selected.asymmetricSites)return null;
  if(appearanceOrbitCache.has(selected))return appearanceOrbitCache.get(selected);
  const text=getSelectedCifText();
  const parent=fn.crystallographicStructureFromMcif(selected,text);
  const qs=fn.propagationVectorsFromMcif(text,selected);
  const relation=qs.length<=1 ? parentIndexingFromMcif(text,selected.lattice,
    qs.length?[qs[0].h,qs[0].k,qs[0].l]:null) : null;
  if(!parent?.asymmetricSites?.length || !relation?.replication){
    appearanceOrbitCache.set(selected,null);return null;
  }
  const ops=fn.findGeneratorSpaceGroup(parent)?.operations||['x,y,z'];
  const equiv=(a,b)=>a.every((x,i)=>Math.abs(x-b[i]-Math.round(x-b[i]))<2e-4);
  const orbitPoints=parent.asymmetricSites.map(site=>ops.map(op=>
    applyParentSymmetryOperation(op,[site.x,site.y,site.z]).map(v=>v)));
  const siteMap=new Map();
  for(const [index,site] of selected.asymmetricSites.entries()){
    const xyz=['x','y','z'].map((key,i)=>((Number(site[key])*relation.replication[i])%1+1)%1);
    const which=parent.asymmetricSites.findIndex((p,j)=>p.element===site.element &&
      orbitPoints[j].some(point=>equiv(point,xyz)));
    if(which>=0)siteMap.set(index,which);
  }
  const expanded=fn.parentNuclearStructureFromMcif(selected,text)?.atoms||[];
  const manualMap=new Map();
  const fracMatch=(a,b)=>a.every((v,i)=>Math.abs(v-b[i]-Math.round(v-b[i]))<2e-4);
  for(const [index,site] of selected.asymmetricSites.entries()){
    const xyz=['x','y','z'].map((key,i)=>((Number(site[key])*relation.replication[i])%1+1)%1);
    const target=expanded.findIndex(atom=>atom.element===site.element &&
      fracMatch(xyz,[atom.x,atom.y,atom.z].map(Number)));
    if(target>=0) manualMap.set(index,`manual-site:${target}`);
  }
  const counts=new Map();
  const manualSites=expanded.map(atom=>{
    const el=String(atom.element),n=(counts.get(el)||0)+1;counts.set(el,n);
    return {...atom,label:`${el}${n}`};
  });
  const metadata={sites:parent.asymmetricSites,siteMap,replication:relation.replication,
    orbitPoints,manualSites,manualMap};
  appearanceOrbitCache.set(selected,metadata);
  return metadata;
}
function atomSiteKey(atom){
  const index=Number(atom?.appearanceSiteIndex??atom?.sourceSiteIndex);
  if(typeof atom?.appearanceSiteKey==='string') return atom.appearanceSiteKey;
  return Number.isInteger(index)&&index>=0 ? `site:${index}` : null;
}
function atomDisplayColor(atom){
  const key=atomSiteKey(atom);
  return (key&&cifState.atomSiteColors.get(key)) || fn.elementColor(atom.element);
}
// Complementary hue for the selection ring, calculated from the SAME displayed
// atom color (including an individual site's override in the Atoms table).
// Keep the existing selection ring size, gap and stroke independent of color.
function complementaryAtomOutlineColor(color){
  const value=String(color||'').trim();
  const hex=value.match(/^#([\da-f]{3}|[\da-f]{6})$/i);
  if(!hex)return '#000000';
  const full=hex[1].length===3 ? [...hex[1]].map(ch=>ch+ch).join('') : hex[1];
  const rgb=[0,2,4].map(i=>parseInt(full.slice(i,i+2),16)/255);
  const max=Math.max(...rgb),min=Math.min(...rgb),delta=max-min;
  const lightness=(max+min)/2;
  // Grey and near-grey atoms have no well-defined hue: use brightness contrast.
  if(delta<0.015)return lightness>0.55?'#252525':'#dedede';
  let hue;
  if(max===rgb[0])hue=((rgb[1]-rgb[2])/delta)%6;
  else if(max===rgb[1])hue=(rgb[2]-rgb[0])/delta+2;
  else hue=(rgb[0]-rgb[1])/delta+4;
  hue=((hue*60+180)%360+360)%360;
  const saturation=delta/(1-Math.abs(2*lightness-1));
  return fn.hslToHex(hue,saturation*100,lightness*100);
}
function atomDisplaySize(atom){
  const key=atomSiteKey(atom);
  return key&&cifState.atomSiteSizes.has(key) ? cifState.atomSiteSizes.get(key) : elementRadius(atom.element);
}
function atomIsVisible(atom){
  const key=atomSiteKey(atom);
  return cifState.structureAtomVisibility.get(String(atom.element))!==false && !(key&&cifState.atomSiteVisibility.get(key)===false);
}
function defaultElementRadius(_element){
  return 10;
}
function elementRadius(element){
  const override=Number(cifState.structureAtomSizeOverrides.get(String(element||"")));
  return Number.isFinite(override) ? Math.max(2,Math.min(30,override)) : defaultElementRadius(element);
}
// Integer multiplicity [na,nb,nc] of the magnetic cell of an mCIF over the
// Structure editor Cell, fixed by the file itself (its parent cell), so that
// editing the Cell never changes it. Incommensurate (superspace) mCIF: the
// basic cell is the Cell. null for a nonmagnetic structure.
const multiplicityCache=new WeakMap();
function magneticCellMultiplicity(structure=getSelectedCifStructure(),text=getSelectedCifText()){
  if(!structure?.magnetic) return null;
  const cached=multiplicityCache.get(structure);
  if(cached) return cached;
  let rep=[1,1,1];
  if(!fn.selectedCifIsIncommensurate?.(structure,text)){
    let parent=null;
    try{ parent=fn.crystallographicStructureFromMcif(structure,text); }catch(_e){ parent=null; }
    const r=parent?.parentReplication;
    if(Array.isArray(r) && r.length===3 && r.every(n=>Number.isInteger(n) && n>=1)) rep=[...r];
  }
  // The parent cell needs the space-group table; cache only once it exists.
  if(cifState.cifSpaceGroups?.length) multiplicityCache.set(structure,rep);
  return rep;
}
// The magnetic cell follows the Cell: Cell × multiplicity (angles of the Cell).
function withEditedMagneticCell(source){
  if(!source?.structure?.magnetic)return source;
  const rep=magneticCellMultiplicity(source.structure);
  if(!rep)return source;
  const lattice={};
  for(const [i,[key,id]] of Object.entries(cifState.CIF_LATTICE_FIELDS).entries()){
    const raw=$(id)?.value;
    const value=Number(raw);
    if(raw==='' || !Number.isFinite(value) || value<=0)return source;
    if(['alpha','beta','gamma'].includes(key) && value>=180)return source;
    lattice[key]=i<3?value*rep[i]:value;
  }
  return {...source,structure:{...source.structure,lattice}};
}
// An mCIF edited with a structure type of the other kind (Collinear, Helical,
// Sinusoidal for an incommensurate mCIF; Incommensurate for a commensurate
// one) is calculated like a CIF: its crystallographic (parent) structure with
// the propagation vector of the sidebar.
function mcifUsesParentStructure(structure){
  if(!structure?.magnetic || !cifState.importedMagneticEditMode) return false;
  const type=cifState.structureMomentStructureType;
  return structure.incommensurateSingleQ ? type!=='incommensurate' : type==='incommensurate';
}
// The crystallographic structure of the selected mCIF as held by the CIF
// generator (the structure written by Generate CIF), or null.
function mcifParentStructure(structure){
  const selected=getSelectedCifStructure();
  // The viewer may carry a copy of the selected mCIF (edited cell metric).
  if(!selected?.magnetic || (structure!==selected && sitesOf(structure)!==selected.asymmetricSites)) return null;
  let parsed=null;
  try{ parsed=fn.buildGeneratedCif()?.parsed||null; }catch(_e){ parsed=null; }
  if(!parsed?.atoms?.length || parsed.magnetic) return null;
  return {...parsed,fromMcifParent:true};
}
function currentStructureForViewer(){
  const source=viewerSource();
  if(source?.structure && mcifUsesParentStructure(source.structure)){
    const parent=mcifParentStructure(source.structure);
    if(parent) return {...source,structure:parent,mcifSource:source.structure};
  }
  if(source?.structure?.magnetic && (source.kind==='selected' || source.kind==='loaded'))
    return {...source,structure:withEditorElements(source.structure)};
  return source;
}
// A magnetic file (mCIF) stays the source of the Structure, Atoms and Spins
// (its moments and magnetic symmetry), but an element changed in Positions is
// shown: every atom of the file gets the element of the Generator atom at the
// same position (in the parent cell; the magnetic cell is a multiple of it).
// The copy keeps a reference to the file's site list (sitesOf), so code that
// asks whether it shows the selected file still recognises it.
const elementCopies=new WeakMap();
function withEditorElements(structure){
  let draft=null;
  try{ draft=fn.buildGeneratedCif()?.parsed||null; }catch(_e){ draft=null; }
  if(!draft?.atoms?.length || !Array.isArray(structure.atoms)) return structure;
  const key=draft.atoms.map(a=>`${a.element}@${a.x},${a.y},${a.z}`).join('|');
  const cached=elementCopies.get(structure);
  if(cached?.key===key) return cached.value;
  const R=(!structure.incommensurateSingleQ && magneticCellMultiplicity()) || [1,1,1];
  const wrap=v=>v-Math.floor(v), dist=(a,b)=>Math.abs(wrap(a-b+0.5)-0.5);
  // Element of the Generator atom at a position of the parent cell.
  const editorElementAt=p=>draft.atoms.find(d=>[d.x,d.y,d.z].every((v,i)=>dist(Number(v),wrap(Number(p[i])))<1e-3))?.element||null;
  // A site shared by several elements (mixed occupancy) keeps each of them:
  // an atom is renamed only when no Generator atom there has its element.
  const elementAt=atom=>{
    const p=[atom.x,atom.y,atom.z].map((v,i)=>wrap(Number(v)*R[i]));
    const here=draft.atoms.filter(d=>[d.x,d.y,d.z].every((v,i)=>dist(Number(v),p[i])<1e-3));
    return here.some(d=>d.element===atom.element) ? atom.element : (here[0]?.element||null);
  };
  const renamed=new Map();   // source site index → new element
  const atoms=structure.atoms.map(atom=>{
    const el=elementAt(atom);
    if(!el || el===atom.element) return atom;
    if(Number.isInteger(atom.sourceSiteIndex)) renamed.set(atom.sourceSiteIndex,el);
    const relabel=l=>typeof l==='string' && l.startsWith(atom.element) ? el+l.slice(atom.element.length) : l;
    return {...atom,element:el,sourceLabel:relabel(atom.sourceLabel)};
  });
  let value=structure;
  if(atoms.some((a,i)=>a!==structure.atoms[i])){
    const sites=(structure.asymmetricSites||[]).map((s,i)=>{
      const el=renamed.get(i);
      if(!el || el===s.element) return s;
      return {...s,element:el,label:typeof s.label==='string' && s.label.startsWith(s.element) ? el+s.label.slice(s.element.length) : s.label};
    });
    Object.defineProperty(sites,'origin',{value:sitesOf(structure),enumerable:false});
    value={...structure,atoms,asymmetricSites:sites};
    Object.defineProperty(value,'editorElementAt',{value:editorElementAt,enumerable:false});
    // Spins of a renamed site keep their setting (the key has the label).
    sites.forEach((s,i)=>{
      const old=structure.asymmetricSites[i];
      if(s===old) return;
      const from=`${i}:${old.label||old.element}`, to=`${i}:${s.label||s.element}`;
      const m=cifState.structureMomentSettings;
      if(m?.has(from) && !m.has(to)) m.set(to,{...m.get(from)});
    });
  }
  elementCopies.set(structure,{key,value});
  return value;
}
// The site list of the file a structure shows (a copy with changed elements
// refers to it).
function sitesOf(structure){ return structure?.asymmetricSites?.origin || structure?.asymmetricSites; }
function viewerSource(){
  // Symmetry/Manual only changes the Atomic Positions editor representation.
  // Preview sources and crystallographic-cell framing must not change on a
  // Mode toggle. An explicitly generated/Set CIF can still become the source.
  if(cifState.cifStructureSourcePreference==="loaded" && cifState.loadedGeneratorCifStructure)
    return withEditedMagneticCell({structure:cifState.loadedGeneratorCifStructure,label:cifState.loadedGeneratorCifName||"loaded mCIF",kind:"loaded"});
  const preferSelected=cifState.cifStructureSourcePreference==="selected";
  if(preferSelected && getSelectedCifStructure())
    return withEditedMagneticCell({structure:getSelectedCifStructure(), label:getSelectedCifFileName()||"selected CIF", kind:"selected"});
  try{
    const generated=fn.buildGeneratedCif();
    return {structure:generated.parsed, label:generated.filename, kind:"draft"};
  }catch(_err){ /* fall back below */ }
  if(cifState.lastGeneratedCifParsed) return {structure:cifState.lastGeneratedCifParsed, label:cifState.lastGeneratedCifName, kind:"generated"};
  if(getSelectedCifStructure())
    return withEditedMagneticCell({structure:getSelectedCifStructure(), label:getSelectedCifFileName()||"selected CIF", kind:"selected"});
  return null;
}
}
