import {e,ico,btn,bits,thumb,badge,opts} from './inspector.mjs';
import {kinds,upstream} from '../../Shared/Assets/index-model.mjs';

export function trace(r,g,direction){
 const outgoing=direction==='out';
 const seen=new Set([r.key]);
 const counts={};
 for(const entry of upstream(g,r.key)){
  const t=g.assets.get(entry.key).type;counts[t]=(counts[t]||0)+1
 }
 const summary=Object.entries(counts).map(([t,n])=>kinds[t][0]+' '+n).join('　·　');
 const rows=(root,edge,depth,manual=false)=>{
  const sub=g.assets.get(edge.key),nested=sub[direction];
  const open=depth>0&&nested.length>0&&(manual||!seen.has(edge.key))&&seen.size<65;
  seen.add(edge.key);
  const kind=kinds[sub.type],tag=kind[0];
  const title=sub.name.length>36?sub.name.slice(0,34)+'…':sub.name;
  const arrow=nested.length?btn('expandTree',ico('ChevronRight',16),edge.key,'branch','aria-label="展开或折叠下级" aria-expanded="'+open+'"'):'<span class="branch"></span>';
  return '<div><div class="row">'+arrow+badge(tag)+btn('goto','<span class="short">'+e(title)+'</span>',edge.key,'','title="'+e(sub.name)+'"')+
    '<small class="muted" title="'+e(edge.info)+'">'+e(edge.label)+' '+e(edge.info||'')+'</small></div><div class="children" '+(open?'':'hidden')+'>'+
    (open?nested.map(x=>rows(sub,x,depth-1)).join(''):'')+'</div></div>'
 };
 const depth=(r.type==='set'&&outgoing||r.type==='texture'&&!outgoing)?2:0;
 const body='<div class="tabs">'+opts('direction',[['out','展开依赖'],['in','反查引用']],direction)+'</div>'+
  (outgoing?'':'<div class="meta" style="margin-top:10px">'+(summary?'上级对象去重　'+summary:'未找到上级对象')+'</div>')+
  '<div class="tree"><div class="row">'+thumb(r,true)+'<b class="short">'+e(r.name)+'</b>'+badge(kinds[r.type][0],'green')+'</div><div class="children">'+r[direction].map(x=>rows(r,x,depth)).join('')+'</div></div>'+
  (!r[direction].length?'<div class="empty">索引中没有对应记录</div>':'');
 return {body,expand:node=>{
  const el=node.parentElement.nextElementSibling;
  if(!el.childElementCount){
   const sub=g.assets.get(node.dataset.ref);
   el.innerHTML=sub[direction].map(x=>rows(sub,x,0,true)).join('')
  }
  el.hidden=!el.hidden;
  node.setAttribute('aria-expanded',String(!el.hidden))
 }}
}

export function findAcross(g,input){
 const tokens=input.normalize('NFKC').trim().toLowerCase().split(/\s+/);
 const groups=Object.entries(g.lists).map(([k,rows])=>[k,rows.filter(r=>tokens.every(a=>r.search.includes(a)))]);
 const total=groups.reduce((n,[,a])=>n+a.length,0);
 const rows=groups.filter(([,list])=>list.length).map(([k,list])=>{
  const all=btn('scope','查看此类 '+list.length+' 项 '+ico('ChevronRight',13),k,'link');
  return '<div class="head" style="margin:9px 0 2px"><h3>'+kinds[k][0]+'</h3><i class="space"></i>'+all+'</div>'+
   list.slice(0,4).map(x=>btn('goto',thumb(x,true)+bits(x.name,x.sub)+badge(String(x.id).slice(0,16)),x.key,'ref')).join('')
 }).join('');
 return {total,rows:rows||'<div class="empty">未找到匹配项</div>'}
}
