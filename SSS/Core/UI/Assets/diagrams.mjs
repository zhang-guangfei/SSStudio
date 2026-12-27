const blue='#235ee0',ink='#183152',muted='#536987',line='#c8d6e5';
const round=x=>Number(x.toFixed(3));
const fmt=(v,n=4)=>v!==0&&Math.abs(v)<10**-n?v.toExponential(2):String(Number(v.toFixed(n)));
const value=(v,fallback=0)=>Number.isFinite(v)?v:fallback;
const svg=(label,body)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 265" width="100%" height="265" role="img" aria-label="${label}" font-family="Segoe UI, Microsoft YaHei, sans-serif" font-size="13"><title>${label}</title>${body}</svg>`;
const text=(x,y,label,fill=ink,anchor='start',size=13,weight=500)=>
 `<text x="${x}" y="${y}" fill="${fill}" text-anchor="${anchor}" font-size="${size}" font-weight="${weight}">${label}</text>`;
const path=(d,stroke,width=1,fill='none',extra='')=>
 `<path d="${d}" stroke="${stroke}" stroke-width="${width}" fill="${fill}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const dot=(x,y,r,fill,stroke='none',width=1)=>
 `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${width}"/>`;

// Match the piecewise linear interpolation used by Engine/Parameters.
export function curveSVG(points,input){
 const data=(points??[]).filter(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])).sort((a,b)=>a[0]-b[0]);
 if(!data.length)return svg('无曲线数据',text(180,137,'无曲线数据',muted,'middle'));
 const t=Math.max(0,Math.min(1,value(input,.5)));
 const next=data.findIndex(([x])=>x>=t);
 let out=data[next<0?data.length-1:next][1];
 if(next>0){
  const [x0,y0]=data[next-1],[x1,y1]=data[next];
  out=y0+(y1-y0)*(t-x0)/(x1-x0);
 }
 const ys=data.map(p=>p[1]),lo=Math.min(...ys),hi=Math.max(...ys);
 const pad=hi>lo?(hi-lo)*.08:Math.max(.01,Math.abs(lo)*.05);
 const low=lo-pad,high=hi+pad,step=(high-low)/4;
 const digits=Math.min(8,Math.max(2,1-Math.floor(Math.log10(step))));
 const X=x=>round(74+x*262),Y=y=>round(222-163*(y-low)/(high-low));
 const cx=X(t),cy=Y(out);
 const a=fmt(t),b=fmt(out,6);
 let body=text(19,29,'输入',muted)+text(56,30,a,blue,'start',18,650)
  +text(175,29,'输出',muted)+text(212,30,b,ink,'start',18,650);
 for(let i=0;i<=4;i++){
  const z=low+i*step,x=X(i/4),y=Y(z);
  const label=Math.abs(z)<step*1e-9?'0':fmt(z,digits);
  body+=path(`M74 ${y}H336 M${x} 59V222`,line)
   +text(65,y+4,label,muted,'end',label.length>8?10:12)
   +text(x,245,String(i/4),muted,'middle',12);
 }
 if(low<0&&high>0)body+=path(`M74 ${Y(0)}H336`,'#96abc5');
 const d=data.map(([x,y],i)=>(i?'L':'M')+X(x)+' '+Y(y)).join(' ');
 body+=path(d+` V222 H${X(data[0][0])}Z`,'none',0,blue,'fill-opacity=".07"')
  +path(d,blue,2.5)
  +data.map(([x,y])=>dot(X(x),Y(y),2.25,'#fff',blue,1.25)).join('')
  +path(`M74 ${cy}H${cx}V222`,blue,1.3,'none','stroke-dasharray="4 4"')
  +dot(cx,cy,9,'#c8daff')+dot(cx,cy,5.5,blue,'#fff',2);
 return svg(`参数曲线，输入 ${a}，输出 ${b}`,body);
}

// Top view in camera space, +Z toward the viewer. Rings separate the
// markers and do not encode distance for these directional lights.
export function lightSVG(lights={}){
 const az=value(lights.azimuth),el=value(lights.elevation),angle=az*Math.PI/180;
 const cx=111,cy=129;
 const sources=[
  ['key','主光',-Math.sin(angle),Math.cos(angle),93,blue],
  ['fill','补光',.8,.55,65,'#387992'],
  ['rim','轮廓光',.24,-1,65,ink]
 ];
 let body=dot(cx,cy,93,'none',line)+dot(cx,cy,65,'none',line)
  +path('M12 129H210 M111 30V228',line,1,'none','stroke-dasharray="3 5"')
  +text(cx,18,'后方',muted,'middle',12)+text(cx,253,'相机方向',muted,'middle',12)
  +path('M222 20V245',line);
 for(const [i,[key,label,dx,dz,r,color]] of sources.entries()){
  const length=Math.hypot(dx,dz),x=dx/length,z=dz/length;
  const pos=(a,b=0)=>`${round(cx+a*x-b*z)} ${round(cy+a*z+b*x)}`;
  const strength=value(lights[key]).toFixed(2);
  const swatch=/^#[0-9a-f]{6}$/i.test(lights[key+'Color'])?lights[key+'Color']:'#ffffff';
  const row=40+i*53;
  const overhead=i===0&&Math.abs(el)===90;
  if(!overhead){
   body+=path(`M${pos(r-13)}L${pos(33)} M${pos(39,4)}L${pos(33)}L${pos(39,-4)}`,color,1.9)
    +dot(round(cx+r*x),round(cy+r*z),11.5,color)
    +text(round(cx+r*x),round(cy+r*z+4.5),label[0],'#fff','middle',12,650);
  }
  body+=dot(239,row-5,4,color)+text(249,row,label,color,'start',13,650)
   +text(346,row,strength,ink,'end',15,650)
   +dot(253,row+13,5,swatch,'#98acc2')+text(265,row+17,swatch.toUpperCase(),muted,'start',11);
 }
 // A neutral faceted subject marks the common target.
 body+=path('M111 103L134 116V142L111 155L88 142V116Z','#fff',2,'#9aafc7')
  +path('M88 116L111 103L134 116L111 129Z','none',0,'#e1eaf5')
  +path('M111 129L134 116V142L111 155Z','none',0,'#6b84a5')
  +path('M88 116L111 129L134 116 M111 129V155','#fff',1.4)
  +path('M237 181H346',line)
  +text(237,204,'方位角',muted)+text(346,204,az.toFixed(1)+'°',ink,'end',14,600)
  +text(237,231,'仰角',muted)+text(346,231,el.toFixed(1)+'°',ink,'end',14,600);
 const summary=sources.map(([key,label])=>label+' '+value(lights[key]).toFixed(2)).join('，');
 return svg(`灯光俯视图，${summary}，主光方位角 ${az.toFixed(1)}°，仰角 ${el.toFixed(1)}°`,body);
}
