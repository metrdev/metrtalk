import {playRemote} from './devices.js'
import {playbackContext} from './quality.js'

const panel=document.getElementById('mix')
const slider=document.getElementById('gain')
const mute=document.getElementById('mutePeer')
const output=document.getElementById('gainValue')
const game=document.getElementById('gameGain')
const gameValue=document.getElementById('gameValue')
const hasGame=p=>!!p.media.get('screen')?.getAudioTracks().length
let current
const available=()=>playbackContext()?.state==='running'
const silent=p=>p.mix.muted||(p.mix.level===0&&(!hasGame(p)||p.mix.game===0))

export function addVolume(p,scope,userId){
  const key=p.bot?null:'lobbychime:volume:'+scope+':'+userId
  let saved
  try{if(key)saved=JSON.parse(localStorage.getItem(key))}catch{}
  const level=Number.isInteger(saved?.level)&&saved.level>=0&&saved.level<=200?saved.level:100
  p.mix={key,level,game:Number.isInteger(saved?.game)&&saved.game>=0&&saved.game<=200?saved.game:100,muted:saved?.muted===true}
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
function setLevel(control,value){
  value.textContent=control.value+' %'
  control.setAttribute('aria-valuetext',value.textContent)
  control.style.setProperty('--level',100*control.valueAsNumber/Number(control.max)+'%')
}
function render(p){
  const off=silent(p)
  const {level}=p.mix
  const split=hasGame(p)&&p.mix.game!==level
  const label=off?'Звук выключен у вас':split?'Голос '+level+' % · экран '+p.mix.game+' %':level+' %'
  p.speaker.classList.toggle('silent',off)
  p.speaker.title='Громкость · '+p.name+' · '+label
  p.speaker.setAttribute('aria-label',p.speaker.title)
  p.speaker.lastChild.textContent=off||split||level===100?'':level+'%'
  if(p!==current)return
  document.getElementById('mixName').textContent=p.name
  document.getElementById('gainLabel').textContent=p.bot?'Звук вкладки':'Голос'
  slider.max=available()?200:100
  slider.value=level
  setLevel(slider,output)
  document.getElementById('screenMix').hidden=!hasGame(p)
  game.max=slider.max
  game.value=p.mix.game
  setLevel(game,gameValue)
  mute.textContent=off?'Включить звук':'Выключить звук'
  mute.classList.toggle('silent',off)
  document.getElementById('gainHint').textContent=off?'Звук выключен только у вас.':
    level>100||hasGame(p)&&p.mix.game>100?'Усиление может искажать звук.':'Громкость меняется только у вас.'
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
function play(stream,p,kind){
  const audio=stream.audioEl
  if(!audio)return
  const level=(kind==='screen'?p.mix.game:p.mix.level)/100
  audio.muted=p.mix.muted||level===0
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
    void playRemote(audio)
  }
}
export function updateVolume(p){
  if(!p.speaker)return
  for(const [kind,s] of p.media)play(s,p,kind)
  render(p)
}
export function removeVolume(p){
  if(!p?.speaker)return
  if(current===p)panel.close()
  for(const s of p.media.values())disposeAudio(s)
}
function change(level,muted,game=current?.mix.game){
  if(!current)return
  Object.assign(current.mix,{level,muted,game})
  updateVolume(current)
  if(!current.mix.key)return
  try{localStorage.setItem(current.mix.key,JSON.stringify({level,muted,game}))}catch{}
}
slider.oninput=()=>change(slider.valueAsNumber,false)
game.oninput=()=>change(current.mix.level,false,game.valueAsNumber)
mute.onclick=()=>{
  const {level,game,muted}=current.mix
  if(!muted&&silent(current))change(100,false,100)
  else change(level,!muted,game)
}
document.getElementById('gainReset').onclick=()=>change(100,false,100)
document.getElementById('mixClose').onclick=()=>panel.close()
panel.onclick=e=>{if(e.target===panel)panel.close()}
panel.onclose=()=>{current=null}
