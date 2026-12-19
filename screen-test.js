import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'
import {server} from './server.js'
const {chromium}=createRequire(import.meta.url)(process.env.PW_PATH||'playwright-core')
await mkdir('test-results',{recursive:true})
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream=fps=30','--use-fake-ui-for-media-stream','--no-proxy-server','--autoplay-policy=no-user-gesture-required']})
let url=process.env.TEST_SITE||'http://127.0.0.1:4198/'
const legacy=process.env.TEST_LEGACY==='1'
if(legacy)url+='#v2.4.'+randomBytes(24).toString('hex')+'.Legacy'
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const snap=(p,file)=>p.screenshot({path:'test-results/'+file+'.png'})
const pages=[]
async function join(i){
  const p=await browser.newPage({viewport:i===1?{width:375,height:720}:{width:1150,height:700}})
  pages.push(p)
  p.on('pageerror',e=>console.log('error',e.message.slice(0,120)))
  p.on('console',m=>{if(['warning','error'].includes(m.type()))console.log(i,m.text().replace(/[a-f0-9]{32,}/ig,'…').slice(0,130))})
  p.setDefaultTimeout(28000)
  await p.addInitScript(()=>{
    window.pcs=[]
    window.RTCPeerConnection=class extends RTCPeerConnection{
      constructor(...args){super(...args); window.pcs.push(this)}
    }
    const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia=async c=>{
      const s=await capture(c)
      if(c.audio)window.micTrack=s.getAudioTracks()[0]
      return s
    }
  })
  await p.goto(url)
  if(!i&&!legacy)await p.fill('#label','Лобби')
  await p.fill('#nick','Гость '+(i+1))
  if(!i)await snap(p,'entry')
  else await p.waitForFunction(()=>location.hash==='')
  await p.click('#join')
  await p.waitForSelector('article')
  assert.equal(await p.locator('#tools button[aria-label][title] svg').count(),8)
  assert.equal((await p.locator('#tools').textContent()).trim(),'')
  if(!i){
    await p.context().grantPermissions(['clipboard-write','clipboard-read','microphone','camera'])
    await p.click('#invite')
    url=await p.evaluate(()=>navigator.clipboard.readText())
    assert.ok(url.includes(legacy?'#v2.4.':'#v3.'))
  }
  return p
}
async function stats(p){
 return p.evaluate(async()=>{
  const results=[]
  for(const pc of window.pcs.filter(pc=>pc.connectionState==='connected')){
   for(const s of (await pc.getStats()).values()){
    if(s.kind==='video'&&['media-source','inbound-rtp','outbound-rtp'].includes(s.type)){
      results.push([s.type,s.frameWidth||s.width,s.frameHeight||s.height,s.framesPerSecond,s.qualityLimitationReason])
    }
   }
  }
  return results
 })
}
try{
 const viewer=await join(0), mobile=await join(1), sender=await join(2)
 await Promise.all(pages.map(p=>p.waitForSelector('article:nth-child(3)')))
 await sender.click('#screen')
 for(const p of [viewer,mobile])await p.waitForFunction(()=>[...document.querySelectorAll('video')].some(v=>v.videoWidth>0))
 await pause(6500)
 console.log('capture + send',await stats(sender),'receive',await stats(viewer),await stats(mobile))
 for(const p of [viewer,mobile]){
   const rx=(await stats(p)).find(row=>row[0]==='inbound-rtp')
   assert.ok(rx?.[3]>=15,'synthetic video should keep moving')
 }
 const video=viewer.locator('video:visible')
 await viewer.evaluate(()=>{Element.prototype.requestFullscreen=()=>Promise.reject(new TypeError('not allowed'))})
 await snap(viewer,'theater')
 await video.dblclick()
 await pause(200)
 assert.ok((await video.boundingBox()).width>1100,'fallback should fill viewport')
 await viewer.keyboard.press('Escape')
 await viewer.locator('.expand:visible').click()
 await snap(viewer,'expanded')
 await viewer.locator('.expand:visible').click()
 await mobile.locator('.expand:visible').click()
 await mobile.waitForFunction(()=>document.fullscreenElement)
 await snap(mobile,'expandedMobile')
 await mobile.locator('.expand:visible').click()
 await mobile.waitForFunction(()=>!document.fullscreenElement)
 await video.locator('..').locator('.qualityButton').click()
 await viewer.waitForFunction(()=>document.querySelector('#displayStats')?.innerText.includes('FPS'))
 await viewer.waitForFunction(()=>/Захват \d+ FPS · отправка \d+ FPS/.test(document.querySelector('#displayStats').innerText))
 await snap(viewer,'displayStats')
 await viewer.keyboard.press('Escape')
 await video.dblclick()
 await sender.click('#screen')
 await viewer.waitForFunction(()=>!document.querySelector('.expanded'))
 console.log('fullscreen, fallback, exit, stats OK')
}finally{await browser.close();server.close()}
