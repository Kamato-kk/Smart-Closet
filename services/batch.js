import {classifyClothing,analyzeColor} from './ai/aiService.js'
import {labels} from './ai/fashionClassifier.js'
import {standardColor} from './ai/colorAnalyzer.js'
import {categoryId} from './wardrobe.js'
import {trimTransparent} from './cutout.js'
import {downloadZip} from './zip.js'

const $=id=>document.getElementById(id)
const group=new Map(Object.entries(labels).flatMap(([cat,list])=>list.map(t=>[t,cat])))
const png=c=>new Promise((ok,fail)=>c.toBlob(blob=>blob?ok(blob):fail(Error('圖片轉檔失敗')),'image/png'))
function dataURL(blob){
  return new Promise((ok,fail)=>{
    const r=new FileReader()
    r.onload=()=>ok(r.result)
    r.onerror=()=>fail(r.error)
    r.readAsDataURL(blob)
  })
}

// Directory readers can return multiple pages, even for a single flat folder.
async function collect(entry,files,errors){
  try {
    if(entry.isFile) files.push(await new Promise((ok,no)=>entry.file(ok,no)))
    else if(entry.isDirectory){
      const reader=entry.createReader()
      while(true){
        const page=await new Promise((ok,no)=>reader.readEntries(ok,no))
        if(!page.length) break
        for(const child of page) await collect(child,files,errors)
      }
    }
  } catch { errors.push(entry.name+'：讀取失敗') }
}

function segment(worker,image,points,report){
  return new Promise((resolve,reject)=>{
    let timeout
    const end=(fn,v)=>{clearTimeout(timeout);fn(v)}
    const reset=()=>{clearTimeout(timeout);timeout=setTimeout(()=>reject(Error('去背逾時')),120000)}
    worker.onmessage=({data})=>{
      if(data.status){reset();report(data.status)}
      else if(data.error) end(reject,Error(data.error))
      else end(resolve,data.choices)
    }
    worker.onerror=()=>end(reject,Error('無法啟動 SlimSAM'))
    reset()
    worker.postMessage({image,points,fresh:true})
  })
}

// Pick a point well inside the silhouette, even if the centre of the
// photograph is background (for example, a shoe near the bottom edge).
function interiorPoints({data,width:w,height:h},spread){
  const dist=new Uint16Array(w*h)
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const i=y*w+x
    if(data[4*i+3]>=128)dist[i]=1+Math.min(dist[i-1],dist[i-w])
  }
  let best=-Infinity,point={x:w>>1,y:h>>1,keep:true}
  for(let y=h-2;y>0;y--)for(let x=w-2;x>0;x--){
    const i=y*w+x
    if(!dist[i])continue
    dist[i]=Math.min(dist[i],dist[i+1]+1,dist[i+w]+1)
    const score=dist[i]-.18*Math.hypot(x-w*.5,y-h*.45)
    if(score>best){best=score;point={x,y,keep:true}}
  }
  const points=[point]
  if(spread){
    // Keep prompts apart to avoid selecting just a logo on a product.
    for(let j=0;j<2;j++){
      let pick,high=0
      for(let i=0;i<dist.length;i+=3){
        if(dist[i]<3)continue
        const x=i%w,y=Math.floor(i/w)
        let d=Infinity
        for(const p of points)d=Math.min(d,(x-p.x)**2+(y-p.y)**2)
        const score=d*dist[i]
        if(score>high){high=score;pick={x,y,keep:true}}
      }
      if(pick)points.push(pick)
    }
  }
  return points
}

