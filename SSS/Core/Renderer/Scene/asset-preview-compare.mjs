import * as T from 'three';
import {Assembly} from '../../Engine/Assembly/assembly.mjs';
import {Compositor} from '../Materials/compositor.mjs';
import {outlinePass} from '../Materials/display.mjs';
import {poseBounds} from '../../Engine/Measurement/geometry.mjs';
import {SVSView} from '../../../Shaders/SVS/view.mjs';
import {lightRig} from './asset-preview.mjs';

// Both frames use a copy of the working assembly, identical time and camera.
// The live WebGL buffer is borrowed only during the synchronous capture pair.
export async function compareAppearance({state,source,stage},light,lighting,valid){
 const {renderer}=stage,doc=structuredClone(state.doc);
 if(!doc.parts.length)throw Error('先装配可见部件，即可在同一机位对照。');
 const width=560,height=580,rig=new Assembly(state.lib,source?.looks);
 rig.compositor=new Compositor(renderer);
 const scene=new T.Scene(),orient=lightRig(scene),camera=new T.PerspectiveCamera(32,width/height,.002,100);
 scene.add(rig.group);
 const svs=new SVSView(renderer,source),outline=outlinePass();
 const left={...light,background:'custom',backgroundColor:'#e7eef7',style:lighting?light.style:'svs'};
 const right=lighting?{...left,azimuth:-72}:{...left,style:'mtoon'};
 try{
  doc.light=left;
  await rig.sync(doc);
  if(!valid())return;
  if(!rig.visible)throw Error('当前角色没有可见网格。');
  await svs.prepare(doc);
  if(!valid())return;
  const box=poseBounds(rig.group),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
  const head=rig.units.get('head');
  const span=Math.max(size.y,size.x),bust=head&&size.y>.8;
  if(bust)center.y=box.max.y-.215*span;
  camera.position.copy(center);camera.position.z+=span*(bust?.9:2)+size.z*.36;
  camera.lookAt(center);camera.updateProjectionMatrix();
  const saved=renderer.getSize(new T.Vector2()),ratio=renderer.getPixelRatio(),shadows=renderer.shadowMap.enabled;
  const viewport=renderer.getViewport(new T.Vector4()),tone=renderer.toneMapping,exposure=renderer.toneMappingExposure;
  const capture=settings=>{
   doc.light=settings;rig.relight(doc);
   const basis=orient(rig,camera);
   renderer.toneMapping={neutral:T.NeutralToneMapping,aces:T.ACESFilmicToneMapping,none:T.LinearToneMapping}[settings.tone];
   renderer.toneMappingExposure=settings.exposure;
   const portrait=svs.render(scene,camera,rig,null,basis);
   if(!portrait)outline.draw(renderer,scene,camera,rig);
   const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
   const ctx=canvas.getContext('2d');ctx.fillStyle=left.backgroundColor;ctx.fillRect(0,0,width,height);
   ctx.drawImage(renderer.domElement,0,0);
   return {canvas,mode:settings.style==='mtoon'?'MToon':portrait?'SVS':'基础材质'}
  };
  try{
   renderer.shadowMap.enabled=false;
   renderer.setDrawingBufferSize(width,height,1);
   return [capture(left),capture(right)]
  }finally{
   renderer.setDrawingBufferSize(saved.x,saved.y,ratio);renderer.setViewport(viewport);
   renderer.shadowMap.enabled=shadows;renderer.toneMapping=tone;renderer.toneMappingExposure=exposure;stage.invalidate()
  }
 }finally{svs.dispose();outline.dispose();rig.dispose()}
}
