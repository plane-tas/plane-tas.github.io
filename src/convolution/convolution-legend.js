import {fixedText} from '../core/number-format.js';
import {readTasSense} from '../core/tas-conventions.js';
import {conditionCells, CONDITION_COLUMNS} from '../resolution/condition-text.js';
// Legend of the 1D cut: one row per curve, in columns chosen by the user.
// Pure text from a curve's points and recorded settings; the page (option
// texts of the instrument and integration selects) is reached only through
// the `lookup` functions passed in.

// Numbers as written in the legend: at most d decimals, no "-0".
export const fmt=fixedText;

// Columns, in display order, by group (the Show boxes choose the groups):
// position, the condition (as in Simulation › comparison:
// condition-text.js) and Scheme (approximation, integration, absorption).
export const LEGEND_GROUPS=[
  {id:'position',head:'position',cols:[{id:'pos',head:'position'}]},
  {id:'condition',head:'condition',cols:CONDITION_COLUMNS.map(([id,head])=>({id,head}))},
  {id:'scheme',head:'Scheme',cols:[{id:'scheme',head:'Scheme'}]}];
export const LEGEND_COLS=LEGEND_GROUPS.flatMap(g=>g.cols);

// The groups shown are kept in the browser (all by default).
const LEGEND_KEY='plane-tas-convolution-legend-groups';
export function loadLegendColumns(){
  try{
    const v=JSON.parse(localStorage.getItem(LEGEND_KEY)||'null');
    if(Array.isArray(v?.shown)) return new Set(LEGEND_GROUPS.map(g=>g.id).filter(id=>v.shown.includes(id)));
  }catch(_e){}
  return new Set(LEGEND_GROUPS.map(g=>g.id));
}
export function saveLegendColumns(shown){
  try{ localStorage.setItem(LEGEND_KEY,JSON.stringify({shown:[...shown]})); }catch(_e){}
}

const yes=v=>v===true || v==='true';

// Q of a scan: fixed components as numbers, moving ones as r·X + c with X
// the component that moves most, e.g. "(H, H, 1)", "(1.3−H, 0, 2)".
export function qText(pts){
  const names=['H','K','L'], f0=pts[0], f1=pts[pts.length-1];
  const d=[0,1,2].map(j=>f1.hkl[j]-f0.hkl[j]);
  const moving=[0,1,2].filter(j=>Math.abs(d[j])>1e-9);
  if(!moving.length) return `(${f0.hkl.map(v=>fmt(v)).join(', ')})`;
  const p=moving.reduce((a,b)=>Math.abs(d[b])>Math.abs(d[a])+1e-9 ? b : a,moving[0]), X=names[p];
  return `(${[0,1,2].map(j=>{
    if(!moving.includes(j)) return fmt(f0.hkl[j]);
    const r=d[j]/d[p], c=f0.hkl[j]-r*f0.hkl[p];
    const mag=Math.abs(Math.abs(r)-1)<1e-9 ? X : `${fmt(Math.abs(r))}${X}`;
    if(Math.abs(c)<1e-9) return r<0 ? `−${mag}` : mag;
    // 1.3−H rather than −H+1.3.
    return r<0 ? `${fmt(c)}−${mag}` : `${mag}${c<0 ? '−' : '+'}${fmt(Math.abs(c))}`;
  }).join(', ')})`;
}
// ħω of a scan (meV): the value when constant, "e0~e1" when it moves.
export function hwText(pts){
  const e0=pts[0].E, e1=pts[pts.length-1].E;
  return Math.abs(e1-e0)>1e-9 ? `${fmt(e0,3)}~${fmt(e1,3)}` : fmt(e0,3);
}

