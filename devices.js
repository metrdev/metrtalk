const $=id=>document.getElementById(id)
const devices=navigator.mediaDevices
const panel=$('devices'),input=$('audioinput'),output=$('audiooutput')
const canRoute=typeof HTMLMediaElement.prototype.setSinkId==='function'
const key=kind=>'lobbychime:device:'+kind
const selected={audioinput:localStorage.getItem(key(input.id))||'',audiooutput:canRoute&&localStorage.getItem(key(output.id))||''}
let currentMic,changeMic,notify,version=0,busy=false,preview,tone
const defaultHint='Настройки применяются сразу и сохраняются в этом браузере.'
const fallback='Браузер использует системный выход. Сменить его можно в настройках звука системы.'
const missingOutput='Выход недоступен. Выберите другое устройство в настройках звука.'
function message(text,error=false){
  $('deviceMessage').textContent=text
  $('deviceMessage').classList.toggle('error',error)
}
function remember(el,id){
  selected[el.id]=id
  try{localStorage.setItem(key(el.id),id)}catch{message('Настройка действует до перезагрузки страницы.',true)}
}
export function audioOptions(base,id=selected.audioinput){
  return id?{...base,deviceId:{exact:id}}:base
}
async function route(audio,id){
  if(canRoute&&audio.sinkId!==id)await audio.setSinkId(id)
}
export async function playRemote(audio){
  try{
    // Do not play even the first syllable through the default speakers.
    let id
    do{
      id=selected.audiooutput
      await route(audio,id)
    }while(id!==selected.audiooutput)
    if(audio.isConnected&&audio.srcObject)await audio.play()
  }catch(e){
    if(!audio.isConnected||e.name==='AbortError')return
    if(canRoute&&audio.sinkId!==selected.audiooutput)notify(missingOutput)
    else audio.dispatchEvent(new Event('playblocked'))
  }
}
function stopPreview(){
  preview?.()
  preview=null
  $('tryMic').textContent='Проверить микрофон'
  $('micLevel').value=0
}
function stopTone(){tone?.();tone=null}
function enable(){
  input.disabled=busy||$('mic').disabled
  output.disabled=busy||!canRoute
  for(const id of ['allowDevices','tryMic','tryOutput','pickOutput'])$(id).disabled=busy
}
async function run(action){
  if(busy)return
  busy=true
  enable()
  const token=++version
  stopPreview()
  stopTone()
  message('Подключение…')
  try{
    await action(token)
    if(panel.open)await refreshList()
  }catch(e){
    message(e.name==='NotAllowedError'?'Нет разрешения. Проверьте доступ сайта к устройствам.':
      'Устройство не удалось подключить. Проверьте его и выберите снова.',true)
    input.value=selected.audioinput
    output.value=selected.audiooutput
  }finally{busy=false;enable()}
}
async function refreshList(token=version){
  const list=await devices.enumerateDevices()
  if(!panel.open||token!==version)return
  const allowed=list.some(d=>d.kind==='audioinput'&&d.label)
  $('access').hidden=allowed||!!currentMic()
  $('pickOutput').hidden=!canRoute||!devices.selectAudioOutput
  let missing=false
  for(const el of [input,output]){
    const id=selected[el.id]
    const entries=list.filter(d=>d.kind===el.id&&d.deviceId&&d.deviceId!=='default')
    el.replaceChildren(new Option('Системное устройство',''))
    for(const [i,d] of entries.entries()){
      const name=d.label||((el===input?'Микрофон ':'Выход ')+(i+1))
      el.add(new Option(name,d.deviceId))
    }
    if(id&&!entries.some(d=>d.deviceId===id)){
      const unavailable=new Option('Сохранённое устройство недоступно',id)
      unavailable.disabled=true
      el.add(unavailable)
      missing=true
    }
    el.value=id
  }
  if(missing)message('Проверьте разрешения или выберите другое устройство.',true)
  else if(preview)message(currentMic()?'Идёт разговор. Измеряется ваш активный микрофон.':'Проверка только у вас. Звук не передаётся в комнату.')
  else message(canRoute?defaultHint:fallback)
}
function open(){
  input.replaceChildren()
  output.replaceChildren()
  panel.showModal()
  enable()
  message('Ищем устройства…')
  refreshList().catch(()=>message('Не удалось получить список устройств.',true))
}
async function setOutput(id){
  const before=selected.audiooutput
  await route(new Audio(),id)
  const players=[...document.querySelectorAll('article audio')]
  const results=await Promise.allSettled(players.map(el=>route(el,id)))
  if(results.some(r=>r.status==='rejected')){
    await Promise.allSettled(players.map(el=>route(el,before)))
    throw Error('output')
  }
  remember(output,id)
  for(const el of document.querySelectorAll('article audio')){
    if(el.paused||el.sinkId!==id)void playRemote(el)
  }
}
async function testMic(token){
  const live=currentMic()
  const stream=live||await devices.getUserMedia({audio:audioOptions({})})
  const release=()=>{if(!live)stream.getTracks().forEach(t=>t.stop())}
  if(token!==version||!panel.open){release();return}
  let ctx,frame,timeout
  try{
    ctx=new AudioContext()
    await ctx.resume()
    if(token!==version||!panel.open){release();await ctx.close();return}
    const analyser=ctx.createAnalyser()
    ctx.createMediaStreamSource(stream).connect(analyser)
    const samples=new Float32Array(analyser.fftSize)
    const tick=()=>{
      analyser.getFloatTimeDomainData(samples)
      let sum=0
      for(const value of samples)sum+=value*value
      $('micLevel').value=Math.max(0,1+Math.log10(sum/samples.length)/6)
      frame=requestAnimationFrame(tick)
    }
    tick()
    timeout=setTimeout(()=>{stopPreview();message('Проверка завершена.')},10000)
    preview=()=>{clearTimeout(timeout);cancelAnimationFrame(frame);release();ctx.close().catch(()=>{})}
    $('tryMic').textContent='Остановить проверку'
  }catch(e){release();ctx?.close();throw e}
}
async function testOutput(token){
  const audio=new Audio()
  await route(audio,selected.audiooutput)
  if(token!==version||!panel.open)return
  const ctx=new AudioContext()
  const out=ctx.createMediaStreamDestination(),osc=ctx.createOscillator(),gain=ctx.createGain()
  osc.connect(gain).connect(out)
  audio.srcObject=out.stream
  const done=()=>{
    audio.pause()
    audio.srcObject=null
    out.stream.getTracks().forEach(t=>t.stop())
    ctx.close().catch(()=>{})
  }
  tone=done
  try{
    await ctx.resume()
    if(tone!==done)return
    await audio.play()
    if(tone!==done)return
    const t=ctx.currentTime
    osc.frequency.value=523
    osc.frequency.setValueAtTime(659,t+.28)
    gain.gain.setValueAtTime(0,t)
    gain.gain.linearRampToValueAtTime(.055,t+.025)
    gain.gain.linearRampToValueAtTime(0,t+.65)
    osc.start(t)
    osc.stop(t+.7)
    setTimeout(()=>{if(tone===done)stopTone()},1000)
  }catch(e){if(tone===done)stopTone();throw e}
}
export function setupDevices(options){
  currentMic=options.currentMic
  changeMic=options.changeMic
  notify=options.notify
  new MutationObserver(enable).observe($('mic'),{attributes:true,attributeFilter:['disabled']})
  $('entrySound').onclick=$('callSound').onclick=open
  $('devicesClose').onclick=$('devicesDone').onclick=()=>panel.close()
  panel.onclick=e=>{if(e.target===panel)panel.close()}
  panel.onclose=()=>{version++;stopPreview();stopTone()}
  window.addEventListener('pagehide',()=>{version++;stopPreview();stopTone()})
  $('allowDevices').onclick=()=>run(async()=>{
    const s=await devices.getUserMedia({audio:true})
    s.getTracks().forEach(t=>t.stop())
  })
  input.onchange=()=>run(async()=>{
    const id=input.value
    if(currentMic())await changeMic(id)
    remember(input,id)
  })
  output.onchange=()=>run(()=>setOutput(output.value))
  $('pickOutput').onclick=()=>run(async()=>setOutput((await devices.selectAudioOutput()).deviceId))
  $('tryMic').onclick=()=>preview?(stopPreview(),message('Проверка завершена.')):run(testMic)
  $('tryOutput').onclick=()=>run(testOutput)
  devices?.addEventListener('devicechange',async()=>{
    if(panel.open&&!busy)await refreshList().catch(()=>{})
    if(selected.audiooutput){
      const list=await devices.enumerateDevices().catch(()=>null)
      if(list&&!list.some(d=>d.kind==='audiooutput'&&d.deviceId===selected.audiooutput))notify(missingOutput)
    }
  })
}
