import {darkDirectBeamZeroShiftDeg} from "../core/tas-conventions.js";

export function createDarkAngle(deps){
  const {
    $, num, darkAssetSlots, darkAssetIds, currentDarkRangeCount, checkedValue,
    canonicalOrientationMode, norm, hklToQ, rad2deg, clamp,
    effectiveOrientationReference, dot, tasConvention, selectedTasSense, selectedS1Sign,
    linspace, deg2rad, qePointInPolygon
  }=deps;

  function getDarkAssets(){
    const assets=[];
    for(const slot of darkAssetSlots()){
      const ids=darkAssetIds(slot);
      // A card without a sample environment (from an old save): not a dark angle.
      if(!$(ids.se)?.value) continue;
      const rotation=num(ids.rotation);
      const ranges=[];
      for(let i=0;i<currentDarkRangeCount(slot);i++){
        const from=num(ids.from(i)), to=num(ids.to(i));
        // A range of zero width (the empty default 0 to 0) blocks nothing.
        if(!(Math.abs(to-from)>1e-9)) continue;
        ranges.push([from,to,num(ids.offset(i))+rotation]);
      }
      // A card without any range is not a dark angle (nothing on the maps).
      if(!ranges.length) continue;
      assets.push({slot,key:$(ids.se)?.value||"",ref:checkedValue(ids.ref)||"Reference Q",refHkl:[num(ids.refH),num(ids.refK),num(ids.refL)],ranges});
    }
    return assets;
  }


  // Direct beam: the sample environment is loaded with the sample at S1 = 0,
  // its 0° then along ki, and it turns with S1.  The return value r gives
  // (after darkDirectBeamZeroShiftDeg, i.e. times the sample scattering
  // sign) the rotation from the ki direction at the orientation reference
  // (the reference peak at S1_ref) to the one at S1 = 0: r = sign·enc·S1_ref.
  // For ki ⟂ / ∥ U, V this is θ (− 90° for ∥) of the virtual reference; for
  // Bragg peak position it is the entered S1 (the environment does not turn
  // with the entered peak).
  function directBeamOrientationCorrection(rl,energyMode,Ei,Ef,sense){
    const convention=(sense && typeof sense==="object" && "sense" in sense)
      ? tasConvention(sense.sense,sense.s1sign)
      : tasConvention(typeof sense==="string" ? sense : selectedTasSense(),selectedS1Sign());
    const E0=energyMode==="Ei fixed" ? Ei : Ef;
    if(!(E0>0)) return 0;
    try{
      const s1=Number(effectiveOrientationReference(rl,E0,convention).s1);
      return Number.isFinite(s1) ? convention.sampleScatteringSign*convention.s1EncoderSign*s1 : 0;
    }catch(_err){ return 0; }
  }

  function rebuildGeometryMatchedDarkPolygons(cache,conventionInput){
    const convention=(conventionInput && typeof conventionInput==="object" && "sense" in conventionInput)
      ? tasConvention(conventionInput.sense,conventionInput.s1sign)
      : tasConvention(selectedTasSense(),selectedS1Sign());
    if(!cache?.addDark) return cache;

    const {rl,ex,ey,energyMode,Ei,Ef,hwList,S2list,darkAssets}=cache;
    if(!rl || !ex || !ey || !Array.isArray(hwList) || !Array.isArray(S2list)) return cache;

    const S2min=Math.abs(num("S2min"));
    const fixedEnergy=energyMode==="Ei fixed" ? Ei : Ef;
    const armSign=convention.sampleScatteringSign;
    const darkCrystalSign=convention.s1EncoderSign;
    const directBaseSign=convention.sampleScatteringSign;

    const planePhi=hkl=>{
      const q=hklToQ(rl,hkl||[0,0,0]);
      const x=dot(q,ex), y=dot(q,ey);
      return Math.hypot(x,y)<1e-12 ? null : Math.atan2(y,x);
    };

    let orientationPhi=null, directQToKi=0;
    try{
      const orientationRef=effectiveOrientationReference(rl,fixedEnergy,convention);
      orientationPhi=planePhi(orientationRef.hkl);
      const qRef=hklToQ(rl,orientationRef.hkl), qRefNorm=norm(qRef);
      if(qRefNorm>1e-12 && Number.isFinite(fixedEnergy) && fixedEnergy>0){
        const kRef=Math.sqrt(fixedEnergy/2.072);
        const thetaRef=Math.asin(clamp(qRefNorm/(2*kRef),-1,1));
        directQToKi=Math.PI/2-thetaRef;
      }
    }catch(_err){
      orientationPhi=null;
      directQToKi=0;
    }

    const darkKF=[], darkKI=[];
    for(let hwIndex=0; hwIndex<hwList.length; hwIndex++){
      const hw=Number(hwList[hwIndex]);
      let EiHw,EfHw;
      if(energyMode==="Ef fixed"){ EiHw=Ef+hw; EfHw=Ef; }
      else { EiHw=Ei; EfHw=Ei-hw; }

      const hwKF=[], hwKI=[];
      if(!(EiHw>0) || !(EfHw>0)){
        darkKF.push(hwKF); darkKI.push(hwKI); continue;
      }

      const ki=0.6947*Math.sqrt(EiHw), kf=0.6947*Math.sqrt(EfHw);
      const S2max=Number(S2list[hwIndex]);
      if(!Number.isFinite(S2max)){
        darkKF.push(hwKF); darkKI.push(hwKI); continue;
      }
      const s2dark=linspace(S2min,S2max,200);

      const boundaryPoint=(s2deg,darkDeg,phiBase,beam,referenceCorrectionDeg=0)=>{
        const s2=deg2rad(s2deg);
        const kfRay=armSign*s2;
        const qx=ki-kf*Math.cos(kfRay);
        const qy=-kf*Math.sin(kfRay);
        const qMag=Math.hypot(qx,qy);
        const qLab=Math.atan2(qy,qx);
        const rayAngle=beam==="kf" ? kfRay : Math.PI;
        const phiTarget=qLab-rayAngle+phiBase
          +deg2rad(referenceCorrectionDeg)
          +darkCrystalSign*deg2rad(darkDeg);
        return [qMag*Math.cos(phiTarget),qMag*Math.sin(phiTarget)];
      };

      for(const asset of (darkAssets||[])){
        if(asset.ref==="Fixed") continue;

        let phiBase=null;
        if(asset.ref==="Reference Q"){
          phiBase=planePhi(asset.refHkl||[0,0,0]);
          if(phiBase==null) continue;
        }else if(asset.ref==="Direct beam"){
          if(orientationPhi==null) continue;
          phiBase=orientationPhi+directBaseSign*directQToKi;
        }else continue;

        for(const rawRange of asset.ranges||[]){
          let [from,to,offset]=rawRange.map(Number);
          if(from===0 && to===0) continue;
          let d0=offset+from, d1=offset+to;
          if(d1<d0) d1+=360;

          const rawDirectBeamCorrection=asset.ref==="Direct beam"
            ? directBeamOrientationCorrection(rl,energyMode,Ei,Ef,convention)
            : 0;
          // Match the physical 0° direction in TAS geometry for both senses.
          // Reusing the +-+ sign for -+- previously rotated the Q-E blocked
          // region by twice the virtual-reference Bragg angle.
          const referenceCorrection=asset.ref==="Direct beam"
            ? darkDirectBeamZeroShiftDeg(rawDirectBeamCorrection,convention.sense) : 0;

          const makePolygon=beam=>{
            const fromCurve=s2dark.map(s2=>boundaryPoint(s2,d0,phiBase,beam,referenceCorrection));
            const toCurve=s2dark.map(s2=>boundaryPoint(s2,d1,phiBase,beam,referenceCorrection));
            const top=linspace(d0,d1,100).map(d=>boundaryPoint(S2max,d,phiBase,beam,referenceCorrection));
            const bottom=linspace(d1,d0,100).map(d=>boundaryPoint(S2min,d,phiBase,beam,referenceCorrection));
            return [...fromCurve,...top,...[...toCurve].reverse(),...bottom];
          };
          hwKF.push(makePolygon("kf"));
          hwKI.push(makePolygon("ki"));
        }
      }
      darkKF.push(hwKF); darkKI.push(hwKI);
    }

    cache.darkKF=darkKF;
    cache.darkKI=darkKI;
    return cache;
  }

  function qeDarkBlockWarningsForHKLE(cache,hkl,hw){
    if(!cache?.addDark || !Array.isArray(hkl) || hkl.length!==3) return [];
    const energy=Number(hw);
    if(!Number.isFinite(energy) || !Array.isArray(cache.hwList) || !cache.hwList.length) return [];
    try{
      const q=hklToQ(cache.rl,hkl.map(Number));
      const p=[dot(q,cache.ex),dot(q,cache.ey)];
      if(!p.every(Number.isFinite)) return [];
      let index=0, best=Infinity;
      for(let i=0;i<cache.hwList.length;i++){
        const delta=Math.abs(Number(cache.hwList[i])-energy);
        if(delta<best){ best=delta; index=i; }
      }
      const blocked=(polygons)=>Array.isArray(polygons) && polygons.some(poly=>qePointInPolygon(p,poly));
      const warnings=[];
      if(blocked(cache.darkKI?.[index])) warnings.push('ki blocked');
      if(blocked(cache.darkKF?.[index])) warnings.push('kf blocked');
      if(blocked(cache.darkFixed?.[index])) warnings.push('fixed blocked');
      return warnings;
    }catch(_err){ return []; }
  }

  return {
    getDarkAssets,
    directBeamOrientationCorrection,
    rebuildGeometryMatchedDarkPolygons,
    qeDarkBlockWarningsForHKLE
  };
}
