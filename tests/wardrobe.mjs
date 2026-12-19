import assert from 'node:assert/strict'
import {standardColor} from '../services/ai/colorAnalyzer.js'
import {matches,categoryId,validateBackup} from '../services/wardrobe.js'
import {chooseOutfit,learnPreferences,climate,weights} from '../services/stylist.js'

assert.deepEqual('000000 ffffff 808080 ff0000 ffa500 ffff00 008000 0000ff 000080 800080 ffc0cb f5f5dc 8b4513'.split(' ').map(c=>standardColor('#'+c)),
  'Black White Gray Red Orange Yellow Green Blue Navy Purple Pink Beige Brown'.split(' '))
assert.equal(categoryId('T-shirt'),'tshirt')
assert.equal(categoryId('Down Jacket'),'down_jacket')
assert.equal(Object.values(weights).reduce((a,b)=>a+b),100)

const make=(id,category='top',warmth=2,style='casual',color='#aa0000')=>
  ({id,name:id,category,style,color,warmth})
const a=make('A'), b=make('B','top',2,'casual','#001199')
const groups={top:[a,b],bottom:[make('c','bottom')],shoes:[make('d','shoes')],outer:[]}
const opts={outer:false,target:'casual',style:'any',occasion:'daily',temp:20,climate:climate(20,'sun',{})}
const pick=(overrides={},tops=groups.top,harmony=()=>15)=>chooseOutfit({...groups,top:tops},{...opts,...overrides},harmony,()=>0).items[0]
assert.equal(pick(),a)
const wear=[{items:[b]}]
const p=learnPreferences([a,b],wear,[])
assert.equal(p.count.get('B'),1)
assert.equal(pick({profile:p}),b)
assert.equal(pick({profile:learnPreferences([a,b],[],wear)}),b)
assert.equal(pick({profile:p},[a]),a)
assert.equal(pick({},[a,b],x=>x===a?7:15),b)
const formal=make('e','top',2,'formal')
assert.equal(pick({occasion:'work',target:'formal'},[a,formal]),formal)
const thick=make('thick','top',3)
assert.equal(pick({temp:5,climate:climate(5,'snow',{})},[a,thick]),thick)
assert.equal(climate(28,'sun',{rain:80}).outer,true)
assert.equal(climate(26,'sun',{humidity:78}).warmth,1)
assert.equal(climate(18,'cloud',{wind:35}).warmth,3)
const x={...a,colors:['#aa0000','#ffffff'],type:'Shirt'}
assert.ok(matches(x,{category:'all',query:'白色 襯衫',style:'casual',season:'1',color:'White'},{},{}))
assert.throws(()=>validateBackup({format:'smart-closet-2',clothes:[{...a,image:'https://example.org/pic'}],favorites:[],wear:[]}))
console.log('Color, search, backup validation, personalization, weather, pin and scoring checks passed')
