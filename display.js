let active
function state(p,on){
  active=on?p:null
  p.box.classList.toggle('expanded',on)
  p.expand.title=on?'Свернуть видео':'На весь экран'
  p.expand.setAttribute('aria-label',p.expand.title)
  p.expand.setAttribute('aria-pressed',String(on))
}
export function collapse(p){
  if(!p||active!==p)return
  state(p,false)
  if(document.fullscreenElement===p.box)document.exitFullscreen().catch(()=>{})
}
document.addEventListener('fullscreenchange',()=>{
  if(active&&!document.fullscreenElement)state(active,false)
})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&active&&!document.querySelector('dialog[open]')){
    e.stopImmediatePropagation()
    collapse(active)
  }
},true)
export function addExpand(p){
  const btn=document.createElement('button')
  p.expand=btn
  btn.className='expand'
  btn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/><path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/></svg>'
  btn.title='На весь экран'
  btn.setAttribute('aria-label',btn.title)
  btn.setAttribute('aria-pressed','false')
  btn.hidden=true
  const pin=document.createElement('button')
  p.pin=pin
  pin.className='pin'
  pin.hidden=true
  pin.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18v16H3zM15 4v16m0-8h6"/><path d="M3 4h18v16H3zM12 4v16M3 12h18"/></svg>'
  pin.onclick=()=>{
    grid=p.box.classList.contains('featured')
    chosen=grid?null:p.box
    layout()
  }
  p.box.append(pin,btn)
  btn.onclick=p.video.ondblclick=()=>{
    if(active===p)return collapse(p)
    if(active)collapse(active)
    // CSS fallback also works if a browser refuses native fullscreen.
    state(p,true)
    try{p.box.requestFullscreen?.().catch(()=>{})}catch{}
  }
}
export function showVideo(p){
  const stream=p.bot?(p.screen?p.media.get('tab'):null):p.media.get(p.screen?'screen':'cam')
  if(p.video.srcObject!==stream){
    collapse(p)
    p.video.srcObject=stream||null
  }
  p.video.hidden=p.expand.hidden=!(stream&&(p.cam||p.screen))
  p.box.classList.toggle('sharing',!!p.screen&&!p.video.hidden)
  if(p.video.hidden)collapse(p)
  layout()
}
let chosen,grid=false
const tiles=document.getElementById('tiles')
export function layout(){
  const all=[...tiles.children]
  const shares=all.filter(el=>el.classList.contains('sharing'))
  if(!shares.includes(chosen))chosen=null
  if(!shares.length)grid=false
  const main=!grid&&all.length>1&&(chosen||shares[0])
  tiles.classList.toggle('watching',!!main)
  tiles.style.setProperty('--others',Math.max(1,all.length-1))
  for(const el of all){
    el.classList.toggle('featured',el===main)
    const pin=el.querySelector('.pin')
    if(!pin)continue
    pin.hidden=all.length===1||!shares.includes(el)
    pin.title=el===main?'Показать сетку':'Смотреть крупно'
    pin.setAttribute('aria-label',pin.title)
    pin.setAttribute('aria-pressed',String(el===main))
  }
}

const fields=['resolution','fps','bitrate'].map(id=>document.getElementById(id))
const storage='lobbychime:display'
const read=()=>fields.map(el=>Number(el.value))
let settings=read()
try{
  const saved=JSON.parse(localStorage.getItem(storage))
  if(fields.every((el,i)=>[...el.options].some(o=>o.value===String(saved?.[i])))){
    fields.forEach((el,i)=>el.value=saved[i])
    settings=read()
  }
}catch{}
function constraints([height,fps]){
  const width=height===720?1280:1920
  return {width:{ideal:width,max:width},height:{ideal:height,max:height},frameRate:{ideal:fps,max:fps}}
}
export function setupDisplay(current,peers){
  for(const el of fields)el.onchange=async()=>{
    const track=current()?.getVideoTracks()[0]
    const next=read()
    const note=document.getElementById('deviceMessage')
    for(const f of fields)f.disabled=true
    try{
      if(track&&el.id!=='bitrate')await track.applyConstraints(constraints(next))
      settings=next
      localStorage.setItem(storage,JSON.stringify(next))
      const results=await Promise.all(peers().map(pc=>preferMotion(pc,track)))
      note.textContent=results.includes(false)?'Браузер не применил лимит. Проверьте статистику передачи.':
        track?'Параметры обновлены. Фактическую частоту кадров смотрите в статистике.':'Настройки сохранены для следующей демонстрации.'
      note.classList.remove('error')
    }catch{
      fields.forEach((f,i)=>f.value=settings[i])
      note.textContent='Не удалось изменить настройку. Попробуйте остановить демонстрацию.'
      note.classList.add('error')
    }finally{for(const f of fields)f.disabled=false}
  }
}
export async function capture(){
  const stream=await navigator.mediaDevices.getDisplayMedia({video:constraints(settings),audio:true})
  const track=stream.getVideoTracks()[0]
  if(track&&'contentHint' in track)track.contentHint='motion'
  return stream
}
const configured=new WeakMap()
export async function preferMotion(pc,track){
  if(!track)return
  const sender=pc.getSenders().find(s=>s.track===track)
  const [height,fps,limit]=settings
  const last=configured.get(sender)
  if(!sender||last?.track===track&&last.settings===settings)return
  const requested=settings
  try{
    const options=sender.getParameters()
    if(!options.encodings?.length)return
    options.degradationPreference='balanced'
    for(const encoding of options.encodings){
      if(limit)encoding.maxBitrate=limit*1000000
      else delete encoding.maxBitrate
      encoding.maxFramerate=fps
      encoding.scaleResolutionDownBy=Math.max(1,(track.getSettings().height||height)/height)
    }
    await sender.setParameters(options)
    configured.set(sender,{track,settings:requested})
    return true
  }catch{return false}
}
