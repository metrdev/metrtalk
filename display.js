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
  p.box.append(btn)
  btn.onclick=p.video.ondblclick=()=>{
    if(active===p)return collapse(p)
    if(active)collapse(active)
    // CSS fallback also works if a browser refuses native fullscreen.
    state(p,true)
    try{p.box.requestFullscreen?.().catch(()=>{})}catch{}
  }
}
export function showVideo(p){
  const stream=p.media.get(p.screen?'screen':'cam')
  if(p.video.srcObject!==stream){
    collapse(p)
    p.video.srcObject=stream||null
  }
  p.video.hidden=p.expand.hidden=!(stream&&(p.cam||p.screen))
  p.box.classList.toggle('sharing',!!p.screen&&!p.video.hidden)
  if(p.video.hidden)collapse(p)
}
export async function capture(){
  const stream=await navigator.mediaDevices.getDisplayMedia({
    video:{width:{ideal:1280,max:1280},height:{ideal:720,max:720},frameRate:{ideal:30,max:30}},
    audio:true
  })
  const track=stream.getVideoTracks()[0]
  if(track&&'contentHint' in track)track.contentHint='motion'
  return stream
}
const configured=new WeakMap()
export async function preferMotion(pc,track){
  if(!track)return
  const sender=pc.getSenders().find(s=>s.track===track)
  if(!sender||configured.get(sender)===track)return
  try{
    const options=sender.getParameters()
    if(!options.encodings?.length)return
    options.degradationPreference='balanced'
    await sender.setParameters(options)
    configured.set(sender,track)
  }catch(e){
    // Renegotiation may briefly invalidate the transaction.
    if(e.name!=='InvalidStateError'&&e.name!=='InvalidModificationError')configured.set(sender,track)
  }
}
