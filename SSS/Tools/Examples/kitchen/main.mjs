import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {makeActor} from './actor.mjs'
import {createLens} from './lens.mjs'
import {makeKitchen} from './kitchen.mjs'

const $ = selector=>document.querySelector(selector)
const capture = new URLSearchParams(location.search).has('capture')
async function start(){
  const canvas=$('#stage')
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance',preserveDrawingBuffer:capture})
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(30,1,.08,12)
  scene.background=new T.Color('#dacfc1')
  const pmrem=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
  scene.environment=pmrem.fromScene(room,.04).texture
  room.dispose()
  pmrem.dispose()
  scene.environmentIntensity=.48
  renderer.toneMapping=T.NeutralToneMapping
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.VSMShadowMap
  const key=new T.DirectionalLight(0xfff1df,1.93)
  key.position.set(-1.6,3,1.35)
  key.target.position.set(0,1.15,.1)
  key.castShadow=true
  key.shadow.mapSize.set(2048,2048)
  Object.assign(key.shadow.camera,{left:-1.1,right:1.1,top:1.1,bottom:-1.1,near:.1,far:6})
  key.shadow.radius=8
  key.shadow.blurSamples=8
  key.shadow.normalBias=.0012
  key.shadow.bias=-.00019
  const rim=new T.DirectionalLight(0xffecd7,1.39)
  rim.position.set(-1,1,-1.5)
  const fill=new T.HemisphereLight(0xe9edff,0xe4b79b,.87)
  scene.add(key,key.target,rim,fill)
  const data=$('#model')
  const model=Uint8Array.from(atob(data.textContent),c=>c.charCodeAt(0))
  data.remove()
  const {scene:actor}=await new GLTFLoader().parseAsync(model.buffer,'')
  scene.add(actor)
  const kitchen=makeKitchen(scene)
  const sources=[]
  actor.traverse(o=>{
    if(!o.isMesh)return
    sources.push({o,original:o.material,geo:o.geometry})
    o.material=o.material.clone()
    if(o.name==='cf_O_face')o.geometry=o.geometry.clone()
  })
  const pose=makeActor(actor)
  for(const part of sources){
    part.film=part.o.material
    part.styledGeo=part.o.geometry
    part.visible=part.o.visible
  }
  let useFilm=true
  function look(film){
    if(film===useFilm)return
    useFilm=film
    for(const {o,original,film:styled,geo,styledGeo,visible} of sources){
      o.geometry=film?styledGeo:geo
      o.material=film?styled:original
      o.visible=film?visible:true
    }
  }
  const lens=createLens(renderer,camera)
  renderer.info.autoReset=false
  function resize(){
    const w=innerWidth,h=innerHeight
    renderer.setPixelRatio(capture?1:Math.min(devicePixelRatio*1.3,1.6,2000/Math.max(w,h)))
    renderer.setSize(w,h,false)
    camera.aspect=w/h
  }
  resize()
  function draw(t,view=0,film=true){
    look(film)
    const a=t*Math.PI/4
    const state=pose(t)
    kitchen(state)
    const near=view===1, side=view===2
    const target = new T.Vector3(0,near?1.4:1.225,near?.035:.133)
    const theta=side?-.88:.22+.14*Math.cos(a)
    const distance=near?1.02:1.77-.05*(1-Math.cos(a))
    const elevation=near?.085:.215-.034*Math.cos(a+2.6)
    camera.position.set(Math.sin(theta)*Math.cos(elevation),Math.sin(elevation),Math.cos(theta)*Math.cos(elevation))
      .multiplyScalar(distance).add(target)
    camera.fov=T.MathUtils.radToDeg(2*Math.atan(Math.max(1,(near?.565:side?.736:.618)/camera.aspect)*.273))
    camera.updateProjectionMatrix()
    camera.lookAt(target)
    renderer.info.reset()
    if(film)lens(scene,distance+.03)
    else renderer.render(scene,camera)
  }
  draw(0)
  $('#status').hidden=true
  if (capture) {
    window.kitchen={draw,stats:()=>{
      const joints=['cf_j_arm00_R','cf_j_forearm01_R','cf_j_hand_R','cf_d_forearm03_R','cf_j_head','cf_J_hairB_01_01'].map(n=>actor.getObjectByName(n))
      let maxR=0,maxL=0,maxStep=0,loopDelta=0,initial,prior
      for(let i=0;i<=240;i++){
        const state=pose(i/30)
        maxR=Math.max(maxR,state.errorR)
        maxL=Math.max(maxL,state.errorL)
        const angles=joints.map(b=>b.getWorldQuaternion(new T.Quaternion()).normalize())
        if(!i)initial=angles
        else angles.forEach((q,k)=>{
          maxStep=Math.max(maxStep,q.angleTo(prior[k]))
          if(i===240)loopDelta=Math.max(loopDelta,q.angleTo(initial[k]))
        })
        prior=angles
      }
      return {maxR,maxL,maxStep,loopDelta,triangles:renderer.info.render.triangles,drawCalls:renderer.info.render.calls}
    }}
    return
  }
  controls(renderer,draw,resize)
}
function controls(renderer,draw,resize) {
  const nav=$('nav'), play=$('#play'), track=$('#track'), time=$('time'), mode=$('#mode')
  const labels=['运镜','近景','侧面']
  const timer=new T.Timer()
  timer.connect(document)
  let t=0,view=0,playing=true,film=true,idle
  nav.hidden=false
  function show(){
    clearTimeout(idle)
    document.body.classList.remove('quiet')
    if(playing)idle=setTimeout(()=>document.body.classList.add('quiet'),2200)
  }
  function refresh(){
    draw(t,view,film)
    track.value=t
    time.textContent=t.toFixed(1)+' / 8s'
  }
  function changePlay(flag){
    playing=flag
    play.querySelector('path').setAttribute('d',flag?'M6 4h3v16H6z M15 4h3v16h-3z':'M6 4L20 12 6 20Z')
    play.setAttribute('aria-label',flag?'暂停':'播放')
    show()
  }
  function camera(){
    view=(view+1)%labels.length
    $('#view span').textContent=labels[view]
    refresh()
  }
  function compare(){
    film=!film
    mode.textContent=film?'成片':'基础'
    mode.setAttribute('aria-pressed',String(film))
    refresh()
  }
  function save(){
    refresh()
    renderer.domElement.toBlob(blob=>{
      if(!blob)return
      const a=document.createElement('a')
      a.href=URL.createObjectURL(blob)
      a.download='晨间烘焙-'+mode.textContent+'-'+t.toFixed(2)+'.png'
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),5000)
    })
  }
  function fullscreen(){
    if(document.fullscreenElement)document.exitFullscreen()
    else document.documentElement.requestFullscreen?.()
  }
  function toggle(){changePlay(!playing)}
  track.oninput=()=>{changePlay(false);t=Number(track.value);refresh()}
  play.onclick=toggle
  $('#stage').onclick=toggle
  $('#view').onclick=camera
  $('#wide').onclick=fullscreen
  $('#wide').hidden=!document.fullscreenEnabled
  $('#save').onclick=save
  mode.onclick=compare
  nav.addEventListener('click',e=>{if(e.detail&&e.target.closest('button'))document.activeElement.blur()})
  addEventListener('pointermove',show)
  addEventListener('pointerdown',show)
  addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey||e.altKey||e.repeat)return
    if(e.code==='Space'&&e.target.tagName==='BUTTON')return
    const fn={Space:toggle,KeyC:camera,KeyF:fullscreen,KeyS:save,KeyB:compare}[e.code]
    if(fn){e.preventDefault();fn();show()}
  })
  addEventListener('resize',()=>{resize();refresh()})
  renderer.domElement.addEventListener('webglcontextrestored',()=>{refresh()})
  show()
  renderer.setAnimationLoop(()=>{
    timer.update()
    if(!playing||document.hidden)return
    t=(t+Math.min(.1,timer.getDelta()))%8
    refresh()
  })
}
start().catch(e=>{window.failed=true; $('#status').textContent='画面加载失败，请检查 WebGL 2。'+e.message; console.error(e.stack||e)})
