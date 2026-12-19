import {standardColor} from './ai/colorAnalyzer.js'
import {occasions} from './wardrobe.js'

export const weights = {combination:25, color:25, weather:20, occasion:15, preference:15}

export function learnPreferences(wardrobe, wear, favorites) {
  const count = new Map(), votes = new Map()
  for (const {items} of wear) for (const {id} of items) {
    count.set(id, (count.get(id)||0) + 1)
    votes.set(id, (votes.get(id)||0) + 2)
  }
  for (const {items} of favorites) for (const {id} of items)
    votes.set(id, (votes.get(id)||0) + 1)

  const byStyle = new Map(), byColor = new Map()
  for (const x of wardrobe) {
    const n = votes.get(x.id)
    if (!n) continue
    const color = standardColor(x.color)
    byStyle.set(x.style, (byStyle.get(x.style)||0) + n)
    byColor.set(color, (byColor.get(color)||0) + n)
  }
  const peak = map => Math.max(1, ...map.values())
  const maxStyle = peak(byStyle), maxColor = peak(byColor)
  function affinity(x) {
    if (!byStyle.size) return 50
    return 40 * (byStyle.get(x.style)||0) / maxStyle
      + 30 * (byColor.get(standardColor(x.color))||0) / maxColor
      + 30 * Math.min(1, (votes.get(x.id)||0)/4)
  }
  return {count, byColor, byStyle, affinity}
}

export function climate(temp,condition,{wind,humidity,rain}) {
  const wet = ['rain','snow'].includes(condition) || rain>=60
  const windy = wind>=30
  const warmth = temp<=14 || condition==='snow' || windy && temp<=19 ? 3
    : temp>=28 || temp>=25 && humidity>=75 ? 1 : 2
  return {wet,windy,warmth,outer:temp<=22 || wet || windy}
}

// Shoes only interact with bottoms and outerwear only with tops. For each
// anchor, pick its best companion once before comparing top/bottom pairs.
export function chooseOutfit(groups, options, harmony, distance) {
  const {outer, accessory, target, style, occasion, color, profile, temp, climate} = options
  const n = 3 + Number(outer) + Number(!!accessory)
  const pairs = n-1
  const scores = new Map()
  for (const x of Object.values(groups).flat()) {
    const warmth = x.category==='outer' && temp>=23 ? 1 : climate.warmth
    const suitable = occasions[occasion].includes(x.style)
    const learned = profile ? profile.affinity(x) : 50
    const preference = style==='any' ? learned : 0.3*learned + (x.style===style ? 70 : 0)
    scores.set(x,{
      combination: x.style===target ? 100 : suitable ? 85 : 60,
      weather: x.category==='accessory' ? 100 : 100-40*Math.abs(x.warmth-warmth),
      occasion: suitable ? 100 : 40,
      preference: color ? 0.55*preference + 45*Math.max(0,1-distance(x,color)/200) : preference
    })
  }
  const compatibility = (x,y) => 100*harmony(x,y)/15
  function companion(anchor, candidates) {
    let best = null, high = -Infinity
    for (const candidate of candidates) {
      const score = Object.entries(scores.get(candidate)).reduce((s,[k,v])=>s+weights[k]*v/n,0)
        + weights.color*compatibility(anchor,candidate)/pairs
      if (score>high) { high=score; best=candidate }
    }
    return best
  }
  const shoes = new Map(groups.bottom.map(b=>[b, companion(b,groups.shoes)]))
  const jackets = new Map(outer ? groups.top.map(t=>[t,companion(t,groups.outer)]) : [])
  let best = null
  for (const t of groups.top) for (const b of groups.bottom) {
    const shoe = shoes.get(b), jacket = jackets.get(t)
    const items = [t,b,shoe,jacket,accessory].filter(Boolean)
    const factors = {
      color: (compatibility(t,b) + compatibility(b,shoe)
        + (jacket ? compatibility(t,jacket) : 0)
        + (accessory ? compatibility(t,accessory) : 0))/pairs
    }
    for (const key of Object.keys(scores.get(t)))
      factors[key] = items.reduce((s,x)=>s+scores.get(x)[key],0)/n
    const score = Object.entries(weights).reduce((s,[k,w])=>s+w*factors[k]/100,0)
    if (!best || score>best.score) best={items,score,factors}
  }
  return best
}