// Radial 3rd collimator: equivalent Gaussian FWHM (arcmin) of the analyzer
// seen from the sample, as in calcResolution.  Only for files saved before
// the calculated value was recorded; E is ħω (Ef = Ei − ħω with Ei fixed).
export function radialArcmin(si,E){
  const d=Number(si.dAna), w=Number(si.anaWcm)/100, n=Number(si.anaHB), L2=Number(si.L2), e=Number(si.energy);
  const Ef=si.energyMode==='Ei fixed' ? e-E : e;
  if(!(d>0 && w>0 && n>0 && L2>0 && Ef>0)) return NaN;
  const s=Math.PI/(d*Math.sqrt(Ef/2.072));
  if(!(s<=1)) return NaN;
  const af=2*Math.atan(w*n*s/2/L2)*180/Math.PI;
  return af*60*Math.sqrt(8*Math.log(2)/12);
}
// Integration of a 1D curve: "Grid σ/3 (21³)" or "MC 3000" (the option text
// without its accuracy range).
function integrationText(cv,lookup){
  if(!cv) return '';
  const mode=String(cv.convIntegration1D??'');
  const choice=(id,v)=>(lookup.optionText?.(id,v)||String(v??''))
    .replace(/\s*\(\d+(\.\d+)?[–-][\d.]+%\)\s*$/,'').replace(/\s+\d+(\.\d+)?[–-][\d.]+%$/,'').trim();
  if(mode==='mc') return `MC ${choice('convSamples1D',cv.convSamples1D)}`.trim();
  if(mode==='grid') return `Grid ${choice('convGrid1D',cv.convGrid1D)}`.trim();
  return mode;
}

// Legend values of a curve {pts, label, method, settings}, by column id
// (multi-line texts, as in Simulation).  lookup: {instrumentName(value),
// instrumentTypeName(value, type), instrumentTypes(value) (number of
// settings, for the selected instrument), optionText(selectId, value)}.
export function legendFields(k,lookup={}){
  const pts=k.pts||[];
  const pos=pts.length ? `${qText(pts)}\nħω=${hwText(pts)} meV` : (k.label||'');
  const si=k.settings?.instrument, cv=k.settings?.convolution;
  // (The approximation of Convolution; files before it was recorded: the
  // one of the curve, else Simulation's.)
  const scheme=[cv?.convMethod1D||k.method||si?.method||'',integrationText(cv,lookup),`Absorption: ${cv?.convAbsorption1D==='on' ? 'on' : 'off'}`].filter(Boolean).join('\n');
  if(!si) return {pos,scheme};
  // Ei and Ef: the fixed one, the other from ħω (a range when ħω moves).
  const e=Number(si.energy), eiFixed=si.energyMode==='Ei fixed';
  const E0=pts[0]?.E??0, E1=pts[pts.length-1]?.E??E0;
  const other=E=>eiFixed ? e-E : e+E;
  const n3=v=>Number.isFinite(v) ? String(Number(v.toFixed(3))) : '?';
  const moving=Math.abs(E1-E0)>1e-9 ? `${n3(other(E0))}~${n3(other(E1))}` : n3(other(E0));
  const fixed=Number.isFinite(e) ? n3(e) : '?';
  let radial3;
  if(si.coll3Type==='radial'){ radial3=k.settings?.derived?.radial3Arcmin; if(!Number.isFinite(radial3)) radial3=radialArcmin(si,E0); }
  const v=String(si.instrument??'');
  const typeName=()=>{
    const t=String(si.instrumentType??''); if(!t) return '';
    const several=lookup.instrumentTypes?.(v);
    if(several!==undefined ? several<=1 : t==='tas') return '';
    return lookup.instrumentTypeName?.(v,t)||t;
  };
  const src={
    value:id=>si[id]===undefined || si[id]===null ? '' : String(si[id]),
    on:id=>yes(si[id]),
    text:id=>lookup.optionText?.(id,si[id])||String(si[id]??'?'),
    instName:()=>v ? (lookup.instrumentName?.(v) || v.replace(/\.json$/i,'').replace(/^\d+_/,'')).replace(/\s*@.*$/,'') : '',
    typeName
  };
  const cells=conditionCells(src,{sense:si.sense===undefined ? '' : readTasSense(si.sense,si.geometry),
    Ei:eiFixed ? fixed : moving,Ef:eiFixed ? moving : fixed,radial3});
  return {pos,...cells,scheme};
}
// One line of the chosen columns (plot trace names).
export function legendLine(fields,cols){
  return cols.map(c=>fields[c.id]).filter(Boolean).map(t=>t.replace(/\n/g,', ')).join('; ');
}
