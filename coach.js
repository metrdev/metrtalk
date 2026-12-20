// A live call can offer a dedicated MessagePort. No invitation or media in discovery.
export function coachLink(enabled,notice){
  let discovery,dialog,legacy=false,expiry
  const offers=new Set()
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
  function disconnect(){
    if(dialog){dialog.onclose=null;dialog.close();dialog.remove();dialog=null}
    clearTimeout(expiry)
    connected=false
    clearInterval(timer)
    send({event:'closed'})
    link?.close()
    link=null
    button.hidden=true
  }
  function stop(){
    disconnect()
    discovery?.close()
    discovery=null
    for(const cancel of [...offers])cancel()
    session=people=actions=null
  }
  button.onclick=()=>{disconnect();notice('GameCoach отключён')}
  function pulse(){
    if(!connected)return
    if((legacy&&(!window.opener||window.opener.closed))||Date.now()-last>30000)return disconnect()
    send({event:'peers',peers:[...people].filter(([id])=>id!=='me').map(([id,p])=>[id,p.name])})
  }
  function prompt(){
    if(!link||!session||connected||dialog)return
    dialog=document.createElement('dialog')
    dialog.id='coachPrompt'
    dialog.innerHTML='<form class="sheet" method="dialog"><h2>Подключить GameCoach?</h2><p>Локальное приложение увидит участников и сможет обмениваться снимками игры и голосом коуча. Чат и микрофон ему не передаются.</p><div class="row mixActions"><button autofocus value="no">Отмена</button><button class="primary" value="yes">Подключить</button></div></form>'
    document.body.append(dialog)
    dialog.onclose=()=>{
      const yes=dialog.returnValue==='yes'
      dialog.remove()
      dialog=null
      if(!link||!yes)return disconnect()
      clearTimeout(expiry)
      if(!actions)register(session)
      connected=true
      last=Date.now()
      button.hidden=false
      send({event:'connected'})
      pulse()
      timer=setInterval(pulse,1800)
    }
    dialog.showModal()
  }
  function register(room){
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
  }
  function attach(channel,fromOpener){
    legacy=fromOpener
    link=channel
    link.onmessage=async({data:m})=>{
      if(channel!==link)return
      if(m?.event==='ping'){last=Date.now();send({event:'pong'});return}
      if(m?.event==='end')return disconnect()
      if(connected&&m?.event==='local'&&m.data instanceof Uint8Array&&m.data.length<=2097152)return send(m)
      if(!connected||m?.event!=='send')return
      const {id,name,data,target,metadata}=m
      const action=actions.get(name)
      if(!action||!people.has(target)||target==='me')return send({event:'ack',id,ok:false})
      try{
        await action.send(data,{target,metadata})
        if(channel===link)send({event:'ack',id,ok:true})
      }catch{if(channel===link)send({event:'ack',id,ok:false})}
    }
    send({event:'ready'})
    if(!legacy){
      send({event:'waiting',lobby:!session})
      expiry=setTimeout(disconnect,session?60000:180000)
    }
    prompt()
  }
  let roomTitle
  function bind(room,users,label){
    if(session)stop()
    session=room
    people=users
    roomTitle=label
    if(link&&!legacy){
      send({event:'waiting',lobby:false})
      clearTimeout(expiry)
      expiry=setTimeout(disconnect,60000)
    }
    prompt()
    listen()
  }
  function listen(){
    if(discovery||!window.SharedWorker||!window.BroadcastChannel||window.top!==window)return
    try{discovery=new BroadcastChannel('lobbychime-find-v1')}catch{return}
    discovery.onmessage=({data:id})=>{
      const room=session
      if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)||offers.size>=6)return
      let worker
      try{worker=new SharedWorker('./coach-pair.js')}catch{return}
      const {port1,port2}=new MessageChannel()
      const timer=setTimeout(cancel,30000)
      function cancel(){
        clearTimeout(timer)
        offers.delete(cancel)
        worker.port.close()
        port1.close()
      }
      offers.add(cancel)
      worker.onerror=cancel
      worker.port.onmessage=()=>worker.port.close()
      port1.onmessage=({data,ports})=>{
        if(data==='connect'&&ports[0]){
          if(session===room&&!link)attach(ports[0],false)
          else {ports[0].postMessage({event:'closed'});ports[0].close()}
        }
        cancel()
      }
      worker.port.postMessage({kind:'offer',id,label:room?roomTitle:'LobbyChime',count:people?.size||0,busy:!!link},[port2])
    }
  }
  listen()
  if(enabled&&window.opener){
    window.addEventListener('message',e=>{
      if(link||e.source!==window.opener||!/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(e.origin)||
         e.data!=='gc-connect-v1'||!e.ports[0])return
      attach(e.ports[0],true)
    })
    window.opener.postMessage('lobby-ready-v1','*')
  }
  window.addEventListener('pagehide',stop)
  return {bind,stop,drop:id=>{if(connected)send({event:'drop',id})}}
}
