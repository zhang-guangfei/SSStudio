import {applyMToon,createMToon,supportsMToon} from './mtoon.mjs';

export const mtoon=Object.freeze({
 id:'mtoon', portrait:false, clothZones:false,
 supports:supportsMToon, create:createMToon,
 apply(material,light,role,slot,hair,cloth){
  if(material.isMToonMaterial)applyMToon(material,light,role,hair,cloth)
 }
});
