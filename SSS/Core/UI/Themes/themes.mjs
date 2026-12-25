import {icon,esc} from '../Components/icons.mjs';
import {studioChoices,studios,normalizeBackground} from '../../Renderer/Lighting/studios.mjs';
import {sceneChoices,sceneImage} from '../../Renderer/Scene/scenes.mjs';
import {standardLight} from '../../Shared/document.mjs';

const tokens='bg-app bg-sidebar bg-panel btn-bg btn-hover btn-border text-main text-sub primary primary-hover primary-text slider-track accent-border accent-bg accent-text'.split(' ');
const themes=[
 ['glacier','冰川蓝','蜜桃橙','e6f0fa edf4fc ffffff f4f8fd e8f1fb d9e5f2 253445 64748b 3b82f6 2563eb ffffff d6e3f2 fb923c fff1e8 c25912'],
 ['lavender','雾紫丁香','樱花粉','eeeaf8 f3f0fb ffffff f8f6fd efeaf9 e2dcf2 352e4a 746c8a 8b73e6 7459d9 ffffff ddd6f0 ec88a6 fff0f5 b94b6f'],
 ['sage','鼠尾草绿','暖杏色','e5eee9 edf3f0 ffffff f3f8f6 e6efe9 d4e1db 283d37 5f756e 4e8b7c 3e7467 ffffff cfded8 d98c6a fcf2ec a35839'],
 ['oat','燕麦咖','焦糖玫瑰','ede8e1 f4f0ea fffdfb f8f4ef efe9e0 e3dbd1 3f352e 7b6f66 7c6c60 65574d ffffff ddd5cb c97b78 fbf0ef 964e4b'],
 ['mint-berry','海盐薄荷','莓果粉','e5f3f1 eef8f6 ffffff f4fbfa e7f4f2 d2e7e4 23403f 5d7b79 1f9d95 17827b ffffff cbe5e2 e87291 fff0f4 b84263'],
 ['sunset','暖陶杏橘','暮云蓝','f7ece4 fbf3ed fffcfa fcf6f1 f5eae2 ebdacf 4a3329 886c60 d97757 c46343 ffffff ebd4c7 7c89c9 f0f2fc 4c5a9e'],
 ['apple','Apple','钛白','ebebf0 f5f5f7 ffffff f5f5f7 e8e8ed d8d8de 1d1d1f 6e6e73 0071e3 005ec2 ffffff d2d2d7 0071e3 eef5fc 005bb5'],
 ['gemini','Gemini','星辉','ecebf9 f3f2fc ffffff f7f6fd eceaf8 dedbf3 2c284c 6c6690 5b7fe6 4869cc ffffff d8d4f0 b676c7 f9f0fb 854699'],
 ['aurora-dark','极光靛蓝','暗色','141820 1b202b 232936 2c3444 353f52 3b4558 e8edf7 9aa6bc 6384ff 7b97ff ffffff 3a4457 f2849e 493748 ffb1c4'],
 ['midnight-teal','午夜青黛','暗色','111b1d 172427 1f2f33 273b40 30474d 375158 e5f2f2 8ea9ad 34c2b8 4ed2c9 0f2020 344d53 f2a679 473e39 ffc4a0']
].map(([id,name,sub,colors])=>({id,name,sub,colors:colors.split(' ').map(c=>'#'+c)}));

