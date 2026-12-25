import * as T from 'three'
import {group,obj,m,box,hoop,sphere,lathe,cyl,tube,contact,timber,paint,random,tau,batch,ivory,gold,steel,black,maple,red} from './props.mjs'
const {PI,cos,sin}=Math
const jade=m(0x70938a,.36)
const green=[m(0x466737,.8),m(0x658246,.8),m(0x82984e,.8)]
const cream=m(0xeee9de,.49)
const terracotta=m(0xb86b4e,.7)
function basil(p,x,y,z,s){
  const pot=group(p,x,y,z)
  pot.scale.setScalar(s)
  contact(pot,0,0,0,.158,.137)
  lathe(pot,[[0,0],[.058,0],[.075,.11],[.08,.111],[.08,.12],[.068,.12],[.064,.091],[0,.091]],terracotta)
  cyl(pot,black,0,.108,0,.074,.007)
  for(let j=0;j<11;j++){
    const a=j*2.4, h=.15+random()*.12, r=.032+.076*random(),dx=cos(a)*r,dz=sin(a)*r
    tube(pot,green[1],[[0,.103,0],[dx*.48,.108+.62*h,dz*.48],[dx,.108+h,dz]],.0025,6)
    for(let k=0;k<5;k++){
      const f=.32+.17*k
      const bud=group(pot,dx*f,.103+h*f,dz*f,a+2.39*k)
      const leaf=sphere(bud,green[(j+k)%3],.032,.006,0,.046,.004,.021)
      leaf.rotation.z=.49+.42*sin(k+j)
      leaf.rotation.x=.52*sin(k*3+j)
    }
  }
}
function board(p,x,r,scale){
  const o=group(p,x,0,-.86,r)
  o.scale.setScalar(scale)
  o.rotation.x=-.14
  box(o,maple,0,.168,0,.231,.321,.026,.013)
  box(o,maple,0,.332,0,.063,.182,.024,.012)
  cyl(o,black,0,.394,0,.012,.025).rotation.x=PI/2
  contact(p,x,0,-.85,.25,.11)
}
function jar(p,x,y,z,h,mat,r=.061){
  const j=group(p,x,y,z)
  lathe(j,[[0,0],[r*.92,.001],[r,.009],[r,h-.018],[r*.95,h-.01],[r*.88,h-.007],[r*.88,h],[0,h]],mat,0,0,0,32)
  cyl(j,maple,0,h+.009,0,r,.018)
  cyl(j,gold,0,h+.022,0,.012,.012)
  contact(j,0,0,0,r*1.8,r*1.7)
}
function kettle(p){
  const k=group(p,.49,.037,-.615,-.12)
  lathe(k,[[0,0],[.105,.002],[.118,.015],[.13,.05],[.128,.089],[.113,.131],[.081,.155],[.07,.158],[0,.158]],red)
  lathe(k,[[.077,.157],[.077,.163],[.06,.17],[.038,.177],[0,.18]],red)
  hoop(k,steel,0,.157,0,.077,.004)
  cyl(k,black,0,.189,0,.021,.02,.013)
  tube(k,red,[[.091,.046,0],[.15,.069,0],[.192,.145,0]],.026)
  cyl(k,steel,.192,.148,0,.027,.017).rotation.z=-.52
  tube(k,black,[[-.088,.142,0],[-.095,.228,0],[-.067,.261,0],[0,.273,0],[.067,.261,0],[.095,.228,0],[.088,.142,0]],.012)
  for(const s of [-1,1])sphere(k,gold,s*.087,.148,.009,.012)
  contact(k,0,0,0,.20,.19)
}
function mug(p,x,y,z,mat,angle){
  const o=group(p,x,y,z,angle)
  lathe(o,[[0,0],[.038,0],[.045,.014],[.048,.094],[.047,.096],[.043,.096],[.041,.013],[0,.009]],mat,0,0,0,32)
  tube(o,mat,[[.042,.072,0],[.08,.076,0],[.081,.041,0],[.043,.018,0]],.007)
  contact(o,0,0,0,.09,.08)
}
function fixtures(o) {
  const oak=timber(0xe2e3de,2,1)
  const drawer=m(0x839691,.47)
  box(o,cream,0,1.32,-1.034,5,3,.08)
  box(o,drawer,0,.41,-.713,4,.85,.53)
  box(o,oak,0,.84,-.69,4,.062,.59,.008)
  for(let i=-4;i<=4;i++){
    const x=i*.46
    box(o,drawer,x,.685,-.445,.455,.226,.025,.005)
    box(o,drawer,x,.289,-.445,.455,.55,.025,.005)
    for(const y of [.707,.51])box(o,gold,x,y,-.422,.132,.012,.027,.005)
  }
  const tiles=[0xeeeae2,0xeee9df,0xebe7df,0xe4e0d8].map(c=>m(c,.29))
  for(let j=0;j<7;j++)for(let i=-4;i<=10;i++){
    box(o,tiles[Math.floor(random()*4)],.208*i-(j%2)*.104,.92+.108*j,-.988,.206,.106,.014,.004)
  }
  box(o,oak,-.11,1.547,-.85,1.45,.039,.246,.006)
  for(let i=0;i<4;i++){
    box(o,drawer,.331+i*.43,1.936,-.803,.426,.736,.381,.012)
    box(o,gold,.178+i*.43,1.668,-.601,.086,.009,.024,.004)
  }
  box(o,oak,-.33,1.881,-.869,.896,.039,.234,.005)
  for(let i=0;i<4;i++)jar(o,-.625+.16*i,1.567,-.829,.132+.072*(i%2),[ivory,jade,ivory,terracotta][i])
  for(let i=0;i<4;i++)mug(o,-.66+.149*i,1.902,-.82,[red,ivory,jade,ivory][i],.2*i)
  const bar=cyl(o,gold,.055,1.411,-.905,.009,1.345)
  bar.rotation.z=PI/2
  for(const [i,x] of [-.511,-.347,-.166,.21,.335,.75].entries()){
    const h=group(o,x,1.407,-.89,(i%2?1:-1)*.26)
    hoop(h,gold,0,-.014,0,.022,.0028).rotation.x=0
    if(i<3){
      const cup=group(h,.025,.009,0,.4)
      cup.rotation.z=2.5
      mug(cup,-.071,0,0,[jade,ivory,red][i],0)
    }else{
      cyl(h,maple,0,-.116,0,.011,.181)
      cyl(h,steel,0,-.069,0,.012,.023)
      if(i===3)sphere(h,maple,0,-.246,0,.033,.052,.011)
      else if(i===4)box(h,maple,0,-.227,0,.059,.091,.015,.007)
      else{
        cyl(h,black,0,-.27,0,.103,.039).rotation.x=PI/2
        hoop(h,steel,0,-.27,.019,.101,.004).rotation.x=0
      }
    }
  }
  const back=group(o,0,.872,0)
  board(back,-.24,.17,1)
  board(back,-.055,-.11,.7)
  basil(back,-.632,0,-.641,1.19)
  jar(back,-.382,0,-.61,.201,ivory,.071)
  jar(back,-.212,0,-.573,.116,jade)
  jar(back,.065,0,-.75,.118,ivory)
  jar(back,.891,0,-.749,.177,jade)
  box(back,black,.517,.008,-.685,.57,.017,.401,.008)
  for(const x of [.398,.652]){
    hoop(back,steel,x,.021,-.677,.12,.008)
    for(const s of [-1,1])box(back,black,x+s*.091,.026,-.677,.021,.026,.18,.004)
  }
  kettle(back)
  // The left window has bright translucent panes and a timber sill.
  box(o,cream,-1.536,1.5,.33,.054,3,3)
  const light=new T.MeshBasicMaterial({color:new T.Color(2.9,3.24,3.63)})
  for(let i=0;i<4;i++)for(let j=0;j<2;j++)box(o,light,-1.479,1.311+.558*j,-.72+.466*i,.024,.532,.445)
  box(o,oak,-1.43,1.026,-.048,.32,.059,2.01,.006)
  basil(o,-1.36,1.056,-.47,1.34)
  const pane=new T.MeshBasicMaterial({color:new T.Color(2.3,2.67,2.93)})
  for(let i=0;i<2;i++)for(let j=0;j<3;j++)box(o,pane,-1.47+.403*i,1.168+j*.456,-.967,.023+.351,.433,.04)
  box(o,oak,-1.26,.962,-.889,.884,.04,.198,.006)
  basil(o,-1.01,.98,-.815,.78)
  box(o,cream,1.936,1.5,.33,.054,3,3)
  box(o,oak,1.614,1.247,-.47,.506,2.49,.49,.018)
  for(let i=0;i<2;i++)box(o,cream,1.616,.627+1.245*i,-.21,.49,1.231,.032,.007)
  box(o,gold,1.43,1.23,-.18,.018,.522,.036,.006)
}
function counter(p,y){
  const quartz=m(0xfffaf2,.4)
  quartz.map=paint(512,(c,n)=>{
    c.fillStyle='#e6e1dd'
    c.fillRect(0,0,n,n)
    for(let i=0;i<36000;i++){
      c.fillStyle=random()<.5?'#f9f9f568':'#84766726'
      const s=random()**6*1.6+.23
      c.fillRect(random()*n,random()*n,s,s)
    }
  },4,1.45)
  box(p,quartz,0,y-.036,.623,2.9,.072,.993,.009)
  box(p,jade,0,y-.5,.61,2.826,.928,.931)
}
function eggs(p){
  const eggs=group(p,-.276,.002,.319,-.16)
  contact(eggs,0,0,0,.178,.164,.72)
  lathe(eggs,[[0,0],[.065,0],[.078,.01],[.098,.037],[.103,.05],[.097,.05],[.08,.027],[.038,.013],[0,.013]],ivory)
  hoop(eggs,red,0,.045,0,.102,.0026)
  const shells=[m(0xe5ac79,.63),m(0xf4c297,.71),m(0xf6dab4,.68)]
  for(let i=0;i<6;i++){
    const a=i*tau/5
    const egg=sphere(eggs,shells[i%3],i===5?0:.051*cos(a),i===5?.055:.046,i===5?0:.049*sin(a),.027,.038,.027)
    egg.rotation.z=i*1.15
    egg.rotation.x=a
    contact(eggs,egg.position.x,.025,egg.position.z,.05,.054)
  }
  const egg=sphere(p,shells[2],-.184,.027,.459,.026,.036,.026)
  egg.rotation.z=1.55
  egg.rotation.y=-.66
  contact(p,-.184,.001,.459,.062,.05,.72)
}
function milk(p){
  const cloth=m(0xffffff,.93)
  cloth.map=paint(512,(c,n)=>{
    c.fillStyle='#e7e2d7'
    c.fillRect(0,0,n,n)
    for(let k=0;k<2;k++){
      c.fillStyle='#b5383466'
      for(let x=0;x<n;x+=64)c.fillRect(x,0,29,n)
      c.rotate(PI/2)
      c.translate(0,-n)
    }
  },2,2)
  const napkin=group(p,.333,0,.36,.24)
  for(let i=0;i<3;i++)box(napkin,cloth,0,.002+.004*i,0,.343,.005,.32,.002).rotation.y=.017*i
  const jug=group(p,.31,.014,.312,.55)
  contact(jug,0,0,0,.143,.128,.72)
  const points=[[0,0],[.057,0],[.065,.008],[.071,.028],[.072,.075],[.055,.151],[.049,.186],[.048,.207],[.057,.229],[.052,.23],[.043,.21],[.045,.173],[.057,.12],[.065,.018],[0,.014]]
  const pitcher=lathe(jug,points,ivory)
  const positions=pitcher.geometry.attributes.position
  for(let i=0;i<positions.count;i++){
    const y=positions.getY(i),x=positions.getX(i)
    const spout=T.MathUtils.smoothstep(y,.18,.23)*T.MathUtils.smoothstep(-x,.033,.055)
    positions.setX(i,x-.026*spout)
    positions.setY(i,y+.008*spout)
  }
  pitcher.geometry.computeVertexNormals()
  tube(jug,ivory,[[.05,.19,0],[.103,.175,0],[.111,.123,0],[.071,.072,0]],.01)
  cyl(jug,cream,0,.157,0,.051,.019)
  for(const y of [.037,.044])hoop(jug,jade,0,y,0,.0717,.0019)
  hoop(jug,jade,0,.176,0,.05,.0023)
  const pat=group(p,.235,.013,.472,-.21)
  contact(pat,0,0,0,.128,.091)
  box(pat,ivory,0,.008,0,.155,.015,.098,.007)
  box(pat,m(0xffdd85,.41),-.012,.037,0,.102,.048,.065,.004)
  for(let i=0;i<3;i++)box(pat,m(0xffe395,.4),.031+i*.013,.037,0,.011,.047,.066,.001)
}
export function decorate(scene,bowl){
  const background=group(scene,0,0,0)
  fixtures(background)
  batch(background)
  background.traverse(o=>{if(o.isMesh)o.castShadow=false})
  const stage=group(scene,0,0,0)
  counter(stage,bowl.y)
  const counterTop=group(stage,0,bowl.y,0)
  eggs(counterTop)
  milk(counterTop)
  contact(counterTop,bowl.x,0,bowl.z,.212,.185,.72)
  contact(counterTop,bowl.x,0,bowl.z,.137,.13,.72)
  const board=group(counterTop,-.242,0,.688,.13)
  box(board,maple,0,.011,0,.432,.022,.237,.01)
  const rolling=group(board,0,.062,0,.14)
  cyl(rolling,maple,0,0,0,.038,.272,undefined,48).rotation.z=PI/2
  cyl(rolling,terracotta,0,0,0,.017,.409).rotation.z=PI/2
  contact(rolling,0,-.04,0,.234,.069)
  batch(stage)
}
