const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const fs=require('fs')
const server=require('child_process').spawn('python',['-m','http.server','8199','--bind','127.0.0.1'])
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
 const page=await browser.newPage()
 page.on('pageerror',console.error)
 page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('onnxruntime:'))console.log(m.text().slice(0,300))})
 const base='http://127.0.0.1:8199/'
 await page.goto(base)
 await page.click('[data-tab=closet]')
 await page.uncheck('#autoAI')
 const point=async(sel,x,y)=>{
   const el=page.locator(sel)
   await el.scrollIntoViewIfNeeded()
   const b=await el.boundingBox()
   await page.mouse.click(b.x+x*b.width,b.y+y*b.height)
 }
 const alpha=async(x,y)=>page.evaluate(([x,y])=>{
   const c=document.querySelector('#imagePreview')
   return c.getContext('2d').getImageData(x*c.width,y*c.height,1,1).data[3]
 },[x,y])
 const wait=async()=>{
   await page.waitForFunction(()=>!document.querySelector('#cutApply').disabled||document.querySelector('#cutState').textContent.includes('未能'),null,{timeout:120000})
   console.log(await page.innerText('#cutState'))
   assert.ok(await page.isEnabled('#cutApply'))
 }
 const photos=process.argv.slice(2)
 assert.ok(photos.length>=2,'Pass the T-shirt and shorts photo paths, optionally followed by the street photo')
 const data=photos.map(p=>'data:image/jpeg;base64,'+fs.readFileSync(p).toString('base64'))
 if(process.env.CPU)await page.context().route('**/*_fp16.onnx*',r=>r.abort())
 for(const [i,src] of [...data,null].entries()){
   const multi=!src
   const png=await page.evaluate(async({src,data})=>{
     const c=document.createElement('canvas'),ctx=c.getContext('2d')
     c.width=src?480:960;c.height=640
     for(const [i,url] of (src?[src]:data.slice(0,2)).entries()){
       const img=new Image()
       img.src=url
       await img.decode()
       ctx.drawImage(img,480*i,0,480,640)
     }
     return c.toDataURL().split(',')[1]
   },{src,data})
   await page.setInputFiles('#clothImage',{name:'photo.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
   await page.waitForSelector('#saveCloth:enabled')
   await page.click('#smartCut')
   const scene=i===2&&!multi
   const x=multi ? .25 : scene ? .4 : .5
   const y=scene ? .56 : .5
   await point('#cutCanvas',x,y)
   await wait()
   if(scene) {
     await point('#cutCanvas',.49,.84)
     await wait()
   }
   if(i===1) {
     await point('#cutCanvas',.28,.64)
     await wait()
     await point('#cutCanvas',.72,.64)
     await wait()
   }
   await page.click('#cutExclude')
   await point('#cutCanvas',multi ? .75 : .01,.08)
   await wait()
   await page.click('#cutUndo')
   await wait()
   await page.click('#cutExclude')
   await point('#cutCanvas',multi ? .75 : scene ? .7 : .01,multi ? .5 : scene ? .62 : .08)
   await wait()
   await page.click('#cutPreview')
   await page.click('#cutApply')
   await page.locator('#imagePreview').screenshot({path:'.test-cache/mask'+i+'.png'})
   console.log(i,'center',await alpha(x,y),'outside',await alpha(.01,.01))
   assert.ok(await alpha(x,y)>200)
   assert.ok(await alpha(.01,.01)<20)
   if(multi)assert.ok(await alpha(.75,.5)<20)
   if(scene) {
     assert.ok(await alpha(.7,.62)<20)
     assert.ok(await alpha(.5,.3)<20)
   }
   if(i===1){
     assert.ok(await alpha(.28,.64)>200)
     assert.ok(await alpha(.72,.64)>200)
   }
   await page.selectOption('#editTool','brush')
   await point('#imagePreview',x,y)
   assert.equal(await alpha(x,y),0)
   await page.selectOption('#editTool','repair')
   await point('#imagePreview',x,y)
   assert.equal(await alpha(x,y),255)
   await page.click('#undoPhoto')
   assert.equal(await alpha(x,y),0)
   await page.click('#redoPhoto')
   assert.equal(await alpha(x,y),255)
 }
 await page.fill('#clothName','test')
 await page.selectOption('#clothCategory','top')
 await page.click('#saveCloth')
 await page.waitForSelector('[data-edit]')
 await page.waitForFunction(()=>document.querySelector('#closetList img').naturalWidth>0)
 assert.ok(await page.locator('#closetList img').evaluate(img=>img.naturalWidth<400))
 await page.reload()
 await page.click('[data-tab=closet]')
 await page.click('[data-edit]')
 await page.waitForSelector('#imagePreview')
 await page.waitForSelector('#saveCloth:enabled')
 assert.equal(await alpha(.25,.5),255)
 assert.equal(await alpha(.75,.5),0)
 await page.click('#restorePhoto')
 assert.equal(await alpha(.75,.5),255)
 await page.selectOption('#editTool','rectangle')
 await page.locator('#imagePreview').evaluate(c=>c.scrollIntoView({block:'center',behavior:'instant'}))
 const b=await page.locator('#imagePreview').boundingBox()
 await page.mouse.move(b.x+.04*b.width,b.y+.08*b.height)
 await page.mouse.down()
 await page.mouse.move(b.x+.49*b.width,b.y+.94*b.height,{steps:8})
 await page.mouse.up()
 assert.ok(await page.isEnabled('#keepSelection'),await page.innerText('#selectionInfo'))
 await page.click('#keepSelection')
 assert.equal(await alpha(.25,.5),255)
 assert.equal(await alpha(.75,.5),0)
 console.log('Cutout OK')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.kill())
