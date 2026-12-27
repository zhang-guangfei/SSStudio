// Rotate the assembly through the same canvas gesture used in the editor.
module.exports=async function orbit(page){
 const canvas=page.locator('#stage canvas').first();
 const before=await page.locator('#axis').innerHTML();
 await canvas.hover();
 const {x,y,width,height}=await canvas.boundingBox();
 await page.mouse.down();
 await page.mouse.move(x+width*.4,y+height*.56,{steps:6});
 await page.mouse.up();
 await page.waitForFunction(previous=>document.querySelector('#axis').innerHTML!==previous,before)
};
