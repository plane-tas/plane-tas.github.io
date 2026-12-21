// Structure editor colors (atoms, spins, bonds): a click on a color box opens
// a palette of preset colors, as in office programs; "More colors..." opens
// the system color picker.  The chosen color is set on the input with the
// usual input/change events, so every table keeps its own handling.
// Part of the CIF/Structure UI (see ../cif-ui.js for how the parts are wired).
export function installColorPalette(ctx){
  const {state:cifState}=ctx;
  const STANDARD=["#c00000","#ff0000","#ffc000","#ffff00","#92d050","#00b050","#00b0f0","#0070c0","#002060","#7030a0"];
  const GREYS=["#ffffff","#d9d9d9","#a6a6a6","#7f7f7f","#404040","#000000"];
  let popover=null, target=null, nativeOpen=false;

  const closePalette=()=>{ if(popover){ popover.remove(); popover=null; } target=null; };
  const pick=hex=>{
    const input=target; closePalette();
    if(!input || input.disabled) return;
    input.value=hex;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
  };
  function openPalette(input){
    closePalette();
    target=input;
    popover=document.createElement('div');
    popover.className='structure-color-palette';
    popover.setAttribute('role','dialog');
    popover.setAttribute('aria-label','Colors');
    const current=String(input.value||'').toLowerCase();
    const group=(title,colors)=>{
      const head=document.createElement('div'); head.className='structure-color-palette-title'; head.textContent=title;
      const grid=document.createElement('div'); grid.className='structure-color-palette-grid';
      for(const hex of colors){
        const b=document.createElement('button');
        b.type='button'; b.className='structure-color-palette-swatch'; b.style.background=hex;
        b.title=hex; b.setAttribute('aria-label',hex);
        if(hex.toLowerCase()===current) b.classList.add('selected');
        b.addEventListener('click',()=>pick(hex));
        grid.appendChild(b);
      }
      popover.append(head,grid);
    };
    group('Default colors',cifState.STRUCTURE_PALETTE||[]);
    group('Standard colors',STANDARD);
    group('Greys',GREYS);
    const more=document.createElement('button');
    more.type='button'; more.className='structure-color-palette-more'; more.textContent='More colors…';
    more.addEventListener('click',()=>{
      const input=target; closePalette();
      if(!input) return;
      nativeOpen=true;
      try{ if(typeof input.showPicker==='function') input.showPicker(); else input.click(); }
      catch(_e){ input.click(); }
      finally{ setTimeout(()=>{ nativeOpen=false; },0); }
    });
    popover.appendChild(more);
    document.body.appendChild(popover);
    place();
    popover.querySelector('.selected,button')?.focus({preventScroll:true});
  }
  // Below the box (above it when there is no room), inside the window; it
  // follows the box when a table or the page scrolls.
  function place(){
    if(!popover || !target) return;
    if(!target.isConnected){ closePalette(); return; }
    const r=target.getBoundingClientRect(), p=popover.getBoundingClientRect();
    const left=Math.min(Math.max(4,r.left),window.innerWidth-p.width-4);
    let top=r.bottom+4;
    if(top+p.height>window.innerHeight-4) top=Math.max(4,r.top-p.height-4);
    popover.style.left=`${left}px`; popover.style.top=`${top}px`;
  }
  // Color boxes of the Structure editor tables and their header boxes.
  const isEditorColor=el=>el instanceof HTMLInputElement && el.type==='color' &&
    !!el.closest('#structurePanel .structure-config-section');
  document.addEventListener('click',event=>{
    const el=event.target;
    if(popover && !popover.contains(el) && el!==target) closePalette();
    if(!isEditorColor(el) || nativeOpen) return;
    event.preventDefault();
    if(el.disabled) return;
    if(target===el) closePalette(); else openPalette(el);
  },true);
  document.addEventListener('keydown',event=>{ if(popover && event.key==='Escape'){ const input=target; closePalette(); input?.focus(); } });
  window.addEventListener('resize',closePalette);
  document.addEventListener('scroll',()=>place(),true);
}
