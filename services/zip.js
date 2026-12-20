// PNG is already compressed. Store each blob unchanged, reading one at a
// time for the ZIP checksum so a large folder needn't fit in one JS buffer.
const crcTable=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0)
  return n
})
async function checksum(blob){
  let crc=0xffffffff
  for(const byte of new Uint8Array(await blob.arrayBuffer()))crc=(crc>>>8)^crcTable[(crc^byte)&255]
  return ~crc>>>0
}
function header(...fields){
  const bytes=new Uint8Array(fields.reduce((n,v)=>n+(Array.isArray(v)?4:2),0))
  const view=new DataView(bytes.buffer)
  let pos=0
  for(const v of fields){
    if(Array.isArray(v)){view.setUint32(pos,v[0],true);pos+=4}
    else {view.setUint16(pos,v,true);pos+=2}
  }
  return bytes
}
export async function downloadZip(files,report){
  if(files.length>=65535)throw Error('ZIP64')
  const body=[],directory=[]
  let offset=0,length=0
  const today=new Date()
  const date=((today.getFullYear()-1980)<<9)|((today.getMonth()+1)<<5)|today.getDate()
  for(const [i,{path,blob}] of files.entries()){
    report(i+1)
    const name=new TextEncoder().encode(path)
    const fields=[20,0x800,0,0,date,[await checksum(blob)],[blob.size],[blob.size],name.length,0]
    const local=header([0x04034b50],...fields)
    const entry=header([0x02014b50],20,...fields,0,0,0,[0],[offset])
    body.push(local,name,blob)
    directory.push(entry,name)
    length+=entry.length+name.length
    offset+=local.length+name.length+blob.size
    if(offset+length>=0xffffffff)throw Error('ZIP64')
  }
  const end=header([0x06054b50],0,0,files.length,files.length,[length],[offset],0)
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([...body,...directory,end],{type:'application/zip'}))
  link.download='Smart-Closet-PNG.zip'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
