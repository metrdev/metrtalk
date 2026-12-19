import {monitor,displayStats} from './video-stats.js'
// All measurements stay in the local browser. Only microphone streams reach the analyser.
const $=id=>document.getElementById(id)
const panel=$('quality')
const finite=Number.isFinite
const ms=x=>finite(x)?Math.round(1000*x)+' мс':'—'
const percent=x=>finite(x)?(100*x).toFixed(1).replace('.',',')+' %':'—'
const rate=x=>finite(x)?Math.round(x/1000)+' кбит/с':'—'
let context,selected,interval
const meters=new Map()
export const playbackContext=()=>context

function bars(){
  const el=document.createElement('span')
  el.className='signal'
  el.ariaHidden='true'
  for(let i=0;i<4;i++)el.append(document.createElement('i'))
  return el
}
export function addBadge(p){
  const button=document.createElement('button')
  button.className='qualityButton'
  button.setAttribute('aria-haspopup','dialog')
  p.signal=bars()
  p.reading=document.createElement('span')
  button.append(p.signal,p.reading)
  button.onclick=()=>{
    selected=p
    render(p)
    panel.showModal()
  }
  p.badge=button
  p.box.append(button)
  updateBadge(p)
}
panel.onclose=()=>{selected=null}
$('qualityClose').onclick=()=>panel.close()
panel.onclick=e=>{if(e.target===panel)panel.close()}

