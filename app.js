import {arm,chime} from './controls.js'
import {setupDice,validRoll,rollText,renderRoll} from './dice.js'
import {setupBots} from './bots.js'
import {setupFiles} from './files.js'
import {cameraOptions,setupDevices,audioOptions,playRemote} from './devices.js'
import {layout,setupDisplay,addExpand,showVideo,collapse,capture} from './display.js'
import {addVolume,updateVolume,removeVolume,disposeAudio} from './volume.js'
import {addBadge,initMeters,syncMeter,removeMeter,watchQuality} from './quality.js'
let stopQuality
import {joinRoom,getRelaySockets} from 'trystero'
const $ = id=>document.getElementById(id)
const show = (el,visible)=>el.hidden=!visible
const make = (tag,cls,text)=>{
  const el=document.createElement(tag)
  el.className=cls
  if(text)el.textContent=text
  return el
}
let timer
function clearEntryError(){
  if(!$('enter').contains($('notice')))return
  $('notice').hidden=true
  document.body.append($('notice'))
  $('enter').querySelector('[aria-invalid]')?.removeAttribute('aria-invalid')
}
function entryError(id,text){
  clearEntryError()
  const field=$(id)
  field.after($('notice'))
  field.setAttribute('aria-invalid','true')
  field.focus()
  notice(text)
  $('notice').scrollIntoView({block:'nearest'})
}
$('enter').addEventListener('input',clearEntryError)
function notice(text){
  $('notice').textContent=text
  show($('notice'),true)
  clearTimeout(timer)
  if($('enter').contains($('notice')))return
  timer=setTimeout(()=>show($('notice'),false),6500)
}
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('')
const valid=k=>/^[a-f0-9]{48}$/.test(k||'')
const root=location.origin+location.pathname
import {coachLink} from './coach.js'
const gameCoach=coachLink(new URLSearchParams(location.search).get('coach')==='1',notice)
const token=location.hash.slice(1)
history.replaceState(null,'',root)
window.onhashchange=()=>location.reload()
const store='lobbychime:'
const decode=raw=>{
  if(valid(raw))return {key:raw,label:'Прежняя комната',legacy:true}
  // Keep the entire v2 prefix for the existing room and IndexedDB identifiers.
  const match=/^(v3|v2\.[2-6])\.([a-f0-9]{48})\.(.{1,600})$/.exec(raw)
  if(!match)return null
  try{
    const label=decodeURIComponent(match[3]).trim()
    if(!label||label.length>36||/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(label))return null
    return {key:match[2],prefix:match[1],label}
  }catch{return null}
}
function encode(r){
  return r.legacy?r.key:(r.prefix||'v3')+'.'+r.key+'.'+encodeURIComponent(r.label)
}
let selected,active,scope,currentRoomButton
function choose(mode,r){
  clearEntryError()
  selected=r
  const creating=mode==='create',pasting=mode==='paste'
  $('new').setAttribute('aria-pressed',String(creating))
  $('byLink').setAttribute('aria-pressed',String(!creating))
  show($('createFields'),creating)
  show($('linkFields'),pasting)
  $('label').required=creating
  $('link').required=pasting
  for(const button of $('recent').querySelectorAll('button:first-child')){
    if(mode==='saved'&&button===currentRoomButton)button.setAttribute('aria-current','true')
    else button.removeAttribute('aria-current')
  }
  $('title').textContent=r?r.label:creating?'Новая комната':'Вход по ссылке'
  $('intro').textContent=r?'Обладатели ссылки видят историю чата.':
    creating?'Доступ по приглашению. История чата хранится в браузере.':'Вставьте полную ссылку от участника комнаты.'
  $('join').textContent=creating?'Создать и войти':'Войти в комнату'
}
function list(){
  $('recent').replaceChildren()
  for(const id of Object.keys(localStorage).filter(k=>k.startsWith(store+'room:')).reverse()){
    const r=decode(localStorage.getItem(id))
    if(!r)continue
    const row=make('div','savedRow')
    const open=make('button','',r.label)
    open.onclick=()=>{currentRoomButton=open;choose('saved',r);$('nick').focus()}
    if(selected?.key===r.key){currentRoomButton=open;open.setAttribute('aria-current','true')}
    const forget=make('button','')
    forget.append($('devicesClose').firstElementChild.cloneNode(true))
    forget.title='Убрать из списка на этом устройстве'
    forget.setAttribute('aria-label',forget.title)
    forget.onclick=()=>{
      if(!confirm('Убрать комнату из списка? Для повторного входа понадобится ссылка. История останется в браузере.'))return
      localStorage.removeItem(id)
      if(selected?.key===r.key)choose('create')
      list()
    }
    row.append(open,forget)
    $('recent').append(row)
  }
}
$('new').onclick=()=>choose('create')
$('byLink').onclick=()=>choose('paste')
$('nick').value||=localStorage.getItem(store+'nick')||localStorage.metrTalkNick||''
if(valid(localStorage.metrTalkLastRoom)){
  const old=localStorage.metrTalkLastRoom
  localStorage.setItem(store+'room:'+old,old)
  localStorage.removeItem('metrTalkLastRoom')
}
list()
if(token){
  const r=decode(token)
  if(r)choose('invite',r)
  else{choose('paste');entryError('link','Ссылка повреждена. Попросите новое приглашение.')}
}else choose('create')
function selection(){
  if(selected)return selected
  if($('label').required){
    const label=$('label').value.trim()
    if(!label)return null
    return decode(encode({label,key:random()}))
  }
  try{
    const url=new URL($('link').value.trim())
    if(url.origin+url.pathname!==root)return null
    return decode(url.hash.slice(1))
  }catch{return null}
}
const people=new Map(), streams=new Map(), records=new Map()
let room,profile,chat,inventory,db,me
async function digest(input){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input))),b=>b.toString(16).padStart(2,'0')).join('')
}
const request=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
async function loadHistory(){
  const req=indexedDB.open('metr-'+scope,1)
  req.onupgradeneeded=()=>req.result.createObjectStore('messages',{keyPath:'id'})
  db=await request(req)
  const saved=await request(db.transaction('messages').objectStore('messages').getAll())
  for(const item of saved)records.set(item.id,item)
  renderChat()
}
const rendered=new Set()
function renderChat(live){
  const log=$('messages')
  log.querySelector(':scope > p')?.remove()
  if(!records.size)log.append(make('p','','Сообщения сохраняются в этом браузере и синхронизируются при встрече. Участники со ссылкой увидят историю.'))
  const sorted=[...records.values()].sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))
  // Insert only new messages. Rebuilding the log would restart active rolls.
  let next=log.firstElementChild
  for(const m of sorted){
    if(rendered.has(m.id)){
      next=next.nextElementSibling
      continue
    }
    const line=make('div','')
    line.append(make('b','',m.name+' · '+new Date(m.at).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})))
    if(validRoll(m.roll))renderRoll(line,m.roll,live?.has(m.id))
    else line.append(document.createTextNode(m.text))
    rendered.add(m.id)
    log.insertBefore(line,next)
  }
  log.scrollTop=log.scrollHeight
}
function receive(batch){
  if(!Array.isArray(batch)||batch.length>32)return
  let changed=false
  const live=new Set()
  for(const m of batch){
    if(!m||typeof m.id!=='string'||!valid(m.id)||records.has(m.id)||typeof m.text!=='string'||m.text.length>1500||
       typeof m.name!=='string'||m.name.length>28||!Number.isSafeInteger(m.at)||Math.abs(m.at)>8e15)continue
    const item={id:m.id,name:m.name,text:m.text,at:m.at}
    if(validRoll(m.roll)){
      item.roll={value:m.roll.value,options:m.roll.options}
      item.text=rollText(item.roll)
      if(m.live===true)live.add(item.id)
    }
    records.set(item.id,item)
    changed=true
    request(db.transaction('messages','readwrite').objectStore('messages').put(item)).catch(()=>notice('История не сохранена. Проверьте место в браузере.'))
  }
  if(changed){
    renderChat(live)
    unread()
  }
}
function unread(){
  if($('chatPanel').hidden){
      $('chatBtn').classList.add('unread')
      $('chatBtn').title='Открыть чат · новые сообщения'
      $('chatBtn').setAttribute('aria-label','Чат, есть новые сообщения')
  }
}
function send(action,data,target){
  return action.send(data,{target}).catch(()=>notice('Связь прервалась. История обновится при следующем подключении.'))
}
function tile(id,name,userId){
  const box=make('article',''),avatar=make('div','avatar'),caption=make('span','caption')
  const video=make('video','')
  video.autoplay=true;video.playsInline=true;video.muted=true;video.hidden=true
  box.append(avatar,video,caption)
  $('tiles').append(box)
  const peer={id,box,avatar,caption,video,name,media:new Map()}
  if(id!=='me')addVolume(peer,scope,userId||id)
  addExpand(peer)
  addBadge(peer)
  people.set(id,peer)
  paint(peer)
  return peer
}
function paint(p){
  updateVolume(p)
  syncMeter(p)
  p.caption.textContent=p.name+(p.id==='me'?' · вы':'')+(p.mic?'':' · без микр.')+(p.screen?' · экран':'')
  p.caption.title=p.caption.textContent
  showVideo(p)
}
function summary(){
  const online=Object.values(getRelaySockets()).some(s=>s.readyState===1)
  if(!navigator.onLine||restoring||rediscovery&&people.size===1){
    $('status').textContent=!navigator.onLine?'Нет сети · ждём подключения':'Восстанавливаем связь…'
    return
  }
  $('status').textContent=active.label+' · В сети: '+people.size+(people.size===1&&!online?' · поиск…':'')
}
const bots=setupBots({people,room:()=>restoring?null:room,self:()=>me,refresh,notify:notice,setMedia})
function info(){
  return {name:me.name,tabs:bots.info(),mic:streams.has('mic'),cam:streams.has('cam'),screen:streams.has('screen')}
}
function refresh(){
  Object.assign(me,info())
  paint(me)
  for(const k of ['mic','cam','screen']){
    $(k).setAttribute('aria-pressed',String(me[k]))
    $(k).title=(me[k]?'Выключить ':'Включить ')+({mic:'микрофон',cam:'камеру',screen:'демонстрацию экрана'})[k]
  }
  if(people.size>1)send(profile,info())
}
function setMedia(p,kind,stream){
  const old=p.media.get(kind)
  disposeAudio(old)
  p.media.set(kind,stream)
  if(p!==me&&stream.getAudioTracks().length){
    const audio=make('audio','')
    stream.audioEl=audio
    p.box.append(audio)
    audio.addEventListener('playblocked',()=>{notice('Нажмите на окно звонка, чтобы включить звук.')})
  }
}
function attach(p,kind,stream){
  setMedia(p,kind,stream)
  paint(p)
}
document.addEventListener('click',()=>document.querySelectorAll('audio').forEach(a=>{if(a.paused)void playRemote(a)}))
function stop(kind){
  const stream=streams.get(kind)
  if(!stream)return
  streams.delete(kind);me.media.delete(kind)
  stream.getTracks().forEach(t=>t.stop())
  if(kind==='mic')arm()
  if(!restoring)room.removeStream(stream)
  refresh()
}
let noise=localStorage.getItem(store+'noise')!=='off'
const supported=!!navigator.mediaDevices?.getSupportedConstraints().noiseSuppression
function showNoise(){
  $('noise').disabled=!supported
  $('noise').setAttribute('aria-pressed',String(noise&&supported))
  $('noise').title=supported?(noise?'Выключить':'Включить')+' шумоподавление':'Шумоподавление недоступно'
}
showNoise()
const voice=()=>({noiseSuppression:noise,echoCancellation:true,autoGainControl:true})
setupDevices({
  currentMic:()=>streams.get('mic'),changeMic:id=>changeDevice('mic',id),
  currentCamera:()=>streams.get('cam'),changeCamera:id=>changeDevice('cam',id),
  notify:notice
})
setupDisplay(()=>streams.get('screen'),()=>Object.values(room?.getPeers()||{}).map(p=>p.connection).filter(Boolean))
function watchCamera(stream,track){
  track.onended=()=>{
    if(streams.get('cam')!==stream)return
    stop('cam')
    notice('Камера отключена. Проверьте настройки видео.')
  }
}
function watchMic(stream,track){
  arm(track)
  track.onended=()=>{
    if(streams.get('mic')!==stream)return
    stop('mic')
    notice('Микрофон отключён. Проверьте настройки звука.')
  }
  if(supported&&track.getSettings().noiseSuppression!==noise){
    noise=track.getSettings().noiseSuppression===true
    showNoise()
    notice('Браузер изменил настройку шумоподавления.')
  }
}
async function changeDevice(kind,id){
  const stream=streams.get(kind)
  const old=stream.getTracks()[0]
  const audio=kind==='mic'
  $(kind).disabled=true
  if(audio)$('noise').disabled=true
  let next
  try{
    const replacement=await navigator.mediaDevices.getUserMedia(audio?{audio:audioOptions(voice(),id)}:{video:cameraOptions(id)})
    next=replacement.getTracks()[0]
    if(audio)next.enabled=!$('push').checked
    if(streams.get(kind)!==stream){next.stop();return}
    const session=room
    if(!restoring){
      try{await session.replaceTrack(old,next)}
      catch(e){
        await session.replaceTrack(next,old).catch(()=>{})
        throw e
      }
    }
    if(streams.get(kind)!==stream){next.stop();return}
    old.onended=null
    stream.addTrack(next)
    stream.removeTrack(old)
    old.stop()
    if(audio)watchMic(stream,next)
    else watchCamera(stream,next)
    paint(me)
  }catch(e){
    if(next&&!stream.getTracks().includes(next))next.stop()
    throw e
  }finally{
    $(kind).disabled=false
    if(audio)showNoise()
  }
}
$('noise').onclick=async()=>{
  noise=!noise
  const track=streams.get('mic')?.getAudioTracks()[0]
  try{
    if(track){
      await track.applyConstraints(voice()).catch(()=>{})
      if(track.getSettings().noiseSuppression!==noise){
        // Some Chromium devices latch DSP settings when capture starts.
        $('noise').disabled=true
        stop('mic')
        await toggle('mic')
        showNoise()
      }
    }
    localStorage.setItem(store+'noise',noise?'on':'off')
  }catch{
    noise=track?.getSettings().noiseSuppression??!noise
    notice('Браузер не смог переключить шумоподавление.')
  }
  showNoise()
}
async function toggle(kind){
  if(streams.has(kind))return stop(kind)
  $(kind).disabled=true
  try{
    const stream=kind==='screen'?await capture():
      await navigator.mediaDevices.getUserMedia({video:kind==='cam'?cameraOptions():false,audio:kind==='mic'?audioOptions(voice()):false})
    streams.set(kind,stream)
    if(kind==='mic')watchMic(stream,stream.getAudioTracks()[0])
    else if(kind==='cam')watchCamera(stream,stream.getVideoTracks()[0])
    else stream.getVideoTracks()[0].onended=()=>{if(streams.get(kind)===stream)stop(kind)}
    attach(me,kind,stream)
    refresh()
    if(people.size>1&&!restoring)await room.addStream(stream,{metadata:{kind}})
  }catch(e){
    if(streams.has(kind))stop(kind)
    if(kind==='screen'&&e.name==='NotAllowedError')return
    notice(e.name==='NotAllowedError'?'Доступ не предоставлен. Проверьте разрешения сайта.':kind==='mic'?'Не удалось включить микрофон. Выберите устройство в настройках звука.':kind==='cam'?'Проверьте камеру в настройках видео.':'Не удалось запустить демонстрацию.')
  }finally{$(kind).disabled=false}
}
for(const k of ['mic','cam','screen'])$(k).onclick=async()=>{
  await toggle(k)
  if(k==='mic')chime(streams.has('mic')?'on':'off')
}

