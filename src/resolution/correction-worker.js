// Resolution › Correction: a worker that calculates the transmission at the
// (psi, tt) nodes of one ħω (see correction-core.js); several share a 2D map
// between the CPU cores.
import {transmissionNodes} from './resolution-es.js';
import {nodeAngles} from './correction-core.js';

self.onmessage=ev=>{
  const m=ev.data;
  try{
    const values=transmissionNodes(m.sample,m.muI,m.muF,m.sign,m.nodes.map(nodeAngles));
    self.postMessage({id:m.id,values},[values.buffer]);
  }catch(err){
    self.postMessage({id:m.id,error:err?.message||String(err)});
  }
};
