import {changePart,checked} from '../../Shared/document.mjs';

// Entries come from a verified runtime assembly. Keep the identity of the
// library revision: a mesh by itself does not specify a socket or materials.
const version=doc=>doc.library&&doc.library.id+'/'+doc.library.revision;
export class PartCatalog {
 #versions=new Map();
 register(doc){
  checked(doc);
  if(!doc.library)return;
  const {parts,profile,expressions,expression,bindings}=doc;
  this.#versions.set(version(doc),structuredClone({
   parts:parts.filter(p=>p.prefab),profile,expressions,expression,
   morphs:bindings.filter(b=>b.kind==='morph')
  }))
 }
 has(doc){return this.#versions.has(version(doc))}
 accepts(doc,slot,id){
  const matches=this.#versions.get(version(doc))?.parts.filter(p=>p.asset===id);
  return !matches?.length||matches.some(p=>p.slot===slot)
 }
 install(doc,slot,id,maker){
  const source=this.#versions.get(version(doc));
  const recipe=source?.parts.find(p=>p.slot===slot&&p.asset===id);
  changePart(doc,slot,id);
  if(!recipe)return doc;
  const i=doc.parts.findIndex(p=>p.slot===slot);
  doc.parts[i]={...structuredClone(recipe),visible:true};
  // Only restore topology-specific targets from the very same rig profile.
  // The maker profile only overrides the default values on this exact rig.
  if(doc.profile!==source.profile&&!(maker&&source.profile===maker.baseProfile&&doc.profile===maker.profile))return doc;
  doc.bindings.push(...structuredClone(source.morphs.filter(b=>b.slot===slot)));
  for(const expression of source.expressions??[]){
   const targets=expression.targets.filter(t=>t.slot===slot);
   if(!targets.length)continue;
   const list=doc.expressions??=[];
   const active=list.find(e=>e.id===expression.id);
   if(active)active.targets.push(...structuredClone(targets));
   else list.push(structuredClone({...expression,targets}));
   if(!doc.expression&&source.expression?.id===expression.id)
    doc.expression=structuredClone(source.expression)
  }
  return doc
 }
}
