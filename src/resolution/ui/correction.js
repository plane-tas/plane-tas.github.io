// Resolution › Correction: absorption of the sample.
// The attenuation coefficient mu = absorption + incoherent scattering (1/cm;
// coherent scattering is left out, as for a single crystal away from Bragg
// reflections) of a formula and density or of the selected CIF/mCIF,
// tabulated against the wavelength (absorption is ∝ 1/v except near
// resonances).  The transmission A of the sample (shape, size and Mount of
// Instrument details) is the average over its volume of
// exp(−mu_i L_in − mu_f L_out).  With Apply, the calculation of Simulation
// and Convolution uses it (collectResolutionBase: geom.absorption):
// Eckold-Sobolev weights the points of the sample (resolution and
// intensity), Cooper-Nathans and Popovici multiply the intensity by A.
// Part of the Resolution tab UI (see ../resolution-ui.js for how the parts are wired).
import {PLOT_FONTS} from '../../core/plot-fonts.js';
import {neutronAbsorptionSummary} from '../../cif/cif-structure.js';

const LAMBDA=Array.from({length:121},(_,i)=>0.4*Math.pow(50,i/120));   // 0.4–20 Å

// Resolution › Correction is not released yet: false hides its tab, and the
// absorption is never used (true shows it).
export const CORRECTION_ENABLED=false;

