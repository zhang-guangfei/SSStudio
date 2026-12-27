import {assetBytes,preparePixels,maskPixels} from '../../IO/Packages/assets.mjs';
import {bodyStamps,paintStamps,prepareStamps} from './makeup.mjs';
// UV0 is already in GLB image space. Keep the dynamic colour separate from
// the two authored detail channels so a different complexion can use the same map.
export function skinPixels(base,mask,body){
 const n=2048*2048;
 if(base.length!==3*n||mask&&mask.length!==2*n)throw Error('身体细节通道长度无效');
 const data=new Uint8ClampedArray(n*4);
 const power=body.detailPower??1;
 for(let i=0,j=0,k=0;i<n;i++,j+=3,k+=4){
  const red=mask?mask[2*i]/255*power:0;
  const green=mask?mask[2*i+1]/255*power:0;
  const edge=body.drawAddLine?base[j+2]/255:0;
  const shadow=body.drawBustShadow?base[j+1]/255:0;
  const weight=.19*red+.08*green+.46*edge+.19*shadow+.045*base[j]/255;
  data[k]=255-43*weight;data[k+1]=255-152*weight;data[k+2]=255-132*weight;data[k+3]=255
 }
 return data
}
export async function paintSkin(doc,start,lib,missing=[]){
 const info=start?.looks?.skin,p=doc.parts.find(p=>p.slot==='base'),b=doc.sv?.body;
 if(!b||!info||p?.asset!==start.looks.base)return;
 const m=p.materials[0]??={};
 const style=info.styles[b.detailId]??info.styles[1];
 if(style.id!==b.detailId)missing.push('肉感 #'+b.detailId);
 m.color=b.skinMainColor;
 m.normalScale=(b.detailPower??1)*.72;
 if(style.normal&&!lib.assets.has(style.normal)){
  const recipe=start.looks.files[style.normal];
  if(!recipe)throw Error('请恢复内置 00 预设以载入身体法线。');
  const {record}=await lib.add(new File([await assetBytes(recipe)],recipe.name,{type:'image/png'}),'texture');
  if(record.id!==style.normal)throw Error('身体法线摘要不符')
 }
 m.normalMap=style.normal??null;
 const stamps=bodyStamps(b,start.looks.female);
 if(!stamps.length&&style.id===1&&b.detailPower===1&&!b.drawAddLine&&!b.drawBustShadow&&lib.assets.has(info.map)){
  m.map=info.map;return
 }
 await Promise.all([preparePixels(info.layers),preparePixels(style.mask),prepareStamps(b,start.looks.female)]);
 const pixels=skinPixels(maskPixels(info.layers),style.mask&&maskPixels(style.mask),b);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=2048;
 canvas.getContext('2d').putImageData(new ImageData(pixels,2048,2048),0,0);
 if(stamps.length)paintStamps(canvas.getContext('2d'),stamps,b.skinMainColor);
 const png=await new Promise(ok=>canvas.toBlob(ok,'image/png'));
 if(!png)throw Error('无法生成身体材质。');
 m.map=(await lib.add(new File([png],'body-detail.png',{type:'image/png'}),'texture')).record.id
}
