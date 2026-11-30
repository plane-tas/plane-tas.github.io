import {movedInstrument} from './instrument-renames.js';
import {readTasSense} from '../core/tas-conventions.js';
// Extracted from app.js without changing calculation/display behavior.
// Dependencies are injected by app.js to keep module boundaries explicit.
export function createUIShell(deps){
  const {
    $,
    BACKGROUND_SLOTS,
    applyInstrumentDefaults, applyInstrumentTypeChange, applySampleEnvironmentDefaults,
    backgroundRowValues,
    buildResolutionLattice,
    checkedValue,
    currentGeometryCardTab,
    darkAssetIds,
    darkAssetSlots,
    darkAssetValues,
    darkCustomSettings,
    restoreDarkCustomSettings,
    markResolutionScanDirty,
    mountTimeEstimateForScript,
    propagationVectorValues,
    refreshDarkEnvironmentSelect,
    renderGeometry,
    renderQEVectorMap,
    renderResolutionScan,
    renderSingle,
    replaceBackgroundRows,
    replaceDarkAssets,
    replacePropagationVectors,
    resolutionPanelIsVisible,
    scheduleRecalc,
    selectedS1Sign,
    setBackgroundCount,
    setDarkAssetCount,
    setDarkRangeCount,
    setGeometryCardTab,
    setPropagationVectorCount,
    setQEMapTab,
    updateAutoW,
    updateBackgroundSelectAvailability,
    updateDarkReferenceUI,
    updateEnergyLabel,
    updateModeVisibility,
    updateOrientationReferenceUI,
    updateResolutionPlaneWarning,
    updateS2MaxDisplay,
    updateSupermirrorUI,
    getSingleCache,
    getPowderCache,
    getSelectedCifStructure,
    getSelectedCifText,
    hasScanResults
  }=deps;

function safeResizePlot(el){
  if(typeof Plotly === "undefined" || !Plotly.Plots || !el || !el.isConnected) return;
  const style=window.getComputedStyle?.(el);
  if(style && (style.display==='none' || style.visibility==='hidden')) return;
  if(!(el.offsetWidth>0) || !(el.offsetHeight>0)) return;
  try{
    const result=Plotly.Plots.resize(el);
    if(result && typeof result.catch==='function') result.catch(()=>{});
  }catch(_err){}
}

function plotHasLayout(el){
  return !!(el && (el._fullLayout || el.classList?.contains('js-plotly-plot')));
}

function ensureVisiblePrimaryPlots(){
  if(typeof Plotly === "undefined") return;

  const qePanel=$('qePanel');
  if(qePanel && !qePanel.classList.contains('hidden')){
    const vector=!$('qeVectorMapPane')?.classList.contains('hidden');
    if(vector){
      if(getSingleCache()) renderQEVectorMap(getSingleCache());
    }else if(checkedValue('sampleMode')==='single'){
      if(getSingleCache()) renderSingle(getSingleCache(),Number($('hwSlider')?.value)||0);
    }else{
      const powderPlot=$('powderPlot');
      if(plotHasLayout(powderPlot)) safeResizePlot(powderPlot);
      else scheduleRecalc(0);
    }

    // renderSingle() also refreshes geometry.  If Time estimate is selected it
    // intentionally remains hidden; otherwise guarantee the currently selected
    // Single/Scan TAS geometry after the pane is measurable.
    if(currentGeometryCardTab()==='angles'){
      if(checkedValue('sampleMode')==='powder' && getPowderCache()) renderGeometry(getPowderCache(),0);
      else if(getSingleCache()) renderGeometry(getSingleCache(),Number($('hwSlider')?.value)||0);
    }
  }

  const resolutionPanel=$('resolutionPanel');
  if(resolutionPanel && !resolutionPanel.classList.contains('hidden')){
    if($('calcMode')?.value==='single'){
      // Single Resolution is automatic; render only after the panel is visible.
      scheduleRecalc(0);
    }else if(hasScanResults() && !$('result')?.classList.contains('hidden')){
      // Never launch the expensive scan calculation here.  Repaint only an
      // already-calculated result when returning to the tab.
      renderResolutionScan(Number($('scanSlider')?.value)||1);
    }else{
      ['plotUE','plotVE','plotUV','plotWE'].forEach(id=>safeResizePlot($(id)));
    }
  }
}

function scheduleVisiblePrimaryPlotRecovery(){
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    ensureVisiblePrimaryPlots();
    resizeVisiblePlots();
  }));
}

function resizeVisiblePlots(){
  if(typeof Plotly === "undefined" || !Plotly.Plots) return;
  const panel = [$("qePanel"),$("resolutionPanel"),$("toolboxPanel"),$("structurePanel"),$("scriptPanel")].find(p=>p && !p.classList.contains("hidden"));
  if(!panel) return;
  panel.querySelectorAll(".js-plotly-plot").forEach(el=>{
    safeResizePlot(el);
  });
}

let responsivePlotResizeFrame=0;
function scheduleVisiblePlotResize(){
  if(responsivePlotResizeFrame) cancelAnimationFrame(responsivePlotResizeFrame);
  responsivePlotResizeFrame=requestAnimationFrame(()=>{
    responsivePlotResizeFrame=requestAnimationFrame(()=>{
      responsivePlotResizeFrame=0;
      resizeVisiblePlots();
    });
  });
}

