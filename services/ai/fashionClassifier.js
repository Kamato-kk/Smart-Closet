export const labels = {
  top: ['T-shirt','Shirt','Hoodie','Sweater','Vest'],
  bottom: ['Jeans','Trousers','Shorts','Skirt'],
  outer: ['Jacket','Blazer','Coat','Down Jacket'],
  shoes: ['Sneakers','Boots','Formal Shoes'],
  accessory: ['Hat','Bag','Belt','Other Accessories']
}
const candidates = Object.entries(labels).flatMap(([category, names]) =>
  names.map(label => ({category, label})))
export const prompts = candidates.map(({label}) => 'a product photo of ' + label.toLowerCase())

export function classify(text, image) {
  const v = image.normalize(2,-1).data
  return candidates.map((item,i) => {
    const score = v.reduce((s,x,j) => s + x*text[i*v.length+j],0)
    if (!Number.isFinite(score)) throw Error('模型輸出異常')
    return {...item,score}
  }).sort((a,b) => b.score-a.score)
}
