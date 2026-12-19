const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const server=require('child_process').spawn('python',['-m','http.server','8198','--bind','127.0.0.1'])
;(async()=>{
 const wasm=process.argv[2]==='?wasm'
 const manual=process.argv[2]==='manual'
 const browser=await chromium.launch({channel:'chrome',headless:true,args:manual?['--host-resolver-rules=MAP *.jsdelivr.net ~NOTFOUND, MAP huggingface.co ~NOTFOUND']:[]})
 try{
 const page=await browser.newPage()
 page.setDefaultTimeout(6000)
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('pageerror',console.error)
 page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')console.log(m.text().slice(0,350))})
 page.on('requestfailed',r=>console.log(r.url().slice(0,110),r.failure()))
 const base='http://127.0.0.1:8198/'
 await page.goto(base+'ai-test.html'+(wasm?'?wasm':''))
 const file={name:'shirt.png',mimeType:'image/png',buffer:Buffer.from(await page.evaluate(()=>document.querySelector('canvas').toDataURL().split(',')[1]),'base64')}
 if(process.argv[2]!=='manual'){
 await page.click('button')
 let prev
 for(let i=0;i<240;i++){
 await page.waitForTimeout(1000)
 const status=await page.innerText('output')
 if(prev!==status)console.log(prev=status)
 if(await page.innerText('pre'))break
 }
 console.log(await page.innerText('pre'))
 assert.match(await page.innerText('pre'),/^T-shirt 0\.\d+/)
 assert.equal((await page.innerText('pre')).split('\n').length,20)
 if(process.argv[2]==='?wasm')assert.match(prev,/wasm/)
 if(process.argv.includes('--photo')){
   const photo=await page.request.get('https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=480&fm=jpg')
   assert.ok(photo.ok())
   await page.setInputFiles('input',{name:'sneaker.jpg',mimeType:'image/jpeg',buffer:await photo.body()})
   await page.waitForFunction(()=>document.querySelector('canvas').height!==320 || document.querySelector('canvas').width!==320)
   await page.click('button')
   await page.waitForSelector('button:enabled')
   const results=await page.innerText('pre')
   console.log('Photo',results.slice(0,120))
   assert.match(results,/^Sneakers /)
 }
 }
 if(manual)await page.context().route(/^https:/,route=>route.abort())
 else await page.context().route('**/*.onnx*',route=>route.abort())
 const tab=name=>page.click('[data-tab="'+name+'"]')
 await page.goto(base)
 await tab('closet')
 const upload=async()=>{
   await page.setInputFiles('#clothImage',file)
   await page.waitForSelector('#imagePreview')
   await page.waitForSelector('#saveCloth:enabled')
 }
 await upload()
 if(manual)await page.waitForFunction(()=>document.querySelector('#aiStatus').textContent.includes('失敗'))
 else{
   await page.waitForSelector('#matches button',{timeout:60000})
   console.log(await page.innerText('#aiStatus'))
   await page.click('#matches button')
   assert.equal(await page.inputValue('#clothType'),'T-shirt')
 }
 assert.match(await page.innerText('#primaryColorValue'),/Red/)
 await page.uncheck('#autoAI')
 let count=0
 for(const [category,type] of [['top','Shirt'],['bottom','Skirt'],['shoes','Boots'],['accessory','Hat'],['outer','Coat'],['top','Vest']]){
   if(count)await upload()
   await page.fill('#clothName',type)
   await page.selectOption('#clothCategory',category)
   await page.selectOption('#clothType',type)
   await page.click('#saveCloth')
   await page.waitForFunction(n=>document.querySelectorAll('#closetList article').length===n,++count)
 }
 await page.reload()
 await tab('stylist')
 await page.selectOption('#pin',{label:'配件 · Hat'})
 await page.fill('#temp','10')
 await page.selectOption('#condition','rain')
 await page.selectOption('#preferredStyle','formal')
 await page.selectOption('#occasion','work')
 await page.click('#generate')
 assert.equal(await page.locator('#recommendation .item').count(),5)
 assert.match(await page.innerText('#recommendation'),/Hat/)
 assert.match(await page.innerText('#recommendation .score'),/\d+.*100/s)
 await page.click('#favoriteBtn')
 await tab('saved')
 await page.waitForSelector('#savedList article')
 await tab('closet')
 page.once('dialog',dialog=>dialog.accept())
 await page.click('#clearAll')
 await page.waitForSelector('#closetList article',{state:'detached'})
 await page.reload()
 await tab('closet')
 await page.waitForSelector('#closetList .empty')
 assert.equal(await page.locator('#savedList article').count(),0)
 assert.deepEqual(errors,[])
 console.log('Wardrobe flow OK')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.kill())
