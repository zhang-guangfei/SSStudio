import {drawStudio,studioPlate} from '../Lighting/studios.mjs';
import {pngSource} from '../../IO/Packages/assets.mjs';
// Store only the stable ID in editing history and project cards. The six
// photographic backdrops are decoded on demand for the personal build.
const scenes=typeof __CA_START__==='undefined'?[]:__CA_START__?.scenes??[];
export const sceneChoices=scenes.map(({id,name})=>[id,name]);
const loaded=new Map();
export function sceneImage(id){
 const plate=studioPlate(id);
 if(plate)return plate;
 const source=scenes.find(s=>s.id===id);
 if(!source)return null;
 if(!loaded.has(id)){
  const img=new Image();
  img.src=pngSource(source.url??source.content);
  loaded.set(id,img)
 }
 return loaded.get(id)
}
export function drawScene(ctx,image,w,h){
 if(!image)return;
 // A seamless studio sweep follows the frame. Photographs keep their aspect.
 if(image instanceof HTMLCanvasElement){drawStudio(ctx,image,w,h);return}
 const scale=Math.max(w/image.naturalWidth,h/image.naturalHeight);
 const width=image.naturalWidth*scale,height=image.naturalHeight*scale;
 ctx.drawImage(image,(w-width)/2,(h-height)/2,width,height)
}