// The project's background is the only theme ID. Its panel colours are derived
// on every load, including old cards, undo/redo and the advanced editor.
const palettes=new Map(themes.map(t=>[t.id,t]));
const pairs={
 oat:'oat',haze:'glacier',almond:'lavender',sage:'sage',caramel:'sunset',night:'aurora-dark',teal:'midnight-teal',
 apple:'apple',gemini:'gemini',google:'glacier',openai:'sage',microsoft:'glacier',meta:'apple',tencent:'glacier',bytedance:'mint-berry',
 svs00:'lavender',svs01:'glacier',svs02:'sunset',svs03:'mint-berry',svs04:'oat',svs05:'sage'
};
const preference='charaAuto.studio.v2';
function customPalette(color){
 const [r,g,b]=color.slice(1).match(/../g).map(v=>parseInt(v,16));
 if(.213*r+.715*g+.072*b<110)return g>r&&g>=b-10?'midnight-teal':'aurora-dark';
 if(Math.max(r,g,b)-Math.min(r,g,b)<12)return 'apple';
 if(r>=g&&r>=b)return b>g?'lavender':r-g>38?'sunset':'oat';
 if(g>=b)return b>=r?'mint-berry':'sage';
 return r>g?'gemini':'glacier'
}
export function rememberedTheme(){
 try{
  const data=JSON.parse(localStorage.getItem(preference)),id=data?.background;
  if(typeof id!=='string')return {};
  if(Object.hasOwn(studios,id)||sceneChoices.some(([key])=>key===id))return {background:id};
  if(id==='custom'&&/^#[0-9a-f]{6}$/i.test(data.backgroundColor))return {background:id,backgroundColor:data.backgroundColor}
 }catch{}
 return {}
}
export function rememberTheme({background,backgroundColor}){
 try{localStorage.setItem(preference,JSON.stringify({background,backgroundColor:background==='custom'?backgroundColor:undefined}))}catch{}
}
const nameFor=id=>studios[id]?.name??sceneChoices.find(([key])=>key===id)?.[1]??'自选颜色';
function themeTile([id,name]){
 const t=palettes.get(pairs[id]);
 const [brand,label]=studios[id]?name.split(' · '):['',name];
 const surface=studios[id]?'style="background:'+studios[id].css+'"':'';
 const detail=name+' · '+t.name+' / '+t.sub;
 return '<button data-act="background" data-ref="'+id+'" title="'+esc(detail)+'" aria-label="'+esc(name)+'">'+
  '<i class="theme-sample" '+surface+'><i class="theme-pair" style="--a:'+t.colors[8]+';--b:'+t.colors[12]+'"></i></i>'+
  '<span>'+esc(label)+'</span>'+(brand?'<small>'+esc(brand)+'</small>':'')+icon('Check',13)+'</button>'
}
export function createThemes(){
 const root=document.documentElement,panel=document.createElement('section');
 panel.id='theme-panel';panel.setAttribute('aria-label','主题');
 panel.innerHTML='<div class="row theme-current"><i id="studio-chip"></i><span id="studio-name"></span><i class="grow"></i>'+
  '<button class="link" data-theme-reset>'+icon('RotateCcw',13)+'恢复默认</button></div>'+
  '<div class="theme-list scroll"><h4>摄影棚<small>浅 → 深</small></h4><div class="theme-grid pv-studios">'+studioChoices.map(themeTile).join('')+'</div>'+
  (sceneChoices.length?'<h4>场景</h4><div class="theme-grid pv-scenes">'+sceneChoices.map(themeTile).join('')+'</div>':'')+
  '<div class="pv-option pv-custom"><button class="flat" data-custom-bg>自选颜色</button><input type="color" aria-label="自选颜色" data-edit="light:backgroundColor"><code></code></div></div>';
 const chip=panel.querySelector('#studio-chip'),caption=panel.querySelector('#studio-name');
 const list=panel.querySelector('.theme-list');
 const buttons=[...panel.querySelectorAll('[data-act=background]')],custom=panel.querySelector('[data-custom-bg]');
 const input=panel.querySelector('input'),code=panel.querySelector('code');
 const selected=()=>panel.querySelector('[aria-pressed=true]');
 let current='',lastColor='',photosLoaded=false;
 function update(light,persist=false){
  const id=normalizeBackground(light.background??standardLight.background),color=light.backgroundColor??standardLight.backgroundColor;
  if(current===id&&lastColor===color)return;
  current=id;lastColor=color;
  const t=palettes.get(id==='custom'?customPalette(color):pairs[id])??palettes.get(pairs[standardLight.background]);
  if(root.dataset.theme!==t.id){
   root.dataset.theme=t.id;
   root.style.colorScheme=t.sub==='暗色'?'dark':'light';
   tokens.forEach((key,i)=>root.style.setProperty('--'+key,t.colors[i]));
   document.querySelector('meta[name="theme-color"]').content=t.colors[2]
  }
  const label=nameFor(id);
  caption.title=label+' / '+t.name;
  caption.textContent=label;
  chip.style.background=studios[id]?.css??(id==='custom'?color:'url("'+sceneImage(id)?.src+'") center/cover');
  buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.ref===id)));
  custom.setAttribute('aria-pressed',String(id==='custom'));
  input.parentElement.classList.toggle('is-current',id==='custom');
  if(input.value!==color)input.value=color;
  code.textContent=color;
  if(persist)rememberTheme({background:id,backgroundColor:color})
 }
 update({...standardLight,...rememberedTheme()});
 function mount(parent,reset){
  const scroll=list.scrollTop;
  parent.append(panel);
  if(!photosLoaded){
   for(const b of panel.querySelectorAll('.pv-scenes button')){
    b.querySelector('.theme-sample').style.background='url("'+sceneImage(b.dataset.ref).src+'") center/cover'
   }
   photosLoaded=true
  }
  list.scrollTop=reset?0:scroll;
  if(reset)selected()?.scrollIntoView({block:'nearest'})
 }
 panel.addEventListener('click',e=>{
  const button=e.target.closest('button');
  if(button===custom)input.dispatchEvent(new Event('change',{bubbles:true}));
  if(button?.hasAttribute('data-theme-reset')){
   const first=buttons.find(b=>b.dataset.ref===standardLight.background);
   first.click();first.focus({preventScroll:true});first.scrollIntoView({block:'nearest'})
  }
 });
 panel.addEventListener('keydown',e=>{
  const index=buttons.indexOf(e.target);
  const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-3,ArrowDown:3}[e.key];
  if(index!==-1&&delta){e.preventDefault();buttons[(index+delta+buttons.length)%buttons.length].focus()}
 });
 return {update,mount}
}
