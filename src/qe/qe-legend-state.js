// Show/hide state of the legend entries of the Q-E maps (Constant E,
// Q vector–E and powder), one per map: plot id -> (legend key -> false when
// hidden).  Kept here so that a map can ask whether an item is shown (the
// dark angles leave the colour map of a slice uncoloured only while shown).
export const qeLegendVisibilityByPlot=new Map();
export function qeLegendShown(plotId,key){
  return qeLegendVisibilityByPlot.get(plotId)?.get(key)!==false;
}
