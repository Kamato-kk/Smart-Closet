const $=id=>document.getElementById(id)

// Only crop the exported view. Keep the editor in source coordinates so
// brush repair, undo and reopening an item stay pixel-aligned.
export function trimTransparent(canvas) {
  const {width,height}=canvas
  const pixels=canvas.getContext('2d').getImageData(0,0,width,height).data
  let left=width,top=height,right=-1,bottom=-1
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    if(!pixels[(y*width+x)*4+3]) continue
    left=Math.min(left,x)
    right=Math.max(right,x)
    top=Math.min(top,y)
    bottom=Math.max(bottom,y)
  }
  if(right<0)return {canvas,offset:null}
  const out=document.createElement('canvas')
  out.width=right-left+1
  out.height=bottom-top+1
  out.getContext('2d').drawImage(canvas,-left,-top)
  return {canvas:out,offset:{left,top}}
}

export function setupCutout(apply) {
  const dialog=$('cutDialog'), canvas=$('cutCanvas'), ctx=canvas.getContext('2d')
  const status=text=>{$('cutState').textContent=text}
  let worker,timer,source,points,choices,index,keep,busy,preview

  function stop() {
    clearTimeout(timer)
    worker?.terminate()
    worker=null
    busy=false
  }
  function fail(reason) {
    console.warn('SlimSAM',reason)
    stop()
    points=[]
    choices=[]
    status('未能取得輪廓。請重點衣物以重試，或取消後用套索選取。')
    draw()
  }
  function draw() {
    const mask=choices[index]?.mask
    const pixels=new ImageData(source.data.slice(),canvas.width,canvas.height)
    if(mask) for(let i=0;i<mask.length;i++) {
      const a=i*4+3
      pixels.data[a]*=preview ? mask[i]/255 : .22+.78*mask[i]/255
    }
    ctx.putImageData(pixels,0,0)
    if(!preview) for(const {x,y,keep} of points) {
      const radius=8*canvas.width/(canvas.clientWidth||canvas.width)
      ctx.beginPath()
      ctx.arc(x,y,radius,0,Math.PI*2)
      ctx.fillStyle=keep?'#156646':'#b7372f'
      ctx.fill()
      ctx.strokeStyle='white'
      ctx.lineWidth=radius*.2
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(x-radius*.52,y)
      ctx.lineTo(x+radius*.52,y)
      if(keep){ctx.moveTo(x,y-radius*.52);ctx.lineTo(x,y+radius*.52)}
      ctx.stroke()
    }
    $('cutUndo').disabled=!points.length
    $('cutNext').disabled=choices.length<2
    $('cutNext').textContent=mask?'換輪廓 '+(index+1)+' / '+choices.length:'換輪廓'
    $('cutApply').disabled=!mask || busy
    $('cutPreview').disabled=!mask
    $('cutPreview').textContent=preview?'繼續選取':'預覽去背'
    $('cutKeep').setAttribute('aria-pressed',String(keep))
    $('cutExclude').setAttribute('aria-pressed',String(!keep))
    canvas.setAttribute('aria-busy',String(busy))
  }
  function timeout() {
    clearTimeout(timer)
    timer=setTimeout(()=>fail('逾時'),120000)
  }
  function run() {
    preview=false
    choices=[]
    index=0
    if(!points.length) {
      keep=true
      stop()
      status('在想保留的衣服中央點一下。')
      draw()
      return
    }
    busy=true
    draw()
    status('正在準備輪廓…')
    try {
      worker ??=new Worker(new URL('./ai/segmentWorker.js',import.meta.url),{type:'module'})
      worker.onerror=e=>fail(e.message)
      worker.onmessage=({data})=>{
        if(data.status){timeout();status(data.status);return}
        if(data.error){fail(data.error);return}
        clearTimeout(timer)
        busy=false
        choices=data.choices
        status(data.device+' · 淡色區域將移除。可再點選衣物或排除背景。')
        draw()
      }
      timeout()
      worker.postMessage({image:source,points})
    } catch(error){fail(error)}
  }
  $('cutKeep').onclick=()=>{keep=true;preview=false;draw()}
  $('cutExclude').onclick=()=>{keep=false;preview=false;draw()}
  $('cutNext').onclick=()=>{index=(index+1)%choices.length;draw()}
  $('cutUndo').onclick=()=>{if(busy)stop();points.pop();run()}
  $('cutPreview').onclick=()=>{preview=!preview;draw()}
  canvas.onclick=e=>{
    if(preview || busy)return
    if(!keep&&!points.length)return status('請先按「保留」並點一下衣物。')
    const box=canvas.getBoundingClientRect()
    const x=Math.min(canvas.width-1,Math.max(0,Math.floor((e.clientX-box.left)*canvas.width/box.width)))
    const y=Math.min(canvas.height-1,Math.max(0,Math.floor((e.clientY-box.top)*canvas.height/box.height)))
    points.push({x,y,keep})
    run()
  }
  $('cutCancel').onclick=()=>dialog.close()
  $('cutApply').onclick=()=>{
    const mask=choices[index]?.mask
    if(!mask||busy)return
    const result=new ImageData(source.data.slice(),canvas.width,canvas.height)
    for(let i=0;i<mask.length;i++)result.data[4*i+3]*=mask[i]/255
    if(!result.data.some((v,i)=>i%4===3 && v>0))return status('選取範圍完全透明，請改選其他輪廓。')
    apply(result)
    dialog.close()
  }
  dialog.onclose=()=>{
    stop()
    source=null
    choices=[]
    canvas.width=1
  }
  return image=>{
    canvas.width=image.naturalWidth
    canvas.height=image.naturalHeight
    ctx.drawImage(image,0,0)
    source=ctx.getImageData(0,0,canvas.width,canvas.height)
    points=[]
    dialog.showModal()
    run()
  }
}