// Q-E Range: like the CIF/mCIF Generator, keep each column within the visible
// part of the main workspace, so the controls below the plots (Select Path,
// Snap, HKL, legend, sliders) are reachable without scrolling on short
// screens. Only the plot heights shrink (never grow beyond the stylesheet
// height). One-column layouts and very short viewports keep normal scrolling.
const QE_FIT_MIN_PLOT=300;
let qeViewportFrame=0;
function requestQEViewportHeightSync(){
  if(qeViewportFrame) return;
  qeViewportFrame=requestAnimationFrame(()=>{ qeViewportFrame=0; syncQEViewportHeight(); syncScriptViewportHeight(); syncResolutionViewportHeight(); });
}
// The area that scrolls below the main tabs (desktop), else main.
function scrollAreaOf(el){ return el?.closest('.main-scroll') || el?.closest('main') || null; }
function visibleElement(el){ return !!(el && el.getClientRects().length); }
function syncQEViewportHeight(){
  const panel=$('qePanel'), grid=document.querySelector('#singleMain .chart-grid'), main=scrollAreaOf(panel);
  if(!panel || !grid || !main) return;
  // While another tab is shown, keep the last fit: clearing it there made the
  // plots come back at their full height for a moment (the page scrolled)
  // before they were fitted again.
  if(!visibleElement(panel)) return;
  // Each plot keeps its own fitted height (class qe-fit, --qe-fit on the
  // plot), so the Constant E map comes back at its height after the Q
  // vector–E map (and the reverse).  Only the visible plots are measured.
  const leftPlot=['singlePlot','powderPlot','qeVectorPlot'].map(id=>$(id)).find(visibleElement);
  const rightPlot=$('geometryPlot');
  const plots=[leftPlot,visibleElement(rightPlot) ? rightPlot : null].filter(Boolean);
  const prev=plots.map(p=>p.style.getPropertyValue('--qe-fit')).join('|');
  // Measure the stylesheet (natural) heights first.
  for(const p of plots){ p.classList.remove('qe-fit'); p.style.removeProperty('--qe-fit'); }
  const twoColumns=getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean).length>=2;
  if(twoColumns){
    const mainRect=main.getBoundingClientRect(), ms=getComputedStyle(main);
    const available=main.clientHeight-(parseFloat(ms.paddingBottom)||0);
    // Bottom of the column's own content (the grid stretches the columns).
    const columnOverflow=column=>{
      const cs=getComputedStyle(column);
      let bottom=-Infinity;
      for(const child of column.children) if(visibleElement(child)) bottom=Math.max(bottom,child.getBoundingClientRect().bottom);
      if(!Number.isFinite(bottom)) return 0;
      const end=bottom-mainRect.top+main.scrollTop
        +(parseFloat(cs.paddingBottom)||0)+(parseFloat(cs.borderBottomWidth)||0)+(parseFloat(cs.marginBottom)||0);
      return end-available;
    };
    const fit=(column,plot)=>{
      if(!column || !plot) return;
      const over=columnOverflow(column);
      if(!(over>1)) return;
      const height=Math.max(QE_FIT_MIN_PLOT,Math.floor(plot.offsetHeight-over));
      if(height<plot.offsetHeight){ plot.style.setProperty('--qe-fit',`${height}px`); plot.classList.add('qe-fit'); }
    };
    fit(grid.querySelector('.qe-main-plot-column'),leftPlot);
    fit(grid.querySelector('.geometry-card'),plots.includes(rightPlot) ? rightPlot : null);
  }
  const next=plots.map(p=>p.style.getPropertyValue('--qe-fit')).join('|');
  if(next!==prev) scheduleVisiblePlotResize();
}
function gridColumnCount(el){
  return getComputedStyle(el).gridTemplateColumns.split(/\s+/).filter(Boolean).length;
}
// Resolution tab: the same idea for the four ellipse plots of the open view
// (single: Comparison, scan: the scan view): they are fitted into the visible
// height, and the page scrolls only when even the smallest plots do not fit.
// With the table above the plots the fit is for one table row; more rows
// make the page scroll.  Beside the table the plots keep their aspect and
// are only made lower when they do not fit (the table scrolls inside).
const RES_FIT_MIN_PLOT=200, RES_FIT_MIN_SIDE=150;
function syncResolutionViewportHeight(){
  const panel=$('resolutionPanel'), plots=[...document.querySelectorAll('#result .plots')].find(visibleElement), main=scrollAreaOf(panel);
  const workspace=panel?.querySelector('.resolution-workspace');
  // Instrument details scroll on their own within the visible height, below
  // what is above the workspace (the Simulation / Convolution tabs).
  if(panel && main && visibleElement(panel)){
    const ms=getComputedStyle(main);
    const ws=panel.querySelector('.resolution-workspace');
    const above=ws ? ws.getBoundingClientRect().top-main.getBoundingClientRect().top+main.scrollTop : 0;
    const h=main.clientHeight-(parseFloat(ms.paddingBottom)||0)-above;
    if(h>0) panel.style.setProperty('--res-details-max',`${Math.floor(h)}px`);
  }
  if(!panel || !plots || !main) return;
  // (Hidden: keep the last fit, as for Q-E Range.)
  if(!visibleElement(panel)) return;
  const prev=panel.style.getPropertyValue('--res-fit-plot');
  panel.classList.remove('res-fit');
  panel.style.removeProperty('--res-fit-plot');
  const first=plots.firstElementChild;
  const side=plots.closest('.resolution-compare-body');
  const besideTable=!!side && getComputedStyle(side).display==='grid' && gridColumnCount(side)>=2;
  if(visibleElement(panel) && visibleElement(first) && (!workspace || gridColumnCount(workspace)>=2)){
    const mainRect=main.getBoundingClientRect(), ms=getComputedStyle(main);
    const available=main.clientHeight-(parseFloat(ms.paddingBottom)||0);
    const bottom=plots.getBoundingClientRect().bottom-mainRect.top+main.scrollTop;
    // Comparison: the plots are sized for a table with one row; further
    // rows lengthen the page (it scrolls) instead of shrinking the plots.
    const extraRows=!besideTable && plots.closest('#resolutionComparisonView')
      ? [...document.querySelectorAll('#resolutionCompareRows tr')].slice(1).reduce((sum,tr)=>sum+tr.offsetHeight,0) : 0;
    // Everything below the plots (card padding, the end of the workspace,
    // the padding of the main area) counts too, but not Instrument details
    // beside them: opened sections may make the area scroll, the plots stay.
    const col=panel.querySelector('.resolution-main-column')||plots;
    const abs=el=>el.getBoundingClientRect().bottom-mainRect.top+main.scrollTop;
    const tail=Math.max(0,main.scrollHeight-(workspace ? abs(workspace) : abs(col)));
    const over=Math.max(bottom-available,abs(col)+tail-main.clientHeight)-extraRows;
    if(over>1){
      const rows=Math.ceil(plots.children.length/Math.max(1,gridColumnCount(plots)));
      const height=Math.max(besideTable ? RES_FIT_MIN_SIDE : RES_FIT_MIN_PLOT,Math.floor(first.offsetHeight-over/rows));
      if(height<first.offsetHeight){ panel.style.setProperty('--res-fit-plot',`${height}px`); panel.classList.add('res-fit'); }
    }
  }
  if(panel.style.getPropertyValue('--res-fit-plot')!==prev) scheduleVisiblePlotResize();
}
// Script: the same idea. In the multi-column layout the workspace takes the
// visible height of the main area; ASET list, command list and SPICE editor
// scroll inside their panes instead of the page.
const SCRIPT_FIT_MIN=360;
function syncScriptViewportHeight(){
  const panel=$('scriptPanel'), ws=panel?.querySelector('.script-workspace'), card=panel?.querySelector('.script-card');
  const main=scrollAreaOf(panel);
  if(!panel || !ws || !card || !main) return;
  // (Hidden: keep the last fit, as for Q-E Range.)
  if(!visibleElement(panel)) return;
  panel.classList.remove('script-height-limited');
  panel.style.removeProperty('--script-fit-height');
  const columns=getComputedStyle(ws).gridTemplateColumns.split(/\s+/).filter(Boolean).length;
  if(visibleElement(panel) && columns>=2){
    const mainRect=main.getBoundingClientRect(), ms=getComputedStyle(main), cs=getComputedStyle(card);
    const available=main.clientHeight-(parseFloat(ms.paddingBottom)||0);
    const wsTop=ws.getBoundingClientRect().top-mainRect.top+main.scrollTop;
    const below=(card.getBoundingClientRect().bottom-ws.getBoundingClientRect().bottom)+(parseFloat(cs.marginBottom)||0);
    const height=Math.floor(available-wsTop-below);
    if(height>=SCRIPT_FIT_MIN){
      panel.style.setProperty('--script-fit-height',`${height}px`);
      panel.classList.add('script-height-limited');
    }
  }
}
function initializeQEViewportHeightSync(){
  window.addEventListener('resize',requestQEViewportHeightSync,{passive:true});
  window.visualViewport?.addEventListener('resize',requestQEViewportHeightSync);
  if(typeof ResizeObserver!=='undefined'){
    // Pane sizes change on tab switches, Single/Powder, warnings and wrapping.
    const observer=new ResizeObserver(requestQEViewportHeightSync);
    for(const el of [document.querySelector('main'),$('mainScroll'),$('qePanel'),$('qeConstantMapPane'),$('qeVectorMapPane'),
      $('geometryAnglesPane'),$('geometryTimePane'),$('scriptPanel'),$('resolutionPanel'),$('result')]) if(el) observer.observe(el);
  }
  requestQEViewportHeightSync();
}

