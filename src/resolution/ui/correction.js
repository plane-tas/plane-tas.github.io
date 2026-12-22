// Resolution › Correction: absorption of the sample.
// The attenuation coefficient mu = absorption + incoherent scattering (1/cm;
// coherent scattering is left out, as for a single crystal away from Bragg
// reflections) of a formula and density or of the selected CIF/mCIF,
// tabulated against the wavelength (absorption is ∝ 1/v except near
// resonances).  The transmission A of the sample (shape, size and Mount of
// Instrument details) is the average over its volume of
// exp(−mu_i L_in − mu_f L_out).  Convolution (2D slice / 1D cut, Absorption
// On) uses the material through correctionAbsorption(): Eckold-Sobolev
// weights the points of the sample (resolution and intensity),
// Cooper-Nathans and Popovici multiply the intensity by A.
// 2D slice: A on a (U, V, ħω) box (correction-core.js; workers); 1D cut: A
// along a line of (H, K, L, ħω), each point calculated directly.
// Part of the Resolution tab UI (see ../resolution-ui.js for how the parts are wired).
import {PLOT_FONTS} from '../../core/plot-fonts.js';
import {neutronAbsorptionSummary} from '../../cif/cif-structure.js';
import {absorptionGeometry, transmissionAngles, pointTransmission, inferOutOfPlaneHKL} from '../resolution-core.js';
import {transmissionNodes} from '../transmission.js';
import {planSlice, interpolateSlice, energiesAt, muAtEnergy, nodeAngles} from '../correction-core.js';
import {qeMapTitle} from '../../qe/qe-plot-title.js';
import {fileBaseFromEntry, syncCsvNameTemplate, sampleFileBase} from '../../core/csv-name.js';
import {downloadBlob, downloadText} from '../../core/download.js';
import {bindOncePerRegistry} from '../../core/plot-events.js';
import {parseNumericValue} from '../../app/dom-utils.js';
import {applyWhileTyping} from '../../core/live-entry.js';
import {fmt as fmtC} from '../../convolution/convolution-legend.js';
import {instrumentSettings} from '../../convolution/instrument-settings.js';
import {fitPaneHeight} from '../../convolution/fit-pane-height.js';
import {setOverlayVolume} from '../../qe/qe-dispersion-overlay.js';

const LAMBDA=Array.from({length:121},(_,i)=>0.4*Math.pow(50,i/120));   // 0.4–20 Å
// Limits of the 2D box and the 1D cut, and of the expected time.
const MAX_AB=201, MAX_E=61, MAX_1D=501, MAX_SECONDS=600;
const TITLE_SIZE=18;

// Resolution › Correction: false hides its tab, and the absorption is never
// used (true shows it).
export const CORRECTION_ENABLED=true;
// The material for Convolution: {table} or {error} (null before the tab is
// installed or when it is hidden).
let materialSource=null;
export function correctionAbsorption(){ return materialSource ? materialSource() : null; }
// Sample › Dispersion/Attenuation reads a 2D slice CSV of Correction with
// this: {volume:{A,B,E,I,U,V}, notes, hasSettings}.
let overlayParser=null;
export function parseCorrection2DText(text){
  if(!overlayParser) throw new Error('2D slices of Absorption cannot be read here.');
  return overlayParser(text);
}

