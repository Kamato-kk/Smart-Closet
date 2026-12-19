let worker, status = '尚未載入', queue = Promise.resolve()
export const getAIStatus = () => status
function request(image, progress, forceWasm) {
  function execute() {
    return new Promise((resolve,reject) => {
      worker ||= new Worker(new URL('./modelLoader.js',import.meta.url),{type:'module'})
      let timer
      function fail(message) {
        clearTimeout(timer)
        worker.terminate()
        worker = null
        status = '辨識失敗，可手動填寫或重試'
        reject(Error(message))
      }
      function resetTimeout() {
        clearTimeout(timer)
        timer = setTimeout(()=>fail('模型逾時或記憶體不足'),120000)
      }
      resetTimeout()
      worker.onerror = e => fail(e.message || '無法執行模型')
      worker.onmessage = ({data}) => {
        resetTimeout()
        if (data.status) {
          status = data.status
          progress?.(status)
        } else if (data.error) fail(data.error)
        else {
          clearTimeout(timer)
          resolve(data.results)
        }
      }
      worker.postMessage({image,forceWasm})
    })
  }
  queue = queue.then(execute,execute)
  return queue
}
export const initializeAI = (progress,wasm) => request(null,progress,wasm)
export const classifyClothing = (canvas,progress,wasm) => {
  const {width,height} = canvas
  const ctx = document.createElement('canvas').getContext('2d')
  ctx.canvas.width = ctx.canvas.height = Math.max(width,height)
  ctx.fillStyle = 'white'
  ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height)
  ctx.drawImage(canvas,(ctx.canvas.width-width)/2,(ctx.canvas.height-height)/2)
  return request(ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height),progress,wasm)
}

export {analyzeColor} from './colorAnalyzer.js'
