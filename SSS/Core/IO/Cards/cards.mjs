// Native assembly cards and SVChara copies. Source data stays read-only.
import codec from './Codec/codec.js';
import {bytesOf} from '../Packages/assets.mjs';
import StudioModel from './Codec/model.js';
import {copyCoordinateGroups,readSV,writeSV} from './Codec/sv.mjs';

import {params} from '../../Engine/Parameters/parameters.mjs';
export {params,defaults} from '../../Engine/Parameters/parameters.mjs';

import {parseProject,serializeProject} from '../../Shared/document.mjs';
const PNG_TAG=0x63615052; // caPR
const MAX_JSON=1024*1024;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
function unit(x) {
  return Number.isFinite(x) && x >= 0 && x <= 1;
}
function shape(values, original = null) {
  check(record(values) && Object.keys(values).length === params.length, '需要完整的 97 项角色参数');
  const output = {};
  for (const { key, name } of params) {
    const v = values[key];
    check(Object.hasOwn(values, key) && (unit(v) || (original && Object.is(v, original.get(key)))),
      name + ' 的数值无效或超出 0 至 1 的范围');
    output[key] = v;
  }
  return output;
}
function displayName(name) {
  check(typeof name === 'string' && name.length <= 64
    && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\uFFFD]/u.test(name), '角色名过长或包含无效字符');
  return name.trim() || '未命名';
}

async function readBytes(file) {
  check(file && typeof file.arrayBuffer === 'function' && file.size > 0 && file.size <= codec.MAX,
    '请选择 8 MiB 以内的非空角色卡');
  const bytes = new Uint8Array(await file.arrayBuffer());
  check(bytes.length === file.size, '角色卡读取不完整');
  return bytes;
}
function inspect(bytes) {
  let metadata = null;
  const end = codec.inspectPNG(bytes, (type, data) => {
    if (type !== PNG_TAG) return;
    check(!metadata && data.length > 0 && data.length <= MAX_JSON, 'PNG 角色参数重复或长度无效');
    metadata = data;
  });
  return { metadata, end };
}
function sourceName(doc) {
  return [doc.base.get('lastname'), doc.base.get('firstname')].filter(Boolean).join(' ');
}

function sourceAppearance(card, coordinate = card.status?.coordinateType) {
  // These are the selected outfit's first hair part and lip tint, the main
  // skin tint, and the first iris colour layer. Preview RGB directly, without
  // guessing the rendering colour space or applying texture/alpha blending.
  const active = card.outfits[coordinate]?.palette;
  const swatches = Object.entries({ ...card.palette, ...active });
  if (!swatches.length) return null;
  return Object.fromEntries(swatches.map(([key, rgba]) => [
    key, '#' + rgba.slice(0, 3).map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('')
  ]));
}

export function lookForCoordinate(source, coordinate) {
  check(source instanceof StudioModel.Document && source.card?.faceCount, '请先导入一张原版女性人物卡');
  check(Number.isInteger(coordinate) && coordinate >= 0 && coordinate < 3, '搭配序号必须为 0、1 或 2');
  return sourceAppearance(source.card, coordinate);
}

export async function readCard(file) {
  const bytes=await readBytes(file);
  if(bytes[0]!==0x89)return parseProject(decoder.decode(bytes));
  const {metadata,end}=inspect(bytes);
  if(metadata){
    check(end===bytes.length,'卡片存在多余内容。');
    return parseProject(decoder.decode(metadata))
  }
  check(end < bytes.length, '这是一张普通 PNG 图片，里面没有角色参数');
  const source = StudioModel.fromBytes(bytes, file.name || '原始人物卡.png');
  check(source.person, '该文件为服装卡，请选择女性人物卡');
  const values = Object.fromEntries(params.map(({ key }) => [key, source.get(key)]));
  return { format: 'SVChara', values, name: sourceName(source), look: sourceAppearance(source.card),
    sv: readSV(source.card), source };
}