function initializeResponsivePlotResize(){
  initializeQEViewportHeightSync();
  window.addEventListener('resize',scheduleVisiblePlotResize,{passive:true});
  // The UI density changed: draw the visible Q-E / Resolution figures again
  // (fonts and margins are scaled when a figure is drawn).
  window.addEventListener('tas-density-change',scheduleVisiblePrimaryPlotRecovery);
  if(typeof ResizeObserver!=="undefined"){
    const main=document.querySelector('main');
    if(main){
      const observer=new ResizeObserver(scheduleVisiblePlotResize);
      observer.observe(main);
    }
  }
}

function setActiveTab(name){
  // Resolution is greyed out for diffractometers and 4-circle mode.
  if(name==='resolution' && $('tabResolution')?.disabled) name='qe';
  const isQE=name==='qe', isResolution=name==='resolution', isToolbox=name==='toolbox', isGenerator=name==='cif-generator'||name==='structure', isScript=name==='script';
  mountTimeEstimateForScript(isScript);
  const sampleMode=$('sampleMode');
  if(isResolution){
    if(sampleMode.value!=="single"){
      sampleMode.value="single";
      updateModeVisibility();
      scheduleRecalc();
    }
    sampleMode.disabled=true;
    try{ buildResolutionLattice(true); }catch(_err){}
  }else{
    sampleMode.disabled=false;
  }
  $('qePanel').classList.toggle('hidden',!isQE);
  $('resolutionPanel').classList.toggle('hidden',!isResolution);
  $('toolboxPanel').classList.toggle('hidden',!isToolbox);
  $('structurePanel')?.classList.toggle('hidden',!isGenerator);
  $('scriptPanel')?.classList.toggle('hidden',!isScript);
  for(const [id,on] of [['tabQe',isQE],['tabResolution',isResolution],['tabToolbox',isToolbox],['tabCifGenerator',isGenerator],['tabScript',isScript]]){
    $(id)?.classList.toggle('active',on);
    $(id)?.setAttribute('aria-selected',String(on));
  }
  if(isResolution){
    // Scan remains Calculate-driven.  Single is recovered after the visible
    // panel has completed layout by scheduleVisiblePrimaryPlotRecovery().
    if($("calcMode")?.value==="scan" && !hasScanResults()) markResolutionScanDirty();
  }else if(isQE){
    // Q-E may have been intentionally left stale while the heavy Resolution
    // tab was active; rebuild it only when the user actually returns here.
    scheduleRecalc(0);
  }
  try{ localStorage.setItem(ACTIVE_TAB_STORAGE_KEY,isGenerator?'cif-generator':name); }catch(_e){}
  scheduleVisiblePrimaryPlotRecovery();
}
function updateCalcMode(){
  const scan=$('calcMode').value==='scan';
  $('singleInputs').classList.toggle('hidden',scan);
  $('scanInputs').classList.toggle('hidden',!scan);
  updateResolutionPlaneWarning();
  if(scan) markResolutionScanDirty();
  else if(resolutionPanelIsVisible()) scheduleVisiblePrimaryPlotRecovery();
}

