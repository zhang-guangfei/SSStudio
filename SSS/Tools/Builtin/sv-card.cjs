// Include only the verified, read-only 00 template. No user save is searched.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
module.exports=function defaultCard(overrides,index=0){
 const file=path.resolve(__dirname,'../../abdata/source/configurations/0000/ill_Default_Female__33947696230833374.bytes');
 if(!fs.lstatSync(file).isFile()||fs.statSync(file).size!==257582)throw Error('SVS 00 号底卡长度不符');
 const bytes=fs.readFileSync(file);
 if(crypto.createHash('sha256').update(bytes).digest('hex')!=='8d55ef09777b52adb0c32c228a00bca51f46c429cba29afdaae23bea7ed5822f')
  throw Error('SVS 00 号底卡摘要不符');
 if(overrides===undefined)return bytes.toString('base64');
 // Patching is scoped to this digest-checked template, never a user card.
 // Slot visibility is global in Status and cannot be part of an outfit.
 if(!Number.isInteger(index)||index<0||index>2)throw Error('搭配序号必须为 0、1 或 2');
 if(!overrides||!Object.keys(overrides).length||
    Object.values(overrides).some(slot=>!slot||Object.hasOwn(slot,'visible')))
  throw Error('搭配需要指定服装，显示状态由游戏卡全局管理');
 const codec=require('../../Core/IO/Cards/Codec/codec.js').default;
 const {writeSV}=require('../../Core/IO/Cards/Codec/sv.mjs');
 const original=codec.parse(bytes);
 const patched=codec.parse(writeSV(original,{coordinate:index,slots:overrides}));
 const restored=codec.selectCoordinate(patched,original.status.coordinateType);
 const diff=codec.compare(original,restored.loaded);
 if(diff.changed.some(key=>!['块目录','Coordinate','搭配 '+(index+1)+' · 衣物'].includes(key)))
  throw Error('调整制服时修改了衣物段以外的内容');
 return Buffer.from(restored.bytes).toString('base64')
}
