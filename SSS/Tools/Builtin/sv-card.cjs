// Read only the two registered templates. No user save is searched.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function verifiedCard(suffix,size,digest){
 const file=path.resolve(__dirname,'../../abdata/source/configurations/0000/ill_Default_Female__'+suffix+'.bytes');
 if(!fs.lstatSync(file).isFile()||fs.statSync(file).size!==size)throw Error('SVS 底卡长度不符');
 const bytes=fs.readFileSync(file);
 if(sha(bytes)!==digest)throw Error('SVS 底卡摘要不符');
 return bytes
}
module.exports=function defaultCard(overrides,index=0){
 const bytes=verifiedCard('33947696230833374',257582,'8d55ef09777b52adb0c32c228a00bca51f46c429cba29afdaae23bea7ed5822f');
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

// Keep the original runtime/profile intact. Only the profile digest needs to
// travel with the maker card, since the editor can derive it from the runtime.
module.exports.maker=function maker(runtime){
 const {unzipSync}=require('three/addons/libs/fflate.module.js');
 const {makerProfileText}=require('../../Core/Engine/Character/starter.mjs');
 const files=unzipSync(runtime,{filter:f=>f.name==='assembly.json'||f.name.startsWith('configurations/')});
 const {profile:baseProfile}=JSON.parse(Buffer.from(files['assembly.json']));
 const base=Buffer.from(files['configurations/'+baseProfile]);
 if(sha(base)+'.json'!==baseProfile)throw Error('运行包联动配置摘要不符');
 const digest='4d3e84c7cedc0814f7a34b63186b861371e41068b2171f5e9f9c6001c2545837';
 const svCard=verifiedCard('-8049414255271642089',264924,digest).toString('base64');
 const profile=sha(makerProfileText(base.toString('utf8'),{svCard}))+'.json';
 return {svCard,card:digest+'.png',baseProfile,profile}
}