function updateBadge(p){
  const own=p.id==='me'
  const q=p.stats
  const label=own?'Уровень микрофона':'Качество связи'
  p.badge.title=label+' · '+p.name
  p.badge.setAttribute('aria-label',p.badge.title)
  p.reading.textContent=own?'Микр.':q?.problem?'! '+ms(q.rtt):ms(q?.rtt)
  if(!own)p.signal.dataset.level=q?.level||0
  if(p===selected)render(p)
}
export function initMeters(){
  if(!window.AudioContext)return
  try{context??=new AudioContext()}catch{return}
  context.resume().catch(()=>{})
}
document.addEventListener('click',()=>{if(context?.state==='suspended')context.resume().catch(()=>{})})
function resetMeter(p){
  meters.get(p)?.source.disconnect()
  meters.delete(p)
  p.db=null
  p.box.classList.remove('talking')
  p.avatar.classList.remove('speaking')
  if(p.id==='me')p.signal.dataset.level=0
  if(!meters.size){clearInterval(interval);interval=null}
}
export function syncMeter(p){
  const stream=p.media.get('mic')
  const track=stream?.getAudioTracks()[0]
  if(!p.mic||!track||track.readyState==='ended'){
    resetMeter(p)
  }else if(context&&meters.get(p)?.track!==track){
    resetMeter(p)
    try{
      const source=context.createMediaStreamSource(stream)
      const analyser=context.createAnalyser()
      analyser.fftSize=2048
      source.connect(analyser)
      meters.set(p,{source,track,analyser,data:new Float32Array(analyser.fftSize),until:0})
      interval??=setInterval(measure,60)
    }catch{resetMeter(p)}
  }
  updateBadge(p)
}
function measure(){
  const now=performance.now()
  for(const [p,m] of meters){
    if(m.track.readyState==='ended'){resetMeter(p);continue}
    const live=m.track.enabled&&!m.track.muted&&context.state==='running'
    let sum=0
    if(live){
      m.analyser.getFloatTimeDomainData(m.data)
      for(let i=0;i<m.data.length;i++)sum+=m.data[i]*m.data[i]
    }
    p.db=live?Math.max(-90,10*Math.log10(sum/m.data.length)):null
    if(live&&p.db>-42)m.until=now+340
    p.box.classList.toggle('talking',live&&now<m.until)
    p.avatar.classList.toggle('speaking',live&&now<m.until)
    if(p.id==='me')p.signal.dataset.level=live?Math.min(4,Math.max(0,Math.ceil((p.db+54)/10))):0
    if(selected===p)renderLevel(p)
  }
}
export function removeMeter(p){
  if(!p)return
  if(selected===p)panel.close()
  resetMeter(p)
}
function renderLevel(p){
  const level=$('voiceLevel')
  level.value=finite(p.db)?Math.max(0,p.db+60):0
  level.style.setProperty('--fill',level.value/level.max*100+'%')
  $('volume').textContent=!p.mic?'Выключен':!finite(p.db)?'Нет сигнала':p.db<=-90?'Тишина':Math.round(p.db)+' дБFS'
}
function render(p){
  const own=p.id==='me', q=p.stats
  $('qualityName').textContent=p.name+(own?' · вы':'')
  $('network').hidden=own
  $('levelTitle').textContent=own?'Ваш микрофон':'Микрофон участника'
  renderLevel(p)
  const audio=p.media.get('mic')?.audioEl
  $('playState').textContent=!p.mic?'Микрофон выключен':audio?.muted?'Вы отключили звук этого участника у себя':!p.media.has('mic')?'Ожидание звука…':audio?.paused?'Браузер приостановил звук. Нажмите на окно звонка.':own?'Уровень звука после обработки микрофона':'Уровень звука на этом устройстве до регулировки громкости'
  displayStats(p)
  if(own)return
  $('rating').textContent=q?.problem||['Ждём данные','Плохая связь','Нестабильно','Хорошая связь','Отличная связь'][q?.level||0]
  $('rating').dataset.level=q?.level||0
  $('latency').textContent=ms(q?.rtt)
  for(const dir of ['in','out']){
    const s=q?.[dir]
    $(dir+'Loss').textContent=percent(s?.loss)
    $(dir+'Jitter').textContent=ms(s?.jitter)
    $(dir+'Rate').textContent=rate(s?.rate)
    $(dir+'State').textContent=!s?.on?'Микрофон выключен':s.stalled?'Нет пакетов':!finite(s.rate)?'Измеряем…':dir==='out'&&!s.report?'Ждём отчёт':dir==='out'?'Есть отчёт':'Принимаем'
  }
}
function score(value,good,fair,bad){
  return value>=bad?1:value>=fair?2:value>=good?3:4
}
function metric(row,previous,report,on,outbound){
  if(!on||!row)return {on}
  const dt=previous?.id===row.id?(row.timestamp-previous.timestamp)/1000:0
  const bytes=outbound?'bytesSent':'bytesReceived'
  const rate=dt>0?Math.max(0,(row[bytes]-previous[bytes])*8/dt):null
  const silent=rate===0?(previous.silent||0)+dt:0
  let loss
  if(outbound){
    if(finite(report?.fractionLost))loss=Math.max(0,report.fractionLost)
  }else if(dt>0){
    const lost=Math.max(0,row.packetsLost-previous.packetsLost)
    const received=row.packetsReceived-previous.packetsReceived
    if(received+lost>0)loss=lost/(received+lost)
  }
  return {on,rate,loss,jitter:outbound?report?.jitter:row.jitter,report:!!report,stalled:silent>=4,
    sample:{id:row.id,timestamp:row.timestamp,[bytes]:row[bytes],packetsLost:row.packetsLost,packetsReceived:row.packetsReceived,silent}}
}
async function inspect(pc,p,me,video){
  if(p.checking)return
  p.checking=true
  try{
    const stats=await pc.getStats()
    const rows=[...stats.values()]
    const pair=stats.get(rows.find(s=>s.type==='transport'&&s.selectedCandidatePairId)?.selectedCandidatePairId)
    const trans=pc.getTransceivers()
    // Screen audio must not affect voice metrics. Use MID if track identifiers aren't exposed.
    const find=(out,x,kind='audio')=>{
      const id=kind==='audio'?x.media.get('mic')?.getAudioTracks()[0]?.id:x.media.get('screen')?.getVideoTracks()[0]?.id
      if(!id)return
      const mid=trans.find(t=>t[out?'sender':'receiver'].track?.id===id)?.mid
      return rows.find(s=>s.type===(out?'outbound-rtp':'inbound-rtp')&&s.kind===kind&&
        ((out?stats.get(s.mediaSourceId)?.trackIdentifier:s.trackIdentifier)===id||(mid!=null&&s.mid===mid)))
    }
    video(pc,p,me,stats,find)
    const incoming=find(false,p),outgoing=find(true,me)
    let report=outgoing&&(stats.get(outgoing.remoteId)||rows.find(s=>s.type==='remote-inbound-rtp'&&s.localId===outgoing.id))
    if(report&&outgoing.timestamp-report.timestamp>10000)report=null
    const rx=metric(incoming,p.stats?.in.sample,null,p.mic,false)
    const tx=metric(outgoing,p.stats?.out.sample,report,me.mic,true)
    const rtt=pair?.currentRoundTripTime??report?.roundTripTime
    const scores=[]
    if(finite(rtt))scores.push(score(rtt,.10,.20,.40))
    for(const s of [rx,tx]){
      if(s.stalled)scores.push(1)
      if(finite(s.loss))scores.push(score(s.loss,.01,.03,.08))
      if(finite(s.jitter))scores.push(score(s.jitter,.02,.04,.08))
    }
    if(['disconnected','failed'].includes(pc.connectionState))scores.push(1)
    const mic=p.media.get('mic')
    const missing=p.mic&&!incoming
    if(!missing)p.missingSince=null
    else p.missingSince??=performance.now()
    const problem=pc.connectionState==='disconnected'||pc.connectionState==='failed'?'Связь прервана':
      p.mic&&mic?.audioEl?.paused?'Звук на паузе':
      rx.stalled||(missing&&performance.now()-p.missingSince>4000)?'Звук не поступает':
      tx.stalled?'Звук не отправляется':null
    p.stats={in:rx,out:tx,rtt,problem,level:problem?1:scores.length?Math.min(...scores):0}
  }catch{p.stats=null}
  finally{p.checking=false;updateBadge(p)}
}
export function watchQuality(room,people,me){
  const video=monitor(room,people)
  const poll=()=>{
    for(const [id,peer] of Object.entries(room.getPeers())){
      const p=people.get(id)
      if(p&&peer.connection)inspect(peer.connection,p,me,video)
    }
  }
  const task=setInterval(poll,1500)
  return reconnecting=>{
    clearInterval(task)
    if(reconnecting)return
    people.forEach(removeMeter)
    context?.close().catch(()=>{})
  }
}
