// Rebuilding the inspector replaces the active button. Restore keyboard
// focus after rendering without scrolling the property panel.
export function assemblyTabs(panel){
 let focusTab=false;
 function sync(){
  if(!focusTab)return;
  focusTab=false;
  panel.querySelector('#tabs [aria-selected=true]')?.focus({preventScroll:true})
 }
 panel.addEventListener('click',e=>{
  focusTab=!e.detail&&!!e.target.closest('#tabs .ca-step')
 });
 panel.addEventListener('keydown',e=>{
  const tab=e.target.closest('#tabs .ca-step');
  if(!tab||e.altKey||e.ctrlKey||e.metaKey)return;
  const list=tab.parentElement;
  let next={
   ArrowRight:tab.nextElementSibling||list.firstElementChild,
   ArrowLeft:tab.previousElementSibling||list.lastElementChild,
   Home:list.firstElementChild,End:list.lastElementChild
  }[e.key];
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   // Rows have different widths and counts. Use the closest column centre.
   const direction=e.key==='ArrowDown'?1:-1;
   const center=b=>b.offsetLeft+b.offsetWidth/2;
   const x=center(tab);
   let nearest=Infinity;
   for(const b of list.children){
    if((b.offsetTop-tab.offsetTop)*direction<=0)continue;
    const distance=Math.abs(center(b)-x);
    if(distance<nearest){nearest=distance;next=b}
   }
   e.preventDefault()
  }
  if(!next)return;
  e.preventDefault();next.click()
 });
 return {sync}
}
