import {standardColor} from './ai/colorAnalyzer.js'
import {labels} from './ai/fashionClassifier.js'

export const colors = {
  Black:'黑', White:'白', Gray:'灰', Red:'紅', Orange:'橙', Yellow:'黃',
  Green:'綠', Blue:'藍', Navy:'海軍藍', Purple:'紫', Pink:'粉紅', Beige:'米', Brown:'棕'
}
const typeNames = {
  'T-shirt':'短袖 T恤', Shirt:'襯衫', Hoodie:'帽T 連帽衫', Sweater:'毛衣', Vest:'背心',
  Jeans:'牛仔褲', Trousers:'長褲', Shorts:'短褲', Skirt:'裙子', Jacket:'夾克',
  Blazer:'西裝外套', Coat:'大衣', 'Down Jacket':'羽絨外套', Sneakers:'球鞋 運動鞋',
  Boots:'靴子', 'Formal Shoes':'皮鞋', Hat:'帽子', Bag:'包包', Belt:'皮帶', 'Other Accessories':'其他配件'
}
export const categoryId = type => type ? type.toLowerCase().replaceAll(' ','_').replace('-','') : null
export const occasions = {
  daily:['casual','street'], date:['casual','formal'], work:['formal'], sport:['sport'],
  travel:['casual','street','sport'], outdoor:['sport','casual']
}
export function matches(x,filters,cats,styles) {
  const shades = [...new Set([x.color,...(x.colors||[])].map(standardColor))]
  if (filters.category!=='all' && filters.category!==x.category ||
      filters.style && filters.style!==x.style ||
      filters.color && !shades.includes(filters.color) ||
      filters.occasion && !occasions[filters.occasion].includes(x.style) ||
      filters.season && x.warmth!==2 && Number(filters.season)!==x.warmth) return false
  const terms = [x.name, x.type, typeNames[x.type], x.category, cats[x.category], styles[x.style], x.style,
    ...shades.flatMap(c=>[c,colors[c]+'色'])].join(' ').toLowerCase()
  return filters.query.trim().toLowerCase().split(/\s+/).every(q=>terms.includes(q))
}

export function localDate(d = new Date()) {
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}

export const stores = ['clothes','favorites','wear']
export function write(db, names, change) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(names,'readwrite')
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error || new Error('寫入取消'))
    try { change(name=>tx.objectStore(name)) }
    catch (error) { tx.abort(); reject(error) }
  })
}

// Backups can be untrusted. Validate every value used in HTML attributes,
// including nested favorite snapshots, before replacing any existing records.
export function validateBackup(data) {
  const check=ok=>{ if(!ok) throw Error('備份格式或內容無效') }
  const id=value=>typeof value==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
  const hex=value=>typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value)
  const image=value=>typeof value==='string' && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(value)
  function item(x) {
    check(id(x.id) && typeof x.name==='string' && typeof x.category==='string' && Object.hasOwn(labels,x.category))
    if (x.ai) check(Array.isArray(x.ai.candidates) && x.ai.candidates.every(c=>typeof c.categoryId==='string' && Number.isFinite(c.similarity)))
    check(!x.type || labels[x.category].includes(x.type))
    check(['formal','casual','street','sport'].includes(x.style) && [1,2,3].includes(x.warmth))
    check(hex(x.color) && (!x.colors || Array.isArray(x.colors) && x.colors.every(hex)))
    check(image(x.image) && (!x.sourceImage || image(x.sourceImage)))
    if(x.imageOffset)check([x.imageOffset.left,x.imageOffset.top].every(v=>Number.isInteger(v)&&v>=0&&v<700))
    check(x.userConfirmed!==false)
  }
  check(data?.format==='smart-closet-2')
  for(const name of stores) {
    const rows=data[name]
    check(Array.isArray(rows) && new Set(rows.map(x=>x.id)).size===rows.length)
  }
  data.clothes.forEach(item)
  for(const o of data.favorites) {
    check(id(o.id) && Number.isFinite(o.temp) && Number.isFinite(o.score) && Number.isFinite(Date.parse(o.date)))
    check(['sun','rain','cloud','snow'].includes(o.condition) && Object.hasOwn(occasions,o.occasion))
    check(!o.preferredColor || hex(o.preferredColor))
    check(Array.isArray(o.items) && o.items.length)
    o.items.forEach(item)
    if(o.factors)check(Object.values(o.factors).every(Number.isFinite))
  }
  for(const day of data.wear) {
    check(typeof day.id==='string' && /^\d{4}-\d\d-\d\d$/.test(day.id) && localDate(new Date(day.id+'T12:00'))===day.id)
    check(Array.isArray(day.items) && day.items.length && new Set(day.items.map(x=>x.id)).size===day.items.length)
    for (const x of day.items) check(id(x.id) && typeof x.name==='string' && hex(x.color))
  }
  return data
}