// ==================== App chrome + right-panel persistence ====================
const RIGHT_PANEL_STORAGE_KEY='tas-simulator-right-panel-v1';
const ACTIVE_TAB_STORAGE_KEY='tas-simulator-active-tab-v1';
let restoringRightPanel=false;

function setupAppHeader(){
  document.title='PLANE-TAS';
  const header=document.querySelector('header');
  const h1=header?.querySelector('h1');
  if(h1) h1.textContent='PLANE-TAS';
  if(!header) return;

  // Keep the user manual next to the repository link in the top status bar.
  // Both are ordinary static links so they work on localhost and GitHub Pages.
  if(!document.getElementById('manualLink')){
    const manual=document.createElement('a');
    manual.id='manualLink';
    manual.href='PLANE-TAS_Manual.html';
    manual.target='_blank';
    manual.rel='noopener noreferrer';
    manual.textContent='Manual';
    manual.title='Open the PLANE-TAS user manual';
    Object.assign(manual.style,{whiteSpace:'nowrap',fontWeight:'600'});
    header.appendChild(manual);
  }

  if(!document.getElementById('githubLink')){
    // Project repository: fixed URL so the GitHub link works identically on
    // localhost, GitHub Pages, and custom-domain deployments.
    const repoUrl='https://github.com/plane-tas/plane-tas.github.io';
    const github=document.createElement('a');
    github.id='githubLink';
    github.href=repoUrl;
    github.target='_blank';
    github.rel='noopener noreferrer';
    github.textContent='GitHub';
    github.title='Open this project on GitHub';
    Object.assign(github.style,{whiteSpace:'nowrap',fontWeight:'600'});
    header.appendChild(github);
  }

  // Keep status, Manual, and GitHub together at the right side of the header.
  header.style.display='flex';
  header.style.alignItems='center';
  header.style.gap='14px';
  const status=header.querySelector('#status');
  if(status) status.style.marginLeft='auto';
}

// A control fixed by the analyzer mode (Resolution approximation, mode, ħω,
// ...) is saved with the value it has for a TAS (kept aside while fixed).
function persistedValue(el){ return el.dataset?.tasValue ?? el.value; }
function rightPanelControls(){
  return [...document.querySelectorAll('#qePanel input[id], #qePanel select[id], #resolutionPanel input[id], #resolutionPanel select[id], #toolboxPanel input[id], #toolboxPanel select[id]')]
    .filter(el=>!el.closest?.('.time-estimate-pane') && el.type!=='button' && el.type!=='submit' && el.type!=='file'
      && el.dataset.noPersist===undefined);
}

function saveRightPanelState(){
  if(restoringRightPanel) return;
  try{
    const values={};
    for(const el of rightPanelControls()){
      values[el.id]=(el.type==='checkbox'||el.type==='radio') ? !!el.checked : persistedValue(el);
    }
    localStorage.setItem(RIGHT_PANEL_STORAGE_KEY,JSON.stringify({version:2,values}));
  }catch(_e){ /* localStorage may be unavailable in a restricted browser context. */ }
}

function restoreRightPanelState(){
  let saved;
  try{saved=JSON.parse(localStorage.getItem(RIGHT_PANEL_STORAGE_KEY)||'null');}catch(_e){return false;}
  if(!saved || !saved.values || typeof saved.values!=='object') return false;
  restoringRightPanel=true;
  try{
    for(const el of rightPanelControls()){
      const value=saved.values[el.id];
      if(value===undefined) continue;
      if(el.type==='checkbox'||el.type==='radio') el.checked=!!value;
      else if(el.tagName==='SELECT'){
        if([...el.options].some(o=>o.value===String(value))) el.value=String(value);
      }else el.value=String(value);
    }
    updateCalcMode();
    // Sample directions saved as H K L (before the angles): converted by the
    // Resolution inputs with the restored lattice and U, V.
    document.dispatchEvent(new CustomEvent('plane-tas:legacy-sample-hkl',{detail:{values:saved.values}}));
    return true;
  }finally{restoringRightPanel=false;}
}

function savedActiveTab(){
  try{
    const name=localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    return ['qe','resolution','toolbox','cif-generator','structure','script'].includes(name) ? name : 'qe';
  }catch(_e){ return 'qe'; }
}

function enableRightPanelPersistence(){
  for(const panelId of ['qePanel','resolutionPanel','toolboxPanel']){
    const panel=$(panelId); if(!panel) continue;
    panel.addEventListener('input',saveRightPanelState);
    panel.addEventListener('change',saveRightPanelState);
  }
}

