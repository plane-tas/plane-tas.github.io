// Desktop: a Resolution pane (Convolution, Correction) fills the window height
// (like the CIF generator); its plots and table take the remaining space.
// box: the pane's layout element; card: the card holding the tabs.
const STRETCH='.convolution-plots,.convolution-scan-layout,.convolution-table-scroll,.convolution-plot-frame';
export function fitPaneHeight(box,card){
  if(!box || !box.offsetParent) return;
  if(window.innerWidth<=1100){ box.style.height=''; return; }
  // Position in the scrolled content (the main column scrolls, not the window).
  const top=box.getBoundingClientRect().top+((box.closest('.main-scroll')||box.closest('main'))?.scrollTop||0)+window.scrollY;
  // Never shorter than what the controls plus a usable plot need: on a
  // short window the page scrolls instead of cutting the plots off.
  const d=window.tasUIDensity?.() || 1;
  // The parts of the card above the tabs (and its padding).
  const above=card ? [...card.children].filter(el=>!el.classList.contains('convolution-tab-wrap')).reduce((sum,el)=>sum+el.offsetHeight,0)+30 : 0;
  const tabs=box.querySelector('.convolution-tabs')?.offsetHeight||0;
  const active=[...box.querySelectorAll('.convolution-tab-pane')].find(el=>!el.hidden);
  const kids=active ? [...active.children] : [];
  const fixed=kids.filter(el=>!el.matches(STRETCH)).reduce((sum,el)=>sum+el.offsetHeight,0);
  // A usable plot: 340 px (scaled), or the plot's own minimum height if larger.
  const plot=Math.max(Math.round(340*d),...kids.filter(el=>el.matches(STRETCH)).map(el=>parseFloat(getComputedStyle(el).minHeight)||0));
  const need=above+tabs+fixed+plot+40;
  box.style.height=`${Math.max(560,need,Math.floor(window.innerHeight-top-14))}px`;
}
