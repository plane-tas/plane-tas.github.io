// The instrument settings of Convolution's CSV files (Save CSV / Load CSV),
// for other parts that write and read such files (Resolution › Correction):
// set by convolution-ui.js when it is installed.
let impl=null;
export function setInstrumentSettings(x){ impl=x; }
// {snapshot() → {instrument}, line(set, prefix) → "# prefix: id=value; …",
//  read(lines, re) → set, apply(set) → notes}, or null.
export const instrumentSettings=()=>impl;
