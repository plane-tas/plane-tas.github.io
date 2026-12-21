// CIF Generator startup (space-group data, restore) and event wiring.
// Part of the CIF/Structure UI (see ../cif-ui.js for how the parts are wired).
import {fetchJsonOnce} from '../../app/data-loader.js';
import {enableWithPlot} from '../../core/plot-bound-button.js';
export function installGeneratorInit(ctx){
  const {deps:{
    $, getSelectedCifFileName, getSelectedCifStructure, getSelectedCifText, updateModeVisibility
  }, state:cifState, fn}=ctx;
  Object.assign(fn,{
    initializeCifGenerator
  });

async function initializeCifGenerator(){
  const select=$("cifSpaceGroup");
  if(!select) return;
  cifState.restoringCifStartup=true;
  try{
    // Shared with the request app.js starts at start-up (same error message).
    const data=await fetchJsonOnce("space-groups.json");
    cifState.cifSpaceGroups=Array.isArray(data) ? data : data.space_groups;
    if(!Array.isArray(cifState.cifSpaceGroups) || cifState.cifSpaceGroups.length!==230) throw new Error("space-groups.json must hold the 230 space groups.");
    fn.populateSampleSpaceGroupControls();
    if($("cifCrystalSystem")) $("cifCrystalSystem").value="custom";
    fn.populateCifSpaceGroupOptions(1);
    if(!getSelectedCifStructure()) fn.restoreSelectedCifLocal();
    // The Positions table starts empty (Add makes the first row) until a
    // structure is loaded or a saved editor draft is restored.
    fn.updateCifSpaceGroupInfo();
    if(!(Number($("cifReflectionEnergy")?.value)>0)) fn.syncCifReflectionBeamFromInstrument();
    if(getSelectedCifStructure()){
      const loaded=getSelectedCifStructure(),source=getSelectedCifText();
      fn.loadParsedCifIntoGenerator(fn.editorStructureFromMcif(loaded,source),
        getSelectedCifFileName()||"selected_structure.cif",{message:false});
      fn.updateImportedUnitCellPanels(loaded,source);
    }
    // Current, user-edited values win on a normal reload. New-file imports
    // are separately handled by loadCifText(..., {persist:true}).
    fn.restoreCifGeneratorAtomsState();
    fn.initializePositionTableToolbar();
    // Keep the generator cell, symmetry choice and title together with atomic
    // rows. Programmatic constraint updates settle before the change handler.
    for(const id of [...Object.values(cifState.CIF_LATTICE_FIELDS),'cifCrystalSystem',
      'cifSpaceGroup','cifSpaceGroupNumber','cifGeneratedName']){
      const field=$(id);
      if(!field || field.dataset.draftSaveBound)continue;
      field.dataset.draftSaveBound='1';
      field.addEventListener('input',()=>fn.saveCifGeneratorAtomsState());
      field.addEventListener('change',()=>fn.saveCifGeneratorAtomsState());
    }

    fn.setCifGeneratedReady(false);
    // Explicit startup synchronization: assigning select.value never fires
    // a change event, and downstream generic persistence must not own it.
    $("cifOutputFormat")?.dispatchEvent(new Event("change"));
    fn.recalculateGeneratedReflections();
    fn.setUnifiedGeneratorOutputTab(fn.readSavedGeneratorOutputTab());
    cifState.generatorOutputTabRestored=true;
    fn.restoreStructureViewerState();
    // The loaded CIF/mCIF is authoritative after ALL editor/viewer restores.
    // The saved sidebar settings may predate the file import, and the editor
    // may initially start in Custom. Align both SG controls to the file.
    const restoredFileGroup=getSelectedCifStructure() &&
      fn.findGeneratorSpaceGroup(fn.editorStructureFromMcif(getSelectedCifStructure(),getSelectedCifText()));
    if(restoredFileGroup){
      fn.setSampleSpaceGroup(restoredFileGroup.number,{recalc:false});
      // Leave the restored editor draft authoritative; only synchronize Sample.
      fn.updateCifSpaceGroupInfo();
    }

    select.addEventListener("change",fn.updateCifSpaceGroupInfo);
    $("cifCrystalSystem")?.addEventListener("change",()=>{
      const before=Number(select.value);
      const selected=fn.populateCifSpaceGroupOptions(before);
      fn.updateCifSpaceGroupInfo();
      if(selected?.number!==before){
        // A new System may select a different group. Reuse the existing
        // change listeners for Sample synchronization and recalculation.
        select.dispatchEvent(new Event("change",{bubbles:true}));
        fn.invalidateGeneratedCif("");
      }
    });
    fn.bindSpaceGroupIntegerEntry($("cifSpaceGroupNumber"));
    $("cifSpaceGroupNumber")?.addEventListener("change",fn.jumpToCifSpaceGroupNumber);
    $("cifSpaceGroupNumber")?.addEventListener("keydown",ev=>{ if(ev.key==="Enter"){ ev.preventDefault(); fn.jumpToCifSpaceGroupNumber(); } });
    // Cell synchronization applies constraints on change, not each keystroke.
    // Output file name: left empty, it gets back the name of the input file
    // (generated_structure without one) as soon as it is left.
    const refillGeneratedName=()=>{
      const el=$("cifGeneratedName");
      if(el && !el.value.trim()) el.value=fn.cleanCifBaseName(getSelectedCifFileName?.()||"");
    };
    $("cifGeneratedName")?.addEventListener("blur",refillGeneratedName);
    $("cifGeneratedName")?.addEventListener("change",()=>{
      refillGeneratedName();
      $("cifGeneratedName").value=fn.cleanCifBaseName($("cifGeneratedName").value);
      fn.invalidateGeneratedMcif();
    });

    // Any structure-input edit invalidates the reviewed/generated snapshot.
    // Save/Set therefore always operate on exactly what the user last reviewed.
    const inputPane=document.querySelector(".cif-generator-input-pane");
    const outputPane=document.querySelector(".cif-generator-output-pane");

    // Keep the CIF output frame equal to the actual Structure input frame on
    // desktop.  The output content itself remains scrollable; generated CIF
    // text / reflection rows must never grow the outer workspace.
    const syncCifOutputPaneHeight=()=>{
      if(!inputPane || !outputPane) return;
      if(window.matchMedia("(max-width: 1180px)").matches){
        outputPane.style.height="";
        return;
      }
      const h=Math.ceil(inputPane.getBoundingClientRect().height);
      if(h>0) outputPane.style.height=`${h}px`;
    };
    if(typeof ResizeObserver!=="undefined" && inputPane){
      const cifInputResizeObserver=new ResizeObserver(syncCifOutputPaneHeight);
      cifInputResizeObserver.observe(inputPane);
    }
    window.addEventListener("resize",syncCifOutputPaneHeight);
    requestAnimationFrame(syncCifOutputPaneHeight);

    const physicalEditorChanged=ev=>{
      const target=ev.target;
      if(!target) return;
      const physical=target.closest?.('#cifAtomRows, #cifAtomDetailedRows') ||
        ['cifSpaceGroup','cifSpaceGroupNumber','cifA','cifB','cifC','cifAlpha','cifBeta','cifGamma'].includes(target.id);
      if(!physical) return;
      // Crystallographic inputs have their own direct listeners below.  The
      // delegated handler only invalidates the draft / schedules calculations.
      cifState.liveNuclearCellReference="editor";
      fn.updateLiveEditorNuclearSource();
      fn.scheduleLiveReflectionRecalc({nuclear:true,magnetic:true});
    };
    // Directly bind the editable Cell fields.  Delegated change handling alone
    // proved unreliable when the editor is switched/rebuilt or another field
    // contains an incomplete numeric entry.
    const onEditorCellInput=ev=>{
      const id=ev.currentTarget?.id || ev.target?.id || "";
      fn.syncCrystallographicCell("editor",{refresh:true,changedId:id,commit:ev.type==="change"});
    };
    for(const id of ["cifA","cifB","cifC","cifAlpha","cifBeta","cifGamma"]){
      $(id)?.addEventListener("input",onEditorCellInput);
      $(id)?.addEventListener("change",onEditorCellInput);
    }
    for(const id of ["cifSpaceGroup","cifSpaceGroupNumber"]){
      $(id)?.addEventListener("change",onEditorCellInput);
    }
    // The output file name is outside the Structure editor: a new name only
    // makes the generated file stale.
    $("cifGeneratedName")?.addEventListener("input",()=>fn.invalidateGeneratedCif());
    $("cifGeneratedName")?.addEventListener("change",()=>fn.invalidateGeneratedCif());
    inputPane?.addEventListener("input",ev=>{
      // Display filters and output settings (format, file name) are not
      // edits of the structure: the Structure source stays as it is.
      if(ev.target?.id?.startsWith('cifMag') ||
         ['cifPositionEditingMode','cifPositionTableElement','cifOutputFormat'].includes(ev.target?.id))return;
      // A new file name only makes the generated file stale.
      if(ev.target?.id==='cifGeneratedName'){ fn.invalidateGeneratedCif(); return; }
      physicalEditorChanged(ev);
      if(["cifLoadFile","cifReflectionEnergy","cifReflectionWavelength","cifReflectionWavevector"].includes(ev.target?.id)) return;
      if(cifState.cifStructureSourcePreference==="loaded") cifState.cifStructureSourcePreference="generated";
      fn.invalidateGeneratedCif();
      fn.renderCifStructureIfVisible();
    });
    inputPane?.addEventListener("change",ev=>{
      // Display filters and output settings (format, file name) are not
      // edits of the structure: the Structure source stays as it is.
      if(ev.target?.id?.startsWith('cifMag') ||
         ['cifPositionEditingMode','cifPositionTableElement','cifOutputFormat'].includes(ev.target?.id))return;
      // A new file name only makes the generated file stale.
      if(ev.target?.id==='cifGeneratedName'){ fn.invalidateGeneratedCif(); return; }
      physicalEditorChanged(ev);
      if(["cifLoadFile","cifReflectionEnergy","cifReflectionWavelength","cifReflectionWavevector"].includes(ev.target?.id)) return;
      if(cifState.cifStructureSourcePreference==="loaded") cifState.cifStructureSourcePreference="generated";
      fn.invalidateGeneratedCif();
      fn.renderCifStructureIfVisible();
    });

    // Structure editor › Positions (not inside the input pane): an edited site
    // (element, x, y, z, occupancy, Biso, Uij) makes the Structure, Atoms and
    // Spins follow the editor, also for a file selected in the sidebar or
    // loaded here, as any other structure input does.
    const siteKeys=structure=>(structure?.asymmetricSites||[]).map((s,i)=>({key:fn.momentKey({...s,siteIndex:i}),xyz:[s.x,s.y,s.z].map(Number)}));
    const positionsEdited=ev=>{
      if(!ev.target?.closest?.('#cifAtomRows, #cifAtomDetailedRows')) return;
      // Spins set on a site stay with it when its element (and so its key,
      // e.g. 0:Mn1 → 0:Eu1) changes: the shown settings are kept first.
      const before=siteKeys(fn.currentStructureForViewer()?.structure);
      for(const [k,v] of fn.currentMomentSettings()) cifState.structureMomentSettings.set(k,v);
      // A magnetic file (mCIF) stays the source: its moments and magnetic
      // symmetry are not in the editor; changed elements are shown on it
      // (currentStructureForViewer).
      const pref=cifState.cifStructureSourcePreference;
      const file=pref==="selected" ? getSelectedCifStructure() : pref==="loaded" ? cifState.loadedGeneratorCifStructure : null;
      if((pref==="selected" || pref==="loaded") && !file?.magnetic) cifState.cifStructureSourcePreference="generated";
      // (The structure after the edit is built from the editor; the tables
      // are redrawn below, after the settings are moved.)
      const after=siteKeys(fn.currentStructureForViewer()?.structure), m=cifState.structureMomentSettings;
      after.forEach((s,i)=>{
        const b=before[i];
        if(b && b.key!==s.key && m.has(b.key) && b.xyz.every((v,j)=>Math.abs(v-s.xyz[j])<1e-6)) m.set(s.key,{...m.get(b.key)});
      });
      fn.invalidateGeneratedCif();
      physicalEditorChanged(ev);
      fn.renderCifStructureIfVisible();
    };
    for(const type of ["input","change"]) $("cifGeneratorPanel")?.addEventListener(type,ev=>{
      if(inputPane?.contains(ev.target)) return;   // handled above
      positionsEdited(ev);
    });

    $("cifReloadCurrent")?.addEventListener("click",()=>{
      // The file as loaded (all its structures), with the structure chosen.
      const src=fn.selectedCifSource?.();
      const text=src?.text||getSelectedCifText(),name=getSelectedCifFileName()||'selected_structure.cif';
      if(!text){fn.setCifGeneratorMessage('No source CIF/mCIF is available to reload.',true);return;}
      try{
        fn.loadCifText(text,name,{persist:true,block:src?.block||''});
        fn.updateImportedUnitCellPanels(getSelectedCifStructure(),getSelectedCifText());
        fn.setCifGeneratorMessage(`Reloaded the original ${name}.`);
      }catch(err){fn.setCifGeneratorMessage(err?.message||String(err),true);}
    });
    $("cifShowCurrent")?.addEventListener("click",()=>{
      const text=fn.selectedCifSource?.()?.text||getSelectedCifText();
      if(!text){fn.setCifGeneratorMessage("No current CIF/mCIF is selected.",true);return;}
      const fileName=getSelectedCifFileName()||"selected CIF/mCIF";
      fn.showUnifiedCifPreview(text,`Loaded file: ${fileName}`);
      fn.setCifGeneratorMessage(`Showing loaded file: ${fileName}.`);
    });
    $("cifShowGenerated")?.addEventListener("click",()=>{
      // The file of the selected output format, otherwise the other one.
      let mcif=$("cifOutputFormat")?.value==="mcif";
      if(!(mcif?cifState.lastGeneratedMcifText:cifState.lastGeneratedCifText)) mcif=!mcif;
      const text=mcif?cifState.lastGeneratedMcifText:cifState.lastGeneratedCifText;
      const fileName=mcif?cifState.lastGeneratedMcifName:cifState.lastGeneratedCifName;
      if(!text){fn.setCifGeneratorMessage(`Generate ${mcif?"mCIF":"CIF"} first to show its output.`,true);return;}
      fn.showUnifiedCifPreview(text,`Generated file: ${fileName}`);
      fn.setCifGeneratorMessage(`Showing generated file: ${fileName}.`);
    });
    $("cifCopyAtom")?.addEventListener("click",fn.copySelectedCifAtomRows);
    $("cifRemoveAtom")?.addEventListener("click",fn.removeSelectedCifAtomRows);
    $("cifAddAtom")?.addEventListener("click",()=>fn.addCifAtomRow());
    $("cifLoadExisting")?.addEventListener("click",()=>$("cifLoadFile")?.click());
    // Clear is shared, too: all three filename fields and attenuation reset.
    $("cifStructureClearAll")?.addEventListener("click",fn.clearStructureEditor);
    $("cifLoadFile")?.addEventListener("change",async ev=>{
      const file=ev.target.files?.[0];
      try{ await fn.loadCifIntoGenerator(file); }
      catch(err){ fn.setCifGeneratorMessage(err?.message||String(err),true); }
      finally{ ev.target.value=""; }
    });

    $("cifOutputGenerate")?.addEventListener("click",()=>{
      const mcif=$("cifOutputFormat")?.value==="mcif";
      const nameInput=$("cifGeneratedName");
      const previousName=nameInput?.value ?? "generated_structure";
      if(nameInput) nameInput.value=fn.nextCifGeneratedBaseName(previousName);
      try{ if(mcif) fn.generateP1McifForReview(); else fn.generateCifForReview(); }
      catch(err){
        if(nameInput) nameInput.value=previousName;
        if(mcif) fn.invalidateGeneratedMcif(); else fn.invalidateGeneratedCif("");
        fn.setCifGeneratorMessage(err?.message||String(err),true);
      }
    });
    $("cifOutputDownload")?.addEventListener("click",()=>{
      const mcif=$("cifOutputFormat")?.value==="mcif";
      const text=mcif?cifState.lastGeneratedMcifText:cifState.lastGeneratedCifText;
      const name=mcif?cifState.lastGeneratedMcifName:cifState.lastGeneratedCifName;
      if(!text){ fn.setCifGeneratorMessage("Press Generate before downloading.",true); return; }
      fn.downloadGeneratedCif(text,name);
      fn.setCifGeneratorMessage(`Saved ${name}.`);
    });
    $("cifDownloadTable")?.addEventListener("click",()=>{
      try{ fn.downloadCifReflectionTable(); }
      catch(err){ fn.setCifGeneratorMessage(err?.message||String(err),true); }
    });
    $("cifDownloadPattern")?.addEventListener("click",()=>{
      try{ fn.downloadPowderPattern(); }
      catch(err){ fn.setCifGeneratorMessage(err?.message||String(err),true); }
    });
    $("cifOutputSet")?.addEventListener("click",()=>{
      try{
        const mcif=$("cifOutputFormat")?.value==="mcif";
        const text=mcif?cifState.lastGeneratedMcifText:cifState.lastGeneratedCifText;
        const name=mcif?cifState.lastGeneratedMcifName:cifState.lastGeneratedCifName;
        if(!text) throw new Error(`Press Generate before setting the ${mcif?"mCIF":"CIF"}.`);
        if($("sampleMode")?.value!=="single"){
          $("sampleMode").value="single"; updateModeVisibility();
        }
        // loadCifText() treats every loaded file as new and discards the
        // generated CIF/mCIF. Setting the generated file must not: keep the
        // generated text (and its preview) so it can still be downloaded or
        // set again. Reflections keep following the selected file, so the
        // generated *parsed* snapshot is deliberately not restored.
        const kept={
          cifText:cifState.lastGeneratedCifText, cifName:cifState.lastGeneratedCifName,
          mcifText:cifState.lastGeneratedMcifText, mcifName:cifState.lastGeneratedMcifName,
          preview:$("cifPreview")?.textContent, context:$("cifPreviewContext")?.textContent
        };
        const parsed=fn.loadCifText(text,name);
        cifState.lastGeneratedCifText=kept.cifText; cifState.lastGeneratedCifName=kept.cifName;
        cifState.lastGeneratedMcifText=kept.mcifText; cifState.lastGeneratedMcifName=kept.mcifName;
        if($("cifPreview") && kept.preview!==undefined) $("cifPreview").textContent=kept.preview;
        if($("cifPreviewContext") && kept.context!==undefined) $("cifPreviewContext").textContent=kept.context;
        fn.setCifGeneratedReady(true);
        cifState.cifStructureSourcePreference="selected";
        fn.saveStructureViewerState();
        fn.renderCifStructureIfVisible();
        fn.setCifGeneratorMessage(`Set ${name} as the selected ${mcif?"mCIF":"CIF"}: ${parsed.atoms.length} expanded atom(s).`);
      }catch(err){ fn.setCifGeneratorMessage(err?.message||String(err),true); }
    });

    for(const button of document.querySelectorAll("[data-generator-output-tab]")){
      button.addEventListener("click",()=>fn.setUnifiedGeneratorOutputTab(button.dataset.generatorOutputTab,{persist:true}));
    }
    // Combined nuclear + magnetic reflection table (sorting, row selection, display options).
    fn.initializeReflectionTable();
    fn.initializeGeneratorTableOutsideClick();
    $("tabCifGenerator")?.addEventListener("click",()=>requestAnimationFrame(fn.renderCifStructureIfVisible));
    enableWithPlot($("cifSaveFigure"),$("cifStructurePlot"));
    if($("cifSaveFigure")) $("cifSaveFigure").onclick=()=>fn.saveStructureFigure().catch(err=>{fn.setCifGeneratorMessage?.(`Save figure failed: ${err?.message||err}`,true);});
    
    const unitCellSelect=$("cifUnitCellMode");
    if(unitCellSelect){ unitCellSelect.value=cifState.structureUnitCellMode; unitCellSelect.addEventListener("change",()=>{ cifState.structureUnitCellMode=unitCellSelect.value; fn.saveStructureViewerState(); fn.renderCifStructureIfVisible(); }); }
    const cellReferenceSelect=$("cifUnitCellReference");
    if(cellReferenceSelect){ cellReferenceSelect.value=cifState.structureUnitCellReference;
      cellReferenceSelect.addEventListener("change",()=>{
        cifState.structureUnitCellReference=cellReferenceSelect.value==="magnetic"?"magnetic":"crystallographic";
        fn.updateStructureUnitCellReference(fn.currentStructureForViewer());
        fn.saveStructureViewerState();fn.renderCifStructureIfVisible();
      });
    }
    for(const button of document.querySelectorAll("[data-cif-structure-view]")){
      button.addEventListener("click",()=>{
        cifState.cifStructureViewMode=button.dataset.cifStructureView || "a";
        cifState.structureCameraPresetRevision++;
        // Prevent the old WebGL camera from overwriting this preset while the
        // replacement Plotly scene is being prepared.
        fn.stopStructureCameraWatch();
        cifState.structureProgrammaticCameraUpdate=true;
        const source=fn.currentStructureForViewer();
        const basis=fn.directLatticeBasis(source?.structure?.lattice);
        if(basis){
          // IMPORTANT: do not apply a preset view with Plotly.relayout().
          // In Plotly gl3d that can leave the live WebGL camera detached from
          // _fullLayout.scene.camera until the next Plotly.react() (for example
          // after editing x/y/z range).  The coordinate triads then see a stale
          // camera and appear frozen.  Store the requested camera and rebuild the
          // scene through the same Plotly.react() path used by normal viewer
          // redraws so the live camera and layout camera stay synchronized.
          const camera=fn.structureCameraForView(cifState.cifStructureViewMode,basis,fn.currentStructureCameraDistance());
          cifState.structureCameraState=fn.copyStructureCamera(camera);
          cifState.structureCameraWatchSignature="";
          fn.updateStructureOrientationTriads(basis,camera);
        }
        fn.saveStructureViewerState();
        fn.renderCifStructureView();
      });
    }
    fn.prepareStructureViewerControls();
    // Changing display mode must rebuild the geometry immediately.
    fn.syncStructureBondDisplayModeControls();
    for(const input of document.querySelectorAll('input[name="cifStructureStyle"]')){
      if(input.dataset.styleModeBound)continue;
      input.dataset.styleModeBound='1';
      input.addEventListener('change',()=>{
        if(!input.checked)return;
        cifState.structureBondDisplayMode=['bonds','polyhedral','both'].includes(input.value)?input.value:'bonds';
        fn.saveStructureViewerState();
        fn.renderCifStructureIfVisible();
      });
    }
    const styleBulkToggle=$("cifStyleBulkCheckbox");
    if(styleBulkToggle && !styleBulkToggle.dataset.structureBound){
      styleBulkToggle.dataset.structureBound="1";
      styleBulkToggle.addEventListener("change",()=>fn.setAllStructureBondRulesVisible(styleBulkToggle.checked));
    }
    $("cifAddBondRule")?.addEventListener("click",()=>fn.addStructureBondRule());
    $("cifCopyBondRule")?.addEventListener("click",fn.copySelectedStructureBondRules);
    $("cifRemoveBondRule")?.addEventListener("click",fn.removeSelectedStructureBondRules);
    // Split range controls bind themselves in createSplitRangeControls(). The
    // legacy combined inputs stay hidden and synchronized only for saved-state
    // compatibility; do not attach redraw handlers to them.
    const propagationStructureRefresh=()=>{ fn.refreshMomentPropagationVectorSelect(); fn.saveStructureViewerState(); fn.renderCifStructureIfVisible(); };
    $("propagationVectors")?.addEventListener("input",propagationStructureRefresh);
    $("propagationVectors")?.addEventListener("change",()=>{
      if(fn.spinModeIsManual()){
        for(const [key,value] of fn.currentMomentSettings())cifState.structureMomentSettings.set(key,value);
        fn.dropDerivedIndividualSpins();
        $('cifMagMomentRows')?.replaceChildren();
        fn.updateMagneticMomentRows(fn.currentStructureForViewer()?.structure||null);
      }
      propagationStructureRefresh();
    });
    $("propagationVectors")?.addEventListener("click",()=>requestAnimationFrame(propagationStructureRefresh));
    $("addPropagationVector")?.addEventListener("click",()=>requestAnimationFrame(propagationStructureRefresh));
    const reflectionFilterIds=[
      "cifReflectionAlongU","cifReflectionAlongV",
      "cifReflectionWithinS2Max","cifReflectionLambdaHalf"
    ];
    for(const id of reflectionFilterIds){
      $(id)?.addEventListener("change",fn.recalculateGeneratedReflections);
    }
    $("cifReflectionEnergy")?.addEventListener("change",()=>fn.syncCifReflectionBeamFrom("energy"));
    $("cifReflectionWavelength")?.addEventListener("change",()=>fn.syncCifReflectionBeamFrom("wavelength"));
    $("cifReflectionWavevector")?.addEventListener("change",()=>fn.syncCifReflectionBeamFrom("wavevector"));
    // From instrument copies the fixed energy (E, λ, k as the instrument
    // gives them); the change event lets the saved state follow.
    $("cifReflectionFromInstrument")?.addEventListener("click",ev=>{
      fn.syncCifReflectionBeamFromInstrument();
      fn.recalculateGeneratedReflections();
      ev.currentTarget.dispatchEvent(new Event("change",{bubbles:true}));
    });
    // The instrument sets the 2θ range shown (within instrument 2θ max);
    // typed energies after a pause, as the Q-E maps.
    let generatorRangeTimer=null;
    $("energy")?.addEventListener("input",()=>{ clearTimeout(generatorRangeTimer); generatorRangeTimer=setTimeout(fn.recalculateGeneratedReflections,500); });
    $("energy")?.addEventListener("change",()=>{ clearTimeout(generatorRangeTimer); fn.recalculateGeneratedReflections(); });
    for(const id of ["energyMode","instrument"]) $(id)?.addEventListener("change",fn.recalculateGeneratedReflections);
    $("S2maxEffective")?.addEventListener("change",fn.recalculateGeneratedReflections);
    // Synchronize both crystallographic panels, then recompute nuclear peaks.
    const onSampleLatticeInput=ev=>fn.syncCrystallographicCell("sample",{changedId:ev.target?.id||"",commit:ev.type==="change"});
    for(const id of ['a','b','c','alpha','beta','gamma']){
      $(id)?.addEventListener('input',onSampleLatticeInput);
      $(id)?.addEventListener('change',onSampleLatticeInput);
    }
    for(const id of ['sampleSpaceGroup','sampleSpaceGroupNumber']){
      $(id)?.addEventListener('change',onSampleLatticeInput);
    }
    // Positions is a sibling of .cif-generator-input-pane in the unified UI,
    // so inputPane's delegated listeners never receive its input/change events.
    // Bind directly to stable row containers; their child rows are rebuilt on
    // import, paste, copy and deletion.
    const onLivePositionsEdit=event=>{
      if(!event.target?.matches?.('input, select')) return;
      cifState.liveNuclearCellReference="editor";
      fn.updateLiveEditorNuclearSource();
      fn.scheduleLiveReflectionRecalc({nuclear:true,magnetic:false});
    };
    for(const id of ["cifAtomRows","cifAtomDetailedRows"]){
      const host=$(id);
      if(host && !host.dataset.nuclearLiveBound){
        host.addEventListener("input",onLivePositionsEdit);
        host.addEventListener("change",onLivePositionsEdit);
        host.dataset.nuclearLiveBound="1";
      }
    }
    // Structural row operations do not necessarily emit an input/change event.
    // Rebuild the calculation snapshot after the click handler mutates rows.
    for(const id of ["cifAddAtom","cifRemoveAtom","cifCopyAtom"]){
      const button=$(id);
      if(button && !button.dataset.nuclearLiveBound){
        button.addEventListener("click",()=>requestAnimationFrame(()=>{
          cifState.liveNuclearCellReference="editor";
          fn.updateLiveEditorNuclearSource();
          fn.scheduleLiveReflectionRecalc({nuclear:true,magnetic:false});
        }));
        button.dataset.nuclearLiveBound="1";
      }
    }
    // Atoms settings can affect displayed structure; keep the nuclear table in
    // step even when controls are rebuilt dynamically. Pure color changes do
    // not alter physical intensities, but are harmlessly coalesced here.
    $("cifAtomColorRows")?.addEventListener("change",()=>fn.scheduleLiveReflectionRecalc({nuclear:true,magnetic:false}));
    // Spins, propagation vector and structure type only affect magnetic peaks.
    // Recalculate automatically only once a magnetic table has been requested.
    const requestMagneticUpdate=()=>fn.scheduleLiveReflectionRecalc({nuclear:false,magnetic:true});
    for(const id of ['cifMagMomentRows','cifMomentStructureType','cifMomentRotationAxis',
      'cifMomentChirality','cifMomentPropagationVector',
      'cifSpinEditingMode','propagationVectors','cifSpinBulkCheckbox']){
      $(id)?.addEventListener('input',requestMagneticUpdate);
      $(id)?.addEventListener('change',requestMagneticUpdate);
    }
    // Fill helix rewrites M1 and M2 of the Incommensurate rows.
    $('cifMomentIcmFill')?.addEventListener('click',requestMagneticUpdate);
    for(const id of ["Uh","Uk","Ul","Vh","Vk","Vl"]){
      $(id)?.addEventListener("change",fn.recalculateGeneratedReflections);
    }
    requestAnimationFrame(fn.renderCifStructureIfVisible);
  }catch(err){
    select.innerHTML='<option value="">Space-group data unavailable</option>';
    for(const id of ["cifLoadExisting","cifOutputGenerate","cifOutputDownload","cifDownloadTable","cifOutputSet","cifSpaceGroupNumber"]){ if($(id)) $(id).disabled=true; }
    fn.setCifGeneratorMessage(`Space-group data not loaded: ${err?.message||String(err)}`,true);
  }finally{
    // The whole asynchronous startup is finished: subsequent real edits
    // must be written immediately, whereas initialization writes were barred.
    cifState.restoringCifStartup=false;
  }
}
}
