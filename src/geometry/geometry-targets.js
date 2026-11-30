// TAS Geometry quick targets: target HKL from U/V/Bragg/dark reference and ki orientation conditions.
// Extracted from app.js without changing calculation/display behavior; dependencies are injected by app.js.
import {clamp, deg2rad, dot, makeSpiceScatteringPlaneBasis, norm, rad2deg} from '../core/tas-core.js';
import {angleDiffDeg, tasConvention, tasCrystalPhiDegForConvention, tasPlotPhiFromCrystalPhiForConvention, wrap180} from '../core/tas-conventions.js';

export function createGeometryTargets(deps){
  const {
    $, canonicalOrientationMode, collectResolutionBase, darkAssetIds, effectiveOrientationReference,
    hklToQ, num, scheduleRecalc, selectedS1Sign, selectedTasSense, tasMotorAngles
  }=deps;

function setGeometryTargetHKL(hkl){
  const values=hkl.map(Number);
  if(values.length!==3 || values.some(v=>!Number.isFinite(v))) return;
  $("geomH").value=values[0];
  $("geomK").value=values[1];
  $("geomL").value=values[2];
  // Quick-target buttons and the initial Reference-Q target change HKL only.
  // Keep the current geometry energy transfer (geomHW / slider) untouched.
  scheduleRecalc();
}
function setGeometryTargetFromU(){ setGeometryTargetHKL([num("Uh"),num("Uk"),num("Ul")]); }
function setGeometryTargetFromV(){ setGeometryTargetHKL([num("Vh"),num("Vk"),num("Vl")]); }
function setGeometryKiOrientationCondition(mode){
  try{
    const b=collectResolutionBase();
    // Geometry target selection uses the same canonical physical orientation as
    // Angle / Q-E / Dark-angle, so equivalent labels execute the same path.
    mode=canonicalOrientationMode(b.rl,mode);
    const U=[num("Uh"),num("Uk"),num("Ul")], V=[num("Vh"),num("Vk"),num("Vl")];
    const {ex,ey}=makeSpiceScatteringPlaneBasis(b.rl,U,V);
    const qU=hklToQ(b.rl,U), qV=hklToQ(b.rl,V);
    const ux=dot(qU,ex), uy=dot(qU,ey), vx=dot(qV,ex), vy=dot(qV,ey);
    const phiU=rad2deg(Math.atan2(uy,ux)), phiV=rad2deg(Math.atan2(vy,vx));
    const usesV=mode==="perpV" || mode==="parallelV";
    const phiAxis=usesV?phiV:phiU;

    // Perpendicular-condition buttons are absolute quick targets, not operations
    // on the previously entered Q.  Start from the corresponding fundamental
    // U/V Bragg position at elastic transfer so a previous high-Q target cannot
    // select a higher-|Q| solution.
    const hw=0;
    const em=b.config.energy_mode;
    const Ei=em==="Ei fixed"?Number(b.config.Ei):Number(b.config.Ef)+hw;
    const Ef=em==="Ei fixed"?Number(b.config.Ei)-hw:Number(b.config.Ef);
    if(!(Ei>0) || !(Ef>0)) throw new Error("Ei and Ef must be positive.");
    const ki=Math.sqrt(Ei/2.072), kf=Math.sqrt(Ef/2.072);
    // When U (V) is beyond 2k (cold neutrons), use U/n (V/n) with the smallest
    // accessible n -- the same virtual reference as the Sample orientation.
    const axisHKL=(usesV?V:U).slice();
    const axisQ=norm(hklToQ(b.rl,axisHKL));
    if(!(axisQ>1e-12)) throw new Error(`${usesV?"V":"U"} must be non-zero.`);
    const arg=axisQ/(2*ki);
    const divisor=arg>1+1e-10 ? Math.ceil(arg-1e-10) : 1;
    const currentHKL=axisHKL.map(v=>v/divisor);
    $("geomH").value=currentHKL[0];
    $("geomK").value=currentHKL[1];
    $("geomL").value=currentHKL[2];
    $("geomHW").value=0;
    const qCurrent=hklToQ(b.rl,currentHKL), qNorm=norm(qCurrent);
    const cosS2=(ki*ki+kf*kf-qNorm*qNorm)/(2*ki*kf);
    if(cosS2<-1-1e-10||cosS2>1+1e-10) throw new Error("Current |Q| is not accessible at this ħω.");
    const theta=rad2deg(Math.acos(clamp(cosS2,-1,1)))/2;
    // The target is the point of |U| (|V|) at elastic transfer that the
    // sample reaches in the condition itself, whatever the Orientation
    // reference: with the sample scattering sign s (+1 counter-clockwise) and
    // the azimuth in the U-V plane counted from U towards V (W up),
    //   ki ⟂ axis (axis on the side of Q): azimuth(axis) + s·θ,
    //   ki ∥ axis (axis along ki):         azimuth(axis) − s·(90° − θ).
    // With the matching Orientation reference its S1 is 0.
    const sampleSign=tasConvention(b.config.sense ?? selectedTasSense(),b.config.s1sign ?? selectedS1Sign()).sampleScatteringSign;
    const parallel=mode==="parallelU" || mode==="parallelV";
    const phiTargetDeg=wrap180(phiAxis+(parallel ? -sampleSign*(90-theta) : sampleSign*theta));
    const phiTarget=deg2rad(phiTargetDeg), qx=qNorm*Math.cos(phiTarget), qy=qNorm*Math.sin(phiTarget);
    const det=ux*vy-uy*vx; if(Math.abs(det)<=1e-12) throw new Error("U and V do not define an independent scattering plane.");
    const aa=(qx*vy-qy*vx)/det, bb=(ux*qy-uy*qx)/det;
    const exactTargetHKL=[
      aa*U[0]+bb*V[0],
      aa*U[1]+bb*V[1],
      aa*U[2]+bb*V[2]
    ];

    // Some encoder/sense combinations need extra HKL precision to round-trip to S1=0.
    // Rounding their generated HKL to three decimals before Angle calculation
    // can move the target slightly away from that condition (typically a few
    // hundredths of a degree).  Keep the shortest HKL precision that still
    // round-trips through the *same* tasMotorAngles() path to S1=0.000 deg.
    // This changes only the quick-target HKL written by Set; orientation
    // calibration and all Dark-angle zero/reference calculations are untouched.
    const setConvention=tasConvention(
      b.config.sense ?? selectedTasSense(),
      b.config.s1sign ?? selectedS1Sign()
    );
    let targetHKL;
    if(setConvention.s2EncoderSign<0){
      targetHKL=exactTargetHKL.slice();
      let exactS1=0;
      try{ exactS1=Number(tasMotorAngles({h:exactTargetHKL[0],k:exactTargetHKL[1],l:exactTargetHKL[2],hw:0},b).s1); }catch(_err){}
      for(let digits=3;digits<=10;digits++){
        const candidate=exactTargetHKL.map(x=>Number(x.toFixed(digits)));
        targetHKL=candidate;
        try{
          const check=tasMotorAngles({h:candidate[0],k:candidate[1],l:candidate[2],hw:0},b);
          if(Number.isFinite(check.s1) && Math.abs(angleDiffDeg(Number(check.s1),exactS1))<5e-4) break;
        }catch(_err){
          // Keep increasing precision; the normal recalculation path will
          // surface any genuine accessibility/configuration error afterwards.
        }
      }
    }else{
      // Preserve the already-validated +-+ / -+- quick-target behavior exactly.
      targetHKL=exactTargetHKL.map(x=>Number(x.toFixed(3)));
    }
    setGeometryTargetHKL(targetHKL);
  }catch(err){
    // No modal dialog: the regular Angle calculation output below already
    // reports why the target is unavailable. Just refresh it.
    console.warn('Geometry quick target:',err?.message||err);
    scheduleRecalc();
  }
}
function setGeometryKiPerpU(){ setGeometryKiOrientationCondition("perpU"); }
function setGeometryKiPerpV(){ setGeometryKiOrientationCondition("perpV"); }
function setGeometryKiParallelU(){ setGeometryKiOrientationCondition("parallelU"); }
function setGeometryKiParallelV(){ setGeometryKiOrientationCondition("parallelV"); }
function setGeometryTargetFromBragg(){ setGeometryTargetHKL([num("refh"),num("refk"),num("refl")]); }

// Keep the Angle calculation & TAS geometry target synchronized with the
// selected Sample orientation reference.  This intentionally reuses the exact
// same functions as the visible quick-target buttons, so changing the
// orientation reference is equivalent to clicking the corresponding
// Set ki ⟂ U/V, Set ki ∥ U/V, or Set Bragg peak button.
function syncGeometryTargetToOrientationReference(){
  const mode=$('orientationReference')?.value || 'perpU';
  if(mode==='perpU') return setGeometryKiPerpU();
  if(mode==='perpV') return setGeometryKiPerpV();
  if(mode==='parallelU') return setGeometryKiParallelU();
  if(mode==='parallelV') return setGeometryKiParallelV();
  if(mode==='bragg') return setGeometryTargetFromBragg();
}
// S1 = 0 (the orientation in which the sample is loaded) with any
// Orientation reference: the point of |U| (U/n when U is beyond 2k) at
// ħω = 0 that is measured at S1 = 0.  S1 changes by ±1° per degree of the
// in-plane direction of Q at fixed |Q|, so the direction is found from S1 at
// two directions with the same tasMotorAngles() as the angle calculation.
function setGeometryS1Zero(){
  try{
    const b=collectResolutionBase();
    const U=[num("Uh"),num("Uk"),num("Ul")], V=[num("Vh"),num("Vk"),num("Vl")];
    const {ex,ey}=makeSpiceScatteringPlaneBasis(b.rl,U,V);
    const qU=hklToQ(b.rl,U), qV=hklToQ(b.rl,V);
    const ux=dot(qU,ex), uy=dot(qU,ey), vx=dot(qV,ex), vy=dot(qV,ey);
    const det=ux*vy-uy*vx; if(Math.abs(det)<=1e-12) throw new Error("U and V do not define an independent scattering plane.");
    const em=b.config.energy_mode;
    const E0=em==="Ei fixed"?Number(b.config.Ei):Number(b.config.Ef);
    if(!(E0>0)) throw new Error("Ei and Ef must be positive.");
    const k=Math.sqrt(E0/2.072), uQ=norm(qU);
    if(!(uQ>1e-12)) throw new Error("U must be non-zero.");
    const arg=uQ/(2*k), qNorm=uQ/(arg>1+1e-10 ? Math.ceil(arg-1e-10) : 1);
    const hklAt=phiDeg=>{
      const p=deg2rad(phiDeg), qx=qNorm*Math.cos(p), qy=qNorm*Math.sin(p);
      const aa=(qx*vy-qy*vx)/det, bb=(ux*qy-uy*qx)/det;
      return [0,1,2].map(i=>aa*U[i]+bb*V[i]);
    };
    const s1At=hkl=>Number(tasMotorAngles({h:hkl[0],k:hkl[1],l:hkl[2],hw:0},b).s1);
    const phiU=rad2deg(Math.atan2(uy,ux));
    let phi=phiU, s=s1At(hklAt(phi));
    const slope=angleDiffDeg(s1At(hklAt(phi+1)),s);
    if(!Number.isFinite(s) || !(Math.abs(slope)>0.5)) throw new Error("S1 is not available.");
    for(let it=0;it<3 && Math.abs(s)>1e-9;it++){ phi=wrap180(phi-s/slope); s=s1At(hklAt(phi)); }
    const exact=hklAt(phi);
    // The shortest HKL precision (3 to 10 decimals) that keeps |S1| < 0.0005°.
    let targetHKL=exact;
    for(let digits=3;digits<=10;digits++){
      const candidate=exact.map(x=>Number(x.toFixed(digits)));
      targetHKL=candidate;
      try{ if(Math.abs(s1At(candidate))<5e-4) break; }catch(_err){}
    }
    $("geomHW").value=0;
    setGeometryTargetHKL(targetHKL);
  }catch(err){
    console.warn('Geometry quick target:',err?.message||err);
    scheduleRecalc();
  }
}
function setGeometryTargetFromDarkRef(slot){
  const ids=darkAssetIds(slot);
  setGeometryTargetHKL([num(ids.refH),num(ids.refK),num(ids.refL)]);
}

  return {
    setGeometryKiParallelU, setGeometryKiParallelV, setGeometryKiPerpU, setGeometryKiPerpV, setGeometryS1Zero,
    setGeometryTargetFromBragg, setGeometryTargetFromDarkRef, setGeometryTargetFromU,
    setGeometryTargetFromV, setGeometryTargetHKL, syncGeometryTargetToOrientationReference
  };
}
