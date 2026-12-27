import {Quaternion,MathUtils} from 'three';

// NeckLookCalcVer2: leapSpeed=2, changeTypeLeapTime=1, endpoint slopes
// 2 and 0. Treat leapSpeed as a continuous decay rate in the live preview.
// The solved quaternion is the half swing applied to each of two joints.
const rate=2,switchSeconds=1;
const tolerance=MathUtils.degToRad(.05)/2;

// One instance per live viewport, independent of the clip's looping clock.
// Store the correction, never the last posed bone rotations. Sampling the
// same animation frame again must not compound a previous turn.
export class HeadFollow {
 constructor(){
  this.swing=new Quaternion();
  this.start=new Quaternion();
  this.destination=new Quaternion();
  this.reset()
 }
 reset(){
  this.swing.identity();
  this.tracking=false;
  this.active=false;
  this.elapsed=switchSeconds
 }
 solve(goal,tracking,dt=0){
  if(this.tracking!==tracking){
   this.tracking=tracking;
   this.start.copy(this.swing);
   this.elapsed=0
  }
  // Assembly edits can sample frame zero and then restore a paused frame
  // before the first draw. Start the blend from the final requested pose.
  if(this.elapsed===0)this.destination.copy(goal);
  // A long idle interval before the first pointer event is not turn time.
  if(!this.active&&dt>.05)dt=1/60;
  const gain=-Math.expm1(-rate*dt);
  if(this.elapsed<switchSeconds){
   this.elapsed=Math.min(switchSeconds,this.elapsed+dt);
   const t=this.elapsed/switchSeconds;
   // A moving target can change during the switch. Ease the mode change
   // once, and filter the ongoing motion without restarting that curve.
   this.destination.slerp(goal,gain);
   this.swing.slerpQuaternions(this.start,this.destination,t*(2-t))
  }else this.swing.slerp(goal,gain);
  this.active=this.swing.angleTo(goal)>tolerance;
  if(!this.active){
   this.swing.copy(goal);
   this.elapsed=switchSeconds
  }
  return this.swing
 }
}