// Catch-all UI persistence.  Dedicated serializers above remain authoritative
// for dynamic/complex widgets (Dark angle, BG, Time estimate, Script, etc.),
// while this layer prevents ordinary stable-ID controls or tab choices from
// silently falling through the cracks as the UI evolves.
const APP_UI_STORAGE_KEY='tas-simulator-ui-state-v1';
function currentGlobalCifScope(){
  const raw=String(getSelectedCifText?.()||'');
  if(!raw)return 'generator:empty';
  let hash=0x811c9dc5;
  for(let i=0;i<raw.length;i++){
    hash^=raw.charCodeAt(i);hash=Math.imul(hash,0x01000193)>>>0;
  }
  return `cif:${raw.length}:${hash.toString(16)}`;
}
let restoringGlobalUI=false;
let globalUIPersistenceEnabled=false;

function globalUIPersistentControls(){
  return [...document.querySelectorAll('input[id], select[id], textarea[id]')].filter(el=>{
    const type=String(el.type||'').toLowerCase();
    if(['button','submit','file'].includes(type)) return false;
    if(el.readOnly) return false; // derived outputs are recomputed, not restored
    if(el.dataset.noPersist!==undefined) return false; // per-file choices (magnetic ion)
    // Instrument and its Type are restored by restoreLeftPanelState together
    // with their defaults; setting them here again would bypass those.
    if(el.id==='instrument' || el.id==='instrumentType') return false;
    // Spins and Structure-view controls belong to the per-structure viewer
    // state (tas-simulator-structure-viewer-v2). Restoring an older global
    // snapshot here, without change events, made them disagree with it.
    if(/^(cifMoment|cifSpin|cifRange|cifUnitCell)/.test(el.id)) return false;
    // The rows of the sidebar tables and dark-angle cards are restored from
    // their snapshots in the left-panel state; values by id would land on
    // other rows once rows are added or removed.
    if(el.closest('#propagationVectors, #backgroundRows, #darkAssets')) return false;
    return true;
  });
}

function currentCifOutputTab(){
  // Report the actual four-way selection to global UI state, but leave
  // persistence/restoration ownership with cif-ui.js.
  for(const [id,value] of [['mcifTabStructure','structure'],['cifOutputTabReflections','reflections'],['cifOutputTabPreview','cif-preview'],['mcifTabPreview','mcif-preview']]){
    if($(id)?.classList.contains('active')) return value;
  }
  return 'structure';
}

function saveGlobalUIState(){
  if(restoringGlobalUI || !globalUIPersistenceEnabled) return;
  try{
    const controls={};
    for(const el of globalUIPersistentControls()){
      controls[el.id]=(el.type==='checkbox'||el.type==='radio') ? !!el.checked : persistedValue(el);
    }
    const tabs={
      main:['qe','resolution','toolbox','cif-generator','structure','script'].find(name=>{
        const id={qe:'tabQe',resolution:'tabResolution',toolbox:'tabToolbox','cif-generator':'tabCifGenerator',structure:'tabStructure',script:'tabScript'}[name];
        return $(id)?.classList.contains('active');
      }) || 'qe',
      qeMap:$('qeMapTabVector')?.classList.contains('active') ? 'vector' : 'constant',
      geometryCard:currentGeometryCardTab(),
      cifOutput:currentCifOutputTab()
    };
    localStorage.setItem(APP_UI_STORAGE_KEY,JSON.stringify({version:2,
      sourceKey:currentGlobalCifScope(),controls,tabs}));
  }catch(_e){}
}

// Saves from the short-lived Bragg peak position (2 peaks): one Bragg peak
// position again (peak 2 is optional).
function migrateBraggTwoPeaks(values){
  if(values?.orientationReference==='bragg2') values.orientationReference='bragg';
}
function restoreGlobalUIState(){
  let saved;
  try{ saved=JSON.parse(localStorage.getItem(APP_UI_STORAGE_KEY)||'null'); }catch(_e){ return false; }
  if(!saved || ![1,2].includes(saved.version) || !saved.controls || typeof saved.controls!=='object') return false;
  migrateBraggTwoPeaks(saved.controls);
  restoringGlobalUI=true;
  // Saves with a Geometry (W / anti-W): it is part of the Sense now.
  if(saved.controls.sense!==undefined && saved.controls.geometry!==undefined){
    saved.controls.sense=readTasSense(saved.controls.sense,saved.controls.geometry); delete saved.controls.geometry;
  }
  try{
    // The selected CIF/mCIF is restored by initializeCifGenerator() BEFORE
    // this generic snapshot. Its space group and cell belong to that file,
    // not to an older global UI snapshot (which may still say P1).
    // Do not undo the file import by restoring stale values over either editor.
    const fileOwnsCell=!!getSelectedCifStructure?.();
    const restoringSameSource=saved.version===2 && saved.sourceKey===currentGlobalCifScope();
    const fileCellControls=new Set([
      'sampleSpaceGroup','sampleSpaceGroupNumber',
      'cifCrystalSystem','cifSpaceGroup','cifSpaceGroupNumber',
      'a','b','c','alpha','beta','gamma',
      'cifA','cifB','cifC','cifAlpha','cifBeta','cifGamma'
    ]);
    for(const el of globalUIPersistentControls()){
      // File import wins for a NEW source, but the last edited controls win
      // on ordinary reload of that SAME source. Prevent old P1 settings from
      // a different CIF leaking into a newly loaded structure.
      if(fileOwnsCell && fileCellControls.has(el.id) && !restoringSameSource) continue;
      // The mCIF format and magnetic-cell draft each have dedicated source-
      // aware persistence. Setting them here would skip their change handlers.
      if(el.id==='cifOutputFormat' || el.id.startsWith('cifMag'))continue;
      const value=saved.controls[el.id];
      if(value===undefined) continue;
      if(el.type==='checkbox'||el.type==='radio') el.checked=!!value;
      else if(el.tagName==='SELECT'){
        if([...el.options].some(o=>o.value===String(value))) el.value=String(value);
      }else el.value=String(value);
    }
    const tabs=saved.tabs||{};
    if(['constant','vector'].includes(tabs.qeMap)) setQEMapTab(tabs.qeMap);
    if(['angles','time'].includes(tabs.geometryCard)) setGeometryCardTab(tabs.geometryCard);
    // CIF/mCIF generator output tabs have their own four-tab persistence in
    // cif-ui.js (tas-simulator-generator-output-tab-v1). Do not restore the
    // legacy two-tab `cifOutput` value here: it runs AFTER that restore and
    // used to force the interface back to CIF Preview on every page reload.
    if(['qe','resolution','toolbox','cif-generator','structure','script'].includes(tabs.main)) setActiveTab(tabs.main);
    updateCalcMode(); updateModeVisibility(); updateOrientationReferenceUI();
    for(const slot of darkAssetSlots()) updateDarkReferenceUI(slot);
    updateBackgroundSelectAvailability();
    // Sample directions saved as H K L: converted with the lattice and U, V
    // restored here (see restoreRightPanelState).
    document.dispatchEvent(new CustomEvent('plane-tas:legacy-sample-hkl',{detail:{values:saved.controls}}));
    return true;
  }finally{ restoringGlobalUI=false; }
}

