import preset from '../../../DefaultData/Lighting/svs.json' with {type:'json'};
import {Matrix3,Vector3,MathUtils} from 'three';

// CustomScene: Directional Light (376) inherits MainCamera (374). The
// sliders are local Euler angles. Take the full basis of the unscaled camera,
// never its translation or projection. Orthographic sheets share world light.
export function studioOrientation(camera,out=new Matrix3()){
 if(camera.isOrthographicCamera)return out.identity();
 const m=out.setFromMatrix4(camera.matrixWorld).elements;
 // Ignore numerical jitter from OrbitControls when panning or dollying.
 for(let i=0;i<9;i++)m[i]=Math.round(m[i]*1e9)/1e9;
 return out
}
export function mainLight(s,orientation,out=new Vector3()){
 const a=MathUtils.degToRad(s.azimuth),b=MathUtils.degToRad(s.elevation);
 out.set(-Math.cos(b)*Math.sin(a),Math.sin(b),Math.cos(b)*Math.cos(a));
 return orientation?out.applyMatrix3(orientation).normalize():out
}

// Host controls at which the stage 28 portrait receives its original linear
// main RGB, ambient SH coefficients and shadow strength without modification.
const {sharp,...neutral}=preset;
export const svsNeutral=Object.freeze(neutral);
export const svsSharp=Object.freeze({...sharp,stylize:svsNeutral.stylize});

// The shipped female-00 SVChara Graphic block selects RampID 2 (ぼかし影).
// ShadowDepth and LineWidth are retained as source evidence for the card
// bridge. SSS's stylize and outline controls are normalized renderer controls,
// so the original calibrated neutral strength and authored material widths
// remain the baseline. A user adjustment is applied on top of these values.
export const svsOriginalGraphic=Object.freeze({
 rampId:2,
 shadowDepth:0.6989790201187134,
 lineWidth:0.3431069254875183
});
export const svsOriginalDisplay=Object.freeze({
 // The shipped female-00 Graphic stores RampID 2, which the local SVS
 // evidence identifies with the blurred shadow ramp. Keep the calibrated
 // default aligned with that source record. Sharp remains an explicit option.
 shadowMode:'blur',
 softness:.46,
 threshold:.06,
 stylize:svsNeutral.stylize,
 // Graphic.LineWidth is a normalized additive width in the SVS card. Keep
 // that authored value as the default so body, face, hair and cloth outlines
 // all start with a visible source-derived stroke.
 outline:svsOriginalGraphic.lineWidth
});

// Read the shipped portrait, never its mutable per-frame copy. Three uses
// (-cos(el) sin(az), sin(el), cos(el) cos(az)) for the host light direction.
export function svsCalibration(portrait){
 const dir=portrait?.frame?.environment?.mainDir;
 if(!Array.isArray(dir)||dir.length!==3||!dir.every(Number.isFinite)||!Math.hypot(...dir))
  throw Error('缺少 SVS 主光方向，无法应用校准。');
 const [x,y,z]=dir;
 return {...svsNeutral,...svsOriginalDisplay,azimuth:Math.atan2(-x,z)*180/Math.PI,elevation:Math.atan2(y,Math.hypot(x,z))*180/Math.PI}
}
