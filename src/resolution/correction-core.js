// Resolution › Correction: the transmission A on a (U, V, ħω) box.
// A depends on a point only through the directions of ki and kf relative to
// the sample: psi (ki from x in the sample frame) and the scattering angle tt
// (2θ), and on mu at ki and kf.  For each ħω the values are calculated on a
// table of (psi, tt) nodes STEP apart, only the nodes the box needs, and the
// points are interpolated between them (bilinear; psi is periodic).
// Used by the page (correction.js) and the workers (correction-worker.js).
import {attenuationAt, transmissionAngles} from './resolution-core.js';

export const STEP=2.5;
const NPSI=Math.round(360/STEP), NTT=Math.round(180/STEP)+1;
const E2K2=2.072;

export const energiesAt=(config,hw)=>config.energy_mode==='Ei fixed'
  ? {Ei:Number(config.Ei),Ef:Number(config.Ei)-hw}
  : {Ei:Number(config.Ef)+hw,Ef:Number(config.Ef)};
// mu (1/cm) of the material table at the energy E (meV).
export const muAtEnergy=(table,E)=>attenuationAt(table,2*Math.PI/Math.sqrt(E/E2K2));

// Node index of a (psi, tt) pair (psi periodic).
const nodeIndex=(ip,it)=>(((ip%NPSI)+NPSI)%NPSI)*NTT+it;
export const nodeAngles=k=>[Math.floor(k/NTT)*STEP,(k%NTT)*STEP];

// The points of one ħω: their table cell (lower-left node and weights), or
// -1 when the point cannot be reached.  pts: [h, k, l] of the box (one
// ħω); returns {cell, fp, ft, nodes (Set)}.
export function planSlice(UB,sign,pts,Ei,Ef){
  const n=pts.length, cell=new Int32Array(n).fill(-1), fp=new Float32Array(n), ft=new Float32Array(n), nodes=new Set();
  if(!(Ei>0) || !(Ef>0)) return {cell,fp,ft,nodes};
  for(let i=0;i<n;i++){
    const a=transmissionAngles(UB,pts[i],Ei,Ef,sign);
    if(!a) continue;
    const p=a.psi/STEP, t=Math.min(a.tt/STEP,NTT-1-1e-9);
    const ip=Math.floor(p), it=Math.floor(t);
    cell[i]=nodeIndex(ip,it); fp[i]=p-ip; ft[i]=t-it;
    nodes.add(nodeIndex(ip,it)); nodes.add(nodeIndex(ip+1,it)); nodes.add(nodeIndex(ip,it+1)); nodes.add(nodeIndex(ip+1,it+1));
  }
  return {cell,fp,ft,nodes};
}
// Interpolated A of the points from the node values (Map node → A).
export function interpolateSlice(plan,values){
  const {cell,fp,ft}=plan, out=new Float64Array(cell.length).fill(NaN);
  for(let i=0;i<cell.length;i++){
    const c=cell[i]; if(c<0) continue;
    const ip=Math.floor(c/NTT), it=c%NTT, p=fp[i], t=ft[i];
    const v00=values.get(c), v10=values.get(nodeIndex(ip+1,it)), v01=values.get(nodeIndex(ip,it+1)), v11=values.get(nodeIndex(ip+1,it+1));
    out[i]=(1-p)*(1-t)*v00+p*(1-t)*v10+(1-p)*t*v01+p*t*v11;
  }
  return out;
}
