import {addExpand,showVideo,collapse,layout} from './display.js'
import {addVolume,updateVolume,removeVolume} from './volume.js'

const $=id=>document.getElementById(id)
const dialog=$('botDialog'),video=$('botVideo'),pick=$('pickTab')
const clean=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,28):''
const stopTracks=stream=>stream.getTracks().forEach(track=>track.stop())

function mode(){
  $('botName').placeholder=video.checked?'Видео':'Музыка'
  $('botPrivacy').textContent=video.checked?'Участники увидят и услышат всё в этой вкладке, в том числе при переходе на другой сайт.':
    'В комнату пойдёт только звук. Изображение вкладки останется у вас.'
  $('botError').hidden=true
}
function error(text){
  $('botError').textContent=text
  $('botError').hidden=false
  $('botError').scrollIntoView({block:'nearest'})
}
function paint(bot){
  const {box,paused,name,owner}=bot
  box.classList.toggle('paused',paused)
  const badge=box.querySelector('.botLabel')
  badge.lastElementChild.textContent=paused?'Пауза':'Бот'
  const caption=box.querySelector('.caption')
  caption.textContent=name+' · '+(owner.id==='me'?'вы':owner.name)
  caption.title=caption.textContent
  box.setAttribute('aria-label','Медиабот · '+caption.textContent)
  const pause=box.querySelector('.botPause')
  if(pause){
    pause.title=paused?'Возобновить передачу':'Приостановить передачу'
    pause.setAttribute('aria-label',pause.title)
  }
  updateVolume(bot)
  showVideo(bot)
}
function destroy(bot){
  collapse(bot)
  removeVolume(bot)
  bot.video.srcObject=null
  bot.box.remove()
  layout()
}

