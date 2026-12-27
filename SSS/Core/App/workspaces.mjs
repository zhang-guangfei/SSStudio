import {createAssetWorkspace} from '../UI/Assets/workspace.mjs';
import {createAssemblyView} from '../UI/Advanced/assembly-view.mjs';
import {createDelivery} from '../UI/Advanced/validation-export.mjs';

const routes={assembly:'#advanced',catalog:'#catalog',delivery:'#delivery'};
const scope={catalog:'资产原件与配方',assembly:'编辑当前角色',delivery:'当前角色 · 导出与报告'};
const $=selector=>document.querySelector(selector);
export function createWorkspaces(api){
 const {stage,state,maker,render,selectSlot,act,message,mobile,run}=api;
 const app=$('#app'),assetsRoot=$('#all-assets'),deliveryRoot=$('#delivery');
 const viewport=[$('#left'),$('#viewport'),$('#right')];
 const nav=$('#workspace-nav');
 const assembly=state.assemblyView=createAssemblyView(stage,state,{render,selectSlot,act,message});
 const assets=createAssetWorkspace({...api,root:assetsRoot,showAssembly:slot=>enter('assembly',{slot,tab:'assets'})});
 const delivery=createDelivery({...api,root:deliveryRoot,start:api.source,drafts:()=>assets.drafts,
  navigate:(tab,slot,asset)=>enter(tab==='catalog'?'catalog':'assembly',{tab,slot,asset,drawer:true})});
 let current='maker';
 function switchTo(key){
  if(current!==key){
   if(current==='catalog')assets.close();
   if(current==='delivery')delivery.close();
   if(current==='assembly')assembly.sync(false)
  }
  current=key;
  const covered=key==='catalog'||key==='delivery';
  app.dataset.workspace=key;
  stage.suspended=covered;
  if(covered&&state.inspect){state.inspect=stage.inspect=null}
  for(const panel of viewport)panel.inert=covered;
  assetsRoot.hidden=key!=='catalog';deliveryRoot.hidden=key!=='delivery';
  for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-current',b.dataset.ref===key?'page':'false');
  $('#workspace-scope').textContent=scope[key]||'';
  if(!covered){stage.frameTime=performance.now();stage.size()}
 }
 function sync(){
  if(maker.active&&current!=='maker')switchTo('maker');
  assembly.sync(current==='assembly');
  if(current==='delivery')delivery.render()
 }
 async function enter(key,{slot,tab,asset,drawer=false}={}){
  if(!Object.hasOwn(routes,key))return;
  mobile();
  if(key==='assembly'){
   if(slot){state.sel=slot;state.material=0}
   if(tab)state.tab=tab
  }
  switchTo(key);
  maker.close(routes[key]);
  render(true);
  if(key==='assembly'&&drawer&&innerWidth<=860)mobile(state.tab==='assets'?'left':'right');
  if(key==='catalog'){
   try{if(asset)await assets.locate(asset);else await assets.open(slot||'')}
   catch(error){switchTo('assembly');maker.close(routes.assembly);render(true);throw error}
  }
 }
 async function fromHash(){
  const route=Object.keys(routes).find(k=>location.hash===routes[k]);
  if(route)await enter(route);
  else switchTo('maker')
 }
 window.addEventListener('hashchange',()=>run('切换工作区',fromHash));
 return {get current(){return current},enter,sync,fromHash,delivery,assets,
  leave(){switchTo('maker')}}
}
