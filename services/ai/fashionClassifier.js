export const labels = {
  top: ['T-shirt','Shirt','Hoodie','Sweater','Vest'],
  bottom: ['Jeans','Trousers','Shorts','Skirt'],
  outer: ['Jacket','Blazer','Coat','Down Jacket'],
  shoes: ['Sneakers','Boots','Formal Shoes'],
  accessory: ['Hat','Bag','Belt','Other Accessories']
}
const candidates = Object.entries(labels).flatMap(([category, names]) =>
  names.map(label => ({category, label})))
// Map visual variants back to one editable label. A scarf and a wallet
// should not have to resemble the same averaged text embedding.
const variants = {
  Shirt: ['collared button down shirt'],
  Jacket: ['bomber jacket', 'hooded windbreaker jacket', 'leather biker jacket'],
  Blazer: ['tailored suit jacket'],
  'Down Jacket': ['puffer jacket', 'quilted down puffer coat', 'puffy padded jacket'],
  Hat: ['knitted beanie hat'],
  'Other Accessories': [
    'gloves', 'scarf', 'sunglasses', 'necktie', 'bow tie',
    'small leather wallet', 'wristwatch', 'jewelry'
  ]
}
export const prompts = []
const groups = candidates.map(({label}) =>
  [label.toLowerCase(), ...(variants[label] || [])].map(description =>
    prompts.push('a product photo of ' + description) - 1))

export function classify(text, image) {
  const v = image.normalize(2,-1).data
  if (text.length !== prompts.length * v.length) throw Error('圖文向量維度不符')
  const scores = prompts.map((_,i) => {
    const score = v.reduce((s,x,j) => s + x*text[i*v.length+j],0)
    if (!Number.isFinite(score)) throw Error('模型輸出異常')
    return score
  })
  return candidates.map((item,i) => ({
    ...item, score: Math.max(...groups[i].map(index => scores[index]))
  })).sort((a,b) => b.score-a.score)
}