export async function saveCard(state, portraitPNGBlob) {
  const metadata = encoder.encode(serializeProject(state));
  const original = await readBytes(portraitPNGBlob);
  const { metadata: prior, end } = inspect(original);
  check(!prior && end === original.length, '请使用未嵌入数据的 PNG 预览图');
  const chunk = new Uint8Array(12 + metadata.length);
  check(original.length + chunk.length <= codec.MAX, '角色卡过大，请减小预览图尺寸');
  const view = new DataView(chunk.buffer);
  view.setUint32(0, metadata.length);
  view.setUint32(4, PNG_TAG);
  chunk.set(metadata, 8);
  view.setUint32(8 + metadata.length, codec.checksum(chunk, 4, 8 + metadata.length));
  // IEND is always 12 bytes. Keep every source image chunk byte-identical.
  const output = new Blob([original.subarray(0, end - 12), chunk, original.subarray(end - 12)],
    { type: 'image/png' });
  const checkCard = await readCard(output);
  check(serializeProject(checkCard) === decoder.decode(metadata), '角色卡导出校验失败');
  return output;
}

function writeSourceAppearance(output, look) {
  if (look == null) return output.bytes;
  check(record(look), '外观配置无效');
  // Use a freshly reparsed copy after any variable-length name changes.
  // Preserve full original float precision on every unchanged 8-bit channel.
  const { loaded } = output;
  const expected = sourceAppearance(loaded);
  const rgb = new Map();
  for (const key of Object.keys(expected ?? {})) {
    if (!Object.hasOwn(look, key)) continue;
    const color = look[key];
    check(typeof color === 'string' && /^#[\da-f]{6}$/i.test(color), '颜色无效 · ' + key);
    for (let i = 0; i < 3; i++) {
      const start = 1 + i * 2;
      const oldByte = parseInt(expected[key].slice(start, start + 2), 16);
      const newByte = parseInt(color.slice(start, start + 2), 16);
      if (newByte !== oldByte) rgb.set(key + i, newByte / 255);
    }
    expected[key] = color.toLowerCase();
  }
  if (!rgb.size) return output.bytes;
  // The fixed-width writer checks each new float via an independent decode
  // and compares every other byte, including alpha, with output.bytes.
  const bytes = codec.write(loaded, { rgb });
  const actual = sourceAppearance(codec.parse(bytes));
  for (const [key, value] of Object.entries(expected)) {
    check(actual?.[key] === value, '主色回读校验失败 · ' + key);
  }
  return bytes;
}

function prepareOriginal(source, values, name) {
  check(source instanceof StudioModel.Document && source.card?.faceCount, '请先导入一张原版女性人物卡');
  // Work on a fresh document. Saving must not mutate the active history or
  // contaminate later exports after undo. Untouched out-of-range floats survive.
  const next = new StudioModel.Document(source.card, source.filename);
  const edits = Object.entries(shape(values, next));
  const oldName = sourceName(next);
  if (name != null && name !== oldName) {
    check(typeof name === 'string' && name.trim(), '姓名不能留空');
    const changed = displayName(name);
    if (changed !== oldName.trim()) {
      const split = changed.match(/^(\S+)\s+(.+)$/u);
      if (split) edits.push(['lastname', split[1]], ['firstname', split[2]]);
      else edits.push(['firstname', changed]);
    }
  }
  next.apply(edits, '保存人物卡副本');
  // output() reparses the written file, including the unedited optional 52nd
  // face slot, all unrelated blocks, both thumbnails, and directory offsets.
  return next.output();
}

export async function saveOriginal(source, values, name, look = undefined, coordinate = undefined) {
  const output = prepareOriginal(source,values,name);
  const selected = coordinate === undefined ? output : codec.selectCoordinate(output.loaded, coordinate);
  return new Blob([writeSourceAppearance(selected, look)], { type: 'image/png' });
}

const embeddedCards=new WeakMap();
function template(start){
  check(typeof start?.svCard==='string' && start.svCard.length<=Math.ceil(codec.MAX/3)*4,
    '此版本未内置 SVS 人物底卡，请先导入一张游戏人物卡');
  if(!embeddedCards.has(start)){
    const bytes=bytesOf(start.svCard);
    const source=StudioModel.fromBytes(bytes,'SVS-0000.png');
    embeddedCards.set(start,{source,sv:readSV(source.card)});
  }
  return embeddedCards.get(start);
}
export function defaultSV(start,index) {
  const {source,sv}=template(start);
  return index===undefined||index===sv.coordinate?structuredClone(sv):readSV(source.card,index);
}
export function defaultValues(start){
  const {source}=template(start);
  return Object.fromEntries(params.map(({key})=>[key,source.get(key)]));
}
export function svForCoordinate(source,index){
  check(source instanceof StudioModel.Document && source.card?.faceCount,'请先导入一张原版女性人物卡');
  return readSV(source.card,index);
}

function imageSize(png){
  const view=new DataView(png.buffer,png.byteOffset,png.byteLength);
  return [view.getUint32(16),view.getUint32(20)];
}
async function previews(png,card){
  const bytes=await readBytes(png),{metadata,end}=inspect(bytes),[w,h]=imageSize(bytes);
  check(!metadata&&end===bytes.length&&w*h<=16777216,'请使用无附加数据的 PNG 预览图');
  // Headless clients may supply their own already-sized PNG. In the browser
  // derive both independent preview sizes from the template's IHDR chunks.
  if(typeof document==='undefined'||typeof createImageBitmap!=='function')return {outer:bytes,inner:bytes};
  const bitmap=await createImageBitmap(png);
  try{
    async function resize(name){
      const [width,height]=imageSize(card.groups.get(name));
      if(width<16||height<16||width*height>4194304)return bytes;
      const canvas=document.createElement('canvas');
      canvas.width=width;canvas.height=height;
      const ctx=canvas.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(bitmap,0,0,1,1,0,0,width,height);
      const scale=Math.min(width/w,height/h);
      ctx.drawImage(bitmap,(width-w*scale)/2,(height-h*scale)/2,w*scale,h*scale);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      return readBytes(blob);
    }
    return {outer:await resize('外层 PNG'),inner:await resize('内层 PNG')};
  }finally{bitmap.close()}
}

// The original SV card takes precedence over the 00 template, including
// when a project or transfer package has been loaded after a browser restart.
export async function saveGameCard(doc,lib,start,portrait){
  const source=doc.card?(await readCard(await lib.file(doc.card,'card'))).source:template(start).source;
  check(source?.person,'请选择有效的 SVS 女性人物底卡');
  const values=Object.fromEntries(params.map(({key})=>[key,doc.values[key]??source.get(key)]));
  const name=doc.name==='女性基础预设 00'?undefined:doc.name;
  const {loaded}=prepareOriginal(source,values,name);
  const images=portrait?await previews(portrait,loaded):undefined;
  const bytes=writeSV(loaded,doc.sv,images);
  return new Blob([bytes],{type:'image/png'});
}

// Commit the outgoing edits to a copy before selecting another coordinate.
// The caller registers file in its own library, then commits the returned sv
// and file reference together. An undo can restore the previous pair exactly.
export async function switchCoordinate(doc,lib,start,index){
  check(Number.isInteger(index)&&index>=0&&index<3,'搭配序号必须为 0、1 或 2');
  const pending=await saveGameCard(doc,lib,start);
  const current=codec.parse(await pending.arrayBuffer());
  const {bytes,loaded}=codec.selectCoordinate(current,index);
  const file=new File([bytes],'SVChara-'+(index+1)+'.png',{type:'image/png'});
  return {file,sv:readSV(loaded)};
}

export async function copyCoordinates(doc,lib,start,groups='hair',targets){
  const pending=await saveGameCard(doc,lib,start);
  const current=codec.parse(await pending.arrayBuffer());
  const result=copyCoordinateGroups(current,groups,targets);
  const file=new File([result.bytes],'SVChara-copy.png',{type:'image/png'});
  return {file,sv:readSV(result)};
}
