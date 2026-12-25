// Import only the local character maker cue from the supplied AudioClip tree.
// Re-run with the supplied sources/ directory. A web build needs no game files.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto'),{execFileSync}=require('node:child_process');
const source='04_Audio/AudioClip/abdata/sound/data/bgm/sv_bgm_01.unity3d/sv_bgm_01__-6692501544043058923.wav';
const library=path.resolve(__dirname,'../../abdata');
const sha=b=>createHash('sha256').update(b).digest('hex');
const file=path.resolve(process.argv[2],source),wav=fs.readFileSync(file);
assert.equal(sha(wav),'facf09b6e274c6a0d3150486f7c4827362a608ea6f026166beaf768731052dfa');
const dir=path.join(library,'standard/audio');
fs.mkdirSync(dir,{recursive:true});
// Write to a seekable file so the encoder records the delay and tail padding.
const tmp=fs.mkdtempSync(path.join(dir,'.bgm-')),temp=path.join(tmp,'track.mp3');
try{
 execFileSync('ffmpeg',['-v','error','-n','-i',file,'-map','0:a:0','-map_metadata','-1','-codec:a','libmp3lame','-q:a','0',temp]);
 const encoded=fs.readFileSync(temp),asset=sha(encoded)+'.mp3',output=path.join(dir,asset);
 const pcm=execFileSync('ffmpeg',['-v','error','-i',temp,'-f','s16le','-'],{maxBuffer:20*1024*1024});
 assert.equal(pcm.length,wav.length-44,'PCM frame count changed');
 if(!fs.existsSync(output))fs.writeFileSync(output,encoded,{flag:'wx'});
 assert.ok(fs.readFileSync(output).equals(encoded));
 const record={format:'charaAuto.Music',version:1,id:'sv_bgm_01',source,sourceSHA256:sha(wav),asset,
  channels:2,sampleRate:48000,frames:pcm.length/4,loop:true,bytes:encoded.length};
 fs.writeFileSync(path.join(library,'source/manifests/music-0000.json'),JSON.stringify(record,null,2)+'\n');
 console.log('Registered maker BGM',record.id,record.frames,record.bytes)
}finally{
 if(fs.existsSync(temp))fs.unlinkSync(temp);
 fs.rmdirSync(tmp)
}
