const deps=require('../Shared/deps.cjs');
/* Geometry-only round-trip checks. Files are held in memory. */
const { chromium } = deps('playwright');
const { build } = deps('esbuild');
const path = require('node:path');

(async () => {
  const bundle = await build({
    stdin: { resolveDir:path.resolve(__dirname,'../../SSS'), contents:
      "import * as THREE from 'three';"+
      "import {readModel,writeModel} from './Core/IO/Models/models.mjs';"+
      "Object.assign(window,{THREE,readModel,writeModel});"
    },
    bundle:true, write:false, format:'iife'
  });
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const page = await browser.newPage({offline:true});
    const outside = [];
    page.on('request', r=>{ if (/^https?:/.test(r.url())) outside.push(r.url()); });
    page.on('console', m=>{ if (m.type()==='error') console.error(m.text()); });
    await page.setContent('<meta http-equiv="Content-Security-Policy" content="connect-src \'none\'; img-src data: blob:">');
    await page.addScriptTag({content:bundle.outputFiles[0].text});
    const report = await page.evaluate(async () => {
      const ok=(v,msg)=>{ if (!v) throw Error(msg); };
      const rejects=async(file)=>{
        try { (await readModel(file)).dispose(); }
        catch { return; }
        throw Error('Accepted invalid model: '+file.name);
      };
      const geometry = new THREE.BufferGeometry();
      const floats=(v,n)=>new THREE.Float32BufferAttribute(v,n);
      geometry.setAttribute('position',floats([0,0,0, 1,0,0, 0,1,0],3));
      geometry.setAttribute('skinWeight',floats([1,0,0,0,1,0,0,0,1,0,0,0],4));
      geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(new Array(12).fill(0),4));
      geometry.morphAttributes.position=[floats([0,0,0, 0,0,0, 0,0,1],3)];
      geometry.morphAttributes.position[0].name='Raise';
      geometry.morphTargetsRelative=true;
      const mesh=new THREE.SkinnedMesh(geometry,new THREE.MeshStandardMaterial());
      mesh.name='TestMesh';
      const rig=new THREE.Group(), bone=new THREE.Bone();
      bone.name='RootBone';
      rig.add(bone,mesh);
      mesh.bind(new THREE.Skeleton([bone]));
      bone.position.set(.25,0,0);
      const clip = new THREE.AnimationClip('lift',1,[new THREE.NumberKeyframeTrack(
        'TestMesh.morphTargetInfluences[Raise]',[0,1],[0,1])]);
      const skin=await readModel(new File([await writeModel(rig,'glb',[clip])],'skin.glb'));
      ok(skin.stats.bones===1&&skin.morphs[0].name==='Raise'&&skin.clips.length===1,'Skin, morph or clip lost');
      skin.morphs[0].set(.75);
      const skin2=await readModel(new File([await writeModel(skin.root,'glb',skin.clips)],'skin2.glb'));
      ok(skin2.stats.bones===1&&skin2.morphs[0].value===.75&&skin2.clips.length===1,'Changed morph not saved');
      const pose=await (await writeModel(skin.root,'obj')).text();
      ok(pose.includes('v 0.25 1 0.75'),'OBJ pose not baked');
      // The first palette joint can be a leaf, and the actual root may be
      // an unweighted transform shared by several sibling joints.
      const siblings=new THREE.Group(),jointA=new THREE.Bone(),jointB=new THREE.Bone();
      siblings.name='CommonRoot';siblings.add(jointA,jointB);
      const testMesh=new THREE.SkinnedMesh(geometry,mesh.material);
      siblings.add(testMesh);testMesh.bind(new THREE.Skeleton([jointB,jointA]));
      const branched=await (await writeModel(siblings,'glb')).arrayBuffer();
      const tree=JSON.parse(new TextDecoder().decode(new Uint8Array(branched,20,new DataView(branched).getUint32(12,true))));
      ok(tree.nodes[tree.skins[0].skeleton].name==='CommonRoot','Sibling joints need a common skeleton root');
      // Joint names alone are insufficient. A different mesh bind matrix or
      // inverse bind matrix must survive even if all joints are shared.
      const variant=(name,transform,inverse)=>{
        const m=new THREE.SkinnedMesh(geometry,mesh.material);
        m.name=name;rig.add(m);
        const bind=new THREE.Matrix4().makeTranslation(transform,0,0);
        m.bind(new THREE.Skeleton([bone],[new THREE.Matrix4().makeTranslation(inverse,0,0)]),bind)
      };
      variant('Duplicate',0,0);variant('OtherTransform',.3,0);variant('OtherInverse',0,-.2);
      const variants=await writeModel(rig,'glb',[clip]);
      const bytes=await variants.arrayBuffer(),header=new DataView(bytes);
      const doc=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,header.getUint32(12,true))));
      ok(doc.skins.length===3&&doc.nodes.filter(n=>n.skin!=null).length===4,'Duplicate or merged distinct skin');
      const ix=name=>doc.nodes.find(n=>n.name===name).skin;
      ok(ix('TestMesh')===ix('Duplicate')&&ix('OtherTransform')!==ix('OtherInverse'),'Wrong skin assignment');
      const reread=await readModel(new File([variants],'variants.glb'));
      ok(reread.stats.bones===1&&reread.stats.meshes===4&&reread.clips.length===1,'Multi-skin hierarchy or animation lost');
      reread.dispose();
      const b64=btoa(String.fromCharCode(...new Uint8Array(geometry.attributes.position.array.buffer)));
      const json={
        asset:{version:'2.0'},scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],
        buffers:[{byteLength:36,uri:'data:application/octet-stream;base64,'+b64}],
        bufferViews:[{buffer:0,byteLength:36}],accessors:[{bufferView:0,type:'VEC3',componentType:5126,count:3,min:[0,0,0],max:[1,1,0]}]
      };
      const file=()=>new File([JSON.stringify(json)],'triangle.gltf');
      const embedded=await readModel(file());
      ok(embedded.stats.triangles===1,'Embedded glTF unsupported');
      json.buffers[0].uri='https://example.invalid/triangle.bin';
      await rejects(file());
      await rejects(new File([variants.slice(0,30)],'truncated.glb'));
      await rejects(new File(['v 0 0 0\n'],'empty.obj'));
      for (const m of [skin,skin2,embedded]) { m.dispose(); m.dispose(); }
      return {glb:variants.size,skin:skin.stats,bindings:true,pose:true,embedded:true,rejected:3};
    });
    if (outside.length) throw Error('Unexpected network request');
    console.log(JSON.stringify(report));
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
