const $=id=>document.getElementById(id)
const tray=$('transfers'),file=$('file'),offer=$('offer'),recipient=$('recipient')
const max=25*1024*1024
const label=f=>f.name+' · '+(f.size<1048576?Math.ceil(f.size/1024)+' КБ':(f.size/1048576).toFixed(1)+' МБ')
const safe=name=>name.replace(/[\\/\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'_').slice(0,200)
export function setupFiles(room,people,notice,unread){
  const control=room.makeAction('file-offer'),payload=room.makeAction('file-data')
  const jobs=new Map()
  const send=(peerId,msg)=>control.send(msg,{target:peerId})
  const peers=()=>[...people.values()].filter(p=>p.id!=='me')
  const lookup=(peerId,id)=>{
    const task=jobs.get(peerId)
    return task?.id===id?task:null
  }
  let pending
  $('attach').onclick=()=>{
    if(!peers().length)return notice('Чтобы отправить файл, дождитесь собеседника.')
    file.value=''
    file.click()
  }
  file.onchange=()=>{
    pending=file.files[0]
    if(!pending)return
    if(!pending.size||pending.size>max)return notice('Выберите непустой файл до 25 МБ.')
    recipient.replaceChildren()
    const targets=peers()
    if(!targets.length)return notice('Собеседник вышел из комнаты.')
    if(targets.length>1)recipient.add(new Option('Выберите участника',''))
    for(const peer of targets)recipient.add(new Option(peer.name,peer.id))
    $('filename').textContent=label(pending)
    offer.returnValue=''
    offer.showModal()
  }
  offer.onclose=()=>{
    const f=pending
    pending=null
    file.value=''
    if(offer.returnValue!=='send'||!f)return
    const to=recipient.value
    if(!people.has(to))return notice('Получатель вышел из комнаты.')
    if(jobs.has(to))return notice('Сначала завершите предыдущую передачу с этим участником.')
    const msg={id:crypto.randomUUID(),name:safe(f.name),size:f.size,type:'offer'}
    const task=card(to,msg,f)
    send(to,msg).catch(()=>task.end('Отправка не удалась'))
  }
  function card(peerId,msg,source){
    const row=document.createElement('section'),title=document.createElement('b'),status=document.createElement('p'),buttons=document.createElement('div')
    title.textContent=(source?'Кому · ':'От кого · ')+people.get(peerId).name
    const name=document.createElement('span')
    name.dir='auto'
    name.textContent=label(msg)
    row.append(title,name,status,buttons)
    tray.append(row)
    tray.hidden=false
    tray.scrollTop=tray.scrollHeight
    const abort=new AbortController()
    const button=(text,action)=>{
      const btn=document.createElement('button')
      btn.textContent=text
      btn.onclick=action
      buttons.append(btn)
    }
    const dismiss=()=>{
      if(task.url)URL.revokeObjectURL(task.url)
      row.remove()
      tray.hidden=!tray.childElementCount
    }
    const reply=type=>send(peerId,{type,id:msg.id}).catch(()=>{})
    const task={id:msg.id,source,size:msg.size,abort,reply,phase:'waiting',
      progress:n=>{if(task.phase==='transfer')status.textContent='Передача · '+Math.round(n*100)+' %'},
      end:(text,bytes)=>{
        if(task.phase==='done')return
        task.phase='done'
        clearTimeout(task.timer)
        jobs.delete(peerId)
        abort.abort()
        status.textContent=text
        buttons.replaceChildren()
        if(bytes){
          task.url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
          const link=document.createElement('a')
          link.download=safe(msg.name)
          link.href=task.url
          link.textContent='Сохранить'
          buttons.append(link)
        }
        button('Закрыть',dismiss)
        if(!bytes)setTimeout(dismiss,15000)
      }}
    jobs.set(peerId,task)
    task.timer=setTimeout(()=>{reply('cancel');task.end('Время ожидания истекло')},180000)
    status.textContent=source?'Ждём согласия…':'Принять файл?'
    const cancel=()=>{reply('cancel');task.end('Передача отменена')}
    if(!source)button('Принять',()=>{
      task.phase='accepted'
      status.textContent='Получение…'
      buttons.replaceChildren()
      button('Отмена',cancel)
      reply('accept')
    })
    button(source?'Отмена':'Отклонить',cancel)
    return task
  }
  control.onReceive(({byteLength})=>byteLength<2048)
  control.onMessage((msg,{peerId})=>{
    if(!people.has(peerId)||typeof msg?.id!=='string'||msg.id.length!==36)return
    const task=lookup(peerId,msg.id)
    if(msg.type==='offer'){
      if(!Number.isSafeInteger(msg.size)||msg.size<1||msg.size>max||typeof msg.name!=='string'||!msg.name||safe(msg.name)!==msg.name)return
      if(jobs.has(peerId)||tray.childElementCount>=6){
        send(peerId,{type:'cancel',id:msg.id}).catch(()=>{})
        return
      }
      card(peerId,msg)
      unread()
    }else if(task){
      if(msg.type==='cancel')task.end('Передача отменена')
      if(msg.type==='received'&&task.phase==='transfer'&&task.source)task.end('Получено участником')
      if(msg.type==='accept'&&task.source&&task.phase==='waiting'){
        task.phase='transfer'
        task.progress(0)
        payload.send(task.source,{target:peerId,metadata:task.id,signal:task.abort.signal,onProgress:task.progress})
          .catch(()=>task.end('Передача прервана'))
      }
    }
  })
  payload.onReceive(({peerId,metadata,byteLength})=>{
    const task=lookup(peerId,metadata)
    if(!task||task.phase!=='accepted'||task.size!==byteLength)return false
    task.phase='transfer'
    return true
  })
  payload.onReceiveProgress((n,{peerId,metadata})=>lookup(peerId,metadata)?.progress(n))
  payload.onMessage((bytes,{peerId,metadata})=>{
    const task=lookup(peerId,metadata)
    if(!task||task.source||task.phase!=='transfer'||!(bytes instanceof Uint8Array)||bytes.length!==task.size)return
    task.reply('received')
    task.end('Готово · сохраните до выхода',bytes)
  })
  return id=>jobs.get(id)?.end('Собеседник отключился')
}
