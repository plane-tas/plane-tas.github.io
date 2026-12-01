// Condition of a calculation as written in the tables of Simulation
// (Resolution comparison) and Convolution (1D legend): one text per column,
// lines separated by "\n".  The same function serves both, so that the two
// tables write a condition the same way.
//
// src: where the settings come from (the page or a saved curve):
//   value(id)   the value of a setting (string; '' when missing),
//   on(id)      a checkbox,
//   text(id)    the shown text of a select (crystals),
//   instName()  the instrument name (without the site after @),
//   typeName()  its setting (TAS, 4-circle, …) when the instrument has
//               several, else ''.
// opt: {sense, Ei, Ef (meV: numbers, or text such as a range),
//       radial3 (the equivalent divergence of a radial 3rd collimator,
//       arcmin; NaN when unknown; undefined when it is not radial),
//       diffraction (no analyzer), angles(tag) (optional: the sample
//       direction [θ, φ] read by the page itself)}.

const num3=v=>{ const n=Number(v); return Number.isFinite(n) ? String(Number(n.toFixed(3))) : '?'; };
const energy=v=>typeof v==='string' ? v : num3(v);
const angle=v=>String(Number(Number(v).toFixed(2)));

export function conditionCells(src,opt={}){
  const raw=id=>String(src.value(id)??'').trim();
  const value=id=>raw(id)==='' ? 'blank' : raw(id);
  // One H or V line: "30′, flat (1)": mosaic (arcmin), focusing (blades).
  const focus=(check,blades,mosaic)=>`${raw(mosaic)||'?'}′, ${src.on(check) ? 'focusing' : 'flat'} (${raw(blades)||'?'})`;
  const sm=src.on('gm1') ? `SM(${value('div1m')})` : null;
  const c3=opt.radial3===undefined ? value('div3h') : `${Number.isFinite(opt.radial3) ? Math.round(opt.radial3) : '?'}(R)`;
  const inst=[src.instName(),src.typeName(),opt.sense].filter(Boolean).join('\n');
  // Sample: shape, size and direction (polar angles from Z and X; a blank
  // entry is the default: cuboid normal 90°, 0°; cylinder axis 0°, 0°).
  const cyl=raw('sampleShape')==='cylinder', tag=cyl ? 'A' : 'N', def=cyl ? [0,0] : [90,0];
  const ang=opt.angles?.(tag) || [`sampleTheta${tag}`,`samplePhi${tag}`].map((id,i)=>{ const v=raw(id)==='' ? NaN : Number(raw(id)); return Number.isFinite(v) ? v : def[i]; });
  const mount=`Mount θ=${angle(ang[0])}°, φ=${angle(ang[1])}°`;
  const sample=cyl
    ? `Cylinder ⌀${value('sampleDcm')}×L${value('sampleHcm')} cm\n${mount}`
    : `Cuboid W${value('sampleVcm')}×H${value('sampleHcm')}×T${value('sampleUcm')} cm\n${mount}`;
  if(opt.diffraction) return {
    inst, sample, ana:'—',
    // (Cooper-Nathans: the mosaics only, no focusing.)
    mono:`${src.text('monoCrystal')}, Ei=${energy(opt.Ei)} meV\nH: ${value('mosMonoH')}′\nV: ${value('mosMonoV')}′`,
    col:`H: ${[sm||value('div1h'),value('div2h'),value('div3h')].join('-')}\nV: ${[sm||value('div1v'),value('div2v'),value('div3v')].join('-')}`
  };
  return {
    inst, sample,
    mono:`${src.text('monoCrystal')}, Ei=${energy(opt.Ei)} meV\nH: ${focus('monoHF','monoHB','mosMonoH')}\nV: ${focus('monoVF','monoVB','mosMonoV')}`,
    ana:`${src.text('anaCrystal')}, Ef=${energy(opt.Ef)} meV\nH: ${focus('anaHF','anaHB','mosAnaH')}\nV: ${focus('anaVF','anaVB','mosAnaV')}`,
    col:`H: ${[sm||value('div1h'),value('div2h'),c3,value('div4h')].join('-')}\nV: ${[sm||value('div1v'),value('div2v'),value('div3v'),value('div4v')].join('-')}`
  };
}
// The columns of the condition, in order (heads as shown).
export const CONDITION_COLUMNS=[['inst','Inst.'],['mono','monochromator'],['sample','sample'],['ana','analyzer'],['col','collimator']];
