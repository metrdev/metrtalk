import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {server} from './server.js'

await mkdir('test-results',{recursive:true})
const url=(process.env.TEST_SITE||'http://127.0.0.1:'+(process.env.PORT||4198)+'/')+'#v3.'+randomBytes(24).toString('hex')+'.Studio'
const title='LobbyChime QA '+randomBytes(8).toString('hex')
const browser=await chromium.launch({channel:'chromium',ignoreDefaultArgs:['--mute-audio'],args:['--auto-select-tab-capture-source-by-title='+title,'--autoplay-policy=no-user-gesture-required','--no-proxy-server']})
const errors=[]
const snap=(p,file)=>p.screenshot({path:'test-results/bot-'+file+'.png'})
async function guest(ctx,width,i){
  const p=await ctx.newPage()
  p.setDefaultTimeout(18000)
  p.on('pageerror',e=>errors.push(e.message.slice(0,100)))
  await p.setViewportSize({width,height:730})
  await p.emulateMedia({colorScheme:i===1?'dark':'light'})
  await p.addInitScript(()=>{
    window.pcs=[]
    window.RTCPeerConnection=class extends RTCPeerConnection{
      constructor(...args){super(...args);pcs.push(this)}
    }
    const media=navigator.mediaDevices
    const capture=media.getDisplayMedia.bind(media)
    const synthetic=()=>{
      const ctx=new AudioContext(),dest=ctx.createMediaStreamDestination()
      const osc=ctx.createOscillator()
      const volume=ctx.createGain()
      volume.gain.value=.01
      osc.connect(volume).connect(dest)
      osc.start()
      return dest.stream
    }
    media.getUserMedia=async()=>synthetic()
    media.getDisplayMedia=async options=>{
      if(!window.scenario){
        const stream=await capture(options)
        window.lastCapture=stream
        return stream
      }
      if(scenario==='cancel')throw new DOMException('Cancel','NotAllowedError')
      const canvas=document.createElement('canvas')
      canvas.getContext('2d').fillRect(0,0,100,100)
      const stream=canvas.captureStream(20)
      const t=stream.getVideoTracks()[0]
      t.getSettings=()=>({displaySurface:scenario==='window'?'window':'browser'})
      if(scenario!=='silent')stream.addTrack(synthetic().getAudioTracks()[0])
      window.lastCapture=stream
      return stream
    }
  })
  await p.goto(url)
  await p.uncheck('#entryMic')
  await p.fill('#nick','Гость '+i)
  await p.click('#join')
  await p.waitForSelector('#addBot')
  return p
}
async function sourceTab(ctx){
  const p=await ctx.newPage()
  await p.setContent('<title>'+title+'</title><style>body{display:grid;place-items:center;height:90vh;background:#20384b;color:white;font:60px sans-serif}</style><b>♪</b>')
  await p.evaluate(()=>{
    const ctx=new AudioContext(),gain=ctx.createGain(),tone=ctx.createOscillator()
    gain.gain.value=.012
    tone.frequency.value=523
    tone.connect(gain).connect(ctx.destination)
    tone.start()
    window.tone=tone
    setInterval(()=>document.querySelector('b').textContent='♪ '+Math.floor(performance.now()/100),100)
  })
  return p
}
async function pick(p,name,video=false){
  await p.click('#addBot')
  assert.equal(await p.isChecked('#botVideo'),false)
  if(video)await p.check('#botVideo')
  await p.fill('#botName',name)
  await p.click('#pickTab')
  await p.waitForSelector('#botDialog',{state:'hidden',timeout:8500})
}
try{
  const owner=await browser.newContext()
  const source=await sourceTab(owner)
  const a=await guest(owner,1140,1)
  await a.click('#addBot')
  await snap(a,'dialog')
  for(const scenario of ['cancel','window','silent']){
    await a.evaluate(s=>window.scenario=s,scenario)
    await a.click('#pickTab')
    await a.waitForSelector('#botError')
    if(scenario!=='cancel')assert.ok(await a.evaluate(()=>lastCapture.getTracks().every(t=>t.readyState==='ended')))
    assert.equal(await a.locator('.bot').count(),0)
  }
  await a.click('#botClose')
  await a.evaluate(()=>window.scenario=null)
  const b=await guest(await browser.newContext(),360,2)
  await a.waitForSelector('article:nth-child(2)')
  await pick(a,'Музыка')
  await b.waitForSelector('.bot')
  assert.ok(await a.evaluate(()=>lastCapture.getVideoTracks()[0].readyState==='ended'&&lastCapture.getAudioTracks()[0].readyState==='live'))
  assert.ok(await a.evaluate(()=>pcs.every(pc=>pc.getSenders().every(s=>s.track?.kind!=='video'))))
  assert.equal(await a.locator('.bot audio').count(),0)
  assert.equal(await b.locator('.bot .botControls').count(),0)
  assert.ok(await b.evaluate(()=>document.querySelector('.bot audio').srcObject.getVideoTracks().length===0))
  await b.evaluate(()=>{
    const ctx=new AudioContext(),meter=ctx.createAnalyser()
    ctx.createMediaStreamSource(document.querySelector('.bot audio').srcObject).connect(meter)
    window.energy=()=>{const a=new Float32Array(512);meter.getFloatTimeDomainData(a);return Math.max(...a)}
  })
  await b.waitForFunction(()=>energy()>.002)
  await snap(a,'owner')
  await snap(b,'listener')
  await b.click('.bot .speaker')
  assert.equal(await b.innerText('#gainLabel'),'Звук вкладки')
  await b.locator('#gain').evaluate(el=>{el.value=33;el.dispatchEvent(new Event('input'))})
  await b.click('#mutePeer')
  assert.ok(await b.evaluate(()=>document.querySelector('.bot audio').muted))
  await b.click('#mutePeer')
  await b.click('#mixClose')
  await a.click('.botPause')
  await b.waitForSelector('.bot.paused')
  await b.waitForFunction(()=>energy()<.001)
  await a.click('.botPause')
  await b.waitForFunction(()=>energy()>.002)
  assert.equal(await b.locator('.bot audio').evaluate(el=>el.volume),.33)
  console.log('Rejected unsuitable sources, real audio-only tab, mute, pause, independent volume OK')
  await a.click('#mic')
  await b.waitForFunction(()=>document.querySelector('article:not(.bot) audio')?.currentTime>.2)
  assert.equal(await b.locator('article:not(.bot) audio').evaluate(el=>el.volume),1)
  await b.click('#addBot')
  await b.check('#botVideo')
  await snap(b,'dialogSmall')
  await b.click('#botClose')
  await pick(a,'Видео',true)
  await b.waitForFunction(()=>document.querySelector('.bot.sharing video')?.videoWidth>0)
  assert.equal(await b.locator('.bot').count(),2)
  assert.equal(await b.locator('.bot.sharing audio').evaluate(el=>el.volume),1)
  assert.ok(await b.evaluate(()=>document.querySelector('.bot.sharing video').muted))
  await snap(a,'video')
  await snap(b,'videoSmall')
  const c=await guest(await browser.newContext(),1080,3)
  await c.waitForFunction(()=>document.querySelectorAll('.bot audio').length===2&&document.querySelector('.bot.sharing video')?.videoWidth>0)
  assert.match(await c.innerText('#status'),/В сети: 3/)
  await c.click('.bot.sharing .expand')
  await c.waitForSelector('.bot.expanded')
  await c.click('.bot.expanded .expand')
  await c.waitForSelector('.bot.expanded',{state:'detached'})
  await a.evaluate(()=>window.scenario='screen')
  await a.click('#screen')
  await b.waitForSelector('article:not(.bot).sharing')
  await a.click('.bot.sharing .botStop')
  await b.waitForSelector('.bot.sharing',{state:'detached'})
  await c.waitForSelector('.bot.sharing',{state:'detached'})
  assert.equal(await b.locator('article:not(.bot).sharing').count(),1)
  assert.equal(await c.locator('.bot').count(),1)
  await a.click('#screen')
  await source.close()
  await a.waitForSelector('.bot',{state:'detached'})
  await b.waitForSelector('.bot',{state:'detached'})
  await c.waitForSelector('.bot',{state:'detached'})
  assert.equal(await a.getAttribute('#mic','aria-pressed'),'true')
  assert.deepEqual(errors,[])
  console.log('Video opt-in, multiple bots, separate screen, late join, fullscreen, source end OK')
}finally{await browser.close();server.close()}
