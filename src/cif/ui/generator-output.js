// Generator output tabs, CIF generation/download and loading CIF files into the generator.
// Part of the CIF/Structure UI (see ../cif-ui.js for how the parts are wired).
import {downloadText} from '../../core/download.js';
export function installGeneratorOutput(ctx){
  const {deps:{
    $, currentInstrument, effectiveS2MaxAtEi, getSelectedCifFileName, getSelectedCifStructure, getSelectedCifText
  }, state:cifState, fn}=ctx;
  Object.assign(fn,{
    downloadGeneratedCif, findGeneratorSpaceGroup, generateCifForReview,
    loadCifIntoGenerator, loadParsedCifIntoGenerator, recalculateGeneratedReflections,
    setUnifiedGeneratorOutputTab, showUnifiedCifPreview, syncPreviewWithLoadedFile
  });

function recalculateGeneratedReflections(){
  const estimateNotice=$('cifReflectionEstimateNotice');
  if(estimateNotice){estimateNotice.hidden=true;estimateNotice.textContent='';}
  if(cifState.liveEditorNuclearInvalid){
    fn.clearCifReflectionTable('Complete valid cell and atom values (Cell & atoms) to calculate nuclear reflections.');
    return;
  }
  // Reflections are always calculated up to 2θ = 180°; "within instrument
  // 2θ max" only limits what the table and the graph show.
  const twoThetaMax=180;
  let beam,filters;
  try{
    beam=fn.currentCifReflectionBeam();
    filters=fn.currentCifReflectionFilters();
  }catch(err){ fn.clearCifReflectionTable(err?.message||String(err)); return; }
  const notes=[];
  // Powder graph range: instrument S2 min to effective S2 max at this energy.
  let plotRange=null;
  try{
    const inst=currentInstrument();
    plotRange={min:Math.abs(Number($('S2min')?.value)),max:Math.min(180,effectiveS2MaxAtEi(inst,beam.effectiveEnergy,beam.lambdaHalf))};
  }catch(_e){ plotRange=null; }
  // Nuclear: all reflection families (direction filters are applied at display time).
  let nuclear=null;
  const source=fn.nuclearReflectionSource();
  if(source){
    try{
      const liveSource=cifState.liveEditorNuclearSource || fn.nuclearReflectionWithSampleLattice(source);
      const families=fn.buildCifReflectionTable(liveSource.structure,liveSource.spaceGroup,beam.wavelength,
        {...filters,alongU:false,alongV:false},twoThetaMax);
      nuclear={families,lattice:liveSource.structure.lattice,wavelength:beam.wavelength};
    }catch(err){ notes.push(`Nuclear: ${err?.message||String(err)}`); }
  }else if(getSelectedCifStructure()?.magnetic && !fn.crystallographicStructureFromMcif(getSelectedCifStructure(),getSelectedCifText())){
    notes.push('This mCIF does not define a safely convertible parent cell; nuclear reflections are not calculated (hkl in the magnetic cell).');
  }
  // Magnetic: only when a spin is set; errors are reported without hiding nuclear peaks.
  // Incommensurate mCIF: satellites G ± k from the file's Fourier components.
  const magnetic=fn.computeMagneticReflections({wavelength:beam.wavelength,twoThetaMax});
  if(magnetic.message) notes.push(magnetic.message);
  if(!nuclear && !magnetic.rows.length){
    fn.clearCifReflectionTable(notes.join(' ') || 'Select a CIF/mCIF or Generate CIF to calculate reflections.');
    return;
  }
  fn.setReflectionData({nuclear,magnetic,notes,wavelength:beam.wavelength,plotRange});
  if(estimateNotice && source?.estimatedParent){
    estimateNotice.hidden=false;
    estimateNotice.textContent='Note: Nuclear reflections use an estimated parent cell; check its space group before quantitative use.';
  }
}

// Nuclear/magnetic editors and all results share one output workspace.
// Preview tab: never blank.  While it shows nothing yet (no generated file)
// or the loaded file, it shows the CIF/mCIF that is loaded now; a generated
// file stays until Show loaded file.
const PREVIEW_PLACEHOLDER='Press Generate to preview the CIF.';
function syncPreviewWithLoadedFile(){
  const pre=$("cifPreview"), ctxEl=$("cifPreviewContext");
  // Show generated file: only when something has been generated.
  const gen=$("cifShowGenerated");
  if(gen) gen.disabled=!(cifState.lastGeneratedCifText || cifState.lastGeneratedMcifText);
  if(!pre || !ctxEl) return;
  const context=ctxEl.textContent||'', text=pre.textContent||'';
  const showsLoaded=context.startsWith('Loaded file:');
  if(!showsLoaded && text.trim() && text!==PREVIEW_PLACEHOLDER) return;
  const loaded=fn.selectedCifSource?.()?.text||getSelectedCifText?.();
  if(loaded){
    pre.textContent=loaded;
    ctxEl.textContent=`Loaded file: ${getSelectedCifFileName?.()||'selected CIF/mCIF'}`;
  }else if(showsLoaded){
    pre.textContent=PREVIEW_PLACEHOLDER; ctxEl.textContent='No file selected';
  }
}
function showUnifiedCifPreview(text,label){
  if($("cifPreview")) $("cifPreview").textContent=String(text||"");
  if($("cifPreviewContext")) $("cifPreviewContext").textContent=String(label||"CIF/mCIF Preview");
  if($("cifShowGenerated")) $("cifShowGenerated").disabled=!(cifState.lastGeneratedCifText || cifState.lastGeneratedMcifText);
  setUnifiedGeneratorOutputTab('preview',{persist:true});
}
const GENERATOR_OUTPUT_TABS={
  structure:['mcifTabStructure','mcifStructurePane'],
  reflections:['cifOutputTabReflections','generatorReflectionsPane'],
  preview:['cifOutputTabPreview','cifPreviewPanel']
};
function setUnifiedGeneratorOutputTab(name,{persist=false}={}){
  if(name==='cif-preview'||name==='mcif-preview') name='preview';
  if(!GENERATOR_OUTPUT_TABS[name]) name='structure';
  for(const [key,[tabId,paneId]] of Object.entries(GENERATOR_OUTPUT_TABS)){
    const selected=key===name;
    $(tabId)?.classList.toggle('active',selected);
    $(tabId)?.setAttribute('aria-selected',String(selected));
    $(tabId)?.setAttribute('tabindex',selected?'0':'-1');
    $(paneId)?.classList.toggle('hidden',!selected);
  }
  if(persist && cifState.generatorOutputTabRestored) try{ localStorage.setItem(cifState.GENERATOR_OUTPUT_TAB_STORAGE_KEY,name); }catch(_e){}
  fn.requestGeneratorViewportHeightSync();
  if(name==='structure') requestAnimationFrame(fn.renderCifStructureIfVisible);
  if(name==='reflections') requestAnimationFrame(()=>fn.renderReflectionPowderPlot?.());
  if(name==='preview') syncPreviewWithLoadedFile();
}
function generateCifForReview(){
  const generated=fn.buildGeneratedCif();
  cifState.lastGeneratedCifText=generated.text;
  cifState.lastGeneratedCifName=generated.filename;
  cifState.lastGeneratedCifParsed=generated.parsed;
  cifState.lastGeneratedCifSpaceGroup=generated.sg;
  cifState.cifStructureSourcePreference="generated";
  fn.saveStructureViewerState();
  if($("cifPreview")) $("cifPreview").textContent=generated.text;
  if($("cifPreviewContext")) $("cifPreviewContext").textContent=`Generated file: ${generated.filename}`;
  fn.syncPreviewWithLoadedFile?.();
  fn.setCifGeneratedReady(true);
  recalculateGeneratedReflections();
  fn.renderCifStructureIfVisible();
  fn.setCifGeneratorMessage(`Generated ${generated.filename}: ${generated.sg.hm}, ${generated.atoms.length} asymmetric site(s), ${generated.parsed.atoms.length} expanded atom(s). Review the CIF, structure, and reflections, then Save CIF or Set CIF.`);
  return generated;
}

function downloadGeneratedCif(text,filename){
  downloadText(text,filename,"chemical/x-cif;charset=utf-8");
}

function normalizedSpaceGroupSymbol(value){
  return String(value||"").toLowerCase().replace(/[\s_'".]/g,"");
}

function findGeneratorSpaceGroup(parsed){
  const n=Number(parsed?.spaceGroupNumber);
  if(Number.isFinite(n)){
    const byNumber=cifState.cifSpaceGroups.find(x=>x.number===n);
    if(byNumber) return byNumber;
  }
  // A symbol may carry its origin choice ("Fd-3m:2"); a Hall symbol may be that of origin choice 2.
  const sym=normalizedSpaceGroupSymbol(parsed?.spaceGroup).replace(/:[12]$/,"");
  const found=sym ? cifState.cifSpaceGroups.find(x=>normalizedSpaceGroupSymbol(x.hm)===sym || normalizedSpaceGroupSymbol(x.hall)===sym ||
    normalizedSpaceGroupSymbol(x.origin2?.hall)===sym) || null : null;
  if(found) return found;
  // Incommensurate mCIF without symmetry (e.g. superspace group P1.1'(abg)0s
  // written by PLANE-TAS): every atom of the cell is its own site, so the
  // crystal structure is edited in P1.
  const atoms=parsed?.atoms||[], sites=parsed?.asymmetricSites||[];
  if(parsed?.incommensurateSingleQ && atoms.length && sites.length===atoms.length)
    return cifState.cifSpaceGroups.find(x=>x.number===1) || null;
  return null;
}

function loadParsedCifIntoGenerator(parsed,fileName="selected_structure.cif",{message=true}={}){
  if(!parsed) return false;
  // The table holds one setting of each space group.  A file in another
  // setting (e.g. origin choice 2, another axis choice) keeps its own
  // symmetry operations for the calculations, but its sites expanded with the
  // operations of the table would give another structure.
  // With the operations of the file when they are those of the same group
  // (same number of operations, and they give its atoms); else in P1.
  // Origin choice 2 of the table is recognised first (Origin shows 2).
  cifState.editorSettingOperations=null;
  let origin=1;
  { const found=findGeneratorSpaceGroup(parsed);
    if(found && found.number!==1 && Array.isArray(parsed.atoms) && parsed.atoms.length && parsed.atoms.length<=3000 &&
       !fn.sitesReproduceAtoms(parsed.asymmetricSites,found.operations,parsed.atoms)){
      const own=parsed.symmetryOperations;
      if(found.origin2 && fn.sitesReproduceAtoms(parsed.asymmetricSites,found.origin2.operations,parsed.atoms)) origin=2;
      else if(Array.isArray(own) && own.length===found.operations.length && fn.sitesReproduceAtoms(parsed.asymmetricSites,own,parsed.atoms))
        cifState.editorSettingOperations={number:found.number,operations:own.map(String)};
      else parsed=fn.p1EditorStructure(parsed);
    } }
  const sg=findGeneratorSpaceGroup(parsed);
  if(!sg) return false;
  const lattice=parsed.lattice || {};
  for(const key of ["a","b","c","alpha","beta","gamma"]){
    if(!Number.isFinite(Number(lattice[key]))) return false;
  }
  if(!Array.isArray(parsed.asymmetricSites) || !parsed.asymmetricSites.length) return false;
  if(!$("cifSpaceGroup") || !$("cifAtomRows")) return false;
  if(message){ cifState.cifStructureSourcePreference="loaded"; fn.saveStructureViewerState(); }
  fn.selectCifSpaceGroup(sg.number,{syncSystem:true});
  fn.setCifOriginChoice(origin);
  for(const [key,id] of Object.entries(cifState.CIF_LATTICE_FIELDS)) if($(id)) $(id).value=String(Number(Number(lattice[key]).toPrecision(10)));
  cifState.structurePositionEditingMode='sites';
  cifState.structurePositionTableElement='*';
  cifState.positionModeDrafts.sites=null;cifState.positionModeDrafts.individual=null;
  cifState.positionManualSourceSignature=null;
  cifState.positionSavedSourcePreference=null;
  fn.replaceCifAtomRows(parsed.asymmetricSites.map(a=>({element:a.element,x:a.x,y:a.y,z:a.z,occupancy:a.occupancy,Biso:a.Biso ?? 0,Uaniso:a.Uaniso ?? null})));
  fn.refreshPositionTableToolbar();
  if($("cifGeneratedName")) $("cifGeneratedName").value=fn.cleanCifBaseName(fileName);
  fn.updateCifSpaceGroupInfo();
  if(parsed.magnetic) for(const [key,id] of Object.entries(cifState.CIF_LATTICE_FIELDS)) if($(id)) $(id).value=String(Number(Number(lattice[key]).toPrecision(10)));
  fn.invalidateGeneratedCif("");
  if(message) fn.setCifGeneratorMessage(`Loaded ${fileName}: #${sg.number} ${sg.hm}, ${parsed.asymmetricSites.length} site(s).`);
  fn.renderCifStructureIfVisible();
  return true;
}

async function loadCifIntoGenerator(file){
  if(!file) return;
  const text=await file.text();
  // The Generator used to keep its own private file snapshot.  As a result,
  // Sample, Neutron Attenuation, mCIF Generator and the file-name display
  // continued to reference a different CIF.  Import through the SAME shared
  // loader used by the Sample and mCIF Set actions, preserving the original
  // CIF/mCIF text (magnetic loops, propagation vectors, etc.).
  const parsed=fn.loadCifText(text,file.name,{newFile:true});
  const nuclearEditor=fn.editorStructureFromMcif(parsed,text);
  const sg=findGeneratorSpaceGroup(nuclearEditor);
  const lattice=nuclearEditor?.lattice||{};
  const validLattice=["a","b","c","alpha","beta","gamma"]
    .every(key=>Number.isFinite(Number(lattice[key])));
  const editable=!!sg && validLattice &&
    Array.isArray(nuclearEditor.asymmetricSites) && nuclearEditor.asymmetricSites.length>0;
  if(editable){
    // loadCifText already filled the editable Generator fields.  Preserve the
    // previous "loaded" viewer behavior until an input is edited.
    cifState.loadedGeneratorCifStructure=parsed;
    cifState.loadedGeneratorCifName=file.name;
    cifState.cifStructureSourcePreference="loaded";
    fn.setCifGeneratorMessage(`Selected ${file.name}: #${sg.number} ${sg.hm}.`);
  }else{
    // A CIF with an unusual space group can still be a valid shared source,
    // even if the standard-setting CIF Generator cannot edit it automatically.
    cifState.loadedGeneratorCifStructure=null;
    cifState.loadedGeneratorCifName="";
    cifState.cifStructureSourcePreference="selected";
    fn.setCifGeneratorMessage("This file is not editable in the Generator; used as loaded.",true);
  }
  fn.renderCifStructureIfVisible();
}
}
