import {defaultStudio,normalizeBackground,studios} from '../Lighting/studios.mjs';
import {normalizeRenderStyle} from '../../Shared/document.mjs';
import {withBodyGeometry} from '../../Engine/Parameters/coverage.mjs';
import {svsSharp} from '../Lighting/light.mjs';

export const shadowNames={custom:'自定义',sharp:'清晰阴影',blur:'模糊阴影',soft:'柔和阴影',none:'无'};
export const backgroundNames={custom:'自选颜色'};
export const backdrop=s=>studios[normalizeBackground(s.background)]?.colors[0]??s.backgroundColor??studios[defaultStudio].colors[0];
export function shadowSettings(id,style='svs'){
 if(id==='sharp'&&normalizeRenderStyle(style)!=='mtoon')return {...svsSharp,style:'svs'};
 const [softness,threshold,stylize]=({sharp:[.01,-.04,.96],blur:[.46,.06,.86],soft:[.22,-.09,.6],none:[.1,-.05,0]})[id]??[];
 return softness===undefined?{shadowMode:'custom'}:{shadowMode:id,softness,threshold,stylize,style:normalizeRenderStyle(style)==='mtoon'?'mtoon':'svs'}
}

export {outlinePass} from '../../../Shaders/Shared/outline.mjs';
export function bodyInspection(assembly,draw){
 return withBodyGeometry(assembly.units,draw)
}

// Socket-mounted parts live under the body's bones. Keep their ancestors
// active and filter the actual meshes for just this synchronous render pass.
export function partInspection(assembly,unit,draw){
 const changed=[];
 try{
  for(const u of assembly.units.values())for(const mesh of u.meshes){
   const show=u===unit&&unit.partMeshes.has(mesh);
   if(mesh.visible!==show){
    changed.push([mesh,mesh.visible]);
    mesh.visible=show
   }
  }
  return unit.slot==='base'?bodyInspection(assembly,draw):draw()
 }finally{
  for(const [mesh,visible] of changed)mesh.visible=visible
 }
}
