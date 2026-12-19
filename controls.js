import {playbackContext} from './quality.js'
import {playTone} from './devices.js'

const $=id=>document.getElementById(id)
const hold=$('hold'),push=$('push'),sounds=$('sounds')
push.checked=localStorage.getItem('lobbychime:push')==='yes'
sounds.checked=localStorage.getItem('lobbychime:sounds')==='yes'
let mic,held=false
export function chime(event){
  if(!sounds.checked||!playbackContext())return
  const up=event==='join'||event==='on'
  const note=event==='join'||event==='leave'?494:330
  playTone(up?note:note*1.25,up?note*1.25:note,.21,.03).catch(()=>{})
}
function press(value){
  if(!mic||!push.checked||held===value)return
  held=value
  mic.enabled=value
  hold.classList.toggle('held',value)
  hold.textContent=value?'Говорите · отпустите, чтобы замолчать':'Удерживайте пробел или эту кнопку'
}
export function arm(track){
  held=false
  mic=track
  if(track)track.enabled=!push.checked
  hold.hidden=!track||!push.checked
  hold.classList.remove('held')
  hold.textContent='Удерживайте пробел или эту кнопку'
  $('entryMic').previousElementSibling.textContent=push.checked?'Вход с голосом по кнопке':'Микрофон при входе'
}
push.onchange=()=>{
  arm(mic)
  localStorage.setItem('lobbychime:push',push.checked?'yes':'no')
}
sounds.onchange=()=>{
  localStorage.setItem('lobbychime:sounds',sounds.checked?'yes':'no')
  if(sounds.checked)playTone(494,617,.21,.03).catch(()=>{})
}
arm()
hold.onpointerdown=e=>{
  if(e.button!==0)return
  hold.setPointerCapture(e.pointerId)
  press(true)
}
const release=()=>press(false)
hold.onlostpointercapture=hold.onpointerup=hold.onpointercancel=release
hold.oncontextmenu=e=>e.preventDefault()
// Space activates a keyboard-focused button. After a pointer click it still talks.
let navigating=false
window.addEventListener('pointerdown',()=>{navigating=false},true)
window.addEventListener('keydown',e=>{
  if(e.key==='Tab')navigating=true
  if(e.code!=='Space'||!mic||!push.checked||e.altKey||e.ctrlKey||e.metaKey||
    document.querySelector('dialog[open]')||e.target.closest('input,textarea,select,summary,[contenteditable]'))return
  if(e.target.closest('button')&&e.target!==hold&&navigating)return
  e.preventDefault()
  if(!e.repeat)press(true)
})
window.addEventListener('keyup',e=>{if(e.code==='Space')release()})
window.addEventListener('blur',release)
document.addEventListener('visibilitychange',release)
document.addEventListener('focusin',e=>{if(e.target.closest('dialog,input,textarea,select'))release()})

const install=$('install')
let prompt
window.addEventListener('beforeinstallprompt',event=>{
  if(matchMedia('(display-mode: standalone)').matches)return
  event.preventDefault()
  prompt=event
  install.hidden=false
})
window.addEventListener('appinstalled',()=>{prompt=null;install.hidden=true})
install.onclick=async()=>{
  const current=prompt
  prompt=null
  install.hidden=true
  try{await current?.prompt()}catch{}
}
