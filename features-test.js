import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'
import {server} from './server.js'
const {chromium}=createRequire(import.meta.url)(process.env.PW_PATH||'playwright-core')
await mkdir('test-results',{recursive:true})
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream=fps=30,device-count=2','--use-fake-ui-for-media-stream','--no-proxy-server','--autoplay-policy=no-user-gesture-required']})
const url=(process.env.TEST_SITE||'http://127.0.0.1:'+(process.env.PORT||4198)+'/')+'#v3.'+randomBytes(24).toString('hex')+'.Audio'
const snap=(p,file)=>p.screenshot({path:'test-results/'+file+'.png'})
const errors=[]
import {readFile} from 'node:fs/promises'
async function guest(width,theme){
  const p=await browser.newPage({viewport:{width,height:740},colorScheme:theme})
  p.setDefaultTimeout(15500)
  p.on('pageerror',e=>{errors.push(e.name);console.log(e.message.slice(0,110))})
  await p.addInitScript(()=>{
    window.pcs=[]
    window.RTCPeerConnection=class extends RTCPeerConnection{
      constructor(...args){super(...args);pcs.push(this)}
    }
    const devices=navigator.mediaDevices
    const media=devices.getUserMedia.bind(devices),screen=devices.getDisplayMedia.bind(devices)
    devices.getUserMedia=async c=>{
      const s=await media(c)
      if(c.audio)window.voice=s.getAudioTracks()[0]
      if(c.video)window.camera=s.getVideoTracks()[0]
      return s
    }
    devices.getDisplayMedia=async c=>{
      window.requested=c.video
      const stream=await screen({...c,audio:false})
      stream.addTrack((await media({audio:true})).getAudioTracks()[0])
      window.display=stream.getVideoTracks()[0]
      return stream
    }
    window.tones=0
    const osc=AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator=function(){window.tones++;return osc.call(this)}
  })
  await p.goto(url)
  await p.fill('#nick',width===360?'Участник 2':'Участник 1')
  return p
}
async function enter(p){
  await p.click('#join')
  await p.waitForSelector('article')
  await p.waitForSelector('#mic:enabled')
}
async function choose(p,id,v){
  await p.selectOption('#'+id,v)
  await p.waitForSelector('#'+id+':enabled')
}
const share=p=>p.waitForSelector('.featured.sharing')
const audio=p=>p.waitForFunction(()=>document.querySelector('article audio')?.currentTime>.2)
const clean=p=>p.evaluate(()=>document.body.scrollWidth<=innerWidth&&[...document.querySelectorAll('dialog[open],#tools,#send,aside')].every(el=>el.scrollWidth<=el.clientWidth+1))
try{
  const a=await guest(1200,'dark'),b=await guest(360,'light')
  await a.evaluate(()=>{
    const event=new Event('beforeinstallprompt',{cancelable:true})
    event.prompt=()=>window.installCalled=true
    dispatchEvent(event)
  })
  await snap(a,'lobbyDark')
  await a.click('#install')
  assert.ok(await a.evaluate(()=>window.installCalled))
  await a.click('#entrySound')
  await a.check('#push')
  await a.check('#sounds')
  await a.waitForFunction(()=>tones>0)
  await snap(a,'soundDark')
  await a.click('#videoTab')
  await a.waitForSelector('#videoinput option:nth-child(3)',{state:'attached'})
  await choose(a,'videoinput',{index:2})
  const cam=await a.inputValue('#videoinput')
  await choose(a,'resolution','1080')
  await choose(a,'fps','60')
  await choose(a,'bitrate','4')
  await snap(a,'videoDark')
  await a.keyboard.press('Escape')
  assert.ok(await a.evaluate(()=>!window.camera&&!window.voice))
  await enter(a)
  assert.ok(await a.evaluate(()=>!voice.enabled))
  await a.keyboard.down('Space')
  assert.ok(await a.evaluate(()=>voice.enabled))
  await a.evaluate(()=>window.dispatchEvent(new Event('blur')))
  assert.ok(await a.evaluate(()=>!voice.enabled))
  await a.keyboard.up('Space')
  await a.click('#chatBtn')
  await a.keyboard.type('два слова')
  assert.ok(await a.evaluate(()=>!voice.enabled&&msg.value==='два слова'))
  await a.click('#close')
  await a.click('#cam')
  await a.waitForSelector('#cam[aria-pressed=true]')
  assert.ok(await a.evaluate(id=>camera.getSettings().deviceId===id,cam))
  await a.click('#callSound')
  await a.click('#tryMic')
  await a.waitForFunction(()=>micLevel.value>0)
  assert.ok(await a.evaluate(()=>!voice.enabled))
  await a.click('#videoTab')
  await choose(a,'videoinput',{index:1})
  assert.ok(await a.evaluate(id=>camera.getSettings().deviceId!==id&&camera.readyState==='live',cam))
  await a.click('#devicesDone')
  await a.keyboard.down('Space')
  assert.ok(await a.evaluate(()=>voice.enabled&&!devices.open))
  await a.keyboard.up('Space')
  await a.click('#cam')
  await b.click('#entrySound')
  await b.click('#videoTab')
  await snap(b,'videoSmall')
  assert.ok(await clean(b))
  await b.click('#devicesDone')
  await enter(b)
  await Promise.all([audio(a),audio(b)])
  await a.waitForFunction(()=>tones>=2)
  console.log('install prompt, camera, push to talk, alerts OK')
  await a.click('#screen')
  await share(b)
  assert.ok(await a.evaluate(()=>requested.height.ideal===1080&&requested.frameRate.ideal===60))
  await a.waitForFunction(()=>pcs.some(pc=>pc.getSenders().some(s=>s.track===display&&s.getParameters().encodings[0].maxBitrate===4000000)))
  await a.click('#callSound')
  await a.click('#videoTab')
  await choose(a,'bitrate','2')
  await choose(a,'fps','30')
  await a.waitForFunction(()=>pcs.some(pc=>pc.getSenders().some(s=>s.track===display&&s.getParameters().encodings[0].maxBitrate===2000000&&s.getParameters().encodings[0].maxFramerate===30)))
  await a.click('#devicesDone')
  await b.waitForFunction(()=>document.querySelector('.featured video')?.videoWidth>0)
  await snap(b,'watchSmall')
  await b.click('.pin:visible')
  assert.equal(await b.locator('.featured').count(),0)
  await b.click('.pin:visible')
  await share(b)
  await b.waitForFunction(()=>document.querySelectorAll('article audio').length===2)
  await b.click('.speaker')
  await b.locator('#gameGain').evaluate(el=>{el.value=30;el.dispatchEvent(new Event('input'))})
  await snap(b,'mixerSmall')
  assert.deepEqual(await b.locator('article audio').evaluateAll(els=>els.map(e=>e.volume).sort()),[.3,1])
  await b.click('#mutePeer')
  assert.ok(await b.locator('article audio').evaluateAll(els=>els.every(e=>e.muted)))
  await b.click('#mutePeer')
  await b.click('#mixClose')
  await a.click('#screen')
  await b.waitForSelector('.featured',{state:'detached'})
  console.log('quality, live bitrate, grid, voice + game mix OK')
  await a.click('#chatBtn')
  assert.equal(await a.inputValue('#msg'),'два слова')
  await b.click('#chatBtn')
  const data=randomBytes(172300)
  const attach=async()=>{
    await a.setInputFiles('#file',{name:'sample.bin',mimeType:'application/octet-stream',buffer:data})
    await a.click('#offer .primary')
    await b.waitForSelector('#transfers button')
  }
  await attach()
  await b.getByText('Отклонить',{exact:true}).click()
  await a.getByText('Передача отменена').waitFor()
  await Promise.all([a,b].map(p=>p.click('#transfers button')))
  await attach()
  await snap(b,'fileSmall')
  assert.ok(await clean(b))
  await b.getByText('Принять',{exact:true}).click()
  await a.getByText('Получено участником').waitFor()
  const download=b.waitForEvent('download')
  await b.click('#transfers a')
  assert.deepEqual(await readFile(await (await download).path()),data)
  await a.press('#msg','Enter')
  await b.getByText('два слова').waitFor()
  console.log('file decline, acceptance, binary content and draft OK')
  await a.click('#close')
  await b.click('#close')
  await b.click('#mic')
  await b.context().setOffline(true)
  await b.evaluate(()=>pcs.filter(pc=>pc.connectionState==='connected').forEach(pc=>pc.close()))
  await b.waitForFunction(()=>document.getElementById('status').textContent.includes('Нет сети'))
  await b.waitForTimeout(1000)
  await b.context().setOffline(false)
  await b.waitForFunction(()=>pcs.some(pc=>pc.connectionState==='connected'),null,{timeout:35000})
  await audio(b)
  assert.equal(await b.getAttribute('#mic','aria-pressed'),'false')
  assert.equal(await b.locator('article').count(),2)
  assert.deepEqual(errors,[])
  console.log('network loss, auto-rejoin, mute retained OK')
}finally{await browser.close();server.close()}
