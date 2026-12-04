// Toolbox UI wiring extracted from app.js.
// Keeps toolbox.js focused on conversion/absorption logic while this module
// owns DOM event binding and the two-phase startup needed by restored UI state.

import {applyWhileTyping} from '../core/live-entry.js';
import {createToolbox} from "./toolbox.js";

export function createToolboxUI({
  $, num, checkedValue,
  getSelectedCifStructure,
  getSelectedCifFileName,
  selectCifFile,
  showError
}){
  const toolbox=createToolbox({
    $, num, checkedValue,
    getSelectedCifStructure,
    getSelectedCifFileName
  });

  const {
    ensureExtendedToolboxUI,
    setToolboxFrom,
    setToolboxFromInstrument,
    initializeS2Conversion,
    syncAbsorptionBeamFromInstrument,
    syncAbsorptionBeamFrom,
    formatAbsorptionNumber,
    setAbsorptionThicknessFromTransmissionPercent,
    updateAbsorptionCalculator
  }=toolbox;

  let bound=false;

  // Dynamic controls must exist before right-panel state is restored.
  function prepareToolboxUI(){
    ensureExtendedToolboxUI();
  }

  // Bind only after saved right-panel values have been restored. This preserves
  // the startup ordering from app.js and avoids default synchronization winning
  // over browser-local state.
  function bindToolboxUI(){
    if(bound) return;
    bound=true;

    for(const id of ['toolLambda','toolEnergy','toolK','toolTHz','toolTemp','toolCm','toolVelocity','toolMass','toolField','toolJ','toolCal']){
      $(id)?.addEventListener('input',()=>setToolboxFrom(id));
    }
    $('toolFromInstrument')?.addEventListener('click',setToolboxFromInstrument);

    $('absorptionThickness')?.addEventListener('input',()=>{
      const slider=$('absorptionThicknessSlider');
      const entry=$('absorptionThickness');
      if(!entry) return;
      const raw=entry.value;
      // Preserve intermediate typing states such as "0." instead of normalizing
      // the field immediately and deleting the decimal point.
      if(raw==='' || /[.]$/.test(raw)) return;
      const parsed=Number(raw);
      if(!Number.isFinite(parsed) || parsed<0) return;
      if(slider){
        if(parsed>Number(slider.max)) slider.max=String(parsed);
        slider.value=String(parsed);
      }
      updateAbsorptionCalculator();
    });
    $('absorptionThickness')?.addEventListener('change',()=>updateAbsorptionCalculator());
    $('absorptionThicknessSlider')?.addEventListener('input',()=>{
      const slider=$('absorptionThicknessSlider'), entry=$('absorptionThickness');
      if(slider && entry) entry.value=Number(slider.value).toFixed(2).replace(/\.?0+$/,'');
      updateAbsorptionCalculator();
    });
    $('absorptionTransmission')?.addEventListener('change',()=>{
      const field=$('absorptionTransmission');
      try{ setAbsorptionThicknessFromTransmissionPercent(field?.value); }
      catch(err){ showError(err); updateAbsorptionCalculator(); }
    });
    applyWhileTyping($('absorptionTransmission'),text=>{ try{ setAbsorptionThicknessFromTransmissionPercent(text); }catch(_e){} });
    $('absorptionTransmission')?.addEventListener('keydown',event=>{
      if(event.key==='Enter'){ event.preventDefault(); event.currentTarget.blur(); }
    });

    initializeS2Conversion();


    const setAbsorptionInputMode=()=>{
      const manual=$('absorptionManualInputs'), cif=$('absorptionCifInputs');
      const isCif=$('absorptionInputMode')?.value==='cif';
      manual?.classList.toggle('hidden',isCif);
      cif?.classList.toggle('hidden',!isCif);
      $('absorptionCifNote')?.classList.toggle('is-off',!isCif);
      $('absorptionCifNoteError')?.classList.toggle('is-off',!isCif);
      updateAbsorptionCalculator();
    };
    $('absorptionInputMode')?.addEventListener('change',setAbsorptionInputMode);
    $('absorptionFormula')?.addEventListener('input',()=>updateAbsorptionCalculator());
    $('absorptionDensity')?.addEventListener('input',()=>updateAbsorptionCalculator());

    $('absorptionCifSelectButton')?.addEventListener('click',()=>$('absorptionCifFileInput')?.click());
    $('absorptionCifFileInput')?.addEventListener('change',async()=>{
      const input=$('absorptionCifFileInput');
      const file=input?.files?.[0];
      if(!file) return;
      try{ await selectCifFile(file); }
      catch(err){ showError(err); }
      finally{ if(input) input.value=''; }
    });
    $('absorptionEnergy')?.addEventListener('input',()=>{ syncAbsorptionBeamFrom('energy'); updateAbsorptionCalculator(); });
    $('absorptionLambda')?.addEventListener('input',()=>{ syncAbsorptionBeamFrom('lambda'); updateAbsorptionCalculator(); });
    $('absorptionSETransmission')?.addEventListener('input',()=>updateAbsorptionCalculator());
    $('absorptionSETransmission')?.addEventListener('change',()=>{
      const field=$('absorptionSETransmission');
      if(!field) return;
      // Empty stays empty: the calculation is skipped until a value is entered.
      if(String(field.value).trim()===''){ updateAbsorptionCalculator(); return; }
      let v=Number(field.value);
      if(!Number.isFinite(v)) v=100;
      v=Math.min(100,Math.max(0,v));
      field.value=formatAbsorptionNumber(v,3);
      updateAbsorptionCalculator();
    });
    // A change event (no listener of its own) lets the saved state follow.
    $('absorptionFromInstrument')?.addEventListener('click',()=>{
      syncAbsorptionBeamFromInstrument(); updateAbsorptionCalculator();
      $('absorptionEnergy')?.dispatchEvent(new Event('change',{bubbles:true}));
    });

    // Plotly's SVG can keep an old pixel width if the attenuation card changes
    // width during a narrow-to-wide layout transition. Watch the actual card,
    // not only the window: main/sidebar CSS reflows can also change its width.
    // Re-measure after layout has settled; do not redraw attenuation data.
    const attenuationCard=$('absorptionPlot')?.closest('.absorption-right');
    if(attenuationCard && typeof ResizeObserver!=='undefined'){
      let resizeFrame=0;
      const attenuationResizeObserver=new ResizeObserver(()=>{
        if(resizeFrame) cancelAnimationFrame(resizeFrame);
        resizeFrame=requestAnimationFrame(()=>{
          resizeFrame=requestAnimationFrame(()=>{
            resizeFrame=0;
            const plot=$('absorptionPlot');
            if(!plot?.isConnected || !plot.classList.contains('js-plotly-plot') ||
               !plot.offsetWidth || !plot.offsetHeight) return;
            const plotly=window.Plotly;
            if(!plotly?.Plots?.resize) return;
            try{
              const result=plotly.Plots.resize(plot);
              if(result?.catch) result.catch(()=>{});
            }catch(_err){}
          });
        });
      });
      attenuationResizeObserver.observe(attenuationCard);
    }

    // Restored values win; an empty beam starts from the instrument.
    if(!(Number($('absorptionEnergy')?.value)>0)) syncAbsorptionBeamFromInstrument();
    setAbsorptionInputMode();
    setToolboxFrom('toolLambda');
  }

  return {
    ...toolbox,
    prepareToolboxUI,
    bindToolboxUI
  };
}
