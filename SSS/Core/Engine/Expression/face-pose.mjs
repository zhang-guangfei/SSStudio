import neutral from '../../../DefaultData/Expression/neutral.json' with {type:'json'};
// The uploaded head includes separate brow, lid, lash, mouth and dental
// meshes. Resolve names at run time so these controls also work on reimports.
export const facialGroups={
 brow:['自然','生气','微笑','难过','为难','紧张','无奈','疑问','左挑眉','右挑眉'],
 eyes:['自然','微笑','笑眯眯','生气','难过','自信','不满','左眨眼','右眨眼','疑问','夸张'],
 mouth:['自然','浅笑','欢笑','生气','认真','难过','自信','猫嘴','啊','咿','呜','诶','哦']
};
export const faceDefaults={...neutral};
const brows=['','ikari','egao','sabisi','komari','doki','akire','gimon','winkL','winkR'];
const eyes=['','egao_s_op','egao_op','ikari_op','sabisi_op','doya_op','human_op','winkL','winkR','gimon_op','gag'];
export const isGagEyes=facials=>eyes[facials?.eyes]==='gag';
const mouths=['def','egao_s','egao','ikari','sinken','sabisi','doya','neko','vo_a','vo_i','vo_u','vo_e','vo_o'];
export function checkFacials(opts){
 if(!opts||Object.getPrototypeOf(opts)!==Object.prototype)throw Error('表情配置无效。');
 for(const [key,v] of Object.entries(opts)){
  if(!Object.hasOwn(faceDefaults,key)||!Number.isFinite(v)||
   (facialGroups[key]?(!Number.isInteger(v)||!facialGroups[key][v]):v<0||v>1))throw Error('表情通道无效 · '+key)
 }
}
export function applyFacials(assembly){
 const opts=assembly.doc.facials,head=assembly.units.get('head');
 if(!opts||!head)return;
 const f={...faceDefaults,...opts},e=eyes[f.eyes],b=brows[f.brow],m=mouths[f.mouth];
 for(const target of head.source.morphs){
  const name=target.name.split('.').at(-1);
  let v;
  if(name.startsWith('eye_f00_')){
   const key=name.slice(8);
   // Both open and closed entries in FaceBlendShape PtnSet[12] use
   // the same sealed face. The eyebrows keep their own independent dial.
   if(e==='gag'&&!target.name.startsWith('mayuge.')){
    const channel=!head.gagActive?'def_cl':target.name.startsWith('face.')?'gag':'def_op';
    v=Number(key===channel)
   }else v=key==='def_cl'?1-f.eyeOpen:key===e?f.eyeOpen:0
  }else if(target.name.startsWith('mayuge.'))v=name==='f00_'+b?1:0;
  else if(name.startsWith('kuti_f00_')){
   const key=name.slice(9);
   v=key===m+'_cl'&&m!=='def'?1-f.mouthOpen:key===m+'_op'||key===m?f.mouthOpen:0
  }else if(/^(canine|tooth|tang)\.f00_def_op$/.test(target.name))v=f.mouthOpen;
  if(v!==undefined){
   assembly.expressionRestore.push([target,target.value]);target.set(v)
  }
 }
}