export function setupBots({people,room,self,refresh,notify,setMedia}){
  const local=new Map()
  let closed=false
  function create(owner,desc,stream){
    const box=$('botTile').content.firstElementChild.cloneNode(true)
    const bot={...desc,owner,box,bot:true,media:new Map(),video:box.querySelector('video')}
    bot.video.muted=true
    $('tiles').append(box)
    addExpand(bot)
    if(owner===self()){
      bot.media.set('tab',stream)
      box.querySelector('.botPause').onclick=()=>{
        bot.paused=!bot.paused
        for(const track of stream.getTracks())track.enabled=!bot.paused
        paint(bot)
        refresh()
      }
      box.querySelector('.botStop').onclick=()=>stop(bot)
      for(const track of stream.getTracks())track.onended=()=>stop(bot)
    }else{
      box.querySelector('.botControls').remove()
      addVolume(bot)
      setMedia(bot,'tab',stream)
    }
    paint(bot)
    return bot
  }
  function stop(bot){
    if(!local.delete(bot.id))return
    const stream=bot.media.get('tab')
    stopTracks(stream)
    destroy(bot)
    if(!closed){
      room()?.removeStream(stream)
      refresh()
    }
  }
  async function publish(bot,peer){
    const session=room()
    if(!session||!local.has(bot.id)||!peer.publishReady)return
    try{
      await session.addStream(bot.media.get('tab'),{target:peer.id,metadata:{kind:'tab',id:bot.id}})
    }catch{
      if(!closed&&session===room()&&local.has(bot.id)&&people.get(peer.id)===peer)
        notify('Не удалось передать вкладку. Попробуйте подключить бота заново.')
    }
  }
  $('addBot').onclick=()=>{
    $('botForm').reset()
    mode()
    dialog.showModal()
    dialog.scrollTop=0
    if(!navigator.mediaDevices?.getDisplayMedia){
      pick.disabled=true
      error('Для передачи вкладки откройте комнату в браузере с поддержкой захвата вкладок.')
    }
  }
  $('botClose').onclick=()=>dialog.close()
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
  video.onchange=mode
  $('botForm').onsubmit=async e=>{
    e.preventDefault()
    if(pick.disabled||!dialog.open)return
    const screen=video.checked
    const name=clean($('botName').value)||$('botName').placeholder
    $('addBot').disabled=pick.disabled=video.disabled=$('botName').disabled=true
    $('botError').hidden=true
    let capture
    try{
      // The picker requires video. Only explicitly opted-in tracks may reach WebRTC.
      capture=await navigator.mediaDevices.getDisplayMedia({
        video:{displaySurface:'browser',width:{ideal:1280,max:1280},height:{ideal:720,max:720},frameRate:{ideal:30,max:30}},
        audio:{suppressLocalAudioPlayback:false,echoCancellation:false,noiseSuppression:false,autoGainControl:false},
        selfBrowserSurface:'exclude',monitorTypeSurfaces:'exclude',systemAudio:'exclude',surfaceSwitching:'exclude'
      })
      if(closed||!dialog.open)return
      const [picture]=capture.getVideoTracks(),[sound]=capture.getAudioTracks()
      if(picture?.getSettings().displaySurface!=='browser'||picture.readyState!=='live')
        return error('Нужна именно вкладка браузера. Выберите её в разделе вкладок, а не окно или экран.')
      if(sound?.readyState!=='live')
        return error('Нет звука вкладки. Выберите её снова и разрешите передачу звука.')
      const stream=new MediaStream(screen?[sound,picture]:[sound])
      for(const track of capture.getTracks())if(!stream.getTracks().includes(track))track.stop()
      if('contentHint' in sound)sound.contentHint='music'
      if(screen&&'contentHint' in picture)picture.contentHint='motion'
      const id=crypto.randomUUID()
      const bot=create(self(),{id,name,screen,paused:false},stream)
      local.set(id,bot)
      capture=null
      dialog.close()
      refresh()
      for(const peer of people.values())if(peer!==self())void publish(bot,peer)
    }catch(e){
      if(dialog.open)error(e.name==='NotAllowedError'?'Выбор отменён или браузер не разрешил захват вкладки.':'Не удалось подключить вкладку. Проверьте разрешения браузера.')
    }finally{
      if(capture)stopTracks(capture)
      $('addBot').disabled=pick.disabled=video.disabled=$('botName').disabled=false
    }
  }

  // Match a stream only to the same sender's announcement, in either arrival order.
  function receive(peer,id,stream){
    if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))return
    const desc=peer.botInfo?.get(id)
    if(!desc){
      peer.pendingTabs??=new Map()
      peer.pendingTabs.set(id,stream)
      setTimeout(()=>peer.pendingTabs.delete(id),10000)
      return
    }
    if(peer.bots.has(id)||!stream.getAudioTracks().length)return
    const tracks=desc.screen?stream.getTracks():stream.getAudioTracks()
    const bot=create(peer,desc,new MediaStream(tracks))
    peer.bots.set(id,bot)
  }
  function sync(peer,list){
    const info=new Map()
    if(Array.isArray(list))for(const item of list){
      if(typeof item?.id!=='string'||!/^[a-f0-9-]{36}$/.test(item.id)||!clean(item.name))continue
      info.set(item.id,{id:item.id,name:clean(item.name),screen:item.screen===true,paused:item.paused===true})
    }
    peer.botInfo=info
    peer.bots??=new Map()
    for(const [id,bot] of peer.bots){
      const desc=info.get(id)
      if(!desc){
        destroy(bot)
        peer.bots.delete(id)
      }else if(desc.paused!==bot.paused){
        bot.paused=desc.paused
        paint(bot)
      }
    }
    for(const [id,stream] of peer.pendingTabs||[]){
      if(info.has(id)){
        peer.pendingTabs.delete(id)
        receive(peer,id,stream)
      }
    }
  }
  return {
    info:()=>Array.from(local.values(),({id,name,screen,paused})=>({id,name,screen,paused})),
    sync,receive,
    async join(peer){
      peer.publishReady=true
      for(const bot of [...local.values()])await publish(bot,peer)
    },
    drop(peer){
      if(!peer)return
      peer.publishReady=false
      peer.pendingTabs?.clear()
      for(const bot of peer.bots?.values()||[])destroy(bot)
      peer.bots?.clear()
    },
    close(){
      closed=true
      for(const bot of local.values())stop(bot)
    }
  }
}
