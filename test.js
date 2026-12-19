import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir} from 'node:fs/promises'
import {server} from './server.js'
const {chromium}=createRequire(import.meta.url)(process.env.PW_PATH||'playwright-core')
await mkdir('test-results',{recursive:true})
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-proxy-server','--autoplay-policy=no-user-gesture-required']})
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
  if(!i){
    await p.context().grantPermissions(['clipboard-write','clipboard-read'])
    await p.click('#invite')
    url=await p.evaluate(()=>navigator.clipboard.readText())
    assert.ok(url.includes(legacy?'#v2.4.':'#v3.'))
  }
  return p
}
async function message(p,txt){
  if(!await p.isVisible('aside'))await p.click('#chatBtn')
  await p.fill('#msg',txt);await p.press('#msg','Enter')
}
try{
 const a=await join(0)
 await message(a,'Начинаем в семь?')
 await a.click('#mic')
 await a.waitForFunction(()=>window.micTrack)
 for(const setting of [true,false,true]){
   if(await a.evaluate(()=>window.micTrack.getSettings().noiseSuppression)!==setting)await a.click('#noise')
   await pause(450)
   console.log('noise',setting,await a.evaluate(()=>[window.micTrack.getSettings().noiseSuppression,document.querySelector('#noise').textContent,document.querySelector('#notice').textContent]))
   await a.waitForFunction(x=>window.micTrack.getSettings().noiseSuppression===x,setting,{timeout:3500})
 }
 console.log('noise on/off OK')
 await a.click('#cam')
 const b=await join(1)
 const c=await join(2)
 await pause(4500)
 console.log('peers',await Promise.all(pages.map(p=>p.locator('article').count())))
 await Promise.all(pages.map(p=>p.waitForSelector('article:nth-child(3)')))
 console.log('mesh OK')
 await b.click('#chatBtn')
 await b.getByText('Начинаем в семь?').waitFor()
 await message(b,'Да, я здесь')
 await a.getByText('Да, я здесь').waitFor()
 await snap(b,'chat')
 await b.click('#close')
 await b.click('#mic')
 await c.click('#mic')
 await pause(2800)
 for(const p of pages){
   console.log(await p.evaluate(()=>[...document.querySelectorAll('audio,video')].map(e=>[e.tagName,e.currentTime.toFixed(1),e.videoWidth])))
 }
 await snap(a,'room');await snap(b,'phone')
 await b.waitForFunction(()=>[...document.querySelectorAll('video')].some(v=>v.videoWidth>0))
 for(const p of pages)await p.waitForFunction(()=>[...document.querySelectorAll('audio')].filter(a=>a.currentTime>0).length===2)
 console.log('media OK')
 await b.click('#screen')
 await b.waitForSelector('#screen[aria-pressed=true]',{timeout:8000})
 await a.waitForFunction(()=>[...document.querySelectorAll('article')].some(x=>x.textContent.includes('Гость 2')&&x.querySelector('video').videoWidth>0))
 await b.click('#screen')
 await a.click('#mic')
 await b.waitForFunction(()=>document.querySelectorAll('audio').length===1)
 await a.click('#mic')
 await b.waitForFunction(()=>document.querySelectorAll('audio').length===2)
 console.log('screen + mic OK')
 await c.click('#leave');await c.waitForSelector('#nick')
 await message(a,'До встречи')
 await c.click('.savedRow button');await c.click('#join');await c.click('#chatBtn')
 await c.getByText('Да, я здесь').waitFor()
 await c.getByText('До встречи').waitFor()
 console.log('rejoin OK')
 const d=await join(3)
 await Promise.all(pages.map(p=>p.waitForSelector('article:nth-child(4)')))
 await snap(d,'four')
 console.log('four OK')
 const fifth=await join(4)
 await Promise.all(pages.map(p=>p.waitForSelector('article:nth-child(5)')))
 await message(fifth,'Проверка связи')
 await a.getByText('Проверка связи').waitFor()
 await fifth.getByText('До встречи').waitFor()
 await snap(fifth,'five')
 await fifth.close()
 console.log('fifth participant and history OK',legacy?'v2':'v3')
 await d.click('#leave')
 await d.waitForSelector('.savedRow')
 await d.fill('#label','Лобби')
 assert.equal(await d.locator('input[name="size"]').count(),0)
 await d.click('#join')
 await d.waitForSelector('article')
 await d.click('#chatBtn')
 await pause(2500)
 assert.equal(await d.locator('article').count(),1)
 assert.equal(await d.locator('#messages div').count(),0)
 await d.click('#close');await d.click('#leave')
 await d.waitForSelector('.savedRow:nth-child(2)')
 await snap(d,'list')
 await d.setViewportSize({width:360,height:740})
 await snap(d,'small')
 await d.click('#byLink')
 await d.fill('#link','invalid')
 await d.click('#join')
 await d.waitForSelector('#notice')
 assert.equal(await d.locator('article').count(),0)
 await d.fill('#link',url)
 await d.click('#join')
 await d.waitForSelector('article:nth-child(4)')
 await d.click('#chatBtn')
 await d.getByText('До встречи').waitFor()
 assert.equal(await d.evaluate(()=>document.body.scrollWidth>innerWidth),false)
 console.log('isolation OK')
}finally{await browser.close();server.close();setTimeout(()=>process.exit(process.exitCode||0),1500).unref()}