let rediscovery=0,disconnectFiles,restoring=false,left=false,monitorId,retryId,failedSince,wait=2000
function connect(){
  const key=active.key
  return joinRoom({appId:active.legacy?'metrdev-metrtalk-v1':'lobbychime-v2',password:key,
      relayConfig:{urls:['wss://relay.ditto.pub','wss://relay.nostrhub.fr','wss://relay.primal.net','wss://relay.snort.social'],redundancy:4}},scope)
}
function drop(id){
  const peer=people.get(id)
  collapse(peer)
  removeVolume(peer)
  removeMeter(peer)
  bots.drop(peer)
  disconnectFiles?.(id)
  peer?.box.remove()
  people.delete(id)
  layout()
}
function connected(){
  return Object.values(room.getPeers()).some(p=>!p.direct||p.connection?.connectionState==='connected')
}
function retry(delay){
  clearTimeout(retryId)
  retryId=setTimeout(recover,delay)
}
async function recover(){
  if(left||!navigator.onLine||!me)return
  if(!restoring&&connected()){rediscovery=0;summary();return}
  restoring=true
  summary()
  try{
    stopQuality?.(true)
    stopQuality=null
    for(const id of people.keys())if(id!=='me')drop(id)
    gameCoach.stop?.()
    await room.leave()
    if(left)return
    room=connect()
    bind()
    stopQuality=watchQuality(room,people,me)
    failedSince=null
    restoring=false
    // A relay being online does not mean the other browser has seen us yet.
    if(rediscovery>0)retry(rediscovery--===2?10000:18000)
    wait=2000
    summary()
  }catch{
    retry(wait)
    wait=Math.min(wait*2,30000)
  }
}
function monitor(){
  summary()
  if(left||restoring||!navigator.onLine)return
  const relays=Object.values(getRelaySockets()).some(s=>s.readyState===1)
  if(connected()||people.size===1&&relays)failedSince=null
  else{
    failedSince??=Date.now()
    if(Date.now()-failedSince>20000)void recover()
  }
}
window.addEventListener('offline',()=>{
  if(!me||left)return
  clearTimeout(retryId)
  rediscovery=people.size>1?2:0
  summary()
})
window.addEventListener('online',()=>{if(me&&!left){summary();retry(1200)}})
function bind(){
  const session=room
  gameCoach.bind?.(room,people,active.label)
  disconnectFiles=setupFiles(room,people,notice,unread)
  profile=room.makeAction('profile')
  chat=room.makeAction('history')
  inventory=room.makeAction('known')
  profile.onMessage((data,{peerId})=>{
    if(session!==room)return
    const p=people.get(peerId)
    if(!p||typeof data?.name!=='string')return
    p.ready=true
    p.name=data.name.slice(0,28)
    bots.sync(p,data.tabs)
    for(const k of ['mic','cam','screen']){
      p[k]=data[k]===true
      if(!p[k]){
        disposeAudio(p.media.get(k))
        p.media.delete(k)
      }
    }
    paint(p)
  })
  inventory.onMessage(async(ids,{peerId})=>{
    if(session!==room||!people.has(peerId)||!Array.isArray(ids))return
    const known=new Set(ids)
    const missing=[...records.values()].filter(m=>!known.has(m.id))
    for(let i=0;session===room&&i<missing.length;i+=24)await send(chat,missing.slice(i,i+24),peerId)
  })
  chat.onMessage((data,{peerId})=>{if(people.has(peerId))receive(data)})
  room.onPeerJoin(async({peerId,userId})=>{
    if(people.has(peerId))return
    if(room!==session||restoring||left)return
    clearTimeout(retryId)
    rediscovery=0
    tile(peerId,'Участник',userId)
    chime('join')
    if(people.size===7)notice('В большом звонке видео может замедлять связь. При необходимости выключите камеры.')
    summary()
    send(profile,info(),peerId)
    send(inventory,[...records.keys()],peerId)
    // Stagger initial offers when both peers already publish audio or video.
    const peer=people.get(peerId)
    if((await room.getSelf()).peerId>peerId){
      const deadline=performance.now()+3000
      while(people.get(peerId)===peer&&performance.now()<deadline){
        if(peer.ready&&['mic','cam','screen'].every(k=>!peer[k]||peer.media.has(k))&&peer.bots.size===peer.botInfo.size)break
        await new Promise(resolve=>setTimeout(resolve,50))
      }
    }
    if(people.get(peerId)!==peer)return
    for(const [kind,stream] of streams){
      try{await room.addStream(stream,{target:peerId,metadata:{kind}})}
      catch{notice('Не удалось передать поток. Выключите и включите его снова.')}
    }
    if(session===room&&people.get(peerId)===peer)await bots.join(peer)
  })
  room.onPeerStream((stream,{peerId,metadata})=>{
    if(session!==room)return
    const p=people.get(peerId)
    if(p&&metadata?.kind==='tab')return bots.receive(p,metadata.id,stream)
    if(p&&['mic','cam','screen'].includes(metadata?.kind))attach(p,metadata.kind,stream)
  })
  room.onPeerLeave(({peerId})=>{
    if(room!==session||!people.has(peerId))return
    gameCoach.drop?.(peerId)
    drop(peerId)
    if(!restoring&&!left)chime('leave')
    summary()
  })
  room.onError(e=>{console.warn('Room',e.code);if(e.code?.includes('full'))notice('Участник использует прежнюю версию. Попросите его обновить страницу.')})
}
$('enter').onsubmit=async e=>{
  e.preventDefault()
  const name=$('nick').value.trim()
  active=selection()
  if(!name)return entryError('nick','Введите псевдоним.')
  if(!active)return $('label').required?entryError('label','Проверьте название комнаты.'):
    entryError('link','Ссылка не подходит. Вставьте полное приглашение в LobbyChime.')
  clearEntryError()
  const startMic=$('entryMic').checked
  $('join').disabled=true
  try{
    const key=active.key
    scope=await digest(encode(active))
    initMeters()
    await loadHistory()
    room=connect()
    localStorage.setItem(store+'nick',name)
    localStorage.setItem(store+'room:'+key,encode(active))
    $('link').value=''
    me=tile('me',name)
    refresh()
    bind()
    stopQuality=watchQuality(room,people,me)
    show($('lobby'),false);show($('room'),true);show($('addBot'),true)
    if(startMic)void toggle('mic')
    summary()
    monitorId=setInterval(monitor,2000)
    setTimeout(()=>{if(people.size===1&&navigator.onLine&&!restoring&&!rediscovery)notice('Пока вы одни. Если друг уже здесь, сверьте ссылку и проверьте доступность WebRTC.')},25000)
  }catch(err){
    console.error(err.name)
    $('join').disabled=false
    notice('Не удалось открыть комнату. Проверьте доступ браузера к хранилищу.')
  }
}
$('invite').onclick=async()=>{
  const invite=root+'#'+encode(active)
  try{await navigator.clipboard.writeText(invite);notice('Ссылка скопирована. Она открывает доступ и к истории чата.')}
  catch{prompt('Скопируйте приватную ссылку комнаты и чата',invite)}
}
function post(text,roll){
  const item={name:me.name,text,at:Date.now(),id:random()}
  if(roll)Object.assign(item,{roll,live:true})
  const batch=[item]
  receive(batch)
  if(people.size>1)send(chat,batch)
}
const dice=setupDice(post)
$('send').onsubmit=e=>{
  e.preventDefault()
  const text=$('msg').value.trim()
  if(!text)return
  if(/^🎲\uFE0F?$/.test(text))dice.roll()
  else post(text)
  $('msg').value=''
}
const side=document.querySelector('aside')
$('chatBtn').onclick=()=>{
  dice.hide()
  side.hidden=!side.hidden
  $('chatBtn').classList.remove('unread')
  $('chatBtn').setAttribute('aria-label','Чат')
  $('chatBtn').setAttribute('aria-expanded',String(!side.hidden))
  $('chatBtn').title=side.hidden?'Открыть чат':'Закрыть чат'
  if(!side.hidden){$('msg').focus();$('messages').scrollTop=$('messages').scrollHeight}
  else $('chatBtn').focus()
}
$('close').onclick=()=>$('chatBtn').click()
document.onkeydown=e=>{if(e.key==='Escape'&&!document.querySelector('dialog[open]')&&!side.hidden)$('close').click()}
function leave(){
  gameCoach.stop?.()
  left=true
  bots.close()
  clearInterval(monitorId)
  clearTimeout(retryId)
  arm()
  people.forEach(removeVolume)
  stopQuality?.()
  streams.forEach(s=>s.getTracks().forEach(t=>t.stop()))
  return room?.leave()
}
$('leave').onclick=async()=>{
  try{await Promise.race([leave(),new Promise(r=>setTimeout(r,500))])}finally{location.reload()}
}
window.onpagehide=leave
