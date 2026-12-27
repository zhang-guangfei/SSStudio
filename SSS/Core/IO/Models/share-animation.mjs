import {AnimationClip, NumberKeyframeTrack, PropertyBinding, QuaternionKeyframeTrack, VectorKeyframeTrack} from 'three';
import {Assembly} from '../../Engine/Assembly/assembly.mjs';

// Names can repeat between pieces. Snapshot nodes keep their original UUID,
// so each animation channel can be resolved before the writer assigns indices.
export function embeddedClips(assembly,visible){
 const result=[];
 for(const [slot,unit] of assembly.units){
  if(unit.linked.length)continue; // These are driven by the base skeleton.
  for(const clip of unit.source.clips){
   const copy=clip.clone(),tracks=[];
   for(const track of copy.tracks){
    const binding=PropertyBinding.parseTrackName(track.name);
    const node=PropertyBinding.findNode(unit.source.root,binding.nodeName);
    if(!node||!visible.has(node.uuid))continue;
    track.name=node.uuid+'.'+binding.propertyName+
     (binding.propertyIndex==null?'':'['+binding.propertyIndex+']');
    tracks.push(track)
   }
   if(!tracks.length)continue;
   copy.tracks=tracks;
   if(assembly.units.size>1)copy.name=slot+' / '+(clip.name||String(result.length+1));
   result.push(copy)
  }
 }
 return result
}

// The document uses a flat target number per slot. glTF animation instead
// stores a full vector of weights per mesh. Restore the solved shape before
// mixing each expression so e.g. a smile is not stacked on a closed eyelid.
export function expressionClips(assembly,visible){
 const {expressions}=assembly.doc;
 if(!expressions?.length)return [];
 const index=new Map(),restore=new Set(),clips=[];
 const expressionTargets=new Set(assembly.expressionRestore.map(([channel])=>channel));
 for(const part of assembly.doc.parts){
  const unit=assembly.units.get(part.slot);
  let offset=0;
  for(const mesh of unit.meshes){
   const width=mesh.morphTargetInfluences?.length;
   if(!width)continue;
   if(visible.has(mesh.uuid)){
    const base=unit.defaults.slice(offset,offset+width),entry={id:mesh.uuid,base};
    for(let i=0;i<width;i++){
     base[i]=part.morphs[offset+i]??base[i];
     if(expressionTargets.has(unit.source.morphs[offset+i]))restore.add(entry);
     index.set(part.slot+'/'+(offset+i),{entry,i})
    }
   }
   offset+=width
  }
 }
 const resolve=t=>index.get(t.slot+'/'+t.target);
 for(const drive of assembly.plan.drives){
  if(drive.kind!=='morph')continue;
  const target=resolve(drive);
  if(target)target.entry.base[target.i]=drive.value
 }
 for(const preset of expressions){
  const affected=new Map();
  for(const target of preset.targets){
   const pair=resolve(target);
   if(!pair)continue;
   const {entry,i}=pair;
   if(!affected.has(entry))affected.set(entry,entry.base.slice());
   affected.get(entry)[i]=target.value
  }
  if(!affected.size)continue;
  // Also neutralize current facial controls on meshes unused by this preset.
  for(const entry of restore)if(!affected.has(entry))affected.set(entry,entry.base);
  const tracks=[];
  for(const [{id,base},pose] of affected){
   tracks.push(new NumberKeyframeTrack(id+'.morphTargetInfluences',[0,.25,.75,1],
    [...base,...pose,...pose,...base]))
  }
  clips.push(new AnimationClip('expr_'+preset.id+' · '+preset.name,1,tracks))
 }
 return clips
}

// Build only tracks that actually move. Track arrays must include the constant
// prefix even when, for example, the first blink occurs two seconds in.
function channel(node,id,property,Type){
 const initial=node[property].toArray?.()??node[property].slice();
 const width=initial.length,frame=initial.slice();
 let samples;
 return {
  sample(index){
   const value=node[property];
   if(value.toArray)value.toArray(frame);
   else for(let i=0;i<width;i++)frame[i]=value[i];
   if(!samples){
    if(frame.every((v,k)=>Math.abs(v-initial[k])<1e-7))return;
    samples=[];
    for(let i=0;i<index;i++)samples.push(...initial)
   }
   samples.push(...frame)
  },
  track:times=>samples?new Type(id+'.'+property,times,samples).optimize():null
 }
}

// The live solver has velocity, collision and interpolator state. Evaluate a
// second instance so exporting even mid-drag / mid-loop never seeks the editor.
export async function bakeMotion(assembly,visible){
 if(!assembly.motionLayer?.period||assembly.playing)return null;
 const doc=structuredClone(assembly.doc);
 const evaluator=new Assembly(assembly.lib,assembly.looks);
 try{
  await evaluator.sync(doc);
  const duration=evaluator.motionLayer.period;
  if(!duration)return null;
  const channels=[];
  function joint(source,target){
   if(!source||!target||!visible.has(target.uuid))return;
   channels.push(channel(source,target.uuid,'position',VectorKeyframeTrack),
    channel(source,target.uuid,'quaternion',QuaternionKeyframeTrack),
    channel(source,target.uuid,'scale',VectorKeyframeTrack))
  }
  for(const [slot,source] of evaluator.units){
   const target=assembly.units.get(slot);
   if(!target||source.id!==target.id)throw Error('导出期间部件已更换，请重新导出。');
   if(!source.linked.length)for(const [name,node] of source.names)joint(node,target.names.get(name));
   source.cloth?.bones.forEach((bone,i)=>joint(bone,target.cloth?.bones[i]));
   source.meshes.forEach((mesh,i)=>{
    const id=target.meshes[i]?.uuid;
    if(mesh.morphTargetInfluences?.length&&visible.has(id))
     channels.push(channel(mesh,id,'morphTargetInfluences',NumberKeyframeTrack))
   })
  }
  const frames=Math.ceil(duration*30),times=[];
  for(let i=0;i<=frames;i++){
   // Preserve exact endpoint timing for non-integer clip lengths.
   const t=duration*i/frames;
   evaluator.sample(t);
   times.push(t);
   for(const c of channels)c.sample(i);
   if(i%30===29)await new Promise(resolve=>setTimeout(resolve,0))
  }
  const tracks=channels.map(c=>c.track(times)).filter(Boolean);
  return tracks.length?new AnimationClip(doc.clip||doc.motion?.id||'blink',duration,tracks):null
 }finally{evaluator.dispose()}
}
