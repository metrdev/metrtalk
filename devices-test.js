import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'
import {server} from './server.js'
const {chromium}=createRequire(import.meta.url)(process.env.PW_PATH||'playwright-core')
await mkdir('test-results',{recursive:true})
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-proxy-server','--autoplay-policy=no-user-gesture-required']})
const url=(process.env.TEST_SITE||'http://127.0.0.1:4198/')+'#v3.'+randomBytes(24).toString('hex')+'.Audio'
const snap=(p,file)=>p.screenshot({path:'test-results/'+file+'.png'})
const errors=[]
async function guest(width){
  const p=await browser.newPage({viewport:{width,height:710}})
  p.on('pageerror',e=>errors.push(e.name))
  await p.addInitScript(()=>{
    const capture=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.tracks=[]
    navigator.mediaDevices.getUserMedia=async c=>{
      if(window.rejectMic)throw new DOMException('Denied','NotAllowedError')
      const s=await capture(c)
      tracks.push(...s.getAudioTracks())
      return s
    }
  })
  await p.context().grantPermissions(['microphone'])
  await p.goto(url)
  await p.fill('#nick','Гость '+width)
  return p
}
async function open(p,id='callSound'){
  await p.click('#'+id)
  await p.waitForFunction(()=>deviceMessage.textContent!=='Ищем устройства…')
  if(await p.isVisible('#allowDevices'))await p.click('#allowDevices')
  await p.waitForFunction(()=>audioinput.options.length>=3&&audiooutput.options.length>=3&&!audioinput.disabled)
}
async function select(p,kind,index,fail=false){
  const [id]=await p.selectOption('#audio'+kind,{index})
  await p.waitForSelector('#tryOutput:enabled')
  assert.equal(await p.isVisible('#deviceMessage.error'),fail)
  return id
}
async function enter(p){
  await p.click('#join')
  await p.waitForSelector('article')
  await p.waitForSelector('#mic:enabled')
}
const playing=p=>p.waitForFunction(()=>document.querySelector('article audio')?.currentTime>0.25)
try{
  const a=await guest(1120)
  await open(a,'entrySound')
  let mic=await select(a,'input',2)
  let sink=await select(a,'output',2)
  await a.click('#tryOutput')
  await a.waitForSelector('#tryOutput:enabled')
  assert.ok(!await a.isVisible('#deviceMessage.error'))
  await a.click('#tryMic')
  await a.waitForFunction(()=>micLevel.value>0)
  await snap(a,'devices')
  await a.click('#devicesDone')
  await a.waitForFunction(()=>tracks.every(t=>t.readyState==='ended'))
  await a.evaluate(link=>history.replaceState(null,'',link),url)
  await a.reload()
  await a.fill('#nick','Гость 1')
  await open(a,'entrySound')
  assert.equal(await a.inputValue('#audioinput'),mic)
  assert.equal(await a.inputValue('#audiooutput'),sink)
  // Temporary browser profiles can rotate device IDs across navigations.
  const missing=await a.evaluate(()=>[audioinput,audiooutput].map(el=>el.selectedOptions[0].disabled))
  if(missing[0])mic=await select(a,'input',2,missing[1])
  if(missing[1])sink=await select(a,'output',2)
  await a.keyboard.press('Escape')
  await enter(a)
  assert.equal(await a.evaluate(()=>tracks.at(-1).getSettings().deviceId),mic)
  console.log('preview, saved devices, entry OK')
  const b=await guest(360)
  await enter(b)
  await Promise.all([playing(a),playing(b)])
  assert.equal(await a.locator('article audio').evaluate(el=>el.sinkId),sink)
  await b.evaluate(()=>window.receiver=document.querySelector('article audio'))
  await snap(b,'devicesBar')
  await open(b)
  await snap(b,'devicesSmall')
  await b.click('#devicesClose')
  await a.click('.speaker')
  await a.locator('#gain').evaluate(el=>{el.value='42';el.dispatchEvent(new Event('input'))})
  await a.click('#mixClose')
  await open(a)
  await a.evaluate(()=>{window.rejectMic=true})
  await select(a,'input',0,true)
  assert.equal(await a.inputValue('#audioinput'),mic)
  assert.ok(await a.evaluate(()=>tracks.at(-1).readyState==='live'))
  await a.evaluate(()=>{window.rejectMic=false})
  const next=await select(a,'input',1)
  assert.ok(await a.evaluate(id=>tracks.at(-2).readyState==='ended'&&tracks.at(-1).getSettings().deviceId===id&&tracks.at(-1).getSettings().noiseSuppression,next))
  await select(a,'output',0)
  assert.ok(await a.locator('article audio').evaluate(el=>el.sinkId===''&&el.volume===.42&&!el.paused))
  const t=await b.evaluate(()=>receiver.currentTime)
  await b.waitForFunction(t=>receiver.isConnected&&receiver.currentTime>t+.65,t)
  console.log('live input, failed switch, remote output, volume OK')
  await a.click('#devicesDone')
  await a.click('#mic')
  const count=await a.evaluate(()=>tracks.length)
  await open(a)
  await select(a,'input',2)
  await a.click('#devicesDone')
  assert.ok(await a.evaluate(n=>tracks.length===n&&tracks.every(t=>t.readyState==='ended'),count))
  await a.click('#mic')
  await a.waitForSelector('#mic:enabled')
  assert.equal(await a.evaluate(()=>tracks.at(-1).getSettings().deviceId),mic)
  await playing(b)
  assert.deepEqual(errors,[])
  console.log('muted selection and re-enable OK')
}finally{await browser.close();server.close()}
