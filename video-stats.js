import {preferMotion} from './display.js'

function sample(row,previous,out){
  if(!row)return
  const dt=row.id===previous?.id?(row.timestamp-previous.timestamp)/1000:0
  const bytes=out?row.bytesSent:row.bytesReceived
  const frames=out?row.framesEncoded:row.framesDecoded
  return {id:row.id,timestamp:row.timestamp,bytes,frames,
    fps:dt>0?Math.round((frames-previous.frames)/dt):row.framesPerSecond,
    kbps:dt>0?Math.round((bytes-previous.bytes)*.008/dt):null,
    width:row.frameWidth,height:row.frameHeight,dropped:row.framesDropped,freezes:row.freezeCount}
}
const limit={none:'нет',cpu:'процессор',bandwidth:'сеть',other:'другое'}
export function monitor(room,people){
  const telemetry=room.makeAction('screen-fps')
  telemetry.onMessage((data,{peerId})=>{
    const p=people.get(peerId)
    if(!p?.screen||!data)return
    p.remoteDisplay={time:performance.now(),capture:data.capture,sent:data.sent,reason:data.reason}
  })
  return (pc,p,me,stats,find)=>{
    p.rxVideo=p.screen?sample(find(false,p,'video'),p.rxVideo,false):null
    if(!p.screen)p.remoteDisplay=null
    if(!me.screen){p.txVideo=null;return}
    const track=me.media.get('screen')?.getVideoTracks()[0]
    preferMotion(pc,track)
    const row=find(true,me,'video')
    p.txVideo=sample(row,p.txVideo,true)
    if(!row)return
    const source=stats.get(row.mediaSourceId)
    const report={capture:source?.framesPerSecond??null,sent:p.txVideo?.fps??null,reason:row.qualityLimitationReason||'unknown'}
    p.txVideo.report=report
    // Only the three display metrics, sent to this viewer over the room data channel.
    telemetry.send(report,{target:p.id}).catch(()=>{})
  }
}
function number(v){return Number.isFinite(v)&&v>=0?Math.round(v):'—'}
function describe(v){
  return [v.width&&v.height?number(v.width)+'×'+number(v.height):'—',number(v.fps)+' FPS',number(v.kbps)+' кбит/с'].join(' · ')
}
function pipeline(report){
  if(!report)return 'Ждём данные отправителя…'
  return 'Захват '+number(report.capture)+' FPS · отправка '+number(report.sent)+' FPS · ограничение: '+(Object.hasOwn(limit,report.reason)?limit[report.reason]:'—')
}
export function displayStats(p){
  const root=document.getElementById('displayStats')
  root.hidden=!(p.rxVideo||p.txVideo)
  const lines=[]
  if(p.rxVideo){
    lines.push('Входящая демонстрация',describe(p.rxVideo),
      pipeline(performance.now()-p.remoteDisplay?.time<6500?p.remoteDisplay:null),
      'Пропущено кадров: '+number(p.rxVideo.dropped)+' · зависаний: '+number(p.rxVideo.freezes))
  }
  if(p.txVideo)lines.push('Ваша демонстрация',describe(p.txVideo),pipeline(p.txVideo.report))
  root.textContent=lines.join('\n')
}
