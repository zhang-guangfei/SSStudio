// The inspector and its splitter share the same clamped width. Keep a usable
// viewport on small desktops and leave the mobile drawer to the main layout.
export function assemblyDock(){
 const root=document.querySelector('#workbench'),right=root.querySelector('#right');
 const divider=root.querySelector('#ca-divider'),hide=root.querySelector('#ca-hide-right'),show=root.querySelector('#ca-show-right');
 const key='charaAuto.ui.assemblyWidth',min=300;
 let drag;
 try{
  const size=Number(localStorage.getItem(key));
  if(Number.isFinite(size)&&size>=min)root.style.setProperty('--ca-width',size+'px')
 }catch{}
 function measure(){
  if(!divider.offsetWidth)return;
  const width=right.offsetWidth,max=root.clientWidth-root.querySelector('#left').offsetWidth-320;
  divider.setAttribute('aria-valuemin',min);
  divider.setAttribute('aria-valuemax',max);
  divider.setAttribute('aria-valuenow',width);
  divider.setAttribute('aria-valuetext',width+' 像素')
 }
 const observer=new ResizeObserver(measure);
 observer.observe(root);observer.observe(right);
 function setWidth(value){
  const max=Number(divider.getAttribute('aria-valuemax'));
  root.style.setProperty('--ca-width',Math.max(min,Math.min(max,Math.round(value)))+'px')
 }
 function save(){
  try{localStorage.setItem(key,String(right.offsetWidth))}catch{}
 }
 function reset(){
  root.style.removeProperty('--ca-width');
  try{localStorage.removeItem(key)}catch{}
 }
 function collapse(closed,focus=true){
  root.classList.toggle('ca-collapsed',closed);
  if(focus)(closed?show:hide).focus({preventScroll:true})
 }
 hide.onclick=()=>collapse(true);
 show.onclick=()=>collapse(false);
 divider.ondblclick=reset;
 divider.onpointerdown=e=>{
  if(e.button!==0||drag)return;
  measure();
  drag={id:e.pointerId,x:e.clientX,width:right.offsetWidth};
  divider.setPointerCapture(e.pointerId);
  root.classList.add('ca-resizing')
 };
 divider.onpointermove=e=>{
  if(e.pointerId===drag?.id)setWidth(drag.width+drag.x-e.clientX)
 };
 divider.onlostpointercapture=e=>{
  if(e.pointerId!==drag?.id)return;
  root.classList.remove('ca-resizing');drag=null;
  if(divider.offsetWidth)save()
 };
 divider.onkeydown=e=>{
  if(e.key==='Home')return reset();
  if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();
  setWidth(right.offsetWidth+(e.key==='ArrowLeft'?1:-1)*(e.shiftKey?64:16));save()
 };
 return {close:()=>collapse(false,false)}
}
