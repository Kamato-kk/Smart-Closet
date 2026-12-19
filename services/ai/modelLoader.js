import {prompts, classify} from './fashionClassifier.js'

const id = 'Marqo/marqo-fashionCLIP'
const report = status => postMessage({status})
let engine, gpuFailed = false

async function load(device) {
  report('載入 ' + device + ' · FashionCLIP')
  const {env, AutoTokenizer, AutoProcessor, CLIPTextModelWithProjection: Text,
    CLIPVisionModelWithProjection: Vision, RawImage} =
    await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js')
  env.allowLocalModels = false
  env.useBrowserCache = !!self.caches
  env.backends.onnx.wasm.numThreads = 1
  const options = {device, dtype: device === 'webgpu' ? 'fp16' : 'q8',
    progress_callback({status,file,progress}) {
      if (status === 'progress') report(device+' · '+file+' '+Math.floor(progress)+'%')
      if (status === 'initiate') report(device+' · '+file)
    }}
  const tokenizer = await AutoTokenizer.from_pretrained(id,options)
  const processor = await AutoProcessor.from_pretrained(id,options)
  const encoder = await Text.from_pretrained(id,options)
  let text
  try {
    // Keep peak activation memory bounded when adding descriptions.
    for (let offset = 0; offset < prompts.length; offset += 16) {
      const batch = prompts.slice(offset, offset + 16)
      report('建立分類向量 ' + (offset + batch.length) + '/' + prompts.length)
      const result = await encoder(tokenizer(batch,{padding:"max_length",max_length:77,truncation:true}))
      const vectors = result.text_embeds.normalize(2,-1).data
      const width = vectors.length / batch.length
      text ??= new Float32Array(prompts.length * width)
      text.set(vectors, offset * width)
    }
  } finally { await encoder.dispose() }
  const vision = await Vision.from_pretrained(id,options)
  return {device, vision, async predict({data,width,height}) {
    report(device+' · 分析圖片')
    const input = await processor(new RawImage(data,width,height,4))
    return classify(text,(await vision(input)).image_embeds)
  }}
}

async function run({image,forceWasm}) {
  let device = engine?.device || 'wasm'
  if (!engine && !gpuFailed && !forceWasm) {
    const adapter = await navigator.gpu?.requestAdapter().catch(()=>null)
    if (adapter?.features.has('shader-f16')) device = 'webgpu'
  }
  try {
    engine ||= await load(device)
    const results = image ? await engine.predict(image) : []
    report(device+' · '+(image?'分析完成':'模型就緒'))
    postMessage({results})
  } catch(e) {
    if (device !== 'webgpu') throw e
    console.warn(e)
    gpuFailed = true
    await engine?.vision.dispose().catch(()=>{})
    engine = null
    report('WebGPU 失敗，改用 WASM')
    return run({image,forceWasm:true})
  }
}
onmessage = e => run(e.data).catch(error => postMessage({error:String(error)}))
