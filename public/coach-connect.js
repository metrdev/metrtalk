const $=id=>document.getElementById(id)
let worker,origin,settled=false,finished=false
const offers=[]
function closePicker(result,ports=[]){
  if(finished)return
  finished=true
  if(origin&&opener&&!opener.closed)opener.postMessage(result,origin,ports)
  worker?.port.close()
  for(const entry of offers){
    entry.port.postMessage('cancel')
    entry.port.close()
  }
  window.close()
}
$('cancel').onclick=()=>closePicker('cancel')
document.addEventListener('keydown',e=>{if(e.key==='Escape')closePicker('cancel')})
function choose(entry){
  if(entry.busy||finished)return
  const {port1,port2}=new MessageChannel()
  entry.port.postMessage('connect',[port2])
  closePicker('chosen',[port1])
}
function show(){
  if(finished)return
  if(!offers.length)return closePicker('empty')
  if(offers.length===1)return offers[0].busy?closePicker('busy'):choose(offers[0])
  $('heading').textContent='Выберите вкладку'
  $('info').textContent='Подтвердите подключение в выбранной вкладке после входа в комнату.'
  if(!settled)$('choices').querySelector('button:enabled')?.focus()
  settled=true
}
window.addEventListener('message',e=>{
  if(origin||!opener||window.top!==window||e.source!==opener||e.data!=='find-calls'||
     !/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(e.origin))return
  origin=e.origin
  try{
    worker=new SharedWorker('./coach-pair.js')
    worker.onerror=()=>closePicker('unsupported')
    worker.port.onmessage=({data,ports})=>{
      if(finished||data?.kind!=='offer'||!ports[0])return
      const entry={busy:data.busy,port:ports[0]}
      offers.push(entry)
      const button=document.createElement('button')
      button.textContent=String(data.label||'Звонок').slice(0,36)
      const detail=document.createElement('span')
      detail.textContent=entry.busy?'Уже подключено':data.count?'В сети: '+data.count:'Выбор комнаты'
      button.append(detail)
      button.disabled=entry.busy
      button.onclick=()=>choose(entry)
      $('choices').append(button)
      if(offers.length>1)show()
    }
    worker.port.postMessage('find')
    setTimeout(show,1400)
    setTimeout(()=>closePicker('expired'),28000)
  }catch{closePicker('unsupported')}
})
if(opener&&window.top===window)opener.postMessage('picker-ready-v1','*')
else{
  $('heading').textContent='Откройте GameCoach Client'
  $('info').textContent='На вкладке «Игрок» выберите «Подключить открытую вкладку».'
}