async function cut(canvas,mode,run,removeEdgeBackground,report){
  const {width:w,height:h}=canvas,ctx=canvas.getContext('2d')
  const original=ctx.getImageData(0,0,w,h)
  const edge=ctx.getImageData(0,0,w,h)
  let removed=removeEdgeBackground(edge,35)
  const n=w*h
  // Preserve near-white fabric on studio white. Only tighten the threshold
  // when the border is nearly pure white and the recovered area is material.
  let light=false
  if(mode==='auto' && removed>n*.35){
    const {data}=original
    let white=0
    for(let x=0;x<w;x++)for(const y of [0,h-1]){
      const i=4*(x+y*w)
      if(Math.min(data[i],data[i+1],data[i+2],data[i+3])>=253)white++
    }
    if(white>w*1.7){
      const fine=ctx.getImageData(0,0,w,h)
      const fewer=removeEdgeBackground(fine,3)
      if(fewer>n*.06 && removed-fewer>n*.06){
        edge.data.set(fine.data)
        removed=fewer
        light=true
      }
    }
  }
  let visible=0,border=0,source=0
  for(let i=0;i<n;i++){
    if(original.data[i*4+3]>0) source++
    if(edge.data[i*4+3]<128) continue
    visible++
    const x=i%w,y=Math.floor(i/w)
    if(!x||!y||x===w-1||y===h-1) border++
  }
  if(!source) throw Error('全透明圖片')
  if(mode!=='sam' && source<n*.95) return '已含透明背景'
  const viable=removed>0 && visible>n*.015
  const simple=viable && border<(w+h)*.12 && visible<n*.93 && visible>n*.08
  if(mode==='sam'||(mode==='auto'&&!simple)){
    try {
      if(run.noSam) throw Error()
      run.worker??=new Worker(new URL('./ai/segmentWorker.js',import.meta.url),{type:'module'})
      const points=viable?interiorPoints(edge,simple):[{x:w>>1,y:h>>1,keep:true}]
      const choices=await segment(run.worker,original,points,report)
      if(simple){
        for(const choice of choices){
          let intersection=0,union=0
          for(let i=0;i<n;i++){
            const a=choice.mask[i]>=128,b=edge.data[4*i+3]>=128
            if(a&&b)intersection++
            if(a||b)union++
          }
          choice.overlap=intersection/union
        }
        choices.sort((a,b)=>b.overlap-a.overlap)
        if(choices[0].overlap<.72){
          ctx.putImageData(edge,0,0)
          return 'SlimSAM 輪廓差異大，已改用快速去背'
        }
      }
      const mask=choices[0].mask
      let area=0
      for(let i=0;i<n;i++){
        const k=i*4+3
        original.data[k]=Math.round(original.data[k]*mask[i]/255)
        if(original.data[k]>=128)area++
      }
      if(area>source*.01 && area<n*.98){
        ctx.putImageData(original,0,0)
        return 'SlimSAM · 請核對主體'
      }
    } catch(err){
      if(!String(err).includes('無有效輪廓'))run.noSam=true
    }
  }
  if(!viable) return '去背不確定，保留原圖'
  ctx.putImageData(edge,0,0)
  return light?'淺色保護 · 請檢查邊緣':simple && mode!=='sam'?'快速去背':'改用快速去背，請檢查'
}

