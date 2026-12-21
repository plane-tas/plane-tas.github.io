// Structure viewer controls: section defaults, viewport/table sizing and control wiring.
// Part of the CIF/Structure UI (see ../cif-ui.js for how the parts are wired).
export function installViewerControls(ctx){
  const {deps:{
    $
  }, state:cifState, fn}=ctx;
  Object.assign(fn,{syncIncommensurateControls,
    prepareStructureViewerControls, requestGeneratorViewportHeightSync,
    requestStructureTableHeightSync, syncImportedMomentStructureType
  });
function ensureStructureViewerStyle(){
  // Structure Viewer layout is defined in styles/ (mainly 06-structure-viewer.css).  Keeping this hook avoids
  // late runtime CSS overriding the HTML/CSS layout and shrinking entry boxes.
}
function createSplitRangeControls(axis){
  const cap=axis.toUpperCase();
  const legacy=$("cifRange"+cap);
  let minInput=$("cifRange"+cap+"Min");
  let maxInput=$("cifRange"+cap+"Max");
  if(!minInput || !maxInput){
    if(!legacy) return;
    const parsed=fn.parseStructureRangeEntry(legacy.value);
    const parent=legacy.parentElement || legacy.parentNode;
    const field=(suffix,labelText,value)=>{
      const label=document.createElement("label"); label.className="structure-entry-field";
      const caption=document.createElement("span"); caption.className="structure-entry-label"; caption.textContent=labelText;
      const input=document.createElement("input"); input.id=`cifRange${cap}${suffix}`; input.type="number"; input.step="0.1"; input.value=String(value);
      label.append(caption,input); return {label,input};
    };
    const cellAxis={x:"a",y:"b",z:"c"}[axis]||axis;
    const minField=field("Min",`${cellAxis} min`,parsed.min), maxField=field("Max",`${cellAxis} max`,parsed.max);
    if(parent){ parent.insertBefore(minField.label,legacy); parent.insertBefore(maxField.label,legacy); }
    legacy.type="hidden";
    minInput=minField.input; maxInput=maxField.input;
  }
  if(!minInput || !maxInput || minInput.dataset.structureRangeBound==="1") return;
  const syncLegacy=()=>{
    let min=Number(minInput.value), max=Number(maxInput.value);
    if(Number.isFinite(min) && Number.isFinite(max) && legacy) legacy.value=`${min} ${max}`;
  };
  const commit=()=>{
    fn.normalizeStructureRangeInputs();
    fn.saveStructureViewerState();
    fn.renderCifStructureIfVisible();
  };
  for(const input of [minInput,maxInput]){
    input.dataset.structureRangeBound="1";
    input.addEventListener("input",()=>{ syncLegacy(); fn.saveStructureViewerState(); });
    input.addEventListener("change",commit);
    input.addEventListener("keydown",ev=>{ if(ev.key==="Enter"){ ev.preventDefault(); input.blur(); } });
  }
}
function hideLegacyStructureColumnHeaders(hostId,requiredWords){
  const host=$(hostId); if(!host) return;
  const words=requiredWords.map(x=>String(x).toLowerCase());
  const candidates=[];
  let node=host.previousElementSibling;
  for(let i=0;node && i<5;i++,node=node.previousElementSibling) candidates.push(node);
  for(const child of host.parentElement?.children||[]) if(child!==host) candidates.push(child);
  for(const el of [...new Set(candidates)]){
    if(!el || el.querySelector?.("input,select,textarea")) continue;
    const text=String(el.textContent||"").replace(/\s+/g," ").trim().toLowerCase();
    if(text && words.every(word=>text.includes(word))){
      el.classList.add("structure-legacy-column-header");
      break;
    }
  }
}
// mCIF determines the magnetic arrangement itself, independent of the manual
// Collinear/Helical/Sinusoidal generator mode. Keep the latter preference.
function syncImportedMomentStructureType(){
  const original=fn.sourceIsMagneticCif() && !cifState.importedMagneticEditMode;
  const inputs=[
    ["cifMomentStructureType",cifState.structureMomentStructureType],
    ["cifMomentRotationAxis",cifState.structureMomentRotationAxis],
    ["cifMomentChirality",cifState.structureMomentChirality]
  ];
  for(const [id,value] of inputs){
    const select=$(id); if(!select) continue;
    let option=select.querySelector('option[value="mcif"]');
    // Structure type of an mCIF: "mCIF" stays available after an edit, to go
    // back to the moments of the file.
    if(id==="cifMomentStructureType" && fn.sourceIsMagneticCif()){
      if(!option){ option=document.createElement("option"); option.value="mcif"; option.textContent="mCIF";select.prepend(option); }
      option.title="Moments of the loaded mCIF (discards the edits)";
      select.value=original ? "mcif" : value;
      select.title=original ? "Original imported mCIF arrangement. Choose a setting to edit it." : "Edited magnetic structure. Choose mCIF to go back to the file.";
      continue;
    }
    if(original){
      if(!option){ option=document.createElement("option"); option.value="mcif"; option.textContent="mCIF";select.prepend(option); }
      select.value="mcif";
    }else{
      option?.remove();
      select.value=value;
    }
    select.title=original ? "Original imported mCIF arrangement. Choose a setting to edit it." : "Editable magnetic structure setting.";
  }
  fn.syncSpinModifyLock();
}

// Confine the CIF Generator to the portion of the main workspace that is
// actually visible. Width-based (square) Structure sizing must not force a
// second, page-level scroll on wide/short monitors. Single-column layouts
// keep their natural height so small screens do not hide essential controls.
let generatorViewportFrame=0;
function requestGeneratorViewportHeightSync(){
  if(generatorViewportFrame) return;
  generatorViewportFrame=requestAnimationFrame(()=>{
    generatorViewportFrame=0;
    const card=document.querySelector('#structurePanel .generator-unified-card');
    const grid=$('cifGeneratorPanel');
    if(!card || !grid) return;
    const active=!!card.getClientRects().length;
    const columns=getComputedStyle(grid).gridTemplateColumns.split(/\s+/).filter(Boolean);
    const desktop=active && columns.length>=2;
    // Extremely short viewports cannot safely contain the editor controls;
    // preserve ordinary scrolling in that exceptional case.
    const main=card.closest('.main-scroll')||card.closest('main');
    const viewportBottom=Math.min(window.innerHeight,main?.getBoundingClientRect().bottom||window.innerHeight);
    // 12 px bottom gap; one more pixel absorbs sub-pixel rounding, which
    // otherwise left a 1 px page scroll (and its scrollbar) on this tab.
    const freeHeight=Math.floor(viewportBottom-card.getBoundingClientRect().top-13);
    const fit=desktop && freeHeight>=330;
    const prevHeight=card.style.getPropertyValue('--generator-visible-height');
    const wasFit=card.classList.contains('generator-height-limited');
    if(!fit){
      card.classList.remove('generator-height-limited');
      card.style.removeProperty('--generator-visible-height');
    }else{
      if(prevHeight!==`${freeHeight}px`) card.style.setProperty('--generator-visible-height',`${freeHeight}px`);
      card.classList.add('generator-height-limited');
    }
    if(wasFit!==fit || (fit && prevHeight!==`${freeHeight}px`)) requestStructureTableHeightSync();
  });
}
function prepareGeneratorViewportHeightSync(){
  if(document.documentElement.dataset.generatorViewportBound) return;
  document.documentElement.dataset.generatorViewportBound='1';
  window.addEventListener('resize',requestGeneratorViewportHeightSync);
  window.visualViewport?.addEventListener('resize',requestGeneratorViewportHeightSync);
  const panel=$('structurePanel');
  if(typeof MutationObserver==='function' && panel){
    new MutationObserver(requestGeneratorViewportHeightSync).observe(panel,{attributes:true,attributeFilter:['class','hidden']});
  }
  if(typeof ResizeObserver==='function'){
    const card=document.querySelector('#structurePanel .generator-unified-card');
    const main=card?.closest('.main-scroll')||card?.closest('main');
    const observer=new ResizeObserver(requestGeneratorViewportHeightSync);
    if(main) observer.observe(main);
    if(card) observer.observe(card);
    // The plot will be resized when its actual container dimensions change.
    const wrap=panel?.querySelector('#mcifStructurePane .structure-plot-wrap');
    if(wrap){
      let plotResizeFrame=0;
      new ResizeObserver(()=>{
        if(plotResizeFrame) return;
        plotResizeFrame=requestAnimationFrame(()=>{
          plotResizeFrame=0;
          const plot=$('cifStructurePlot');
          if(plot?._fullLayout && typeof Plotly!=='undefined' && typeof Plotly.Plots?.resize==='function'){
            Promise.resolve(Plotly.Plots.resize(plot)).catch(()=>{});
          }
        });
      }).observe(wrap);
    }
  }
  requestGeneratorViewportHeightSync();
}
// The right-hand Structure plot sets the available height of the editor.
// Only the TABLE scrolls; output format, mode controls, and action buttons stay visible.
let structureTableHeightFrame=0;
function requestStructureTableHeightSync(){
  if(structureTableHeightFrame)return;
  structureTableHeightFrame=requestAnimationFrame(()=>{
    structureTableHeightFrame=0;
    const generator=$('cifGeneratorPanel');
    const reference=document.querySelector('#mcifStructurePane .structure-plot-wrap');
    if(!generator||!reference)return;
    const twoColumns=getComputedStyle(generator).gridTemplateColumns.split(' ').length>1;
    const rightBottom=reference.getBoundingClientRect().bottom;
    for(const [panelKey,selector] of [
      ['cell','.cif-atom-table-wrap'],
      ['spins','.structure-spin-table-wrap'],
      ['bonds','.structure-style-table-wrap']
    ]){
      const panel=document.querySelector(`#structurePanel [data-structure-config-panel="${panelKey}"]`);
      const table=panel?.querySelector(selector);
      if(!table)continue;
      const detailed=panelKey==='cell' ? $('cifAtomDetailed') : null;
      const thermal=detailed?.querySelector('.cif-thermal-table-wrap');
      // When Uij is expanded, both atom tables share the vertical space.
      // Their natural height is used for few rows, and both scroll at the
      // same cap when many rows are present.  Collapsing restores the full
      // original Positions height, without changing the source atom data.
      if(!twoColumns||panel.hidden||!generator.getClientRects().length){
        table.style.removeProperty('--editor-table-height');
        if(thermal){
          thermal.style.removeProperty('--thermal-editor-table-height');
          if(detailed.open){
            const compact='calc(232px * var(--tas-density))';
            table.style.setProperty('--editor-table-height',compact);
            thermal.style.setProperty('--thermal-editor-table-height',compact);
          }
        }
        continue;
      }
      const rect=table.getBoundingClientRect();
      if(detailed?.open && thermal){
        const thermalRect=thermal.getBoundingClientRect();
        // All fixed vertical elements excluding the two scrolling tables:
        // Positions title, action buttons, Uij summary, gaps, etc.
        const fixed=panel.getBoundingClientRect().bottom-rect.top-rect.height-thermalRect.height;
        const budget=Math.floor(rightBottom-rect.top-fixed-10);
        const shared=Math.max(96,Math.floor(budget/2));
        table.style.setProperty('--editor-table-height',`${shared}px`);
        thermal.style.setProperty('--thermal-editor-table-height',`${shared}px`);
      }else{
        if(thermal)thermal.style.removeProperty('--thermal-editor-table-height');
        // The original full-height Positions calculation when Uij is closed.
        const remaining=Math.max(0,panel.getBoundingClientRect().bottom-rect.bottom);
        const available=Math.floor(rightBottom-rect.top-remaining-10);
        table.style.setProperty('--editor-table-height',`${Math.max(132,available)}px`);
      }
    }
  });
}
function prepareStructureTableHeightSync(){
  if(document.documentElement.dataset.structureTableHeightBound)return;
  document.documentElement.dataset.structureTableHeightBound='1';
  window.addEventListener('resize',requestStructureTableHeightSync);
  $('cifAtomDetailed')?.addEventListener('toggle',requestStructureTableHeightSync);
  if(typeof ResizeObserver==='function'){
    const observer=new ResizeObserver(requestStructureTableHeightSync);
    for(const el of ['mcifStructurePane','cifGeneratorPanel'].map($).filter(Boolean))observer.observe(el);
    // Content above the tables (output notes, spin controls, Fill helix row)
    // changes the space left for the table without resizing the panels.
    for(const el of document.querySelectorAll('#generatorNuclearPane > *, #structurePanel [data-structure-config-panel] > :not(.cif-atom-table-wrap):not(.structure-spin-table-wrap):not(.structure-style-table-wrap)'))observer.observe(el);
  }
  requestStructureTableHeightSync();
}
function prepareStructureViewerControls(){
  ensureStructureViewerStyle();
  const viewButtons=[...document.querySelectorAll("[data-cif-structure-view]")];
  const viewButtonParents=[...new Set(viewButtons.map(button=>button.parentElement).filter(Boolean))];
  if(viewButtons.length===6 && viewButtonParents.length===1) viewButtonParents[0].classList.add("structure-view-buttons-six");
  for(const axis of ["x","y","z"]) createSplitRangeControls(axis);
  const rangeWrappers=[...document.querySelectorAll(".structure-view-range-axis")];
  const rangeParents=[...new Set(rangeWrappers.map(wrapper=>wrapper.parentElement).filter(Boolean))];
  if(rangeWrappers.length===3 && rangeParents.length===1) rangeParents[0].classList.add("structure-view-range-grid");
  hideLegacyStructureColumnHeaders("cifBondRows",["atom1","atom2","range","width","color"]);
  for(const button of document.querySelectorAll("[data-structure-config-tab]")){
    const active=button.dataset.structureConfigTab===cifState.structureConfigActiveTab;
    button.classList.toggle("active",active);button.setAttribute("aria-selected",String(active));
  }
  for(const panel of document.querySelectorAll("[data-structure-config-panel]")){
    const active=panel.dataset.structureConfigPanel===cifState.structureConfigActiveTab;
    panel.classList.toggle("active",active);panel.hidden=!active;
  }
  for(const button of document.querySelectorAll("[data-structure-config-tab]")){
    if(button.dataset.structureTabBound) continue;
    button.dataset.structureTabBound="1";
    button.addEventListener("click",()=>{
      const key=button.dataset.structureConfigTab;
      cifState.structureConfigActiveTab=key;
      try{localStorage.setItem(cifState.STRUCTURE_EDITOR_TAB_KEY,key);}catch(_e){}
      fn.saveStructureViewerState();
      for(const tab of document.querySelectorAll("[data-structure-config-tab]")){
        const active=tab===button; tab.classList.toggle("active",active); tab.setAttribute("aria-selected",active?"true":"false");
      }
      for(const panel of document.querySelectorAll("[data-structure-config-panel]")){
        const active=panel.dataset.structureConfigPanel===key; panel.classList.toggle("active",active); panel.hidden=!active;
      }
      requestStructureTableHeightSync();
    });
  }
  prepareStructureTableHeightSync();
  prepareGeneratorViewportHeightSync();
  fn.bindStructureK1Inputs();
  fn.refreshMomentPropagationVectorSelect();
  fn.syncSpinModifyLock();
  const propagationSelect=$("cifMomentPropagationVector");
  if(propagationSelect && !propagationSelect.dataset.structureBound){
    propagationSelect.dataset.structureBound="1";
    propagationSelect.addEventListener("change",()=>{
      if(propagationSelect.value==="mcif") return;
      const n=Number(propagationSelect.value);
      cifState.structureMomentPropagationIndex=Number.isInteger(n)&&n>0?n:0;
      fn.activateImportedMagneticEditing();
      if(fn.spinModeIsManual()){
        for(const [key,value] of fn.currentMomentSettings())cifState.structureMomentSettings.set(key,value);
        fn.dropDerivedIndividualSpins();
        $('cifMagMomentRows')?.replaceChildren();
        fn.updateMagneticMomentRows(fn.currentStructureForViewer()?.structure||null);
      }
      fn.saveStructureViewerState();
      fn.renderCifStructureIfVisible();
    });
  }
  const structureTypeSelect=$("cifMomentStructureType");
  const axisSelect=$("cifMomentRotationAxis");
  const chiralitySelect=$("cifMomentChirality");
  const bulkSpinToggle=$("cifSpinBulkCheckbox");
  if(bulkSpinToggle&&!bulkSpinToggle.dataset.structureBound){
    bulkSpinToggle.dataset.structureBound="1";
    bulkSpinToggle.addEventListener("change",()=>fn.setSpinEnabledForDisplayed(bulkSpinToggle.checked));
  }
  const spinTableElementSelect=$("cifSpinTableElement");
  if(spinTableElementSelect&&!spinTableElementSelect.dataset.structureBound){
    spinTableElementSelect.dataset.structureBound="1";
    spinTableElementSelect.addEventListener("change",()=>{
      cifState.structureSpinTableElement=spinTableElementSelect.value;
      fn.updateMagneticMomentRows(fn.currentStructureForViewer()?.structure||null);
      fn.saveStructureViewerState();
    });
  }
  const editingSelect=$('cifSpinEditingMode');
  if(editingSelect){
    editingSelect.value=cifState.structureSpinEditingMode;
    editingSelect.disabled=false;
    if(!editingSelect.dataset.structureBound){
      editingSelect.dataset.structureBound='1';
      editingSelect.addEventListener('change',()=>{
        for(const [key,value] of fn.currentMomentSettings())cifState.structureMomentSettings.set(key,value);
        cifState.structureSpinEditingMode=editingSelect.value==='individual'?'individual':'sites';
        if(cifState.structureSpinEditingMode==='individual') fn.dropDerivedIndividualSpins();
        $('cifMagMomentRows')?.replaceChildren();
        fn.updateMagneticMomentRows(fn.currentStructureForViewer()?.structure||null);
        fn.saveStructureViewerState();fn.renderCifStructureIfVisible();
      });
    }
  }
  const directionSelect=$("cifMomentDirectionMode");
  const lengthInput=$("cifMomentGlobalLength");
  const widthInput=$("cifMomentGlobalWidth");
  const headInput=$("cifMomentGlobalHead");
  if(directionSelect){
    directionSelect.value=cifState.structureMomentDirectionMode;
    if(!directionSelect.dataset.structureBound){
      directionSelect.dataset.structureBound="1";
      directionSelect.addEventListener("change",()=>{
        const live=fn.currentMomentSettings();
        for(const [key,value] of live) cifState.structureMomentSettings.set(key,value);
        cifState.structureMomentDirectionMode=directionSelect.value==="polar"?"polar":"cartesian";
        try{ localStorage.setItem(cifState.MOMENT_DIRECTION_STORAGE_KEY,cifState.structureMomentDirectionMode); }catch(_e){}
        fn.saveStructureViewerState();
        fn.updateMagneticMomentRows(fn.currentStructureForViewer()?.structure||null);
        fn.renderCifStructureIfVisible();
      });
    }
  }
  if(lengthInput){
    lengthInput.value=String(cifState.structureMomentGlobalLength);
    if(!lengthInput.dataset.structureBound){
      lengthInput.dataset.structureBound="1";
      const commit=()=>{
        const raw=String(lengthInput.value||"").trim(), n=Number(raw);
        cifState.structureMomentGlobalLength=raw && Number.isFinite(n)?Math.max(0,n):1;
        fn.saveStructureViewerState(); fn.renderCifStructureIfVisible();
      };
      lengthInput.addEventListener("input",commit);
      lengthInput.addEventListener("change",commit);
    }
  }
  const bindGlobalArrowInput=(input,kind)=>{
    if(!input) return;
    const isWidth=kind==="width", defaultValue=isWidth?6:0.5;
    const blank=isWidth?cifState.structureMomentGlobalWidthBlank:cifState.structureMomentGlobalHeadBlank;
    input.value=blank?"":String(isWidth?cifState.structureMomentGlobalWidth:cifState.structureMomentGlobalHeadSize);
    input.placeholder=String(defaultValue);
    if(input.dataset.structureBound) return;
    input.dataset.structureBound="1";
    const commit=()=>{
      const raw=String(input.value||"").trim(); const n=Number(raw);
      if(isWidth){ cifState.structureMomentGlobalWidthBlank=!raw; cifState.structureMomentGlobalWidth=raw&&Number.isFinite(n)?Math.max(1,n):6; }
      else{ cifState.structureMomentGlobalHeadBlank=!raw; cifState.structureMomentGlobalHeadSize=raw&&Number.isFinite(n)?Math.max(0.01,n):0.5; }
      fn.saveStructureViewerState(); fn.renderCifStructureIfVisible();
    };
    input.addEventListener("input",commit); input.addEventListener("change",commit);
  };
  bindGlobalArrowInput(widthInput,"width");
  bindGlobalArrowInput(headInput,"head");
  const syncMomentStructureModeControls=()=>{
    if(axisSelect) axisSelect.disabled=false;
    if(chiralitySelect) chiralitySelect.disabled=false;
  };
  if(structureTypeSelect){
    syncImportedMomentStructureType();
    if(!structureTypeSelect.dataset.structureBound){
      structureTypeSelect.dataset.structureBound="1";
      structureTypeSelect.addEventListener("change",()=>{
        const requestedType=structureTypeSelect.value;
        if(requestedType==="mcif"){ fn.revertImportedMagneticEditing(); syncIncommensurateControls(); return; }
        const wasEditing=!!cifState.importedMagneticEditMode;
        fn.activateImportedMagneticEditing();
        const wasIcm=cifState.structureMomentStructureType==="incommensurate";
        // Keep the edited rows before the table changes between the usual and the Incommensurate rows.
        for(const [key,value] of fn.currentMomentSettings())cifState.structureMomentSettings.set(key,value);
        cifState.structureMomentStructureType=["collinear","helical","sinusoidal","incommensurate"].includes(requestedType)?requestedType:"collinear";
        structureTypeSelect.value=cifState.structureMomentStructureType;
        syncMomentStructureModeControls();
        if(wasIcm!==(cifState.structureMomentStructureType==="incommensurate") || wasEditing!==!!cifState.importedMagneticEditMode){
          $('cifMagMomentRows')?.replaceChildren();
          fn.updateMagneticMomentRows(fn.currentStructureForViewer()?.structure||null);
        }
        syncIncommensurateControls();
        fn.saveStructureViewerState();
        fn.renderCifStructureIfVisible();
      });
    }
  }
  if(axisSelect){
    axisSelect.value=fn.sourceIsMagneticCif() && !cifState.importedMagneticEditMode ? "mcif" : cifState.structureMomentRotationAxis;
    if(!axisSelect.dataset.structureBound){
      axisSelect.dataset.structureBound="1";
      axisSelect.addEventListener("change",()=>{
        const requestedAxis=axisSelect.value;
        fn.activateImportedMagneticEditing();
        cifState.structureMomentRotationAxis=["a","b","c"].includes(requestedAxis)?requestedAxis:"c";
        fn.saveStructureViewerState();
        fn.renderCifStructureIfVisible();
      });
    }
  }
  if(chiralitySelect){
    chiralitySelect.value=fn.sourceIsMagneticCif() && !cifState.importedMagneticEditMode ? "mcif" : cifState.structureMomentChirality;
    if(!chiralitySelect.dataset.structureBound){
      chiralitySelect.dataset.structureBound="1";
      chiralitySelect.addEventListener("change",()=>{
        const requestedChirality=chiralitySelect.value;
        fn.activateImportedMagneticEditing();
        cifState.structureMomentChirality=requestedChirality==="CW"?"CW":"CCW";
        fn.saveStructureViewerState();
        fn.renderCifStructureIfVisible();
      });
    }
  }
  syncMomentStructureModeControls();
  const fill=$("cifMomentIcmFill");
  if(fill && !fill.dataset.structureBound){
    fill.dataset.structureBound="1";
    fill.addEventListener("click",()=>fn.fillIncommensurateHelix());
  }
  syncIncommensurateControls();
}
// Incommensurate type: Mode shows "Incommensurate" (fixed), Direction does not
// apply (M1, M2 are crystal-axis components) and the Fill helix draft is shown.
// Rotation axis and Chirality stay active: they define the Fill helix.
function syncIncommensurateControls(){
  const structure=fn.currentStructureForViewer()?.structure||null;
  const icm=fn.spinEditingIsIncommensurate(structure);
  const editing=$("cifSpinEditingMode");
  if(editing){
    // Incommensurate: each atom of the cell has its own M1, M2 and phase
    // (no symmetry is used), shown as Manual.
    if(icm){ editing.value="individual"; editing.disabled=true; editing.title="Incommensurate: M1, M2 and the phase are entered for each atom (no symmetry)."; }
    else{ editing.value=cifState.structureSpinEditingMode; editing.disabled=false; editing.title=""; }
  }
  const direction=$("cifMomentDirectionMode");
  // Incommensurate: M1 and M2 are always a, b, c components (the Polar/a, b, c
  // preference is kept and shown again for the other types).
  if(direction){ direction.disabled=icm; direction.value=icm?"cartesian":cifState.structureMomentDirectionMode; direction.title=icm?"Incommensurate: M1 and M2 are components along a, b and c (μB).":""; }
  const fill=$("cifMomentIcmFillRow"); if(fill) fill.hidden=!icm;
  // Magnetic space group (above the table): for a commensurate structure.
  const groupRow=$("cifMagneticGroupRow");
  if(groupRow){ const editable=fn.magneticGroupEditable(); if(groupRow.dataset.editable!==String(editable)){ groupRow.dataset.editable=String(editable); fn.updateImportedUnitCellPanels?.(); } }
  // Types offered: every type (an mCIF also "mCIF"). For an mCIF, a type of
  // the other kind than the file (Collinear, Helical, Sinusoidal for an
  // incommensurate mCIF; Incommensurate for a commensurate one) uses its
  // crystallographic structure (see currentStructureForViewer), so it needs
  // that structure. A k that does not suit the type gives a warning (Spins note).
  const typeSelect=$("cifMomentStructureType");
  const viewer=fn.currentStructureForViewer();
  const mcif=viewer?.mcifSource || (structure?.magnetic ? structure : null);
  const hasParent=!mcif || !!fn.mcifParentStructure(mcif);
  const incMcif=!!mcif?.incommensurateSingleQ;
  for(const option of typeSelect?.options||[]){
    if(option.value==="mcif") continue;
    const foreign=!!mcif && (incMcif ? option.value!=="incommensurate" : option.value==="incommensurate");
    option.disabled=foreign && !hasParent;
    option.title=option.disabled ? "The crystal structure of this mCIF could not be loaded into the CIF Generator." : "";
  }
}
}
