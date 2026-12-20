// Enabled only when a local companion opened this tab. The room invitation stays here.
export function coachLink(enabled,notice){
  if(!enabled||!window.opener)return {}
  let link,session,people,actions,timer,connected=false,last=0
  const allowed=new Map([['gc-access-v1',256],['gc-frame-v1',2**21],['gc-voice-v1',2**22]])
  const send=data=>link?.postMessage(data)
  const button=document.createElement('button')
  button.type='button'
  button.id='coachLink'
  button.title='Отключить GameCoach'
  button.setAttribute('aria-label',button.title)
  button.textContent='GC ×'
  button.hidden=true
  document.querySelector('header').append(button)
  function stop(){
    connected=false
    clearInterval(timer)
    send({event:'closed'})
    link?.close()
    link=null
    button.hidden=true
  }
  button.onclick=()=>{stop();notice('GameCoach отключён')}
  function pulse(){
    if(!connected)return
    if(!window.opener||window.opener.closed||Date.now()-last>30000)return stop()
    send({event:'peers',peers:[...people].filter(([id])=>id!=='me').map(([id,p])=>[id,p.name])})
  }
  function prompt(){
    if(!link||!session||connected)return
    const dialog=document.createElement('dialog')
    dialog.id='coachPrompt'
    dialog.innerHTML='<form class="sheet" method="dialog"><h2>Подключить GameCoach?</h2><p>Локальное приложение увидит участников и сможет обмениваться снимками игры и голосом коуча. Чат и микрофон ему не передаются.</p><div class="row mixActions"><button autofocus value="no">Отмена</button><button class="primary" value="yes">Подключить</button></div></form>'
    document.body.append(dialog)
    dialog.onclose=()=>{
      dialog.remove()
      if(!link||dialog.returnValue!=='yes')return stop()
      connected=true
      last=Date.now()
      button.hidden=false
      send({event:'connected'})
      pulse()
      timer=setInterval(pulse,1800)
    }
    dialog.showModal()
  }
  function bind(room,users){
    if(session)stop()
    session=room
    people=users
    actions=new Map()
    for(const [name,max] of allowed){
      const action=room.makeAction(name)
      actions.set(name,action)
      action.onReceive(({peerId,byteLength})=>connected&&session===room&&people.has(peerId)&&byteLength>0&&byteLength<=max)
      action.onMessage((data,{peerId,metadata})=>{
        if(!connected||session!==room||!people.has(peerId))return
        if(name==='gc-access-v1'?JSON.stringify(data??'').length>256:!(data instanceof Uint8Array)||data.length>max)return
        send({event:'packet',name,data,peerId,metadata})
      })
    }
    prompt()
  }
  window.addEventListener('message',e=>{
    if(link||e.source!==window.opener||!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(e.origin)||
       e.data!=='gc-connect-v1'||!e.ports[0])return
    link=e.ports[0]
    link.onmessage=async({data:m})=>{
      if(m?.event==='ping'){last=Date.now();send({event:'pong'});return}
      if(m?.event==='end')return stop()
      if(connected&&m?.event==='local'&&m.data instanceof Uint8Array&&m.data.length<=2097152)return send(m)
      if(!connected||m?.event!=='send')return
      const {id,name,data,target,metadata}=m
      const action=actions.get(name)
      if(!action||!people.has(target)||target==='me')return send({event:'ack',id,ok:false})
      try{
        await action.send(data,{target,metadata})
        send({event:'ack',id,ok:true})
      }catch{send({event:'ack',id,ok:false})}
    }
    send({event:'ready'})
    prompt()
  })
  // No invitation or user data in this signal.
  window.opener.postMessage('lobby-ready-v1','*')
  window.addEventListener('pagehide',stop)
  return {bind,stop,drop:id=>{if(connected)send({event:'drop',id})}}
}
