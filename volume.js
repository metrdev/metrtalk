import {playbackContext} from './quality.js'

const panel=document.getElementById('mix')
const slider=document.getElementById('gain')
const mute=document.getElementById('mutePeer')
const output=document.getElementById('gainValue')
let current
const available=()=>playbackContext()?.state==='running'
const silent=p=>p.mix.muted||p.mix.level===0

export function addVolume(p,scope,userId){
  const key='lobbychime:volume:'+scope+':'+userId
  let saved
  try{saved=JSON.parse(localStorage.getItem(key))}catch{}
  const level=Number.isInteger(saved?.level)&&saved.level>=0&&saved.level<=200?saved.level:100
  p.mix={key,level,muted:saved?.muted===true}
  const btn=document.createElement('button')
  btn.type='button'
  btn.className='speaker'
  btn.setAttribute('aria-haspopup','dialog')
  btn.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 9h4l5-4v14l-5-4H3Z"/><path class="waves" d="M15.5 9a4 4 0 0 1 0 6M18 5.5a9 9 0 0 1 0 13"/><path class="cross" d="m16 10 5 5m0-5-5 5"/></svg><span></span>'
  p.speaker=btn
  p.box.append(btn)
  btn.onclick=()=>{
    current=p
    render(p)
    panel.showModal()
  }
}
function render(p){
  const off=silent(p)
  const {level}=p.mix
  const label=off?'Звук выключен у вас':level+' %'
  p.speaker.classList.toggle('silent',off)
  p.speaker.title='Громкость · '+p.name+' · '+label
  p.speaker.setAttribute('aria-label',p.speaker.title)
  p.speaker.lastChild.textContent=off||level===100?'':level+'%'
  if(p!==current)return
  document.getElementById('mixName').textContent=p.name
  slider.max=available()?200:100
  slider.value=level
  slider.setAttribute('aria-valuetext',level+' %')
  output.textContent=level+' %'
  mute.textContent=off?'Включить звук':'Выключить звук'
  mute.classList.toggle('silent',off)
  document.getElementById('gainHint').textContent=off?'У вас звук отключён. Остальные слышат участника как обычно.':
    level>100?'При усилении возможны искажения звука.':'Меняет голос и звук демонстрации только у вас.'
}
function disconnect(stream){
  const boost=stream.boost
  if(!boost)return
  boost.source.disconnect()
  boost.gain.disconnect()
  boost.dest.stream.getTracks().forEach(t=>t.stop())
  delete stream.boost
}
export function disposeAudio(stream){
  if(!stream?.audioEl)return
  stream.audioEl.pause()
  stream.audioEl.srcObject=null
  stream.audioEl.remove()
  disconnect(stream)
}
function play(stream,p){
  const audio=stream.audioEl
  if(!audio)return
  const level=p.mix.level/100
  audio.muted=silent(p)
  audio.volume=Math.min(1,level)
  // Keep the native playback path at normal levels. Amplify only this receiver.
  if(level>1&&available()){
    if(!stream.boost){
      const ctx=playbackContext()
      const source=ctx.createMediaStreamSource(stream)
      const gain=ctx.createGain()
      const dest=ctx.createMediaStreamDestination()
      gain.gain.value=level
      source.connect(gain).connect(dest)
      stream.boost={source,gain,dest}
    }
    stream.boost.gain.gain.value=level
  }else disconnect(stream)
  const target=stream.boost?.dest.stream||stream
  if(audio.srcObject!==target){
    audio.srcObject=target
    audio.play().catch(e=>{if(e.name!=='AbortError'&&audio.isConnected)audio.dispatchEvent(new Event('playblocked'))})
  }
}
export function updateVolume(p){
  if(!p.speaker)return
  for(const s of p.media.values())play(s,p)
  render(p)
}
export function removeVolume(p){
  if(!p?.speaker)return
  if(current===p)panel.close()
  for(const s of p.media.values())disposeAudio(s)
}
function change(level,muted){
  if(!current)return
  Object.assign(current.mix,{level,muted})
  updateVolume(current)
  try{localStorage.setItem(current.mix.key,JSON.stringify({level,muted}))}catch{}
}
slider.oninput=()=>change(slider.valueAsNumber,false)
mute.onclick=()=>change(current.mix.level||100,!silent(current))
document.getElementById('gainReset').onclick=()=>change(100,false)
document.getElementById('mixClose').onclick=()=>panel.close()
panel.onclick=e=>{if(e.target===panel)panel.close()}
panel.onclose=()=>{current=null}