export function installCorrection(ctx){
  const {deps:{$, calcResolution, num, getSelectedCifStructure, selectCifFile, attenuationSummary}, fn}=ctx;
  if(!CORRECTION_ENABLED){
    const tab=$('resolutionTabCorrection');
    if(tab){ tab.hidden=true; tab.classList.add('hidden'); }
    return;
  }
  $('resolutionTabCorrection')?.closest('.resolution-mode-tabs')?.classList.add('has-correction');
  let cache={key:null,table:null,error:''};

  // ------------------------------------------------------------ material --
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
        if(!structure) throw new Error('Select a CIF/mCIF.');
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
  materialSource=()=>{ const table=materialTable(); return table ? {table} : {error:cache.error}; };
  // Text of the material for the CSV files.
  function absorptionDescription(){
    if($('corrSource')?.value==='cif') return 'CIF/mCIF';
    const f=String($('corrFormula')?.value??'').trim(), d=String($('corrDensity')?.value??'').trim();
    return f ? `${f}, ${d} g/cm³` : '';
  }

  const fix=(v,d=3)=>String(Number(Number(v).toFixed(d)));
  const pane=()=>$('resolutionCorrectionPane');
  const visible=()=>{ const p=pane(); return !!p && !p.hidden && !!p.offsetParent; };
  const plotly=()=>typeof window!=='undefined' && window.Plotly;

  // ------------------------------------------------------------- 2D box --
  const state={vol:null,run:0,busy:false,workers:null,workersBroken:false,line:null,bench:null,zlim:{min:null,max:null}};
  const numIn=id=>{ const v=Number(String($(id)?.value??'').trim()); return Number.isFinite(v) ? v : NaN; };
  const gridOf=(lo,hi,step,cap)=>{
    if(!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
    if(!(step>0) || hi===lo) return [lo];
    const n=Math.round(Math.abs(hi-lo)/step)+1;
    if(n>cap) return {tooMany:n};
    return n<2 ? [lo] : Array.from({length:n},(_,i)=>lo+(hi-lo)*i/(n-1));
  };
  // The box: grids of a (U), b (V) and ħω, or a message.
  function box(){
    const A=gridOf(numIn('corrUmin'),numIn('corrUmax'),numIn('corrUbin'),MAX_AB);
    const B=gridOf(numIn('corrVmin'),numIn('corrVmax'),numIn('corrVbin'),MAX_AB);
    const E=gridOf(numIn('corrEmin'),numIn('corrEmax'),numIn('corrEbin'),MAX_E);
    if(!A || !B || !E) return {error:'Enter min, max and bin of U, V and ħω.'};
    if(A.tooMany || B.tooMany) return {error:`At most ${MAX_AB} points along U and V (now ${Math.max(A.tooMany||0,B.tooMany||0)}).`};
    if(E.tooMany) return {error:`At most ${MAX_E} points along ħω (now ${E.tooMany}).`};
    return {A,B,E};
  }
  // Texts as in Convolution: a vector "(1,0,0)" (column heads) and points
  // with symbols "(H, 0, 0)", "(ξ+1, −ξ+1, −2)" (axis titles).
  const vecText=v=>`(${v.map(x=>fmtC(Number(Number(x).toFixed(4)),4).replace(/^-/,'−')).join(',')})`;
  function correctionTermsText(pairs){
    const parts=[]; let c0=0;
    for(const [c,symbol] of pairs){
      if(Math.abs(c)<1e-9) continue;
      if(typeof symbol==='number'){ c0+=c*symbol; continue; }
      const mag=Math.abs(c);
      parts.push({neg:c<0,text:`${Math.abs(mag-1)<1e-9 ? '' : fmtC(mag)}${symbol}`});
    }
    if(Math.abs(c0)>1e-9 || !parts.length) parts.push({neg:c0<-1e-9,text:fmtC(Math.abs(c0))});
    return parts.map((t,i)=>`${t.neg ? '−' : (i ? '+' : '')}${t.text}`).join('');
  }
  const pointText=(U,V,su,sv)=>`(${[0,1,2].map(i=>correctionTermsText([[U[i],su],[V[i],sv]])).join(', ')})`;
  // Names of the plane coordinates (as in Convolution): a takes the name of
  // a component that only U changes, b of one that only V changes; else
  // ξ and η.
  function correctionPlaneSymbols(U,V){
    const names=['H','K','L'];
    let u=null, v=null;
    for(let i=0;i<3;i++){ if(u===null && Math.abs(U[i])>1e-12 && Math.abs(V[i])<1e-12) u=names[i]; if(v===null && Math.abs(V[i])>1e-12 && Math.abs(U[i])<1e-12) v=names[i]; }
    return u && v && u!==v ? {u,v} : {u:'ξ',v:'η'};
  }
  // Everything a run needs: base, geometry, material, box.
  function prepare(){
    const table=materialTable();
    if(!table) throw new Error(cache.error);
    const base=fn.collectResolutionBase();
    const G=absorptionGeometry(base.lc,base.rl,base.config,base.geom);
    const bx=box(); if(bx.error) throw new Error(bx.error);
    const U=base.lc.sv1.map(Number), V=base.lc.sv2.map(Number);
    const pts=[];
    for(const b of bx.B) for(const a of bx.A) pts.push(U.map((x,i)=>a*x+b*V[i]));
    return {base,G,table,...bx,U,V,pts};
  }
  // Time per node (ms) for this sample and material: a few nodes, measured.
  function benchMs(P){
    const hw=P.E[Math.floor(P.E.length/2)], {Ei,Ef}=energiesAt(P.base.config,hw);
    const key=JSON.stringify([P.G.sample,P.G.sign,P.table.mu[60],Ei,Ef]);
    // Kept per key (2D slice and 1D cut usually differ: their ħω).
    if(!state.bench) state.bench=new Map();
    if(state.bench.has(key)) return state.bench.get(key);
    const muI=muAtEnergy(P.table,Ei)*100, muF=muAtEnergy(P.table,Ef)*100;
    const nodes=[[15,30],[105,60],[200,95],[290,140],[60,170]];
    // Repeated for at least 60 ms (the first passes are slower: the browser
    // compiles the code); the last pass counts.
    let ms=Infinity;
    transmissionNodes(P.G.sample,muI,muF,P.G.sign,[nodes[0]]);   // warm-up (not counted)
    for(const t0=performance.now();;){
      const t1=performance.now(); transmissionNodes(P.G.sample,muI,muF,P.G.sign,nodes);
      ms=Math.min(ms,(performance.now()-t1)/nodes.length);
      if(performance.now()-t0>60) break;
    }
    ms=Math.max(0.005,ms);
    if(state.bench.size>8) state.bench.clear();
    state.bench.set(key,ms);
    return ms;
  }
  const workerCount=()=>Math.max(1,Math.min(32,Math.floor((Number(navigator.hardwareConcurrency)||4)/2)));
  const timeText=s=>s<1 ? '< 1 s' : s<90 ? `~${Math.round(s)} s` : `~${Math.round(s/60)} min`;
  // Expected time: the nodes of the box (counted on all points of at most
  // 5 ħω, scaled to all of them) times the measured time per node, over
  // the threads.  (Counting on every 2nd point gave far too few nodes for a
  // coarse box: neighbouring points share their table nodes.)
  function estimateCorrection2D(){
    const el=$('corrEstimate2D'); if(!el) return null;
    try{
      const P=prepare();
      const nE=P.E.length, m=Math.min(5,nE);
      const pick=[...new Set(Array.from({length:m},(_,i)=>Math.round(m>1 ? i*(nE-1)/(m-1) : (nE-1)/2)))];
      let n=0;
      for(const k of pick){ const {Ei,Ef}=energiesAt(P.base.config,P.E[k]); n+=planSlice(P.G.UB,P.G.sign,P.pts,Ei,Ef).nodes.size; }
      n*=nE/pick.length;
      // A vertical cylinder needs one value per tt only.
      const round=P.G.sample.shape==='cylinder' && Math.abs(Math.abs(P.G.sample.axis[2])-1)<1e-12;
      if(round) n=Math.min(n,P.E.length*73);
      const s=n*benchMs(P)/1000/(state.workersBroken ? 1 : workerCount());
      el.textContent=`Estimated time: ${timeText(s)}`;
      return s;
    }catch(err){ el.textContent=err?.message||String(err); return null; }
  }
  let estTimer=null;
  const scheduleEstimate=()=>{ clearTimeout(estTimer); estTimer=setTimeout(()=>{ if(visible()){ estimateCorrection2D(); estimateCorrection1D(); } },400); };

  function getCorrectionWorkers(){
    if(state.workers || state.workersBroken || typeof Worker==='undefined') return state.workers;
    try{ state.workers=Array.from({length:workerCount()},()=>new Worker(new URL('../correction-worker.js',import.meta.url),{type:'module'})); }
    catch(_e){ state.workersBroken=true; state.workers=null; }
    return state.workers;
  }
  function killCorrectionWorkers(){ state.workers?.forEach(w=>w.terminate()); state.workers=null; }
  // Run the node jobs (short chunks of nodes) on the workers, or on the
  // page.  ctl.stop() ends the run at once: the threads are terminated (a
  // new run starts new ones), not left to finish their chunk.
  function runCorrectionJobs(jobs,onDone,isStopped,ctl){
    const ws=getCorrectionWorkers();
    if(!ws){
      return new Promise((resolve,reject)=>{
        let k=0, over=false;
        ctl.stop=()=>{ if(!over){ over=true; reject(new Error('Stopped')); } };
        const step=()=>{
          if(over) return;
          if(isStopped()){ ctl.stop(); return; }
          if(k>=jobs.length){ over=true; resolve(); return; }
          const j=jobs[k];
          try{ onDone(k,transmissionNodes(j.sample,j.muI,j.muF,j.sign,j.nodes.map(nodeAngles))); }catch(err){ over=true; reject(err); return; }
          k++; setTimeout(step,0);
        };
        step();
      });
    }
    return new Promise((resolve,reject)=>{
      let next=0, pending=0, over=false;
      const end=(f,a)=>{ if(over) return; over=true; f(a); };
      ctl.stop=()=>{ if(over) return; killCorrectionWorkers(); end(reject,new Error('Stopped')); };
      const give=w=>{
        if(over) return;
        if(isStopped()){ ctl.stop(); return; }
        if(next>=jobs.length){ if(!pending) end(resolve); return; }
        const id=next++; pending++;
        w.postMessage({...jobs[id],id});
      };
      for(const w of ws){
        w.onmessage=ev=>{
          if(over) return;
          const m=ev.data; pending--;
          if(m.error){ killCorrectionWorkers(); end(reject,new Error(m.error)); return; }
          try{ onDone(m.id,m.values); }catch(err){ killCorrectionWorkers(); end(reject,err); return; }
          give(w);
        };
        w.onerror=ev=>{ ev.preventDefault?.(); if(over) return; state.workersBroken=true; killCorrectionWorkers(); end(reject,Object.assign(new Error('The calculation threads could not start.'),{workerFailed:true})); };
      }
      if(!jobs.length){ end(resolve); return; }
      ws.forEach(give);
    });
  }
  function setCorrectionRunning(id,on){
    const b=$(id); if(!b) return;
    b.textContent=on ? 'Stop' : 'Calculate';
    b.classList.toggle('convolution-stop',on);
  }
  function setCorrectionProgress(id,frac){
    const el=$(id); if(!el) return;
    const p=Math.max(0,Math.min(100,Math.round(100*frac)));
    el.textContent=`${p} %`; el.style.setProperty('--conv-progress',`${p}%`); el.classList.add('convolution-progress-on');
  }
  function correctionMessage(id,text){ const el=$(id); if(!el) return; el.textContent=text; el.classList.remove('convolution-progress-on'); }

  // Select CIF/mCIF (next to Input mode, as in Neutron Attenuation): the CIF of
  // the whole page (Sample). A file that cannot be read is said in the
  // message line of the open view, in this tab.
  $('corrCifSelectButton')?.addEventListener('click',()=>$('corrCifFileInput')?.click());
  $('corrCifFileInput')?.addEventListener('change',async()=>{
    const input=$('corrCifFileInput'), file=input?.files?.[0];
    if(!file) return;
    try{ await selectCifFile?.(file); }
    catch(err){ correctionMessage($('corrPane1D')?.hidden===false ? 'corrMessage1D' : 'corrMessage2D',`${file.name}: ${err?.message||err}`); }
    finally{ if(input) input.value=''; }
  });

  async function calculateCorrection2D(){
    if(state.busy){ state.run++; state.stop2D?.(); return; }
    let P;
    try{ P=prepare(); }catch(err){ correctionMessage('corrMessage2D',err?.message||String(err)); return; }
    const s=estimateCorrection2D();
    if(s!==null && s>MAX_SECONDS){ correctionMessage('corrMessage2D',`Too long (more than ${MAX_SECONDS/60} min): fewer points or a smaller range.`); return; }
    const run=++state.run; state.busy=true; setCorrectionRunning('corrCalculate2D',true); setCorrectionProgress('corrMessage2D',0);
    const nA=P.A.length, nB=P.B.length, nE=P.E.length;
    const I=new Float64Array(nA*nB*nE).fill(NaN);
    // Each ħω is cut into chunks of about 0.25 s, so that the progress
    // moves and the threads share the work evenly.
    const chunk=Math.max(1,Math.min(2000,Math.round(250/benchMs(P))));
    const plans=[], jobs=[];
    P.E.forEach((hw,k)=>{
      const {Ei,Ef}=energiesAt(P.base.config,hw), plan=planSlice(P.G.UB,P.G.sign,P.pts,Ei,Ef), nodes=[...plan.nodes];
      plans.push({plan,map:new Map(),left:0});
      const muI=muAtEnergy(P.table,Ei)*100, muF=muAtEnergy(P.table,Ef)*100;
      for(let i=0;i<nodes.length;i+=chunk){ jobs.push({slice:k,sample:P.G.sample,sign:P.G.sign,muI,muF,nodes:nodes.slice(i,i+chunk)}); plans[k].left++; }
      if(!nodes.length){ const a=interpolateSlice(plan,plans[k].map); for(let p=0;p<a.length;p++) I[p*nE+k]=a[p]; }
    });
    const total=jobs.reduce((s,j)=>s+j.nodes.length,0)||1;
    let done=0;
    try{
      const go=()=>{
        done=0; plans.forEach(s=>{ s.map.clear(); s.got=0; });
        const ctl={}; state.stop2D=()=>ctl.stop?.();
        return runCorrectionJobs(jobs,(id,values)=>{
          const j=jobs[id], s=plans[j.slice];
          j.nodes.forEach((n,i)=>s.map.set(n,values[i]));
          if(++s.got===s.left){ const a=interpolateSlice(s.plan,s.map); for(let p=0;p<a.length;p++) I[p*nE+j.slice]=a[p]; s.map.clear(); }
          done+=j.nodes.length; setCorrectionProgress('corrMessage2D',done/total);
        },()=>state.run!==run,ctl);
      };
      try{ await go(); }catch(err){ if(err.workerFailed) await go(); else throw err; }
      state.vol={A:P.A,B:P.B,E:P.E,I,U:P.U,V:P.V,base:P.base,material:absorptionDescription(),rev:(state.vol?.rev||0)+1,
        settings:snapshot('2D')};
      setCorrectionLoaded('2D','');
      state.zlim={min:null,max:null}; state.zInUse=null;
      correctionMessage('corrMessage2D','Completed');
      setupCorrectionSliders(); drawCorrectionMaps();
      $('corrDownload2D').disabled=false; $('corrSaveFigure2D').disabled=false; $('corrSetQE2D').disabled=false;
    }catch(err){
      correctionMessage('corrMessage2D',err?.message==='Stopped' ? 'Stopped' : (err?.message||String(err)));
    }finally{
      state.busy=false; state.stop2D=null; setCorrectionRunning('corrCalculate2D',false); calcButtons();
    }
  }

  // --------------------------------------------------------------- maps --
  const nearest=(arr,v)=>{ let k=0; for(let i=1;i<arr.length;i++) if(Math.abs(arr[i]-v)<Math.abs(arr[k]-v)) k=i; return k; };
  function setupCorrectionSliders(){
    const vol=state.vol;
    for(const [key,arr] of [['U',vol.A],['V',vol.B],['E',vol.E]]){
      const s=$(`corrSlider${key}`), input=$(`corrValue${key}`);
      s.min='0'; s.max=String(arr.length-1); s.step='1'; s.disabled=arr.length<2;
      const want=Number(input.value);
      s.value=String(Number.isFinite(want) && input.value!=='' ? nearest(arr,want) : Math.floor((arr.length-1)/2));
      input.value=fix(arr[Number(s.value)],4);
    }
    const sym=correctionPlaneSymbols(vol.U,vol.V);
    $('corrSliderULabel').textContent=sym.u; $('corrSliderVLabel').textContent=sym.v;
    $('corrLineULabel').textContent=sym.u; $('corrLineVLabel').textContent=sym.v;
  }
  // Oblique U and V: the U–V map in its true shape (x along U, y normal to
  // it in the plane, Å⁻¹), sampled from the (a, b) grid (nearest point).
  function oblique(vol){
    if(vol._obl!==undefined) return vol._obl;
    vol._obl=null;
    const st=[vol.base.rl.astar,vol.base.rl.bstar,vol.base.rl.cstar];
    const q=h=>[0,1,2].map(j=>h[0]*st[0][j]+h[1]*st[1][j]+h[2]*st[2][j]);
    const qU=q(vol.U), qV=q(vol.V), nu=Math.hypot(...qU), nv=Math.hypot(...qV);
    const c=(qU[0]*qV[0]+qU[1]*qV[1]+qU[2]*qV[2])/(nu*nv);
    if(!(Math.abs(c)>1e-6 && Math.abs(c)<1-1e-9)) return null;
    const ux=nu, vx=nv*c, vy=nv*Math.sqrt(1-c*c);
    const toXY=(a,b)=>[ux*a+vx*b,vy*b], toAB=(x,y)=>[(x-vx*y/vy)/ux,y/vy];
    const {A,B}=vol, cs=[[A[0],B[0]],[A[A.length-1],B[0]],[A[0],B[B.length-1]],[A[A.length-1],B[B.length-1]]].map(p=>toXY(...p));
    const x0=Math.min(...cs.map(p=>p[0])), x1=Math.max(...cs.map(p=>p[0])), y0=Math.min(...cs.map(p=>p[1])), y1=Math.max(...cs.map(p=>p[1]));
    const d=Math.min(A.length>1 ? Math.abs(A[1]-A[0])*ux : Infinity, B.length>1 ? Math.abs(B[1]-B[0])*vy : Infinity);
    const nx=Math.max(2,Math.min(800,Math.ceil((x1-x0)/d)+1)), ny=Math.max(2,Math.min(800,Math.ceil((y1-y0)/d)+1));
    vol._obl={toXY,toAB,x0,x1,y0,y1,xs:Array.from({length:nx},(_,i)=>x0+(x1-x0)*i/(nx-1)),ys:Array.from({length:ny},(_,j)=>y0+(y1-y0)*j/(ny-1)),ux,vy};
    return vol._obl;
  }
  // Colour scale: the smallest and largest T of the box (shown in the
  // entries), unless set there; with log the lower end is at most six
  // decades below the largest.
  function colourRange(I,log){
    let lo=Infinity, hi=-Infinity;
    for(const v of I){ if(!Number.isFinite(v)) continue; if(log && !(v>0)) continue; if(v<lo) lo=v; if(v>hi) hi=v; }
    if(!(hi>=lo)) return [0,1];
    if(log) lo=Math.max(lo,hi*1e-6);
    return [lo,hi];
  }
  function showCorrectionZRange(){
    const log=!!$('corrLog2D')?.checked, def=log ? ['1e-4','1'] : ['0','1'];
    ['min','max'].forEach((end,i)=>{
      const el=$(`corrZ${end}`); if(!el || document.activeElement===el) return;
      const v=state.zInUse ? state.zInUse[end] : state.zlim[end];
      el.value=v===null || v===undefined || !Number.isFinite(v) || (log && !(v>0)) ? def[i] : String(Number(v.toPrecision(3)));
    });
  }
  function drawCorrectionMaps(){
    const vol=state.vol; if(!vol || !plotly()) return;
    const {A,B,E,I}=vol, nA=A.length, nE=E.length;
    const ia=Number($('corrSliderU').value)||0, ib=Number($('corrSliderV').value)||0, ie=Number($('corrSliderE').value)||0;
    const at=(a,b,e)=>I[(b*nA+a)*nE+e];
    const log=!!$('corrLog2D')?.checked;
    const auto=colourRange(I,log);
    let zmin=state.zlim.min ?? auto[0], zmax0=state.zlim.max ?? auto[1];
    if(log && !(zmin>0)) zmin=auto[0];
    if(log && !(zmax0>0)) zmax0=auto[1];
    const zmax=zmax0>zmin ? zmax0 : (log ? zmin*10 : zmin+Math.max(1e-12,Math.abs(zmin)*1e-6));
    const lo=log ? Math.log10(zmin) : zmin, hi=log ? Math.log10(zmax) : zmax;
    const toC=v=>!Number.isFinite(v) ? null : log ? (v>zmin ? Math.log10(v) : lo) : v;
    state.zInUse={min:zmin,max:zmax}; showCorrectionZRange();
    const tick=v=>{ const p=Number(v.toPrecision(3)); return log && p>0 && p<1e-3 ? p.toExponential().replace('e+','e') : String(p); };
    let vals=Array.from({length:5},(_,i)=>lo+(hi-lo)*i/4);
    if(log && hi-lo>=2){ vals=[]; for(let d=Math.ceil(lo-1e-9);d<=hi+1e-9;d++) vals.push(d); }
    const hoverA=v=>Number.isFinite(v) ? `<br>T = ${v.toPrecision(4)}` : '';
    const heat=(x,y,z,xl,yl,cd=null)=>({type:'heatmap',x,y,z:z.map(r=>r.map(toC)),customdata:cd||z.map(r=>r.map(hoverA)),colorscale:'Viridis',zauto:false,zmin:lo,zmax:hi,
      colorbar:{thickness:14,len:0.9,outlinewidth:0,tickfont:{size:PLOT_FONTS.tick},tickmode:'array',tickvals:vals,ticktext:vals.map(v=>tick(log ? 10**v : v))},
      hovertemplate:`${xl} = %{x:.4f}<br>${yl} = %{y:.3f}%{customdata}<extra></extra>`});
    const sym=correctionPlaneSymbols(vol.U,vol.V);
    const ins=$('instrument'), name=ins ? [...ins.options].find(o=>o.value===ins.value)?.textContent||'' : '';
    const cfg=vol.base.config, Efix=cfg.energy_mode==='Ei fixed' ? cfg.Ei : cfg.Ef;
    const head=qeMapTitle({inst:{name},energyMode:cfg.energy_mode,Ei:Efix,Ef:Efix});
    const frame={showline:true,mirror:true,linecolor:'#555',linewidth:1.2,ticks:'outside',zeroline:false};
    const layout=(title,xl,yl,x,y,id)=>({font:{size:PLOT_FONTS.tick},uirevision:`${id}-${vol.rev}`,
      title:{text:head ? `${head}<br>${title}` : title,font:{size:TITLE_SIZE},x:0.5,xanchor:'center'},
      margin:{l:70,r:10,t:head ? 62 : 40,b:60},showlegend:false,
      xaxis:{...frame,title:{text:xl,font:{size:PLOT_FONTS.axis}},range:[x[0],x[x.length-1]]},
      yaxis:{...frame,title:{text:yl,font:{size:PLOT_FONTS.axis}},range:[y[0],y[y.length-1]]}});
    const dash=(x0,x1,y0,y1)=>({type:'line',x0,x1,y0,y1,line:{color:'rgba(255,255,255,0.8)',width:1,dash:'dash'}});
    const e3='ħω (meV)', cfgP={responsive:true,displaylogo:false,doubleClick:'autosize'};
    const zEU=E.map((_,e)=>A.map((_,a)=>at(a,ib,e))), zEV=E.map((_,e)=>B.map((_,b)=>at(ia,b,e))), zUV=B.map((_,b)=>A.map((_,a)=>at(a,b,ie)));
    const sV=`${sym.v} = ${fix(B[ib],3)}`, sU=`${sym.u} = ${fix(A[ia],3)}`, sE=`ħω = ${fix(E[ie],3)} meV`;
    // Slider positions as dashed lines (Show › line).
    const onU=$('corrLineU')?.checked!==false, onV=$('corrLineV')?.checked!==false, onE=$('corrLineE')?.checked!==false;
    Plotly.react('corrMapEU',[heat(A,E,zEU,sym.u,'ħω')],{...layout(`ħω–${sym.u} at ${sV}`,pointText(vol.U,vol.V,sym.u,B[ib]),e3,A,E,'corrMapEU'),
      shapes:[onE&&dash(A[0],A[nA-1],E[ie],E[ie]),onU&&dash(A[ia],A[ia],E[0],E[nE-1])].filter(Boolean)},cfgP);
    Plotly.react('corrMapEV',[heat(B,E,zEV,sym.v,'ħω')],{...layout(`ħω–${sym.v} at ${sU}`,pointText(vol.U,vol.V,A[ia],sym.v),e3,B,E,'corrMapEV'),
      shapes:[onE&&dash(B[0],B[B.length-1],E[ie],E[ie]),onV&&dash(B[ib],B[ib],E[0],E[nE-1])].filter(Boolean)},cfgP);
    const obl=oblique(vol), tUV=`${pointText(vol.U,vol.V,sym.u,sym.v)} at ${sE}`;
    if(!obl){
      Plotly.react('corrMapUV',[heat(A,B,zUV,sym.u,sym.v)],{...layout(tUV,pointText(vol.U,vol.V,sym.u,0),pointText(vol.U,vol.V,0,sym.v),A,B,'corrMapUV'),
        shapes:[onU&&dash(A[ia],A[ia],B[0],B[B.length-1]),onV&&dash(A[0],A[nA-1],B[ib],B[ib])].filter(Boolean)},cfgP);
    }else{
      const da=nA>1 ? A[1]-A[0] : 1, db=B.length>1 ? B[1]-B[0] : 1, z=[], cd=[];
      for(const y of obl.ys){
        const zr=[], cr=[];
        for(const x of obl.xs){
          const [a,b]=obl.toAB(x,y), ja=Math.round((a-A[0])/da), jb=Math.round((b-B[0])/db);
          const v=ja>=0 && ja<nA && jb>=0 && jb<B.length ? at(ja,jb,ie) : NaN;
          zr.push(v); cr.push([hoverA(v),a,b]);
        }
        z.push(zr); cd.push(cr);
      }
      const tr=heat(obl.xs,obl.ys,z,sym.u,sym.v,cd);
      tr.hovertemplate=`${sym.u} = %{customdata[1]:.4f}<br>${sym.v} = %{customdata[2]:.4f}%{customdata[0]}<extra></extra>`;
      const lay=layout(tUV,pointText(vol.U,vol.V,sym.u,0),pointText(vol.U,vol.V,0,sym.v),[obl.x0,obl.x1],[obl.y0,obl.y1],'corrMapUV');
      lay.yaxis={...lay.yaxis,scaleanchor:'x',scaleratio:1,constrain:'domain'}; lay.xaxis.constrain='domain';
      const seg=(a0,b0,a1,b1)=>{ const [x0,y0]=obl.toXY(a0,b0), [x1,y1]=obl.toXY(a1,b1); return dash(x0,x1,y0,y1); };
      lay.shapes=[onU&&seg(A[ia],B[0],A[ia],B[B.length-1]),onV&&seg(A[0],B[ib],A[nA-1],B[ib])].filter(Boolean);
      Plotly.react('corrMapUV',[tr],lay,cfgP);
    }
    // Double-click: back to the calculated range.
    for(const [id,x,y] of [['corrMapEU',A,E],['corrMapEV',B,E],['corrMapUV',obl ? [obl.x0,obl.x1] : A,obl ? [obl.y0,obl.y1] : B]]){
      const el=$(id); if(!el) continue;
      el._corrRange={x:[x[0],x[x.length-1]],y:[y[0],y[y.length-1]]};
      bindOncePerRegistry(el,'_corrRangeBound',()=>el.on('plotly_relayout',ev=>{
        if(!ev || !(ev['xaxis.autorange'] || ev['yaxis.autorange']) || !el._corrRange) return;
        Plotly.relayout(el,{'xaxis.range':el._corrRange.x.slice(),'yaxis.range':el._corrRange.y.slice()});
      }));
    }
  }
  function download2D(){
    const vol=state.vol; if(!vol) return;
    const {A,B,E,I,U,V}=vol, nA=A.length, nE=E.length, cfg=vol.base.config, g=vol.base.geom;
    const lines=[
      `# PLANE-TAS transmission of the sample (Resolution › Absorption, 2D slice)`,
      `# material: ${vol.material}; mu = absorption + incoherent; transmission T = (1/V) ∫ exp(−mu_i L_in − mu_f L_out) dV (uniform illumination)`,
      `# ${cfg.energy_mode}, ${cfg.energy_mode==='Ei fixed' ? `Ei = ${cfg.Ei}` : `Ef = ${cfg.Ef}`} meV, sense ${cfg.sign_config}; U = ${vecText(U)}, V = ${vecText(V)}`,
      `# sample: ${g.sample_shape==='box' ? `cuboid W ${g.sample_v*100} × H ${g.sample_height*100} × T ${g.sample_u*100} cm, Mount θ, φ = ${(g.sample_normal_angles||[]).join(', ')} deg` : `cylinder D ${g.sample_diameter*100} × L ${g.sample_height*100} cm, Mount θ, φ = ${(g.sample_axis_angles||[]).join(', ')} deg`}`,
      `# blank transmission: not reachable (the scattering triangle does not close)`,
      ...settingsLines(vol.settings),
      'H,K,L,hw_meV,transmission'
    ];
    for(let b=0;b<B.length;b++) for(let a=0;a<nA;a++){
      const h=U.map((x,i)=>A[a]*x+B[b]*V[i]);
      for(let e=0;e<nE;e++){ const v=I[(b*nA+a)*nE+e]; lines.push([...h.map(x=>fix(x,6)),fix(E[e],6),Number.isFinite(v) ? v.toPrecision(6) : ''].join(',')); }
    }
    downloadText(lines.join('\n')+'\n',`${fileBaseFromEntry($('corrCsvName2D'),autoName('2d'))}.csv`,'text/csv;charset=utf-8');
  }
  async function saveFigure(ids,nameId,auto){
    if(!plotly()) return;
    const plots=ids.map(id=>$(id)).filter(el=>el?._fullLayout && el.offsetParent!==null);
    if(!plots.length) return;
    const S=2, rects=plots.map(el=>el.getBoundingClientRect());
    const x0=Math.min(...rects.map(r=>r.left)), y0=Math.min(...rects.map(r=>r.top));
    const W=Math.ceil(Math.max(...rects.map(r=>r.right))-x0), H=Math.ceil(Math.max(...rects.map(r=>r.bottom))-y0);
    const cv=document.createElement('canvas'); cv.width=W*S; cv.height=H*S;
    const c2=cv.getContext('2d'); c2.scale(S,S); c2.fillStyle='#fff'; c2.fillRect(0,0,W,H);
    const load=src=>new Promise((res,rej)=>{ const im=new Image(); im.onload=()=>res(im); im.onerror=rej; im.src=src; });
    for(let i=0;i<plots.length;i++){
      const r=rects[i], url=await Plotly.toImage(plots[i],{format:'png',width:Math.round(r.width),height:Math.round(r.height),scale:S});
      c2.drawImage(await load(url),r.left-x0,r.top-y0,r.width,r.height);
    }
    const blob=await new Promise(res=>cv.toBlob(res,'image/png'));
    if(blob) downloadBlob(blob,`${fileBaseFromEntry($(nameId),auto)}.png`);
  }

  // --------------------------------------------------------------- 1D cut --
  const pointIn=k=>['H','K','L','E'].map(c=>Number(parseNumericValue($(`corr${c}${k}`)?.value)));
  function correctionLine(){
    const p0=pointIn(0), p1=pointIn(1), n=Math.round(numIn('corrPoints1D'));
    if([...p0,...p1].some(v=>!Number.isFinite(v))) return {error:'Enter the initial and final H, K, L and ħω.'};
    if(!(n>=2) || n>MAX_1D) return {error:`Points: 2 to ${MAX_1D}.`};
    return {p0,p1,n,pts:Array.from({length:n},(_,i)=>p0.map((v,j)=>v+(p1[j]-v)*i/(n-1)))};
  }
  function estimateCorrection1D(){
    const el=$('corrEstimate1D'); if(!el) return null;
    try{
      const L=correctionLine(); if(L.error) throw new Error(L.error);
      const P=prepare1D();
      const s=L.n*benchMs({...P,E:[L.pts[Math.floor(L.n/2)][3]]})/1000;
      el.textContent=`Estimated time: ${timeText(s)}`;
      return s;
    }catch(err){ el.textContent=err?.message||String(err); return null; }
  }
  function prepare1D(){
    const table=materialTable(); if(!table) throw new Error(cache.error);
    const base=fn.collectResolutionBase();
    return {base,table,G:absorptionGeometry(base.lc,base.rl,base.config,base.geom)};
  }
  async function calculateCorrection1D(){
    if(state.busy1D){ state.run1D=(state.run1D||0)+1; return; }
    let P, L;
    try{ P=prepare1D(); L=correctionLine(); if(L.error) throw new Error(L.error); }catch(err){ correctionMessage('corrMessage1D',err?.message||String(err)); return; }
    const run=state.run1D=(state.run1D||0)+1; state.busy1D=true; setCorrectionRunning('corrCalculate1D',true); setCorrectionProgress('corrMessage1D',0);
    const rows=[]; let tick=performance.now();
    try{
      for(let i=0;i<L.n;i++){
        if(state.run1D!==run) throw new Error('Stopped');
        const [h,k,l,hw]=L.pts[i], {Ei,Ef}=energiesAt(P.base.config,hw);
        const a=transmissionAngles(P.G.UB,[h,k,l],Ei,Ef,P.G.sign);
        const muI=Ei>0 ? muAtEnergy(P.table,Ei) : NaN, muF=Ef>0 ? muAtEnergy(P.table,Ef) : NaN;
        const A=a ? pointTransmission(P.G.sample,a.psi,a.tt,P.G.sign,muI,muF) : NaN;
        rows.push({h,k,l,hw,Ei,Ef,tt:a ? a.tt : NaN,muI,muF,A});
        if(performance.now()-tick>40 || i===L.n-1){ setCorrectionProgress('corrMessage1D',(i+1)/L.n); await new Promise(r=>setTimeout(r,0)); tick=performance.now(); }
      }
      state.line={rows,L,material:absorptionDescription(),base:P.base,settings:snapshot('1D')};
      setCorrectionLoaded('1D','');
      correctionMessage('corrMessage1D','Completed');
      draw1D();
      $('corrDownload1D').disabled=false; $('corrSaveFigure1D').disabled=false;
    }catch(err){ correctionMessage('corrMessage1D',err?.message==='Stopped' ? 'Stopped' : (err?.message||String(err))); }
    finally{ state.busy1D=false; setCorrectionRunning('corrCalculate1D',false); calcButtons(); }
  }
  // x of the cut: the variable that changes most (ħω, else H, K or L).
  function lineAxis(L){
    const names=['H','K','L','ħω (meV)'], d=L.p1.map((v,i)=>Math.abs(v-L.p0[i]));
    const i=d[3]>1e-12 && d.slice(0,3).every(x=>x<1e-12) ? 3 : d.slice(0,3).indexOf(Math.max(...d.slice(0,3)));
    return {i,name:names[i]};
  }
  function draw1D(){
    const S=state.line; if(!S || !plotly()) return;
    const ax=lineAxis(S.L), log=!!$('corrLog1D')?.checked;
    const x=S.rows.map(r=>[r.h,r.k,r.l,r.hw][ax.i]), y=S.rows.map(r=>Number.isFinite(r.A) && (!log || r.A>0) ? r.A : null);
    const cd=S.rows.map(r=>[r.h,r.k,r.l,r.hw,r.tt]);
    const pt=p=>`(${p.slice(0,3).map(v=>fix(v,3)).join(', ')}), ${fix(p[3],3)} meV`;
    const ins=$('instrument'), name=ins ? [...ins.options].find(o=>o.value===ins.value)?.textContent||'' : '';
    const cfg=S.base.config, Efix=cfg.energy_mode==='Ei fixed' ? cfg.Ei : cfg.Ef;
    const head=qeMapTitle({inst:{name},energyMode:cfg.energy_mode,Ei:Efix,Ef:Efix});
    const frame={showline:true,mirror:true,linecolor:'#555',linewidth:1.2,ticks:'outside',zeroline:false};
    // 0 to 1 as the maps (log: the smallest transmission to 1); the points at
    // the ends are not clipped.
    const pos=y.filter(v=>v>0), lo=pos.length ? Math.min(...pos) : 0.1;
    const yRange=log ? [Math.log10(lo<1 ? Math.max(lo,1e-6) : 0.1),0] : [0,1];
    Plotly.react('corrPlot1D',[{x,y,customdata:cd,mode:'lines+markers',line:{color:'#1f5fa8',width:2},marker:{size:5},cliponaxis:false,
      hovertemplate:'(%{customdata[0]:.3f}, %{customdata[1]:.3f}, %{customdata[2]:.3f}), ħω = %{customdata[3]:.3f} meV<br>2θ = %{customdata[4]:.2f}°<br>T = %{y:.4g}<extra></extra>'}],
      {font:{size:PLOT_FONTS.tick},showlegend:false,margin:{l:80,r:20,t:head ? 62 : 40,b:60},
       title:{text:`${head ? head+'<br>' : ''}${pt(S.L.p0)} → ${pt(S.L.p1)}`,font:{size:TITLE_SIZE},x:0.5,xanchor:'center'},
       xaxis:{...frame,title:{text:ax.name,font:{size:PLOT_FONTS.axis}}},
       yaxis:{...frame,title:{text:'Transmission',font:{size:PLOT_FONTS.axis}},type:log ? 'log' : 'linear',range:yRange,exponentformat:'power'}},
      {responsive:true,displaylogo:false});
  }
  function download1D(){
    const S=state.line; if(!S) return;
    const cfg=S.base.config;
    const lines=[
      `# PLANE-TAS transmission of the sample (Resolution › Absorption, 1D cut)`,
      `# material: ${S.material}; mu = absorption + incoherent (1/cm); transmission T = (1/V) ∫ exp(−mu_i L_in − mu_f L_out) dV (uniform illumination)`,
      `# ${cfg.energy_mode}, sense ${cfg.sign_config}; blank: not reachable`,
      ...settingsLines(S.settings),
      'H,K,L,hw_meV,Ei_meV,Ef_meV,two_theta_deg,mu_i_per_cm,mu_f_per_cm,transmission'
    ];
    for(const r of S.rows) lines.push([r.h,r.k,r.l,r.hw,r.Ei,r.Ef,r.tt,r.muI,r.muF].map(v=>Number.isFinite(v) ? fix(v,6) : '').concat(Number.isFinite(r.A) ? r.A.toPrecision(6) : '').join(','));
    downloadText(lines.join('\n')+'\n',`${fileBaseFromEntry($('corrCsvName1D'),autoName('1d'))}.csv`,'text/csv;charset=utf-8');
  }

  // ------------------------------------------------------------ Load CSV --
  // A file of Save CSV carries every setting of its calculation: the
  // instrument (as in Convolution: "# settings: id=value; …") and the box
  // or cut ("# absorption: …"; "# correction: …" in older files).  Load CSV puts them back and shows the result.
  const BOX_IDS={'2D':['corrUmin','corrUmax','corrUbin','corrVmin','corrVmax','corrVbin','corrEmin','corrEmax','corrEbin'],
    '1D':['corrH0','corrK0','corrL0','corrE0','corrH1','corrK1','corrL1','corrE1','corrPoints1D']};
  const snapshot=dim=>({instrument:instrumentSettings()?.snapshot()?.instrument||null,
    correction:Object.fromEntries(BOX_IDS[dim].map(id=>[id,String($(id)?.value??'')]))});
  const enc=v=>{ const t=String(v); return /[;,=%]/.test(t) ? encodeURIComponent(t) : t; };
  function settingsLines(set){
    if(!set) return [];
    const out=[];
    const inst=set.instrument && instrumentSettings()?.line({instrument:set.instrument},'settings');
    if(inst) out.push(inst);
    out.push(`# absorption: ${Object.entries(set.correction||{}).map(([k,v])=>`${k}=${enc(v)}`).join('; ')}`);
    return out;
  }
  function readCorrectionLine(lines){
    const l=lines.find(x=>/^#\s*(absorption|correction):/.test(x)); if(!l) return {};   // (correction: files saved before the tab was renamed)
    const out={};
    for(const part of l.slice(l.indexOf(':')+1).split(/;\s*/)){
      const i=part.indexOf('='); if(i<1) continue;
      let v=part.slice(i+1).trim(); try{ v=decodeURIComponent(v); }catch(_e){}
      out[part.slice(0,i).trim()]=v;
    }
    return out;
  }
  function setCorrectionLoaded(dim,name){
    const n=$(`corrLoad${dim}Name`), c=$(`corrLoad${dim}Clear`);
    if(n) n.value=name; if(c) c.disabled=!name;
  }
  // The settings of a file: instrument (and material, lattice, sample) and
  // the box or cut; returns notes on what could not be restored.
  function applyFileSettings(lines,dim){
    const set=instrumentSettings()?.read(lines,/^#\s*settings:/);
    const notes=set ? (instrumentSettings()?.apply(set)||[]) : ['No settings in the file: the current instrument is kept.'];
    const box=readCorrectionLine(lines);
    for(const id of BOX_IDS[dim]) if(box[id]!==undefined && $(id)){ $(id).value=box[id]; $(id).dispatchEvent(new Event('change',{bubbles:true})); }
    return notes;
  }
  const dataRows=text=>text.split(/\r?\n/).filter(l=>l.trim() && !l.trim().startsWith('#') && !/^H,K,L/i.test(l.trim())).map(l=>l.split(',').map(s=>s.trim()));
  function load2D(text,name){
    const lines=text.split(/\r?\n/);
    if(!/transmission/i.test(lines.find(l=>/^H,K,L/i.test(l.trim()))||'')) throw new Error('Not an Absorption 2D slice CSV (H, K, L, hw_meV, transmission).');
    const notes=applyFileSettings(lines,'2D');
    const P=prepare(), nA=P.A.length, nB=P.B.length, nE=P.E.length, rows=dataRows(text);
    if(rows.length!==nA*nB*nE) throw new Error(`The file has ${rows.length} points; its box gives ${nA*nB*nE}.`);
    const I=new Float64Array(nA*nB*nE);
    rows.forEach((r,k)=>{ const v=r[4]==='' || r[4]===undefined ? NaN : Number(r[4]); I[k]=Number.isFinite(v) ? v : NaN; });
    state.vol={A:P.A,B:P.B,E:P.E,I,U:P.U,V:P.V,base:P.base,material:absorptionDescription(),rev:(state.vol?.rev||0)+1,settings:snapshot('2D')};
    state.zlim={min:null,max:null}; state.zInUse=null;
    setupCorrectionSliders(); drawCorrectionMaps();
    $('corrDownload2D').disabled=false; $('corrSaveFigure2D').disabled=false; $('corrSetQE2D').disabled=false;
    setCorrectionLoaded('2D',name);
    correctionMessage('corrMessage2D',notes.length ? notes.join(' ') : 'Loaded');
  }
  // Sample › Dispersion/Attenuation: a 2D slice CSV read there.  The
  // settings of the file (instrument, lattice, sample) are put in, as Load
  // CSV does; the box here is not changed (the grid comes from the file).
  overlayParser=text=>{
    const lines=text.split(/\r?\n/), head=lines.find(l=>/^H,K,L/i.test(l.trim()))||'';
    if(/two_theta_deg/i.test(head)) throw new Error('A 1D cut cannot be shown on the Q-E maps; save a 2D slice.');
    if(!/transmission/i.test(head)) throw new Error('Not an Absorption 2D slice CSV (H, K, L, hw_meV, transmission).');
    const set=instrumentSettings()?.read(lines,/^#\s*settings:/);
    const notes=set ? (instrumentSettings()?.apply(set)||[]) : [];
    const bx=readCorrectionLine(lines), g=k=>bx[k]===undefined || String(bx[k]).trim()==='' ? NaN : Number(bx[k]);
    const A=gridOf(g('corrUmin'),g('corrUmax'),g('corrUbin'),MAX_AB), B=gridOf(g('corrVmin'),g('corrVmax'),g('corrVbin'),MAX_AB), E=gridOf(g('corrEmin'),g('corrEmax'),g('corrEbin'),MAX_E);
    if(!Array.isArray(A) || !Array.isArray(B) || !Array.isArray(E)) throw new Error('The file has no valid box (# absorption: line).');
    const rows=dataRows(text), n=A.length*B.length*E.length;
    if(rows.length!==n) throw new Error(`The file has ${rows.length} points; its box gives ${n}.`);
    const I=new Float64Array(n);
    rows.forEach((r,k)=>{ const v=r[4]==='' || r[4]===undefined ? NaN : Number(r[4]); I[k]=Number.isFinite(v) ? v : NaN; });
    const U=['Uh','Uk','Ul'].map(id=>Number($(id)?.value)), V=['Vh','Vk','Vl'].map(id=>Number($(id)?.value));
    return {volume:{A,B,E,I,U,V},notes,hasSettings:!!set};
  };
  // Set on Q-E: the 2D slice shown here (calculated or loaded), copied.
  $('corrSetQE2D')?.addEventListener('click',()=>{
    const vol=state.vol; if(!vol) return;
    const name=String($('corrLoad2DName')?.value||'').trim()||'2D slice (Absorption)';
    setOverlayVolume({kind:'atten2d',name,volume:vol,settings:vol.settings});
  });
  function load1D(text,name){
    const lines=text.split(/\r?\n/);
    if(!/two_theta_deg.*transmission/i.test(lines.find(l=>/^H,K,L/i.test(l.trim()))||'')) throw new Error('Not an Absorption 1D cut CSV (H, K, L, hw_meV, …, transmission).');
    const notes=applyFileSettings(lines,'1D');
    const L=correctionLine(); if(L.error) throw new Error(L.error);
    const num=v=>v==='' || v===undefined ? NaN : Number(v);
    const rows=dataRows(text).map(r=>({h:num(r[0]),k:num(r[1]),l:num(r[2]),hw:num(r[3]),Ei:num(r[4]),Ef:num(r[5]),tt:num(r[6]),muI:num(r[7]),muF:num(r[8]),A:num(r[9])}));
    if(!rows.length) throw new Error('No points in the file.');
    state.line={rows,L:{...L,n:rows.length},material:absorptionDescription(),base:fn.collectResolutionBase(),settings:snapshot('1D')};
    draw1D();
    $('corrDownload1D').disabled=false; $('corrSaveFigure1D').disabled=false;
    setCorrectionLoaded('1D',name);
    correctionMessage('corrMessage1D',notes.length ? notes.join(' ') : 'Loaded');
  }
  for(const dim of ['2D','1D']){
    const file=$(`corrLoad${dim}File`);
    $(`corrLoad${dim}`)?.addEventListener('click',()=>file?.click());
    file?.addEventListener('change',async()=>{
      const f=file.files?.[0]; file.value=''; if(!f) return;
      try{ const text=await f.text(); (dim==='2D' ? load2D : load1D)(text,f.name); }
      catch(err){ correctionMessage(`corrMessage${dim}`,`${f.name}: ${err?.message||err}`); }
    });
    // Unset: the loaded result is removed (the settings it put in stay).
    $(`corrLoad${dim}Clear`)?.addEventListener('click',()=>{
      if(dim==='2D'){ state.vol=null; for(const id of ['corrMapEU','corrMapEV','corrMapUV']) if($(id) && plotly()) Plotly.purge($(id)); $('corrDownload2D').disabled=true; $('corrSaveFigure2D').disabled=true; $('corrSetQE2D').disabled=true; }
      else{ state.line=null; if($('corrPlot1D') && plotly()) Plotly.purge($('corrPlot1D')); $('corrDownload1D').disabled=true; $('corrSaveFigure1D').disabled=true; }
      setCorrectionLoaded(dim,''); correctionMessage(`corrMessage${dim}`,'');
    });
  }

  // ----------------------------------------------------------------- wiring --
  function showTab(t){
    for(const [key,tab,p] of [['2d','corrTab2D','corrPane2D'],['1d','corrTab1D','corrPane1D']]){
      const on=key===t; $(tab)?.classList.toggle('active',on); $(tab)?.setAttribute('aria-selected',String(on)); if($(p)) $(p).hidden=!on;
    }
    try{ localStorage.setItem('plane-tas-correction-tab',t); }catch(_e){}
    requestAnimationFrame(fitAndResize);
  }
  // Desktop: the pane fills the window height, as Convolution
  // (fit-pane-height.js); then the plots follow their boxes.
  function fitAndResize(){
    if(!visible()) return;
    const box=$('corrLayout');
    fitPaneHeight(box,box?.querySelector('.correction-card'));
    if(!plotly()) return;
    for(const id of ['corrMapEU','corrMapEV','corrMapUV','corrPlot1D']){ const el=$(id); if(el?._fullLayout && el.offsetParent) Plotly.Plots.resize(el); }
  }
  window.addEventListener('resize',fitAndResize);
  document.addEventListener('click',e=>{ if(e.target?.closest?.('.tab-button,#tabResolution')) requestAnimationFrame(fitAndResize); });
  for(const b of document.querySelectorAll('[data-corr-tab]')) b.addEventListener('click',()=>showTab(b.dataset.corrTab));
  { let t='2d'; try{ t=localStorage.getItem('plane-tas-correction-tab')||'2d'; }catch(_e){} showTab(t==='1d' ? '1d' : '2d'); }
  $('corrCalculate2D')?.addEventListener('click',calculateCorrection2D);
  $('corrCalculate1D')?.addEventListener('click',calculateCorrection1D);
  $('corrDownload2D')?.addEventListener('click',download2D);
  $('corrDownload1D')?.addEventListener('click',download1D);
  $('corrSaveFigure2D')?.addEventListener('click',()=>saveFigure(['corrMapEU','corrMapEV','corrMapUV'],'corrCsvName2D',autoName('2d')));
  $('corrSaveFigure1D')?.addEventListener('click',()=>saveFigure(['corrPlot1D'],'corrCsvName1D',autoName('1d')));
  $('corrLog2D')?.addEventListener('change',()=>{ state.zInUse=null; showCorrectionZRange(); drawCorrectionMaps(); });
  for(const id of ['corrLineU','corrLineV','corrLineE']) $(id)?.addEventListener('change',drawCorrectionMaps);
  $('corrLog1D')?.addEventListener('change',draw1D);
  // Colour scale: a value typed sets that end (empty: automatic); the boxes
  // show the range in use (as in Convolution).
  for(const end of ['min','max']){
    const el=$(`corrZ${end}`); if(!el) continue;
    const apply=()=>{ const v=Number.parseFloat(el.value); state.zlim[end]=el.value.trim()==='' || !Number.isFinite(v) ? null : v; drawCorrectionMaps(); };
    el.addEventListener('change',apply);
    el.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); apply(); el.blur(); } });
    el.addEventListener('blur',()=>{ if(el.value.trim()==='') showCorrectionZRange(); });
    applyWhileTyping(el,apply,{allowEmpty:true});
  }
  for(const key of ['U','V','E']){
    $(`corrSlider${key}`)?.addEventListener('input',()=>{
      if(!state.vol) return;
      const arr=key==='U' ? state.vol.A : key==='V' ? state.vol.B : state.vol.E;
      $(`corrValue${key}`).value=fix(arr[Number($(`corrSlider${key}`).value)],4); drawCorrectionMaps();
    });
    $(`corrValue${key}`)?.addEventListener('change',()=>{
      if(!state.vol) return;
      const arr=key==='U' ? state.vol.A : key==='V' ? state.vol.B : state.vol.E, k=nearest(arr,Number($(`corrValue${key}`).value));
      $(`corrSlider${key}`).value=String(k); $(`corrValue${key}`).value=fix(arr[k],4); drawCorrectionMaps();
    });
  }
  // Column heads of the box follow U and V.
  function heads(){
    try{
      const b=fn.collectResolutionBase();
      const U=b.lc.sv1.map(Number), V=b.lc.sv2.map(Number);
      let W; try{ W=inferOutOfPlaneHKL(b.rl,U,V).map(Number); }catch(_e){ W=[U[1]*V[2]-U[2]*V[1],U[2]*V[0]-U[0]*V[2],U[0]*V[1]-U[1]*V[0]]; }
      for(const [n,v] of [['U',U],['V',V],['W',W]]) $(`corrHead${n}`).textContent=`${n} // ${vecText(v)} (r.l.u.)`;
    }catch(_e){}
  }

  let timer=null;
  // Calculate is off without a material (the estimate box says what is
  // missing); while running it is the Stop button and stays on.
  function calcButtons(){
    const ok=!!materialTable();
    const b2=$('corrCalculate2D'), b1=$('corrCalculate1D');
    if(b2) b2.disabled=!state.busy && !ok;
    if(b1) b1.disabled=!state.busy1D && !ok;
  }
  // Automatic names for Save CSV / Save figure: the sample (the CIF/mCIF
  // without its extension, or the formula) + _absorption_2d / _1d, as
  // <sample>_attenuation in Toolbox; put into the entries as editable text.
  function autoName(dim){
    const sample=$('corrSource')?.value==='cif' ? sampleFileBase('')
      : String($('corrFormula')?.value??'').trim().replace(/[^\w.+-]+/g,'_').replace(/^_+|_+$/g,'');
    return `${sample ? sample+'_' : ''}absorption_${dim}`;
  }
  function syncNames(){
    syncCsvNameTemplate($('corrCsvName2D'),autoName('2d'));
    syncCsvNameTemplate($('corrCsvName1D'),autoName('1d'));
  }
  function refresh(){ heads(); calcButtons(); syncNames(); scheduleEstimate(); }
  function schedule(){ clearTimeout(timer); timer=setTimeout(()=>{ if(visible()) refresh(); },150); }
  document.addEventListener('plane-tas:correction-shown',()=>requestAnimationFrame(()=>{ fitAndResize(); refresh(); }));
  calcButtons(); syncNames();
  // The CIF/mCIF can arrive without an input event (restored after load):
  // checked again when the pointer comes into the pane.
  pane()?.addEventListener('pointerenter',()=>{ calcButtons(); syncNames(); });
  for(const type of ['input','change']) document.addEventListener(type,e=>{ if(e.target?.closest?.('#resolutionPanel,.sidebar')) schedule(); });
}
