// Registered originals can come from IndexedDB, a native file service,
// a packed runtime or its lazy catalog. Never decode an entire result page.
const readers=new WeakMap();
export function registerPhotos(root,library){readers.set(root,library)}
const observer=new IntersectionObserver(records=>{
 for(const {target,isIntersecting} of records)if(isIntersecting){
  observer.unobserve(target);target.read()
 }
});
customElements.define('ca-asset-photo',class extends HTMLElement {
 connectedCallback(){observer.observe(this)}
 disconnectedCallback(){
  observer.unobserve(this);
  if(this.src)URL.revokeObjectURL(this.src);
  this.src=null;this.ticket=null
 }
 async read(){
  const ticket=this.ticket={};
  try{
   const file=await readers.get(this.closest('#all-assets')).file(this.dataset.id);
   if(!this.isConnected||this.ticket!==ticket)return;
   const image=new Image();image.alt=this.title||'';
   image.src=this.src=URL.createObjectURL(file);await image.decode();
   if(!this.isConnected||this.ticket!==ticket)return;
   this.replaceChildren(image)
  }catch(e){this.textContent='不可用';this.title=e.message}
 }
});
