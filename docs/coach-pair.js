// Only route offers to the requesting LobbyChime chooser, never to the local UI.
// No call data is broadcast. The invitation stays in the room tab.
const searches=new Map()
const discovery=new BroadcastChannel('lobbychime-find-v1')
self.onconnect=({ports:[port]})=>{
  port.onmessage=({data,ports})=>{
    if(data==='find'){
      const id=crypto.randomUUID()
      searches.set(id,port)
      setTimeout(()=>{searches.delete(id);port.close()},2500)
      discovery.postMessage(id)
    }else if(data?.kind==='offer'&&ports[0]){
      const target=searches.get(data.id)
      if(target)target.postMessage(data,[ports[0]])
      else ports[0].close()
      port.postMessage('done')
      port.close()
    }
  }
}
