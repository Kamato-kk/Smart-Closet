import {colors,localDate} from './wardrobe.js'
import {standardColor} from './ai/colorAnalyzer.js'

const $ = id => document.getElementById(id)
const element = (tag, text, cls) => {
  const el = document.createElement(tag)
  if (text!==undefined) el.textContent=text
  if (cls) el.className=cls
  return el
}
const leading = map => [...map].sort((a,b)=>b[1]-a[1])[0]?.[0]

export function renderInsights(clothes, wear, profile, cats, styles) {
  const {count,byStyle,byColor} = profile
  $('countDays').textContent = wear.length + ' 天'
  $('taste').textContent = byStyle.size
    ? '常選風格與主色 · ' + styles[leading(byStyle)] + ' / ' + colors[leading(byColor)] + '色'
    : '記錄穿搭或收藏後，推薦會參考你常選的風格和顏色。'
  function bars(id, key, names) {
    const map = new Map()
    for (const x of clothes) map.set(key(x),(map.get(key(x))||0)+1)
    $(id).replaceChildren()
    for (const [k,n] of [...map].sort((a,b)=>b[1]-a[1])) {
      const row=element('div',undefined,'distribution')
      const track=element('progress')
      track.max=clothes.length
      track.value=n
      track.setAttribute('aria-label',names[k])
      row.append(element('span',names[k]),track,element('span',n+' 件 · '+Math.round(100*n/clothes.length)+'%'))
      $(id).append(row)
    }
    if (!map.size) $(id).textContent='新增衣物後顯示分布'
  }
  bars('categoryBars',x=>x.category,cats)
  bars('colorBars',x=>standardColor(x.color),colors)
  const ranked=[...clothes].sort((a,b)=>(count.get(b.id)||0)-(count.get(a.id)||0))
  const recent=[...clothes].sort((a,b)=>(b.createdAt??b.updatedAt)-(a.createdAt??a.updatedAt))
  function list(id,rows,dates=false) {
    $(id).replaceChildren()
    for (const x of rows.slice(0,3)) {
      const row=element('div',undefined,'mini-item')
      const img=element('img')
      img.src=x.image
      img.alt=''
      row.append(img,element('span',x.name),element('small',dates ? localDate(new Date(x.createdAt??x.updatedAt)) : (count.get(x.id)||0)+' 次'))
      $(id).append(row)
    }
    if (!rows.length) $(id).textContent='尚無紀錄'
  }
  list('mostWorn',ranked.filter(x=>count.has(x.id)))
  list('leastWorn',ranked.reverse())
  list('recent',recent,true)
}

export function createJournal({save,remove,toast,open}) {
  let wardrobe=[], records=new Map(), date=localDate()
  function select(next, draft=null) {
    date=next
    const current=new Date(date+'T12:00')
    const month=current.getMonth(), year=current.getFullYear()
    const days=new Date(year,month+1,0).getDate()
    const today=localDate()
    $('month').textContent=year+' 年 '+(month+1)+' 月'
    $('wearDate').value=date
    $('wearDate').max=today
    $('nextMonth').disabled=date.slice(0,7)>=today.slice(0,7)
    const grid=$('days')
    grid.replaceChildren()
    for (const weekday of '日一二三四五六') grid.append(element('span',weekday))
    for (let i=0;i<new Date(year,month,1).getDay();i++) grid.append(element('span'))
    let total=0
    for (let i=1;i<=days;i++) {
      const day=localDate(new Date(year,month,i)), entry=records.get(day)
      const button=element('button',i)
      button.disabled=day>today
      button.setAttribute('aria-pressed',String(day===date))
      button.setAttribute('aria-label',day+(entry?' 已記錄':''))
      if (day===today) button.setAttribute('aria-current','date')
      button.onclick=()=>changeDate(day)
      if (entry) {
        total++
        const dots=element('span',undefined,'day-dots')
        for (const x of entry.items.slice(0,4)) {
          const dot=element('i')
          dot.style.background=x.color
          dots.append(dot)
        }
        button.append(dots)
      }
      grid.append(button)
    }
    $('monthly').textContent='本月已記錄 '+total+' 天 · 色點代表當日單品'
    const original=records.get(date)
    $('cancelDraft').hidden=!draft
    $('prevMonth').disabled=date.slice(0,7)==='1900-01'
    $('deleteDay').hidden=!original
    const chosen=new Set((draft||original?.items||[]).map(x=>x.id))
    const missing=(original?.items||[]).filter(x=>!wardrobe.some(w=>w.id===x.id))
    $('dayNote').textContent=draft ? '已帶入搭配，確認日期與單品後再儲存。'
      : original ? '當日穿搭 · '+original.items.map(x=>x.name).join('、') : '勾選當天實際穿過的單品。'
    if(missing.length) $('dayNote').textContent+=' 已刪除的單品將在重新儲存時移除。'
    $('dayItems').replaceChildren()
    for (const x of wardrobe) {
      const label=element('label',undefined,'wear-choice')
      const box=element('input'), img=element('img')
      box.type='checkbox'
      box.checked=chosen.has(x.id)
      box.value=x.id
      img.src=x.image
      img.alt=''
      img.loading='lazy'
      label.append(box,img,element('span',x.name))
      $('dayItems').append(label)
    }
    if (!wardrobe.length) $('dayItems').textContent='請先到「我的衣櫃」新增單品。'
    $('saveDay').disabled=!wardrobe.length
    $('saveDay').textContent=original?'更新當日穿搭':'儲存當日穿搭'
  }
  function changeDate(next) {
    const checked=[...$('dayItems').querySelectorAll(':checked')].map(x=>({id:x.value}))
    select(next, pendingDraft ? checked : null)
  }
  let pendingDraft=false
  $('cancelDraft').onclick=()=>{pendingDraft=false;select(date)}
  $('wearDate').onchange=()=>{
    const value=$('wearDate').value
    if (!value || value>localDate() || value<'1900-01-01') {
      $('wearDate').value=date
      return toast('請選擇今天或過去的日期')
    }
    changeDate(value)
  }
  $('today').onclick=()=>changeDate(localDate())
  for(const [id,step] of [['prevMonth',-1],['nextMonth',1]]) $(id).onclick=()=>{
    const d=new Date(date+'T12:00')
    changeDate(localDate(new Date(d.getFullYear(),d.getMonth()+step,1)))
  }
  $('saveDay').onclick=async()=>{
    const selected=new Set([...$('dayItems').querySelectorAll(':checked')].map(el=>el.value))
    const items=wardrobe.filter(x=>selected.has(x.id)).map(({id,name,color})=>({id,name,color}))
    if (!items.length) return toast('請至少選一件單品')
    if (records.has(date) && !confirm('取代 '+date+' 的穿搭紀錄？')) return
    try { await save({id:date,items}); toast('已記錄穿搭') }
    catch { toast('穿搭儲存失敗，請再試一次') }
  }
  $('deleteDay').onclick=async()=>{
    if(!confirm('移除 '+date+' 的穿搭紀錄？'))return
    try { await remove(date); toast('已移除穿搭紀錄') }
    catch { toast('穿搭移除失敗') }
  }
  return {
    refresh(clothes,wear) {
      wardrobe=clothes
      records=new Map(wear.map(x=>[x.id,x]))
      pendingDraft=false
      select(date)
    },
    draft(items) {
      if(!items.every(x=>wardrobe.some(w=>w.id===x.id)))return toast('這套搭配有已刪除的單品，請改在日曆選擇現有衣物')
      pendingDraft=true
      select(localDate(),items)
      open()
    }
  }
}