export function setupBatch({photoProcess,removeEdgeBackground,cats,save,refresh}){
  const box=$('batch'),grid=$('batchGrid'),progress=$('batchProgress')
  const status=s=>{$('batchStatus').textContent=s}
  const rows=[]
  let busy=false,stop=false
  function lock(value){
    busy=value
    for(const el of box.querySelectorAll('button,input,select'))el.disabled=value
    $('batchStop').disabled=false
    if(!value) update()
  }
  const selected=()=>rows.filter(r=>r.check.checked)
  function update(){
    if(busy)return
    const picked=selected(),ready=picked.filter(r=>r.type.value&&!r.saved)
    $('batchReview').hidden=!rows.length
    $('batchToggle').textContent=picked.length===rows.length?'取消全選':'全選'
    $('batchSave').textContent='確認入櫃（'+ready.length+'）'
    $('batchSave').disabled=!ready.length
    $('batchZip').disabled=!picked.length
    for(const r of rows)r.type.disabled=r.color.disabled=!!r.saved
  }
  function clear(){
    if(rows.some(r=>!r.saved)&&!confirm('要移除這批預覽嗎？未入櫃的結果將不會保留。'))return false
    for(const r of rows) URL.revokeObjectURL(r.url)
    rows.length=0
    grid.replaceChildren()
    $('batchErrors').hidden=true
    progress.hidden=true
    status('')
    update()
    return true
  }
  function preview(row){
    const card=document.createElement('article')
    card.innerHTML='<img loading="lazy"><label><input type="checkbox" checked><span></span></label><select aria-label="品項"></select><small></small><label><input type="color" aria-label="主色"><output></output></label><small class="hint"></small>'
    const [check,color]=card.querySelectorAll('input')
    const type=card.querySelector('select'),img=card.querySelector('img')
    row.url=URL.createObjectURL(row.image)
    img.src=row.url
    img.alt=row.name
    card.querySelector('span').textContent=row.name
    type.add(new Option('請手動選擇品項',''))
    for(const [key,cat] of group) type.add(new Option(cats[cat]+' · '+key,key))
    type.value=row.top[0]?.label||''
    color.value=row.palette[0]
    const shade=()=>{card.querySelector('output').textContent=standardColor(color.value)+' · '+color.value}
    color.oninput=shade
    shade()
    card.querySelector('small').textContent=row.top.map(x=>x.label+' '+x.score.toFixed(3)).join(' / ')||'辨識失敗，可手動分類'
    const note=card.lastElementChild
    note.textContent=row.method
    check.onchange=type.onchange=update
    rows.push({...row,check,color,type,note})
    grid.append(card)
  }
  async function process(files,entries=[]){
    if(busy||!clear())return
    lock(true)
    const run={},errors=[]
    let done=0,manual=0
    stop=false
    const mode=$('batchMode').value
    $('batchStop').hidden=false
    status('正在讀取資料夾…')
    try {
      for(const entry of entries)await collect(entry,files,errors)
      files.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}))
      progress.hidden=false
      progress.max=files.length||1
      progress.value=0
      for(const file of files){
        if(stop)break
        const report=s=>status((done+1)+' / '+files.length+'　'+file.name+' · '+s)
        try {
          report('縮圖及去背')
          const canvas=await photoProcess(file,true)
          const source=await png(canvas)
          const method=await cut(canvas,mode,run,removeEdgeBackground,report)
          const {canvas:result,offset}=trimTransparent(canvas)
          const palette=analyzeColor(result)
          if(!palette.length)palette.push('#808080')
          let top=[]
          if(!run.noAI){
            try {top=(await classifyClothing(result,report)).slice(0,3)}
            catch {run.noAI=true}
          }
          if(!top.length)manual++
          preview({name:file.name.replace(/\.[^.]+$/,'')||file.name,source,image:await png(result),offset,top,palette,method})
        }catch(err){errors.push(file.name+'：'+err.message)}
        progress.value=++done
        await new Promise(resolve=>setTimeout(resolve,0))
      }
      status((stop?'已停止':'處理完成')+' · '+done+' / '+files.length+' 個檔案，已分類 '+(rows.length-manual)+' 張，待手選 '+manual+' 張，略過 '+errors.length+' 個。')
    }finally{
      run.worker?.terminate()
      $('batchStop').hidden=true
      $('batchErrors').hidden=!errors.length
      $('batchErrors').querySelector('pre').textContent=errors.join('\n')
      lock(false)
    }
  }

  $('batchClear').onclick=clear
  $('batchStop').onclick=()=>{stop=true;$('batchStop').disabled=true}
  $('batchToggle').onclick=()=>{
    const all=selected().length===rows.length
    for(const r of rows)r.check.checked=!all
    update()
  }
  $('batchSave').onclick=async()=>{
    const pending=selected().filter(r=>!r.saved&&r.type.value)
    lock(true)
    let count=0
    try{
      for(const r of pending){
        status('正在儲存 '+(count+1)+' / '+pending.length)
        const type=r.type.value,color=r.color.value
        const ai=r.top.length?{model:'Marqo/marqo-fashionCLIP',candidates:r.top.map(x=>({categoryId:categoryId(x.label),similarity:x.score}))}:null
        await save({id:crypto.randomUUID(),name:r.name,type,category:group.get(type),categoryId:categoryId(type),
          userConfirmed:true,ai,manuallyEdited:type!==r.top[0]?.label||color!==r.palette[0],
          standardColor:standardColor(color),color,colors:[...new Set([color,...r.palette.slice(1)])],
          image:await dataURL(r.image),sourceImage:await dataURL(r.source),imageOffset:r.offset,
          style:'casual',warmth:2,createdAt:Date.now(),updatedAt:Date.now()})
        r.saved=true
        r.note.textContent='已入櫃 · '+r.method
        count++
      }
      status('已新增 '+count+' 件。未分類的照片需手動選擇品項後再儲存。')
    }catch{status('已存 '+count+' 件，其餘未儲存。請檢查瀏覽器儲存空間或先下載 ZIP。')}
    finally{
      try{if(count)await refresh()}catch{status('資料已寫入，請重新整理衣櫥。')}
      lock(false)
    }
  }
  $('batchZip').onclick=async()=>{
    lock(true)
    try{
      const files=selected().map((r,i)=>({
        path:(r.type.value||'未分類')+'/'+(i+1)+'-'+r.name.slice(0,60).replace(/[\\/:*?"<>|]/g,'_')+'.png',blob:r.image
      }))
      await downloadZip(files,n=>status('打包中 '+n+' / '+files.length))
      status('已建立 ZIP，共 '+files.length+' 張 PNG。')
    }catch{status('無法打包，請減少勾選張數重試。')}
    finally{lock(false)}
  }
  for(const [button,input] of [['chooseFolder','folderFiles'],['chooseMany','manyFiles']]){
    $(button).onclick=()=>$(input).click()
    $(input).onchange=()=>{
      const files=[...$(input).files]
      $(input).value=''
      if(files.length)process(files)
    }
  }
  box.ondragover=e=>{e.preventDefault();box.classList.add('over')}
  box.ondragleave=()=>box.classList.remove('over')
  box.ondrop=e=>{
    e.preventDefault()
    box.classList.remove('over')
    if(busy)return
    const entries=Array.from(e.dataTransfer.items,i=>i.webkitGetAsEntry?.()).filter(Boolean)
    if(entries.length)process([],entries)
    else if(e.dataTransfer.files.length)process([...e.dataTransfer.files])
  }
}
