const {chromium}=require('playwright-core')
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path')
fs.mkdirSync('.test-cache',{recursive:true})
const tmp=fs.mkdtempSync(path.resolve('.test-cache/folder-'))
const dir=tmp+'/images'
fs.mkdirSync(dir)
const sample=process.argv[2]
const manual=sample==='manual',sam=sample==='sam'
const source=process.env.BATCH_PHOTOS||'output/Smart-Closet-Errors-27'
const files=sample==='27'?fs.readdirSync(source).filter(n=>/\.jpg$/i.test(n)).map(n=>path.join(source,n)):['19122397','20642909'].map(id=>'.test-cache/photos/'+id+'.jpg')
assert(files.length>0,'Provide JPG fixtures via BATCH_PHOTOS')
files.forEach((f,i)=>fs.copyFileSync(f,dir+'/'+(i+1)+'.jpg'))
fs.writeFileSync(dir+'/notes.txt','skip')
const port=manual?'8251':sam?'8252':'8246'
const server=require('child_process').spawn('python',['-m','http.server',port,'--bind','127.0.0.1'],{stdio:'ignore'})
;(async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
 const page=await browser.newPage({acceptDownloads:true})
 const errors=[]
 page.on('pageerror',e=>{console.error(e);errors.push(e)})
 if(manual)await page.context().route(/^https:/,route=>route.abort())
 await page.goto('http://127.0.0.1:'+port+'/')
 await page.click('[data-tab=closet]')
 if(sam)await page.selectOption('#batchMode','sam')
 if(sample==='27'){
   const cdp=await page.context().newCDPSession(page)
   const {x,y}=await page.locator('#batch').boundingBox()
   for(const type of ['dragEnter','dragOver','drop']){
     await cdp.send('Input.dispatchDragEvent',{type,x:x+16,y:y+16,data:{items:[],files:[dir],dragOperationsMask:1}})
   }
 }else await page.setInputFiles('#folderFiles',dir)
 const status=()=>page.innerText('#batchStatus')
 const messages=setInterval(async()=>console.log(await status().catch(()=>'')),15000)
 try{
 await page.waitForFunction(()=>document.querySelector('#batchStatus').textContent.startsWith('處理完成'),null,{timeout:360000})
 }finally{clearInterval(messages)}
 console.log(tmp,await status())
 const cards=page.locator('#batchGrid article')
 assert.equal(await cards.count(),files.length)
 console.log(await page.locator('#batchGrid .hint').allTextContents())
 const values=await page.locator('#batchGrid select').evaluateAll(list=>list.map(s=>s.value))
 assert.equal(values.filter(Boolean).length,manual?0:files.length)
 if(sam){
   assert.ok((await cards.allInnerTexts()).every(x=>x.includes('SlimSAM')))
   const shapes=await page.locator('#batchGrid img').evaluateAll(imgs=>Promise.all(imgs.map(async img=>{
     const bitmap=await createImageBitmap(await (await fetch(img.src)).blob())
     const c=document.createElement('canvas')
     c.width=bitmap.width;c.height=bitmap.height
     const ctx=c.getContext('2d')
     ctx.drawImage(bitmap,0,0)
     const data=ctx.getImageData(0,0,c.width,c.height).data
     return {ratio:c.width/c.height,transparent:data.some((v,i)=>i%4===3&&!v)}
   })))
   assert(shapes.every(s=>s.transparent))
   assert(shapes[0].ratio<1 && shapes[1].ratio>1.4,'Keep the entire shoe, not just its logo')
 }
 if(manual)await cards.nth(1).locator('select').selectOption('Sneakers')
 await cards.first().locator('select').selectOption('Shirt')
 await page.setViewportSize({width:375,height:800})
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 const [download]=await Promise.all([page.waitForEvent('download'),page.click('#batchZip')])
 await download.saveAs(tmp+'/results.zip')
 await page.click('#batchSave')
 await page.waitForFunction(()=>document.querySelector('#batchStatus').textContent.includes('已新增')&&!document.querySelector('#batchZip').disabled)
 assert.equal(await page.locator('#closetList article').count(),files.length)
 assert.ok(await page.isDisabled('#batchSave'))
 await page.reload()
 await page.click('[data-tab=closet]')
 await page.waitForSelector('#closetList article')
 assert.equal(await page.locator('#closetList article').count(),files.length)
 await page.fill('#search','Shirt')
 await page.waitForSelector('#closetList article')
 assert.deepEqual(errors,[])
 console.log('PASS',sample)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.kill())
