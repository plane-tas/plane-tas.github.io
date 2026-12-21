// Selected sample CIF: status display, local persistence, loading and clearing CIF/mCIF files.
// Part of the CIF/Structure UI (see ../cif-ui.js for how the parts are wired).
import {CIF_MAGNETIC_CELL_STORAGE_KEY, SELECTED_CIF_STORAGE_KEY} from './constants.js';
import {cifStructureNames, cifTextForStructure} from '../cif-structure.js';

export function installSelectedCif(ctx){
  const {deps:{
    $, checkedValue, clearError, getSelectedCifFileName, getSelectedCifStructure, getSelectedCifText,
    parseCifStructure, saveLeftPanelState, scheduleRecalc, setPropagationVectorsFromFile,
    setSelectedCifState, updateAbsorptionCalculator, updateAutoW
  }, state:cifState, fn}=ctx;
  Object.assign(fn,{
    clearSelectedCif, clearStructureEditor, loadCifText, restoreSelectedCifLocal, selectCifFile, selectedCifSource, syncSfColorMaxControl,
    updateCifUI, updateImportedUnitCellPanels, updateMagneticCellPanel
  });

function hasSelectedCif(){
  return checkedValue("sampleMode")==="single" && !!getSelectedCifStructure();
}

// Show a file name in a read-only box so that its extension stays visible.
const fileNameCanvas=document.createElement("canvas").getContext("2d");
function showFileName(el,name){
  if(!el) return;
  el.dataset.fullName=name||"";
  el.title=name||"";
  if(!name){ el.value="No file selected"; return; }
  const cs=getComputedStyle(el);
  fileNameCanvas.font=`${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const room=el.clientWidth-(parseFloat(cs.paddingLeft)||0)-(parseFloat(cs.paddingRight)||0)-2;
  const fits=t=>fileNameCanvas.measureText(t).width<=room;
  if(!(room>0) || fits(name)){ el.value=name; return; }
  const dot=name.lastIndexOf("."), ext=dot>0 ? name.slice(dot) : "", stem=dot>0 ? name.slice(0,dot) : name;
  // Keep the extension and the last few characters before it.
  const tail=stem.slice(-3)+ext;
  let lo=0, hi=stem.length-3;
  while(lo<hi){ const mid=(lo+hi+1)>>1; if(fits(stem.slice(0,mid)+"…"+tail)) lo=mid; else hi=mid-1; }
  el.value=lo>0 ? stem.slice(0,lo)+"…"+tail : "…"+ext;
}
// Re-fit when the boxes change width.
if(typeof ResizeObserver==="function"){
  const ro=new ResizeObserver(entries=>{ for(const e of entries){ const el=e.target; if(el.dataset.fullName) showFileName(el,el.dataset.fullName); } });
  queueMicrotask(()=>{ for(const id of ["cifFileName","cifGeneratorSourceName","corrCifName"]){ const el=document.getElementById(id); if(el) ro.observe(el); } });
}

function updateCifUI(){
  const row=$("cifSelectRow");
  if(row) row.classList.remove("hidden");
  // File name boxes: the whole name when it fits, otherwise the start, "…"
  // and the end with the extension (.cif / .mcif stays visible); the hover
  // text is the full file name.
  const fileName=getSelectedCifFileName();
  for(const id of ["cifFileName","cifGeneratorSourceName","corrCifName"]) showFileName($(id),fileName);
  updateStructureChoice();
  const clearButton=$("cifClearButton");
  if(clearButton) clearButton.disabled=!getSelectedCifStructure();
  const showCurrentButton=$("cifShowCurrent");
  if(showCurrentButton) showCurrentButton.disabled=!getSelectedCifText();
  if($("cifReloadCurrent")) $("cifReloadCurrent").disabled=!getSelectedCifText();
  // CIF/mCIF Preview follows the loaded file unless it shows a generated one.
  fn.syncPreviewWithLoadedFile?.();
  // (Kept for the Sample › Dispersion/Attenuation overlay; the Q-E maps set it as drawn.)
  const scaleRow=$("sfColorbarRange");
  scaleRow?.classList.toggle("hidden",!hasSelectedCif() && !scaleRow.classList.contains("qe-dispersion-colorbar") && !scaleRow.classList.contains("qe-attenuation-colorbar"));
  updateAbsorptionCalculator();
}

// A file with several structures (a multi-phase refinement: the sample and,
// e.g., its Al can): the one used is chosen in the CIF/mCIF Generator (the
// file name becomes a list "file : data_name") and under the file name of
// Neutron Attenuation (a line kept from the start, empty with one structure).
function selectedCifSource(){ return cifState.selectedCifSource||null; }
function updateStructureChoice(){
  const src=getSelectedCifStructure() ? selectedCifSource() : null;
  const names=src?.names||[];
  const multi=names.length>1;
  // CIF/mCIF Generator: Input file.
  const nameBox=$("cifGeneratorSourceName"), list=$("cifGeneratorStructureSelect");
  if(nameBox && list){
    nameBox.hidden=multi; list.hidden=!multi;
    if(multi){
      const file=getSelectedCifFileName()||"";
      const key=`${file}\n${names.join("\n")}`;
      if(list.dataset.names!==key){
        list.dataset.names=key;
        list.replaceChildren(...names.map(n=>new Option(`${file} : data_${n}`,n)));
      }
      if(!list.dataset.bound){ list.dataset.bound="1"; list.addEventListener("change",()=>chooseStructure(list.value,"cifGeneratorStructureSelect")); }
      list.value=src.block;
    }
  }
  for(const id of ["absorptionCifNote"]){
    const note=$(id);
    if(!note) continue;
    note.classList.toggle("warning",multi);
    if(!multi){
      // An invisible select keeps the height of the line.
      if(!note.querySelector("select.is-placeholder")){
        const keep=document.createElement("select");
        keep.className="cif-structure-choice is-placeholder";
        keep.disabled=true; keep.tabIndex=-1; keep.setAttribute("aria-hidden","true");
        keep.add(new Option("data_",""));
        note.replaceChildren(keep);
      }
      continue;
    }
    let select=note.querySelector("select:not(.is-placeholder)");
    if(!select || select.dataset.names!==names.join("\n")){
      select=document.createElement("select");
      select.className="cif-structure-choice";
      select.setAttribute("aria-label","Structure used");
      select.dataset.names=names.join("\n");
      for(const n of names) select.add(new Option(`data_${n}`,n));
      select.addEventListener("change",()=>chooseStructure(select.value,id));
      const text=document.createElement("span");
      text.textContent=`The file has ${names.length} structures; use`;
      note.replaceChildren(text,select);
    }
    select.value=src.block;
  }
  // A structure that could not be used: said in the tab where it was chosen
  // (Neutron Attenuation: under the line; Generator: its message line).
  const failed=multi ? cifState.structureChoiceError : null;
  const box=$("absorptionCifNoteError");
  if(box){ const text=failed?.noteId==="absorptionCifNote" ? failed.text : ""; box.textContent=text; box.hidden=!text; }
  if(failed?.noteId==="cifGeneratorStructureSelect" && !failed.shown){ failed.shown=true; fn.setCifGeneratorMessage?.(failed.text,true); }
}
function chooseStructure(block,noteId){
  const src=selectedCifSource();
  if(!src || block===src.block) return;
  try{ loadCifText(src.text,getSelectedCifFileName()||"selected_structure.cif",{newFile:true,block}); }
  catch(err){
    // The previous structure stays.
    cifState.structureChoiceError={noteId,text:`data_${block}: ${err?.message||err}`};
    updateStructureChoice();
  }
}

function syncSfColorMaxControl(source='restore'){
  const minEntry=$("sfColorMinEntry"),maxEntry=$("sfColorMaxEntry");
  if(!minEntry||!maxEntry) return;
  // The intensity scale is |F_N|² relative to its computed maximum (0…1).
  // Preserve the bound the user edited; adjust the other bound only if needed.
  const step=0.0001;
  const parse=(element,fallback)=>element.value.trim()==='' ? fallback : Number(element.value);
  const clamp01=(raw,fallback)=>Number.isFinite(raw)?Math.max(0,Math.min(1,raw)):fallback;
  let min=clamp01(parse(minEntry,0),0),max=clamp01(parse(maxEntry,1),1);
  if(max-min<step){
    if(source==='max') min=Math.max(0,max-step);
    else if(source==='min') max=Math.min(1,min+step);
    else {min=0;max=1;}
  }
  // At the endpoints, move the edited bound back inside the valid range.
  if(max-min<step){
    if(source==='max') max=Math.min(1,min+step);
    else min=Math.max(0,max-step);
  }
  minEntry.value=String(Number(min.toFixed(4)));
  maxEntry.value=String(Number(max.toFixed(4)));
}

function saveSelectedCifLocal(text,fileName,block=""){
  try{
    const payload={version:1,fileName:String(fileName||"selected_structure.cif"),text:String(text||""),block:String(block||"")};
    if(payload.text) localStorage.setItem(SELECTED_CIF_STORAGE_KEY,JSON.stringify(payload));
  }catch(_e){}
}
function restoreSelectedCifLocal(){
  let saved;
  try{ saved=JSON.parse(localStorage.getItem(SELECTED_CIF_STORAGE_KEY)||"null"); }catch(_e){ return false; }
  if(!saved || saved.version!==1 || !saved.text) return false;
  try{
    loadCifText(saved.text,saved.fileName||"selected_structure.cif",{persist:false,block:saved.block||""});
    return true;
  }catch(_e){
    try{ localStorage.removeItem(SELECTED_CIF_STORAGE_KEY); }catch(__e){}
    return false;
  }
}
// Magnetic unit cell box (Structure editor > Cell): the magnetic cell of the
// magnetic structure now drawn, as a multiple of the Cell.  It reads the ONE
// magnetic model (see magnetic-model.js), so it always agrees with the 3-D
// view: a loaded mCIF gives the multiple fixed by the file; CIF + k (also
// after Unset) the supercell of k; an incommensurate k has no finite
// supercell (a note instead); no spin, no box.
function magneticModelHasSpin(model){
  const nonzero=v=>Array.isArray(v) && v.some(x=>Math.abs(Number(x))>1e-9);
  return !!model?.sites?.some(s=>nonzero(s.moment)||nonzero(s.m1)||nonzero(s.m2)||nonzero(s.m0));
}
function updateMagneticCellPanel(){
  const box=$("cifMagneticCellBox"), note=$('cifMagneticCellNotice');
  if(!box) return;
  const selected=getSelectedCifStructure(), text=getSelectedCifText();
  let model=null;
  try{ model=fn.currentMagneticModel?.()||null; }catch(_e){ model=null; }
  let viewer=null;
  try{ viewer=fn.currentStructureForViewer?.()?.structure||null; }catch(_e){ viewer=null; }
  const fromFile=!!selected?.magnetic && !viewer?.fromMcifParent;
  // Remarks of the parser on an mCIF it cannot read in full stay visible.
  const alerts=fromFile ? (selected.warnings||[]).filter(w=>/incommensurate|superspace|single.q|fourier|wave vectors|modulat/i.test(String(w))) : [];
  const spin=magneticModelHasSpin(model);
  const incommensurate=!!model?.incommensurate;
  let noteText='';
  if(spin && incommensurate) noteText=fromFile
    ? 'Note: Incommensurate single-k mCIF: no finite magnetic supercell; the Fourier modulation is shown.'
    : 'Note: Incommensurate k: no finite magnetic supercell; the modulation is shown.';
  else if(alerts.length) noteText='Note: Magnetic modulation/superspace symmetry may be incomplete.';
  if(noteText && alerts.length) noteText+=' '+alerts.join(' ');
  if(note){ note.hidden=!noteText; note.textContent=noteText; }
  // Only the note is shown here (the magnetic cell is drawn in Structure).
  box.hidden=!noteText;
  scheduleMagneticGroupText();
}
// Magnetic space group (the Structure type of that name, in Spins).
//   The field above the Spins table, for a commensurate structure (not the
//   Incommensurate type).  Empty, the mCIF is written in P1 (shown in the
//   empty field).  "Identify" finds the group of the spins as they are now
//   and enters its name; nothing is identified on its own.  A name in the
//   field (entered, chosen from the list, or from Identify) is checked
//   against the spins a moment after each change (a short message under it;
//   Generate mCIF says the same) and the mCIF is written with that symmetry.
//   A loaded commensurate mCIF starts with the name written in it.
function magneticGroupNameOfFile(text){
  const m=String(text||'').match(/^\s*_space_group_magn[._]name_BNS\s+(.+?)\s*$/mi);
  const name=m ? m[1].replace(/^["']|["']$/g,'').trim() : '';
  return name && name!=='?' && name!=='.' ? name : '';
}
let magneticGroupTimer=0, magneticGroupBound=false;
function fillMagneticGroupList(){
  const list=$('cifMagneticGroupList');
  if(!list || list.childElementCount) return;
  const frag=document.createDocumentFragment();
  for(const name of fn.magneticGroupCandidates?.()||[]){ const o=document.createElement('option'); o.value=name; frag.appendChild(o); }
  list.replaceChildren(frag);
}
function bindMagneticGroupInput(){
  const input=$('cifMagneticGroupInput'), button=$('cifMagneticGroupFromSpins');
  if(!input || magneticGroupBound) return;
  magneticGroupBound=true;
  // The list (about 1600 names) is made when the field is first used.
  input.addEventListener('focus',fillMagneticGroupList);
  input.addEventListener('input',()=>{ fn.saveStructureViewerState?.(); scheduleMagneticGroupText(); });
  // A moment edited: the earlier message is stale; check the name again.
  for(const type of ['input','change']) $('cifMagMomentRows')?.addEventListener(type,()=>{ if(fn.magneticGroupEditable?.()) scheduleMagneticGroupText(); });
  button?.addEventListener('click',()=>{
    const error=$('cifMagneticGroupError');
    const g=fn.magneticSymmetryOfEditor?.();
    if(!g){ if(error) error.textContent='No commensurate spin structure.'; return; }
    if(g.zero){ if(error) error.textContent='All moments are zero.'; return; }
    if(!g.p1 && !g.name){ if(error) error.textContent=`Not named (${g.operations} operations).`; return; }
    input.value=g.p1 ? 'P1' : g.name;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
}
function scheduleMagneticGroupText(){
  const input=$('cifMagneticGroupInput'), error=$('cifMagneticGroupError'), button=$('cifMagneticGroupFromSpins');
  if(!input) return;
  bindMagneticGroupInput();
  clearTimeout(magneticGroupTimer);
  // Incommensurate type: superspace group P1, no magnetic space group (the
  // name entered is kept for the commensurate types).
  const editable=fn.magneticGroupEditable();
  input.disabled=!editable; input.placeholder=editable ? 'P1' : '';
  if(button) button.disabled=!editable;
  const entered=String(input.value||'').replace(/\s+/g,'');
  // Nothing to check: P1 describes any structure.
  if(!editable || !entered || entered==='P1'){ if(error) error.textContent=''; return; }
  magneticGroupTimer=setTimeout(()=>{
    const g=fn.magneticSymmetryOfEditor?.();
    const mismatch=g?.zero ? 'All moments are zero.' : g ? (fn.magneticGroupMismatch?.(g)||'') : '';
    if(error) error.textContent=mismatch;
  },400);
}
// Kept for the callers on loading / unsetting a file.
function updateImportedUnitCellPanels(){ updateMagneticCellPanel(); }
function loadCifText(text,fileName="generated_structure.cif",{persist=true,newFile=false,block=""}={}){
  // A file with several structures: everything uses the chosen one (the
  // first by default), as a CIF with that structure only; the file itself
  // is kept for Show loaded file, Reload and the restore on start.
  const sourceText=String(text??"");
  const names=cifStructureNames(sourceText);
  const chosen=names.includes(block) ? block : (names[0]??"");
  const cifText=names.length>1 ? cifTextForStructure(sourceText,chosen) : sourceText;
  const parsed=parseCifStructure(cifText);
  cifState.liveEditorNuclearSource=null;
  cifState.liveEditorNuclearInvalid=false;
  cifState.selectedCifSource={text:sourceText,names,block:chosen};
  cifState.structureChoiceError=null;
  // A magnetic space group entered for another file does not carry over; a
  // commensurate mCIF starts with the name written in it.
  { const input=$('cifMagneticGroupInput');
    if(input){
      if(newFile) input.value='';
      if(parsed?.magnetic && !parsed.incommensurateSingleQ && !input.value) input.value=magneticGroupNameOfFile(cifText).replace(/\s+/g,'');
    } }
  const importedQ=fn.propagationVectorsFromMcif(cifText,parsed);
  // A file selected from disk is a new sample: its propagation vectors (an
  // mCIF's) or none (a CIF) replace those entered for the previous one.
  // Set CIF, Reload and the restore on start keep the entered ones unless
  // the file has its own.
  if(newFile || importedQ.length) setPropagationVectorsFromFile?.(importedQ);
  cifState.importedMagneticEditMode=false;
  cifState.restoredMomentStructureType=null;
  cifState.structureModifyLocked=false;
  cifState.importedOriginalQ=importedQ.map(q=>({...q}));
  cifState.modifiedMagneticDraft=null;
  // CIF and mCIF share a single filename entry.
  fn.invalidateGeneratedMcif();
  // An explicit new file replaces the previous editing session. Only startup
  // restoration (persist=false) may recover its saved Atoms/Spins/Bonds.
  if(persist){
    fn.discardStructureEditingSession();
    fn.resetStructureViewerStateToDefaults();
    // A deliberate Load/Set/Reload replaces the draft with the source file.
    // Otherwise a same-file reload could resurrect previously edited XYZ/cell
    // values on the next browser refresh.
    try{localStorage.removeItem(cifState.CIF_GENERATOR_ATOMS_STORAGE_KEY);}catch(_e){}
    try{localStorage.removeItem(CIF_MAGNETIC_CELL_STORAGE_KEY);}catch(_e){}
  }
  setSelectedCifState(parsed,fileName,cifText);
  cifState.cifStructureSourcePreference="selected";
  // The Generator's output format follows a file that is loaded (Select,
  // Reload, Set): mCIF for a magnetic file, CIF otherwise.  The restore on
  // start (persist=false) keeps the format chosen last time with this file.
  if(persist) fn.setOutputFormat?.(parsed.magnetic || /\.mcif$/i.test(String(fileName)) ? "mcif" : "cif");
  // A message about the previous file no longer applies.
  if(persist) fn.setCifGeneratorMessage?.("");
  if(!persist) fn.restoreStructureViewerState();
  // File changes must not navigate Structure editor away from the open tab.
  cifState.structureConfigActiveTab=fn.rememberedStructureEditorTab();
  if(parsed.magnetic){
    cifState.structureModifyLocked=false;
    fn.restoreMagneticDraftFromStorage();
    // New file import: use the file's magnetic moments. Reload of the SAME
    // file: retain the user's last saved checkbox, XYZ and colour settings.
    // The old implementation overwrote all restored spins unconditionally.
    for(const [siteIndex,site] of (parsed.asymmetricSites||[]).entries()){
      const key=fn.momentKey({...site,siteIndex});
      const imported=fn.defaultMomentSetting(site,parsed);
      if(persist || !cifState.structureMomentSettings.has(key)){
        const previous=cifState.structureMomentSettings.get(key)||{};
        cifState.structureMomentSettings.set(key,{...previous,...imported});
      }
    }
    // Clear live inputs before rebuilding or they could overwrite the imported
    // XYZ vectors during updateMagneticMomentRows().
    $("cifMagMomentRows")?.replaceChildren();
    cifState.structureControlSignature="";
  }else{
    // Plain CIF imports must never suggest magnetic order.  This also clears
    // auto-enabled checkboxes saved by earlier versions for the same CIF.
    // A newly imported nonmagnetic CIF has no magnetic moments. Never
    // inherit old nonzero vectors from browser storage or previous structures.
    // Startup restoration of the SAME file (persist=false) keeps the spins
    // the user set; restoreStructureViewerState() already rejected saves of
    // other structures.
    if(persist) cifState.structureMomentSettings.clear();
    // Old rows can otherwise override the reset via currentMomentSettings().
    $("cifMagMomentRows")?.replaceChildren();
    cifState.structureControlSignature="";
  }
  fn.prepareStructureViewerControls();
  // Refresh independent of the active right-hand preview/structure tab.
  fn.refreshMomentPropagationVectorSelect();
  cifState.importedMagneticQSignature=fn.propagationSignature();
  if(persist) saveSelectedCifLocal(sourceText,fileName,chosen);

  // A selected/generated CIF defines the crystallographic unit cell. Keep the
  // existing U/V orientation indices, but synchronize the six lattice fields.
  const parentEditor=fn.crystallographicStructureFromMcif(parsed,cifText);
  const sg=fn.findGeneratorSpaceGroup(parentEditor||fn.editorStructureFromMcif(parsed,cifText));
  if(sg) fn.setSampleSpaceGroup(sg.number,{recalc:false});
  const parentNuclear=parentEditor||fn.parentNuclearStructureFromMcif(parsed,cifText);
  const lattice=parentNuclear?.lattice || parsed?.lattice || {};
  // Sample coordinates follow the parent nuclear cell when a generated
  // commensurate mCIF can be unambiguously mapped back to that cell.
  for(const id of ["a","b","c","alpha","beta","gamma"]){
    const value=Number(lattice[id]);
    // toPrecision(10) drops floating-point noise such as 7.617999999999999.
    if(Number.isFinite(value) && $(id)) $(id).value=String(Number(value.toPrecision(10)));
  }

  // Keep CIF Generator synchronized with the currently selected sample CIF.
  // Only editable generator fields are populated; file inputs are never set
  // programmatically.
  if(cifState.cifSpaceGroups.length){
    fn.loadParsedCifIntoGenerator(fn.editorStructureFromMcif(parsed,cifText),fileName,{message:false});
    updateImportedUnitCellPanels(parsed,cifText);
  }
  // Loading a file is the one place where both editors acquire common values.
  // For generated magnetic supercells Sample already refers to the parent cell.
  if(fn.findGeneratorSpaceGroup(parsed)) fn.syncCrystallographicCell("sample",{refresh:false});
  // Importing a file changes Sample programmatically, not through sidebar
  // input/change events. Persist the imported group and cell together so the
  // next reload cannot restore an older Sample space group (often P1).
  if(persist) saveLeftPanelState();
  // The selected CIF/mCIF, not just a newly generated CIF, is a valid source
  // for the nuclear reflection table.  Drop any previous Generate snapshot and
  // recalculate from the newly selected structure (even when the editable CIF
  // Generator cannot import its space-group setting).
  fn.invalidateGeneratedCif("");

  updateAutoW();
  updateCifUI();
  fn.updateStructureUnitCellReference(fn.currentStructureForViewer());
  clearError();
  scheduleRecalc();
  fn.renderCifStructureIfVisible();
  // A different structure can carry spins on different elements.
  fn.refreshMagneticIonSelectors?.();
  return parsed;
}

async function selectCifFile(file){
  if(!file) return;
  return loadCifText(await file.text(),file.name,{newFile:true});
}

// Unset (Sample, next to Select CIF/mCIF): the file is no longer used --
// as if none had been loaded.  The Q-E maps lose their |F|² shading and the
// Reflections their file; everything entered stays: the lattice and space
// group (extinctions) of the Sample and the Structure editor (Cell,
// Positions, Atoms, Spins, Bonds), which the Generator keeps showing.
function clearSelectedCif(){
  setSelectedCifState(null,"","");
  cifState.selectedCifSource=null;
  cifState.structureChoiceError=null;
  updateImportedUnitCellPanels(null,"");
  // The separate Generator-only cache of the file as well: a later tab
  // switch must not bring back a file that was unset.
  cifState.loadedGeneratorCifStructure=null;
  cifState.loadedGeneratorCifName="";
  cifState.importedMagneticEditMode=false;
  try{ localStorage.removeItem(SELECTED_CIF_STORAGE_KEY); }catch(_e){}
  cifState.cifStructureSourcePreference="selected";
  if($("cifFileInput")) $("cifFileInput").value="";
  if($("cifLoadFile")) $("cifLoadFile").value="";
  // The Generator calculates from the editor from now on.
  cifState.liveNuclearCellReference="editor";
  fn.updateLiveEditorNuclearSource?.();
  updateCifUI();
  clearError();
  saveLeftPanelState();
  scheduleRecalc();
  fn.recalculateGeneratedReflections?.();
  fn.renderCifStructureIfVisible();
}
// Clear all (Structure editor): a new, empty structure.  Positions, Atoms,
// Spins and Bonds are emptied and the moments entered are forgotten; the
// Cell and the propagation vectors stay (they are the Sample's).  The file
// is unset too, so it is not used in place of the empty editor.
function clearStructureEditor(){
  cifState.editorSettingOperations=null;
  if(getSelectedCifStructure()) clearSelectedCif();
  fn.discardStructureEditingSession();
  fn.resetStructureViewerStateToDefaults();
  cifState.positionModeDrafts={sites:null,individual:null};
  cifState.structurePositionEditingMode="sites";
  cifState.structurePositionTableElement="*";
  cifState.positionManualSourceSignature=null;
  cifState.positionSavedSourcePreference=null;
  fn.replaceCifAtomRows([]);
  // Rebuild the (empty) Atoms / Spins / Bonds tables with their headers.
  cifState.structureControlSignature=null;
  fn.syncStructureControlRows?.(null);
  cifState.structureMomentSettings?.clear?.();
  // Output generated from the old content is no longer valid.
  fn.invalidateGeneratedCif("");
  fn.invalidateGeneratedMcif();
  cifState.liveEditorNuclearSource=null;
  cifState.liveEditorNuclearInvalid=false;
  fn.refreshPositionTableToolbar?.();
  fn.saveCifGeneratorAtomsState?.();
  updateCifUI();
  clearError();
  scheduleRecalc();
  fn.recalculateGeneratedReflections?.();
  fn.renderCifStructureIfVisible();
}
}
