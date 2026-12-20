// Interactive clicks reuse the image. Batch requests reuse only the model.
const modelId = 'Xenova/slimsam-77-uniform'
const report = status => postMessage({status})
let session

// Stretch subtle shadows on white-on-white product photos for the encoder
// only. The finished garment always uses the original RGB values.
function encoderImage({data,width,height}) {
  const rgb=new Uint8ClampedArray(width*height*3)
  let pale=0
  for(let i=0;i<width*height;i++) {
    const a=data[i*4+3]/255
    for(let j=0;j<3;j++)rgb[3*i+j]=255-(255-data[i*4+j])*a
    if(Math.min(rgb[i*3],rgb[i*3+1],rgb[i*3+2])>215)pale++
  }
  let paleMask
  if(pale>width*height*.95) {
    paleMask=new Uint8Array(width*height)
    for(let i=0;i<rgb.length;i+=3) {
      const contrast=255-(rgb[i]+rgb[i+1]+rgb[i+2])/3
      paleMask[i/3]=Number(contrast>=1.5)
      rgb[i]=rgb[i+1]=rgb[i+2]=255/(1+contrast*.55)
    }
  }
  return {rgb,paleMask}
}

// Retain disconnected pieces only when the user marks them. Smooth the
// boundary without leaving a translucent copy of the discarded background.
function isolate(values,width,height,points) {
  const mask=new Uint8ClampedArray(width*height)
  const queue=new Uint32Array(mask.length)
  let head=0,tail=0
  function add(i) {
    if(values[i]>0 && !mask[i]) {
      mask[i]=255
      queue[tail++]=i
    }
  }
  for(const p of points) if(p.keep) add(p.y*width+p.x)
  while(head<tail) {
    const i=queue[head++]
    if(i%width) add(i-1)
    if(i%width<width-1) add(i+1)
    if(i>=width) add(i-width)
    if(i<mask.length-width) add(i+width)
  }
  const alpha=mask.slice()
  for(let i=0;i<mask.length;i++) {
    const center=mask[i]
    const sum=(i%width ? mask[i-1]:center)+(i%width<width-1 ? mask[i+1]:center)
      +(mask[i-width]??center)+(mask[i+width]??center)
    if(sum!==4*center)alpha[i]=(4*center+sum)/8
  }
  return alpha
}

async function encode(image, forceCPU) {
  report('載入 SlimSAM…')
  const {env, SamModel, AutoProcessor, RawImage, Tensor} = await import(
    'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js'
  )
  env.allowLocalModels = false
  env.useBrowserCache = !!self.caches
  env.backends.onnx.wasm.numThreads = 1
  const gpu = !forceCPU && await navigator.gpu?.requestAdapter().catch(()=>null)
  const device = gpu?.features?.has('shader-f16') ? 'webgpu' : 'wasm'
  const options = {
    device, dtype: device==='webgpu' ? 'fp16' : 'q8',
    progress_callback({status,file,progress}) {
      if(status==='progress' && file.endsWith('.onnx'))
        report(device+' · '+(file.startsWith('onnx/vision')?'影像編碼器':'輪廓解碼器')+' '+Math.floor(progress)+'%')
    }
  }
  let model
  try {
    const proc = await AutoProcessor.from_pretrained(modelId,options)
    model = await SamModel.from_pretrained(modelId,options)
    return await embed(image,{proc,model,device,Tensor,RawImage})
  } catch(error) {
    if(device==='wasm') throw error
    await model?.dispose().catch(()=>{})
    report('改用 WASM…')
    return encode(image,true)
  }
}

async function embed(image,{proc,model,device,Tensor,RawImage}) {
  report(device+' · 分析原圖…')
  const {width,height}=image
  const {rgb,paleMask}=encoderImage(image)
  const inputs=await proc(new RawImage(rgb,width,height,3))
  const embeddings=await model.get_image_embeddings(inputs)
  return {proc,model,embeddings,device,Tensor,RawImage,paleMask,original:inputs.original_sizes,resized:inputs.reshaped_input_sizes}
}

async function segment({image,points,fresh}) {
  if(!session) session=await encode(image,false)
  else if(fresh) session=await embed(image,session)
  const {proc,model,embeddings,device,Tensor,original,resized}=session
  report(device+' · 計算衣物輪廓…')
  const input_points=proc.reshape_input_points([points.map(p=>[p.x,p.y])],original,resized)
  const input_labels=new Tensor('int64',points.map(p=>BigInt(p.keep)),[1,1,points.length])
  const out=await model({...embeddings,input_points,input_labels})
  const [masks]=await proc.post_process_masks(out.pred_masks,original,resized,{binarize:false})
  const pixels=image.width*image.height
  const choices=[]
  // A nearly white garment can be only a few levels darker than a pure
  // white studio backdrop. Offer that silhouette when it fits all clicks.
  if(session.paleMask) {
    const mask=isolate(session.paleMask,image.width,image.height,points)
    const fits=points.every(p=>(mask[p.y*image.width+p.x]>=128)===p.keep)
    const area=mask.reduce((n,a)=>n+Number(a>=128),0)/pixels
    if(fits && area>.01 && area<.93)choices.push({rank:1.1,mask})
  }
  for(let i=0;i<out.iou_scores.data.length;i++){
    const values=masks.data.subarray(i*pixels,(i+1)*pixels)
    const mask=isolate(values,image.width,image.height,points)
    let rank=out.iou_scores.data[i]
    if(!Number.isFinite(rank) || !mask.some(v=>v>=128)) continue
    for(const p of points) {
      if((mask[p.y*image.width+p.x]>=128)!==p.keep) rank-=2
    }
    choices.push({rank,mask})
  }
  if(!choices.length)throw Error('無有效輪廓')
  choices.sort((a,b)=>b.rank-a.rank)
  postMessage({choices,device},choices.map(c=>c.mask.buffer))
}

onmessage=async ({data})=>{
  try {
    try { await segment(data) }
    catch(error) {
      if(session?.device!=='webgpu')throw error
      await session.model.dispose().catch(()=>{})
      session=await encode(data.image,true)
      await segment({...data,fresh:false})
    }
  } catch(error) { postMessage({error:String(error)}) }
}