function enableGlobalUIPersistence(){
  if(globalUIPersistenceEnabled) return;
  globalUIPersistenceEnabled=true;
  document.addEventListener('input',saveGlobalUIState);
  document.addEventListener('change',saveGlobalUIState);
  document.addEventListener('click',event=>{
    if(event.target.closest?.('[role="tab"]')) setTimeout(saveGlobalUIState,0);
  });
}

setupAppHeader();

// ==================== Local left-panel persistence ====================
// Instrument/sample JSON files are the source of available choices and defaults.
// Restore the user's browser-local values only AFTER those JSON files have loaded,
// so saved values never race with or get overwritten by configuration loading.
const LEFT_PANEL_STORAGE_KEY='tas-qe-left-panel-v1';
let restoringLeftPanel=false;

function leftPanelControls(){
  // Background colors are saved with their rows (__backgroundRows).
  return [...document.querySelectorAll('.sidebar input[id], .sidebar select[id]')].filter(el=>el.type!=='file' && el.type!=='color');
}

function resolutionInstrumentDetailControls(){
  return [...document.querySelectorAll('#resolutionInstrumentDetails input[id], #resolutionInstrumentDetails select[id]')]
    .filter(el=>el.type!=='file');
}

function saveLeftPanelState(){
  if(restoringLeftPanel) return;
  try{
    const values={};
    for(const el of leftPanelControls()){
      values[el.id]=(el.type==='checkbox'||el.type==='radio') ? !!el.checked : persistedValue(el);
    }
    // Background-material rows are dynamic.  Persist their ordered selections
    // explicitly so add/remove/rebuild operations cannot lose the user's BG
    // choices even if a dynamic <select> is temporarily absent from the DOM.
    values.__backgroundRows=backgroundRowValues();
    values.backgroundCount=values.__backgroundRows.length;
    // Dynamic sidebar groups need an explicit structural snapshot as well as
    // per-control values. Add/remove operations do not emit input/change events,
    // and recreating the DOM from only fixed IDs can otherwise lose row counts.
    values.__propagationVectors=propagationVectorValues();
    values.propagationCount=values.__propagationVectors.length;
    values.__darkAssets=darkAssetValues();
    values.__darkCustom=darkCustomSettings();
    values.darkAssetCount=values.__darkAssets.length;
    // S1 sign is dynamically injected by setupTasConventionUI(); keep an explicit
    // snapshot so future layout changes cannot accidentally omit it.
    values.s1sign=selectedS1Sign();
    localStorage.setItem(LEFT_PANEL_STORAGE_KEY,JSON.stringify({version:4,values}));
  }catch(_e){ /* localStorage may be unavailable in a restricted browser context. */ }
}

function setSavedControl(id,value,{dispatchChange=false}={}){
  const el=$(id); if(!el || value===undefined || el.type==='file') return false;
  if(el.type==='checkbox'||el.type==='radio') el.checked=!!value;
  else if(el.tagName==='SELECT'){
    if(![...el.options].some(o=>o.value===String(value))) return false;
    el.value=String(value);
  }else el.value=String(value);
  if(dispatchChange) el.dispatchEvent(new Event('change'));
  return true;
}

