// Element legend, spin colour defaults and the atom display (Cell & atoms rows).
// Part of the CIF/Structure UI (see ../cif-ui.js for how the parts are wired).
export function installAtomTable(ctx){
  const {deps:{
    $
  }, state:cifState, fn}=ctx;
  Object.assign(fn,{
    clearAppearanceRowSelection, makeMomentColorPicker, naturalStructureLabelCompare,
    selectedAppearanceContainsAtom, setSpinEnabledForDisplayed, structureElements,
    structureSiteDisplayLabels, syncSpinTableBulkCheckbox, updateStructureAtomColorRows,
    syncAtomAppearanceCells, bindAtomAppearanceCells, scheduleAtomAppearanceSync,
    updateStructureAtomLegend
  });
function updateStructureAtomLegend(elements){
  const host=$("cifAtomLegend");
  if(!host) return;
  host.replaceChildren();
  for(const element of elements){
    if(cifState.structureAtomVisibility.get(String(element))===false) continue;
    const item=document.createElement("span"); item.className="structure-atom-legend-item";
    const dot=document.createElement("i"); dot.className="structure-atom-legend-dot"; dot.style.background=fn.elementColor(element);
    const text=document.createElement("span"); text.textContent=element;
    item.append(dot,text); host.appendChild(item);
  }
  host.classList.toggle("hidden",!host.children.length);
}
function structureElements(structure){
  // One shared ordering rule for Atoms, Spins, Bonds and the in-plot legend:
  // preserve the order in which each element first appears in the CIF.
  const atoms=(Array.isArray(structure?.asymmetricSites) && structure.asymmetricSites.length ? structure.asymmetricSites : (structure?.atoms || []));
  const seen=new Set(), out=[];
  for(const atom of atoms){
    const element=String(atom?.element||"").trim();
    if(!element || seen.has(element)) continue;
    seen.add(element); out.push(element);
  }
  return out;
}
function naturalStructureLabelCompare(a,b){
  return String(a||"").localeCompare(String(b||""),undefined,{numeric:true,sensitivity:"base"});
}
function makeMomentColorPicker(current,onPick){
  const custom=document.createElement("input");
  custom.type="color";
  custom.className="structure-moment-color-swatch";
  custom.value=current;
  custom.dataset.momentField="color";
  custom.title="Arrow color";
  custom.addEventListener("input",()=>onPick(custom.value));
  return custom;
}
function syncDefaultMomentColorsForElement(element,color){
  for(const row of document.querySelectorAll("#cifMagMomentRows .structure-moment-row")){
    if(row.dataset.momentElement!==String(element)) continue;
    if(row.dataset.momentColorCustom==="1") continue;
    const key=row.dataset.momentKey;
    const cur=fn.currentMomentSettings().get(key);
    if(cur){ cur.color=color; cur.colorCustomized=false; cifState.structureMomentSettings.set(key,cur); }
    row.dataset.momentColor=color;
    const input=row.querySelector('[data-moment-field="color"]');
    if(input) input.value=color;
  }
}

// The table header is the single bulk Use control. Its scope follows Display:
// an element filters and edits ALL of that element's sites, not only mounted rows.
function syncSpinTableBulkCheckbox(structure,candidates=null){
  const checkbox=$("cifSpinBulkCheckbox");
  const label=$("cifSpinBulkElement");
  if(!checkbox || !label) return;
  const selected=cifState.structureSpinTableElement;
  label.textContent=selected==="*" ? "All" : selected;
  checkbox.title=selected==="*" ? "Enable/disable every magnetic site" : `Enable/disable all ${selected} magnetic sites`;
  checkbox.setAttribute("aria-label",checkbox.title);
  let all=candidates;
  if(!all){
    try{ all=fn.spinCandidates(structure); }
    catch(_e){all=[];}
  }
  const visible=fn.spinTableFilteredSites(all);
  const live=fn.currentMomentSettings();
  const values=visible.map(site=>{
    const key=site.individualKey||fn.momentKey(site);
    const setting=live.get(key)||cifState.structureMomentSettings.get(key)||fn.initialSpinSetting(site,structure);
    return !!setting.enabled;
  });
  checkbox.disabled=!values.length;
  checkbox.checked=values.length>0 && values.every(Boolean);
  checkbox.indeterminate=values.some(Boolean) && !checkbox.checked;
}
function setSpinEnabledForDisplayed(enabled){
  const structure=fn.currentStructureForViewer()?.structure;
  if(!structure)return;
  fn.activateImportedMagneticEditing();
  const live=fn.currentMomentSettings();
  for(const [key,value] of live) cifState.structureMomentSettings.set(key,value);
  const candidates=fn.spinCandidates(structure);
  for(const site of fn.spinTableFilteredSites(candidates)){
    const key=site.individualKey||fn.momentKey(site);
    const initial=fn.initialSpinSetting(site,structure);
    cifState.structureMomentSettings.set(key,{...initial,...(cifState.structureMomentSettings.get(key)||{}),enabled:!!enabled});
  }
  // updateMagneticMomentRows() snapshots current DOM rows first. Reflect the
  // bulk edit in those rows so it cannot be overwritten by stale checkboxes.
  for(const row of document.querySelectorAll("#cifMagMomentRows .structure-moment-row")){
    const checkbox=row.querySelector('[data-moment-field="enabled"]');
    if(checkbox) checkbox.checked=!!enabled;
  }
  fn.updateMagneticMomentRows(structure);
  fn.saveStructureViewerState();
  fn.renderCifStructureIfVisible();
}
// Backward-compatible *display-only* labels for mCIF files emitted by older
// versions (A1, A2, ...).  Never rewrite the parsed source labels: magnetic
// moment references, state keys and re-export must remain tied to the file.
function structureSiteDisplayLabels(structure){
  const sites=structure?.asymmetricSites||[];
  const generated=String(structure?.name||'').toLowerCase()==='generated_magnetic_structure';
  if(!generated || !structure?.magnetic || !sites.length ||
     !sites.every((s,i)=>/^A\d+$/i.test(String(s.label||'')))) return null;
  const counts=new Map(),labels=new Map();
  for(const site of sites){
    const element=String(site.element||'X');
    const number=(counts.get(element)||0)+1;
    counts.set(element,number);
    labels.set(String(site.label),`${element}${number}`);
  }
  return labels;
}
cifState.selectedAppearanceRowKeys=new Set();
function clearAppearanceRowSelection(){
  if(!cifState.selectedAppearanceRowKeys.size)return;
  cifState.selectedAppearanceRowKeys.clear();
  document.querySelectorAll('#cifAtomColorRows .atoms-table-row').forEach(row=>row.classList.remove('atoms-row-selected'));
  fn.renderCifStructureIfVisible();
}
function selectedAppearanceContainsAtom(atom){
  return cifState.selectedAppearanceRowKeys.has(`element:${atom.element}`) ||
    (fn.atomSiteKey(atom)!==null && cifState.selectedAppearanceRowKeys.has(fn.atomSiteKey(atom)));
}
function selectAppearanceRow(key,row,event={}){
  if(event.shiftKey || event.ctrlKey || event.metaKey){
    if(cifState.selectedAppearanceRowKeys.has(key))cifState.selectedAppearanceRowKeys.delete(key);
    else cifState.selectedAppearanceRowKeys.add(key);
  }else{
    const selected=cifState.selectedAppearanceRowKeys.has(key);
    cifState.selectedAppearanceRowKeys.clear();if(!selected)cifState.selectedAppearanceRowKeys.add(key);
  }
  document.querySelectorAll('#cifAtomColorRows .atoms-table-row').forEach(item=>
    item.classList.toggle('atoms-row-selected',cifState.selectedAppearanceRowKeys.has(item.dataset.selectionKey)));
  fn.renderCifStructureIfVisible();
}
// The atom rows of Cell & atoms also hold the display of each atom
// (visible, size, colour). The settings stay keyed by the site of the
// Structure ('site:i' for Symmetry operations, 'manual-site:i' for Manual),
// so a row is matched to its site by element and position.
let appearanceContext={elements:[],structure:null};
function updateStructureAtomColorRows(elements,structure=null){
  appearanceContext={elements:[...(elements||[])],structure};
  syncAtomAppearanceCells();
}
let appearanceSyncFrame=0;
function scheduleAtomAppearanceSync(){
  if(appearanceSyncFrame) return;
  appearanceSyncFrame=requestAnimationFrame(()=>{ appearanceSyncFrame=0; syncAtomAppearanceCells(); });
}
function appearanceSites(structure,manual=cifState.structurePositionEditingMode==='individual'){
  const orbits=fn.parentAppearanceOrbits(structure);
  const explicitManualSites=!orbits && manual && Array.isArray(structure?.atoms) ? structure.atoms : null;
  return manual?(orbits?.manualSites||explicitManualSites||structure?.asymmetricSites||[]):
    (orbits?.sites||structure?.asymmetricSites||[]);
}
function rowElement(row){
  return fn.normalizeCifElement(row.querySelector('[data-cif-atom-field="element"]')?.value);
}
function rowMatchesSite(row,site){
  if(!site || rowElement(row)!==fn.normalizeCifElement(site.element)) return false;
  for(const k of ['x','y','z']){
    const a=Number(fn.cifPositionInputValue(row.querySelector(`[data-cif-atom-field="${k}"]`)));
    const b=Number(site[k]);
    if(!Number.isFinite(a) || !Number.isFinite(b)) return false;
    const d=a-b;
    if(Math.abs(d-Math.round(d))>2e-4) return false;
  }
  return true;
}
function appearanceRows(){ return [...document.querySelectorAll('#cifAtomRows .cif-atom-row')]; }
function displayedAppearanceRows(){ return appearanceRows().filter(row=>!row.hidden); }
function siteKeyOfRow(row,index,sites,manual){
  let j=rowMatchesSite(row,sites[index]) ? index : -1;
  if(j<0){
    const all=sites.map((site,i)=>rowMatchesSite(row,site)?i:-1).filter(i=>i>=0);
    if(all.length===1) j=all[0];
  }
  return j<0 ? null : (manual?`manual-site:${j}`:`site:${j}`);
}
function rowLook(row){
  const key=row.dataset.appearanceKey||null, element=rowElement(row);
  return {
    key, element,
    visible:cifState.structureAtomVisibility.get(element)!==false && !(key && cifState.atomSiteVisibility.get(key)===false),
    size:(key && cifState.atomSiteSizes.has(key)) ? cifState.atomSiteSizes.get(key) : fn.elementRadius(element),
    color:((key && cifState.atomSiteColors.get(key)) || (element ? fn.elementColor(element) : '#808080')).toLowerCase()
  };
}
function syncAtomAppearanceCells(){
  bindAtomAppearanceHeader();
  const structure=appearanceContext.structure;
  const manual=cifState.structurePositionEditingMode==='individual';
  const sites=structure ? appearanceSites(structure,manual) : [];
  for(const [index,row] of appearanceRows().entries()){
    bindAtomAppearanceCells(row);
    const key=siteKeyOfRow(row,index,sites,manual);
    if(key) row.dataset.appearanceKey=key; else delete row.dataset.appearanceKey;
    const look=rowLook(row);
    const visible=row.querySelector('.cif-atom-visible'), size=row.querySelector('.cif-atom-size'), color=row.querySelector('.cif-atom-color');
    // A row not (yet) in the Structure has no display of its own.
    for(const input of [visible,size,color]) if(input) input.disabled=!key;
    if(visible) visible.checked=look.visible;
    if(size && document.activeElement!==size) size.value=String(look.size);
    if(color) color.value=look.color;
  }
  syncAtomAppearanceHeader();
}
function syncAtomAppearanceHeader(){
  const rows=displayedAppearanceRows().filter(row=>row.dataset.appearanceKey);
  const looks=rows.map(rowLook);
  const checkbox=$('cifAtomBulkVisible'), label=$('cifAtomBulkElement'), color=$('cifAtomBulkColor');
  const selected=cifState.structurePositionTableElement||'*';
  if(label) label.textContent=selected==='*' ? 'All' : selected;
  if(checkbox){
    checkbox.disabled=!looks.length;
    checkbox.checked=looks.length>0 && looks.every(l=>l.visible);
    checkbox.indeterminate=looks.some(l=>l.visible) && !checkbox.checked;
  }
  if(color){
    color.disabled=!looks.length;
    color.value=looks[0]?.color || '#808080';
  }
}
// Elements of the rows shown in Display.
function displayedElements(){
  return [...new Set(displayedAppearanceRows().map(rowElement).filter(Boolean))];
}
// Remove the per-site settings of the given elements (both Modes).
function clearSiteSettings(map,elements){
  const structure=appearanceContext.structure;
  if(!structure) return;
  for(const manual of [false,true]){
    for(const [i,site] of appearanceSites(structure,manual).entries())
      if(elements.includes(fn.normalizeCifElement(site.element))) map.delete(manual?`manual-site:${i}`:`site:${i}`);
  }
}
function commitAppearance(){
  syncAtomAppearanceCells();
  fn.saveStructureViewerState();
  fn.renderCifStructureIfVisible();
}
function bindAtomAppearanceHeader(){
  const checkbox=$('cifAtomBulkVisible'), color=$('cifAtomBulkColor');
  if(checkbox && !checkbox.dataset.bound){
    checkbox.dataset.bound='1';
    checkbox.addEventListener('change',()=>{
      const elements=displayedElements();
      for(const el of elements) cifState.structureAtomVisibility.set(el,checkbox.checked);
      clearSiteSettings(cifState.atomSiteVisibility,elements);
      commitAppearance();
    });
  }
  if(color && !color.dataset.bound){
    color.dataset.bound='1';
    color.addEventListener('input',()=>{
      const elements=displayedElements();
      for(const el of elements){
        cifState.structureAtomColorOverrides.set(el,color.value);
        syncDefaultMomentColorsForElement(el,color.value);
      }
      clearSiteSettings(cifState.atomSiteColors,elements);
      commitAppearance();
    });
  }
}
function bindAtomAppearanceCells(row){
  if(row.dataset.lookBound) return;
  row.dataset.lookBound='1';
  const visible=row.querySelector('.cif-atom-visible'), size=row.querySelector('.cif-atom-size'), color=row.querySelector('.cif-atom-color');
  visible?.addEventListener('change',()=>{
    const key=row.dataset.appearanceKey, element=rowElement(row);
    if(!key) return;
    if(visible.checked && cifState.structureAtomVisibility.get(element)===false){
      // The element was hidden as a whole: keep its other atoms hidden.
      cifState.structureAtomVisibility.set(element,true);
      for(const other of appearanceRows())
        if(other!==row && other.dataset.appearanceKey && rowElement(other)===element) cifState.atomSiteVisibility.set(other.dataset.appearanceKey,false);
    }
    cifState.atomSiteVisibility.set(key,visible.checked);
    commitAppearance();
  });
  size?.addEventListener('input',()=>{
    const key=row.dataset.appearanceKey;
    if(!key || size.value==='' || !Number.isFinite(Number(size.value))) return;
    cifState.atomSiteSizes.set(key,Math.max(2,Math.min(30,Number(size.value))));
    commitAppearance();
  });
  size?.addEventListener('change',()=>{ if(size.value==='') size.value=String(rowLook(row).size); });
  color?.addEventListener('input',()=>{
    const key=row.dataset.appearanceKey;
    if(!key) return;
    cifState.atomSiteColors.set(key,color.value);
    commitAppearance();
  });
}
}