export function installCorrection(ctx){
  const {deps:{$, calcResolution, num, getSelectedCifStructure, attenuationSummary}, fn}=ctx;
  if(!CORRECTION_ENABLED){
    const tab=$('resolutionTabCorrection');
    if(tab){ tab.hidden=true; tab.classList.add('hidden'); }
    Object.assign(fn,{absorptionForCalculation:()=>null,absorptionDescription:()=>''});
    return;
  }
  $('resolutionTabCorrection')?.closest('.resolution-mode-tabs')?.classList.add('has-correction');
  let cache={key:null,table:null,error:''};

  // The table of mu (1/cm) against lambda (Å) for the material, or null
  // (no material) with the reason in cache.error.
  function materialTable(){
    const src=$('corrSource')?.value==='cif' ? 'cif' : 'formula';
    const structure=src==='cif' ? getSelectedCifStructure?.() : null;
    const formula=String($('corrFormula')?.value??'').trim(), density=String($('corrDensity')?.value??'').trim();
    const key=src==='cif' ? ['cif',structure] : ['formula',formula,density];
    if(cache.key && cache.key.length===key.length && cache.key.every((v,i)=>v===key[i])) return cache.table;
    let table=null, error='';
    try{
      if(src==='cif'){
        if(!structure) throw new Error('Select a CIF/mCIF (Sample).');
        table={lambda:LAMBDA,mu:LAMBDA.map(l=>neutronAbsorptionSummary(structure,l,0).muAttenuationCmInv)};
      }else{
        if(!formula || !density) throw new Error('Enter the formula and the density.');
        if(typeof attenuationSummary!=='function') throw new Error('The attenuation calculation is not available.');
        table={lambda:LAMBDA,mu:LAMBDA.map(l=>attenuationSummary(formula,density,l,0).muAttenuationCmInv)};
      }
      if(table.mu.some(v=>!Number.isFinite(v))) throw new Error('The attenuation could not be calculated for this material.');
    }catch(err){ table=null; error=err?.message||String(err); }
    cache={key,table,error};
    return table;
  }
  // geom.absorption for collectResolutionBase: only with Apply.
  function absorptionForCalculation(){
    if(!$('corrApply')?.checked) return null;
    const t=materialTable();
    return t ? {lambda:t.lambda,mu:t.mu,apply:true} : null;
  }
  Object.assign(fn,{absorptionForCalculation,absorptionDescription});
  // Text of the material for the comparison table and CSV.
  function absorptionDescription(){
    if($('corrSource')?.value==='cif') return 'CIF/mCIF';
    const f=String($('corrFormula')?.value??'').trim(), d=String($('corrDensity')?.value??'').trim();
    return f ? `${f}, ${d} g/cm³` : '';
  }

  const pane=()=>$('resolutionCorrectionPane');
  const visible=()=>{ const p=pane(); return !!p && !p.hidden && !!p.offsetParent; };
  let timer=null;
  function schedule(){ if(!visible()) return; clearTimeout(timer); timer=setTimeout(render,150); }

  const fmt=(v,d=3)=>Number.isFinite(v) ? String(Number(v.toPrecision(d))) : '—';
  function render(){
    const out=$('corrSummary'), plot=$('corrPlot');
    if(!out) return;
    const table=materialTable();
    if(!table){ out.textContent=cache.error; if(plot && window.Plotly) Plotly.purge(plot); return; }
    let base;
    try{ base=fn.collectResolutionBase(); }catch(err){ out.textContent=err?.message||String(err); return; }
    const geomWith=apply=>({...base.geom,absorption:{lambda:table.lambda,mu:table.mu,apply}});
    const calcAt=(c,apply,method=base.approximation.method)=>calcResolution(base.lc,base.rl,base.col,base.mos,base.config,{method},base.focusing,geomWith(apply),c,base.unitMode);
    const point={h:num('h'),k:num('k'),l:num('l'),hw:num('hw')};
    const lines=[];
    try{
      const r=calcAt(point,false), a=r.absorption, en=r.energies;
      lines.push(`μ (absorption + incoherent): ${fmt(a.muI)} cm⁻¹ at Ei = ${fmt(en.Ei,4)} meV, ${fmt(a.muF)} cm⁻¹ at Ef = ${fmt(en.Ef,4)} meV`);
      lines.push(`Transmission A = ${fmt(a.A)} at (${[point.h,point.k,point.l].map(v=>fmt(v,4)).join(', ')}), ħω = ${fmt(point.hw,4)} meV (Simulation point)`);
      if(base.approximation.method==='Eckold-Sobolev'){
        const r1=calcAt(point,true), d0=fn.resolutionFrame(r).display, d1=fn.resolutionFrame(r1).display;
        const w=(k,u)=>`${k}: ${d0[k].toFixed(4)} → ${d1[k].toFixed(4)}${u}`;
        lines.push(`Eckold-Sobolev with absorption (incoherent widths): ${w('E',' meV')}, ${w('U','')}, ${w('V','')}, ${w('W','')} (${base.unitMode==='rlu' ? 'r.l.u.' : 'Å⁻¹'}, as in Simulation)`);
      }else lines.push(`${base.approximation.method}: the resolution is unchanged; the intensity is multiplied by A.`);
    }catch(err){ lines.push(fn.resolutionFailText?.(err?.message).sentence||err?.message||String(err)); }
    out.textContent=lines.join('\n');
    // A against ħω at the Simulation Q.
    if(!plot || !window.Plotly) return;
    const e0=Number($('corrEmin')?.value), e1=Number($('corrEmax')?.value);
    const lo=Number.isFinite(e0) ? e0 : 0, hi=Number.isFinite(e1) && e1>lo ? e1 : lo+10, n=61;
    const E=Array.from({length:n},(_,i)=>lo+(hi-lo)*i/(n-1));
    const A=E.map(hw=>{ try{ return calcAt({...point,hw},false,'Cooper-Nathans').absorption.A; }catch(_e){ return null; } });
    const fonts=PLOT_FONTS;
    Plotly.react(plot,[{x:E,y:A,mode:'lines',line:{color:'#1f5fa8',width:2},name:'A',hovertemplate:'ħω=%{x:.3f} meV<br>A=%{y:.4f}<extra></extra>'}],{
      title:{text:`Transmission at (${[point.h,point.k,point.l].map(v=>fmt(v,4)).join(', ')})`,font:{size:fonts.title}},
      margin:{l:80,r:24,t:56,b:70},showlegend:false,
      xaxis:{title:{text:'ħω (meV)',font:{size:fonts.axis}},tickfont:{size:fonts.tick},range:[lo,hi],showline:true,mirror:true,linecolor:'#586472',zeroline:false,automargin:true},
      yaxis:{title:{text:'Transmission A',font:{size:fonts.axis}},tickfont:{size:fonts.tick},rangemode:'tozero',tickformat:'.3~g',showline:true,mirror:true,linecolor:'#586472',zeroline:false,automargin:true},
      paper_bgcolor:'#fff',plot_bgcolor:'#fff'
    },{responsive:true,displaylogo:false});
  }

  // Redraw when shown and on changes of the inputs it uses (while shown).
  document.addEventListener('plane-tas:correction-shown',()=>requestAnimationFrame(render));
  for(const type of ['input','change']) document.addEventListener(type,e=>{ if(e.target?.closest?.('#resolutionPanel,.sidebar')) schedule(); });
}