function restoreLeftPanelState(){
  let saved;
  try{saved=JSON.parse(localStorage.getItem(LEFT_PANEL_STORAGE_KEY)||'null');}catch(_e){return false;}
  if(!saved || !saved.values || typeof saved.values!=='object') return false;
  const v=saved.values;
  migrateBraggTwoPeaks(v);
  // Migrate HB-3A's former filename without discarding saved user parameters.
  if(v.instrument==='08_HB3A_DEMAND.json' &&
     [...($('instrument')?.options||[])].some(option=>option.value==='08_HB3A.json')){
    v.instrument='08_HB3A.json';
  }
  // Poplar's former two files are now one instrument with Diffractometer /
  // Larmor diffractometer types.
  const poplarType={'06_HB2D_S':'diffractometer','07_HB2D_L':'larmor-diffractometer'}[String(v.instrument||'').replace(/\.json$/i,'')];
  const poplarKey=[...($('instrument')?.options||[])].map(option=>option.value).find(value=>/^06_HB2D(\.json)?$/i.test(value));
  if(poplarType && poplarKey){
    v.instrument=poplarKey;
    v.instrumentType=poplarType;
  }
  // Saves with a Geometry (W / anti-W): it is part of the Sense now.
  if(v.sense!==undefined && v.geometry!==undefined){ v.sense=readTasSense(v.sense,v.geometry); delete v.geometry; }
  // HODACA / HER files renamed and split (instrument-renames.js).
  { const m=movedInstrument(v.instrument,v.instrumentType,[...($('instrument')?.options||[])].map(o=>o.value)); if(m){ v.instrument=m.key; v.instrumentType=m.type; } }
  restoringLeftPanel=true;
  try{
    // 1) The instrument must exist before its dependent defaults can be applied.
    if(setSavedControl('instrument',v.instrument)){
      applyInstrumentDefaults();
      // The type selects the type-dependent limits; the saved values of
      // those fields are restored below with the other controls.
      if(setSavedControl('instrumentType',v.instrumentType)) applyInstrumentTypeChange?.();
    }

    // Recreate the dynamic Propagation/Dark UI before restoring individual
    // controls.  For legacy fixed-3/fixed-4 saves, only actually used extra
    // slots/ranges are expanded.
    const nonzero=x=>Number.isFinite(Number(x)) && Math.abs(Number(x))>1e-12;
    // Saves from before the "show" switches were removed: a switch that was
    // off turns its rows off (the rows themselves are kept).
    const switchedOff=(off,rows,pattern)=>{
      if(!off) return;
      if(Array.isArray(rows)) rows.forEach(r=>{ if(r && typeof r==='object') r.enabled=false; });
      for(const key of Object.keys(v)) if(pattern.test(key)) v[key]=false;
    };
    switchedOff(v.showPropagation===false,v.__propagationVectors,/^q_enable\d+$/);
    switchedOff(v.addDark===false,v.__darkAssets,/^darkEnable\d+$/);
    // Saves from before the checkboxes were removed: an unchecked vector (or
    // the unchecked template row) was not used, so it is left out.
    const savedPropagationVectors=Array.isArray(v.__propagationVectors)
      ? v.__propagationVectors.filter(row=>row?.enabled!==false).map(row=>({
          h:String(row?.h ?? "0"), k:String(row?.k ?? "0"), l:String(row?.l ?? "0")
        }))
      : null;
    let propagationCount=Number(v.propagationCount);
    if(!savedPropagationVectors && !(propagationCount>=1)){
      // Saves from before the rows were dynamic (fixed k1..k3).
      propagationCount=v.q_enable1 || ["h","k","l"].some(c=>nonzero(v[`q1_${c}`])) ? 1 : 0;
      for(let i=2;i<=3;i++){
        if(v[`q_enable${i}`] || ["h","k","l"].some(c=>nonzero(v[`q${i}_${c}`]))) propagationCount=i;
      }
    }
    if(savedPropagationVectors) replacePropagationVectors(savedPropagationVectors,{recalc:false});
    else setPropagationVectorCount(propagationCount);

    const savedBackgroundRows=Array.isArray(v.__backgroundRows)
      // Rows without a material (the former None) are left out.
      ? v.__backgroundRows.filter(row=>row?.key).map(row=>({key:String(row.key),...(row?.color?{color:String(row.color)}:{})}))
      : null;
    let backgroundCount=Number(v.backgroundCount);
    if(!savedBackgroundRows && !(backgroundCount>=1)){
      // Saves from before the rows were dynamic (fixed BG1..BG4).
      backgroundCount=0;
      for(let i=1;i<=BACKGROUND_SLOTS.length;i++) if(v[`backgroundSelect${i}`] || (i===1 && v.sampleSelect)) backgroundCount=i;
    }
    if(savedBackgroundRows) replaceBackgroundRows(savedBackgroundRows,{recalc:false});
    else setBackgroundCount(backgroundCount);

    const darkSettings=card=>({
      ref:String(card?.ref||"Reference Q"),
      rotation:Number(card?.rotation), refH:String(card?.refH??''), refK:String(card?.refK??''), refL:String(card?.refL??''),
      ranges:Array.isArray(card?.ranges) ? card.ranges.map(r=>({from:Number(r?.from),to:Number(r?.to),offset:Number(r?.offset)})) : [{}]
    });
    // The settings of Custom 1 / Custom 2 (kept by name).
    const savedDarkCustom={};
    for(const key of ['custom1','custom2']) if(v.__darkCustom?.[key]) savedDarkCustom[key]=darkSettings(v.__darkCustom[key]);
    const freeCustom=()=>['custom1','custom2'].find(key=>!savedDarkCustom[key]);
    const savedDarkAssets=Array.isArray(v.__darkAssets)
      ? v.__darkAssets.map(card=>{
          const settings=darkSettings(card);
          // Saves from before None / Custom: the former "Standard" (no
          // preset) with typed ranges is Custom; without ranges it is None.
          let se=String(card?.se||"") || (settings.ranges.some(r=>Math.abs(r.to-r.from)>1e-9) ? 'custom' : '');
          // Saves with one "Custom" per card: they become Custom 1, Custom 2
          // (a third is left out).
          if(se==='custom'){ se=freeCustom()||''; if(se) savedDarkCustom[se]=settings; }
          // Saves from before the checkbox was removed: an unchecked card
          // was not used.
          if(card?.enabled===false) se='';
          return {se,...settings};
        })
        // A card without a sample environment (the former None) is left out.
        .filter(card=>card.se)
      : null;
    // The Custom settings a card kept while showing a preset fill a Custom
    // left free by the cards above.
    for(const card of Array.isArray(v.__darkAssets)?v.__darkAssets:[]){
      if(card?.custom && card.se!=='custom' && freeCustom()) savedDarkCustom[freeCustom()]=darkSettings(card.custom);
    }
    restoreDarkCustomSettings(savedDarkCustom);
    if(savedDarkAssets){
      // Exact snapshot: preserve card count, range count, sample-environment
      // selection and all user-entered values.
      replaceDarkAssets(savedDarkAssets,{recalc:false});
    }else{
      // Backward-compatible restore for pre-v113 localStorage.
      let darkCount=Number(v.darkAssetCount);
      if(!(darkCount>=1)){
        darkCount=1;
        for(let slot=2;slot<=3;slot++){
          const ids=darkAssetIds(slot);
          const used=!!v[`darkEnable${slot}`] || !!v[ids.se] || (v[ids.ref] && v[ids.ref]!=="Reference Q") ||
            nonzero(v[ids.rotation]) || (v[ids.refH]!==undefined && Math.abs(Number(v[ids.refH])-1)>1e-12) || nonzero(v[ids.refK]) || nonzero(v[ids.refL]) ||
            [0,1,2,3].some(i=>nonzero(v[ids.from(i)])||nonzero(v[ids.to(i)])||nonzero(v[ids.offset(i)]));
          if(used) darkCount=slot;
        }
      }
      setDarkAssetCount(darkCount);
      for(const slot of darkAssetSlots()){
        const ids=darkAssetIds(slot);
        let rangeCount=Number(v[ids.rangeCount]);
        if(!(rangeCount>=1)){
          rangeCount=1;
          if(slot<=3){
            for(let i=1;i<4;i++){
              if(nonzero(v[ids.from(i)])||nonzero(v[ids.to(i)])||nonzero(v[ids.offset(i)])) rangeCount=i+1;
            }
          }
        }
        setDarkRangeCount(slot,rangeCount);
        refreshDarkEnvironmentSelect(slot);
      }

      // Legacy saves relied on the selected sample-environment JSON to seed
      // the rest of each dark-angle card before individual controls were restored.
      for(const slot of darkAssetSlots()){
        const ids=darkAssetIds(slot);
        // The former "Standard" (no preset) with typed ranges is now Custom;
        // an unchecked card (the checkbox was removed) is None.
        if(!v[ids.se] && [0,1,2,3].some(i=>Math.abs(Number(v[ids.to(i)]??0)-Number(v[ids.from(i)]??0))>1e-9)) v[ids.se]=slot===1?'custom1':'custom2';
        if(v[`darkEnable${slot}`]===false) v[ids.se]='';
        if(setSavedControl(ids.se,v[ids.se])) applySampleEnvironmentDefaults(slot);
      }
    }

    // Migrate the v57 single background selection into BG1 once, if present.
    if(v.backgroundSelect1===undefined && v.sampleSelect!==undefined) v.backgroundSelect1=v.sampleSelect;

    // Migrate v71/v72 q_h1 naming (and the older single-vector controls)
    // into the q1_h/q1_k/q1_l convention.
    if(v.q_enable1===undefined && v.showK!==undefined) v.q_enable1=!!v.showK;
    for(let i=1;i<=3;i++){
      for(const c of ["h","k","l"]){
        const newId=`q${i}_${c}`, oldId=`q_${c}${i}`;
        if(v[newId]===undefined && v[oldId]!==undefined) v[newId]=v[oldId];
      }
    }
    if(v.q1_h===undefined && v.kh!==undefined) v.q1_h=v.kh;
    if(v.q1_k===undefined && v.kk!==undefined) v.q1_k=v.kk;
    if(v.q1_l===undefined && v.kl!==undefined) v.q1_l=v.kl;

    // 3) Restore every left-side parameter.  For crystal selectors, run their
    //    existing UI handler first; dMono/dAna are restored afterwards in DOM order.
    const darkSeIds=new Set(darkAssetSlots().map(slot=>darkAssetIds(slot).se));
    const explicitBackgroundRows=!!savedBackgroundRows?.length;
    // The Resolution-only instrument details used to live in the permanent
    // sidebar. Include them here only for migration of the old left-panel
    // localStorage values; subsequent edits are persisted by resolutionPanel.
    const legacyRestoreControls=[...leftPanelControls(),...resolutionInstrumentDetailControls()];
    for(const el of legacyRestoreControls){
      if(el.id==='instrument'||el.id==='instrumentType'||darkSeIds.has(el.id)) continue;
      // Read-only fields (S2 max, cradle limits) always show the instrument file.
      if(el.readOnly) continue;
      if(explicitBackgroundRows && /^backgroundSelect\d+$/.test(el.id)) continue;
      // Rows restored from their snapshots keep those values (left-out rows
      // shift the numbers, so the per-id values would land on other rows).
      if(savedPropagationVectors && el.closest('#propagationVectors')) continue;
      if(savedDarkAssets && el.closest('#darkAssets')) continue;
      setSavedControl(el.id,v[el.id],{dispatchChange:el.id==='monoCrystal'||el.id==='anaCrystal'});
    }

    updateModeVisibility(); updateEnergyLabel(); updateS2MaxDisplay(); updateSupermirrorUI(); updateAutoW();
    return true;
  }finally{restoringLeftPanel=false;}
}


  return {
    safeResizePlot,
    resizeVisiblePlots,
    scheduleVisiblePlotResize,
    initializeResponsivePlotResize,
    setActiveTab,
    updateCalcMode,
    saveRightPanelState,
    restoreRightPanelState,
    savedActiveTab,
    enableRightPanelPersistence,
    saveGlobalUIState,
    restoreGlobalUIState,
    enableGlobalUIPersistence,
    saveLeftPanelState,
    restoreLeftPanelState
  };
}
