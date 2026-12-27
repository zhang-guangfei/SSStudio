import {checked,demand,isObject,num,checkLighting,svsDefaults,renderStyles,normalizeRenderStyle} from '../../Shared/document.mjs';
import {getParameterDefinitions,resolveParameter} from '../Parameters/definitions.mjs';
import {exportShape,solveParameters} from '../Parameters/parameters.mjs';
import {poseControls,posePresets,motions,checkPose,checkMotion,checkLook,lookOptions} from '../Motion/motion-data.mjs';
import {checkFacials,facialGroups,facialSourceIds,faceDefaults} from '../Expression/face-pose.mjs';
import {svsPoses} from '../Motion/svs-poses.mjs';

// Both the data-only engine and the browser adapter expose this contract.
// Each caller gets its own mutable draft. Presets and other characters never
// share a live document. Only update() commits edits to the geometry backend.
export function createEngine({loadPreset,createBackend}){
 return Object.freeze({async createCharacter(id){
  const preset=await loadPreset(id);
  demand(preset?.doc?.target===id,'找不到人物预设 · '+id);
  const base=checked(structuredClone(preset.doc));
  const backend=await createBackend?.(preset,structuredClone(base));
  const rig=backend?.rig??preset.rig;
  demand(rig,'需要人物的骨骼与形态目标清单。');
  let doc=structuredClone(base),plan=solveParameters(base,rig),pending=false,busy=false,disposed=false;
  let restage=false;
  const available=()=>{
   demand(!disposed,'人物实例已释放。');
   demand(!busy,'上一项人物操作尚未结束。')
  };
  const ready=()=>{available();demand(!pending,'请先调用 update() 应用修改。')};
  const feature=key=>{
   ready();demand(typeof backend?.[key]==='function','当前后端不支持 '+key);
   return backend[key]
  };
  async function output(key,...args){
   const run=feature(key);busy=true;
   try{return await run(...args)}finally{busy=false}
  }
  function setParameters(changes){
   available();demand(isObject(changes),'需要参数名和值。');
   const next={};
   for(const [name,v] of Object.entries(changes)){
    const key=resolveParameter(name);
    demand(!Object.hasOwn(next,key)&&num(v,0,1),'参数重复或超出 0 到 1 · '+name);
    next[key]=v
   }
   Object.assign(doc.values,next);pending=true
  }
  // A clip and a procedural motion occupy the same track. Validate the
  // entire replacement before clearing an existing selection.
  function track(clip,settings){
   available();
   checkMotion(settings);
   demand(clip===''||svsPoses.some(c=>c.id===clip)&&!settings.id,'动作编号无效。');
   if(clip)doc.clip=clip;else delete doc.clip;
   doc.motion={...settings};pending=true
  }
  async function setCoordinate(index){
   available();
   demand(Number.isInteger(index)&&num(index,0,2),'搭配序号必须为 0、1 或 2。');
   demand(backend?.coordinate,'当前预设未提供搭配目录或人物底卡。');
   if(index===doc.sv?.coordinate)return [];
   const next=structuredClone(doc);
   busy=true;
   try{
    const missing=await backend.coordinate(next,index);
    doc=checked(next);pending=true;restage=true;
    return missing
   }finally{busy=false}
  }
  async function style(group,selection){
   available();demand(isObject(selection),'款式应按槽位指定。');
   const next=structuredClone(doc);
   busy=true;
   try{
    if(backend?.style){
     await backend.style(next,group,selection)
    }else{
     demand(group==='hair','当前预设没有款式目录。');
     for(const [slot,id] of Object.entries(selection)){
      const part=next.parts.find(p=>p.slot===slot);
      demand(part&&Object.hasOwn(preset.hair??{},slot)&&(id===null||id===preset.hair[slot]),
       '当前预设未登记该发件 · '+slot+' / '+id);
      part.visible=id!==null
     }
    }
    doc=checked(next);pending=true;
    if(backend?.style)restage=true
   }finally{busy=false}
  }
  return Object.freeze({
   setParameters,
   setParameter(name,value){setParameters({[name]:value})},
   resetParameter(name){
    available();const key=resolveParameter(name);
    if(Object.hasOwn(base.values,key))doc.values[key]=base.values[key];else delete doc.values[key];
    pending=true
   },
   setExpression(id,weight=1){
    available();
    demand(num(weight,0,1)&&Array.isArray(doc.expressions)&&(id===''||doc.expressions.some(e=>e.id===id)),
     '未知表情或强度超出 0 到 1。');
    delete doc.facials;
    doc.expression={id,weight};pending=true
   },
   getPerformanceOptions(){
    available();
    return structuredClone({poseControls,posePresets,motions,clips:svsPoses,facialGroups,facialSourceIds,faceDefaults,lookOptions})
   },
   setLook(settings){
    available();doc.look={...doc.look,...checkLook(settings)};pending=true
   },
   setFacials(channels){
    available();checkFacials(channels);
    delete doc.expression;
    doc.facials={...channels};pending=true
   },
   setPose(pose){
    available();
    if(typeof pose==='string'){
     const preset=posePresets.find(p=>p.id===pose);
     demand(preset,'未知姿势 · '+pose);
     pose=preset.pose
    }
    doc.pose={...checkPose(pose)};pending=true
   },
   setMotion(id,options){
    if(isObject(id)&&options===undefined)return track('',id);
    demand(typeof id==='string'&&(options===undefined||isObject(options)&&!Object.hasOwn(options,'id')),'动作配置错误。');
    track('',{...options,id})
   },
   setClip(id,options={}){
    demand(isObject(options)&&!Object.hasOwn(options,'id'),'片段设置不能指定程序动作。');
    track(id,options)
   },
   setRenderStyle(style,settings={}){
    available();style=normalizeRenderStyle(style);
    demand(typeof style==='string'&&Object.hasOwn(renderStyles,style),'预览材质无效。');
    demand(isObject(settings)&&Object.keys(settings).every(k=>style==='svs'&&Object.hasOwn(svsDefaults,k)),'SVS 渲染选项无效。');
    checkLighting({...doc.light,...settings,style});
    Object.assign(doc.light,settings,{style});pending=true
   },
   sample(seconds){
    const run=feature('sample');
    demand(Number.isFinite(seconds)&&seconds>=0,'动作时间必须为非负秒数。');
    return run(seconds)
   },
   setCoordinate,
   getStyles(){
    available();
    return backend?.getStyles?.()??Object.entries(preset.hair??{}).map(([slot,id])=>({slot,id,default:true}))
   },
   setHead(id){return style('head',{id})},
   setHair(selection){return style('hair',selection)},
   setClothes(selection){return style('clothes',selection)},
   setAccessories(selection){return style('items',selection)},
   setColors(selection){
    available();demand(backend?.colors&&isObject(selection),'请为支持改色的部件指定颜色。');
    const next=structuredClone(doc);
    backend.colors(next,selection);doc=checked(next);pending=true
   },
   reset(){available();doc=structuredClone(base);pending=true;restage=!!backend?.style},
   async update(){
    available();
    if(pending){
     const candidate=checked(structuredClone(doc));
     busy=true;
     try{
      if(restage){
       // A replacement may have a different skeleton, texture set or topology.
       plan=await backend.sync(candidate)
      }else{
       const result=solveParameters(candidate,backend?.rig??rig);
       demand(!result.issues.length,'人物绑定目标不完整 · '+JSON.stringify(result.issues[0]));
       await backend?.apply(candidate,result);
       plan=result
      }
      pending=false;restage=false
     }finally{busy=false}
    }
    return structuredClone(plan)
   },
   getParameterDefinitions(){available();return getParameterDefinitions(doc,plan)},
   getLandmarks(){return feature('getLandmarks')()},
   getSurfaceLandmarks(){return feature('getSurfaceLandmarks')()},
   projectLandmarks(view,calibration){return feature('projectLandmarks')(view,calibration)},
   calibrateView(view,points){return feature('calibrateView')(view,points)},
   async fitReference(target,options={}){
    const fit=feature('fitReference');
    demand(isObject(options)&&(options.apply===undefined||typeof options.apply==='boolean'),'拟合配置无效。');
    busy=true;
    try{
     const result=await fit(target,options);
     if(options.apply!==false&&result.errorMm<result.initialErrorMm){
      const candidate=checked({...doc,values:{...doc.values,...result.values}});
      const next=solveParameters(candidate,backend.rig??rig);
      demand(!next.issues.length,'拟合后存在未绑定的参数。');
      try{await backend.apply(candidate,next)}catch(e){await backend.apply(doc,plan);throw e}
      doc=candidate;plan=next
     }
     return result
    }finally{busy=false}
   },
   getMeasurements(){return feature('getMeasurements')()},
   getState(){ready();return structuredClone(doc)},
   exportShape(){ready();return exportShape(doc.values)},
   capture(view,options){return output('capture',view,options)},
   exportCard(){return output('exportCard',doc)},
   exportSVChara(){return output('exportSVChara',doc)},
   exportGLB(){return output('exportModel','glb')},
   exportOBJ(){return output('exportModel','obj')},
   dispose(){if(disposed)return;available();disposed=true;backend?.dispose()}
  })
 }})
}
