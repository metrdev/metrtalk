import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {server} from './server.js'

await mkdir('test-results',{recursive:true})
const url=process.env.TEST_SITE||'http://127.0.0.1:'+(process.env.PORT||4198)+'/'
const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--no-proxy-server']})
const snap=(p,file)=>p.screenshot({path:'test-results/ui-'+file+'.png'})
const errors=[]
async function check(p,scene){
  const issues=await p.evaluate(()=>{
    const issues=[]
    const box=el=>el.getBoundingClientRect()
    const mid=r=>(r.top+r.bottom)/2
    const visible=el=>el.getClientRects().length>0
    const near=(a,b)=>Math.abs(a-b)<1.1
    if(document.documentElement.scrollWidth>innerWidth)issues.push('horizontal overflow')
    for(const el of document.querySelectorAll('dialog[open],#deviceBody,.deviceHeading,.tabs,.pref,#tools,#send,.mixActions,.selectField')){
      if(visible(el)&&el.scrollWidth>el.clientWidth+1)issues.push(el.id||el.className)
    }
    for(const el of document.querySelectorAll('select')){
      if(!visible(el))continue
      const arrow=el.nextElementSibling
      if(!arrow){issues.push(el.id+' missing arrow');continue}
      const r=box(el),v=box(arrow)
      if(!near(r.right-v.right,13)||!near(mid(r),mid(v))||parseFloat(getComputedStyle(el).paddingRight)<38)
        issues.push(el.id+' chevron misaligned')
      const parent=el.closest('dialog')
      const ref=parent.querySelector('#devicesDone')||parent.querySelector('h2')
      if(!el.closest('.videoFields')&&(!near(r.left,box(ref).left)||!near(r.right,box(ref).right)))
        issues.push(el.id+' edges differ')
    }
    for(const el of document.querySelectorAll('.deviceHeading,.pref')){
      if(!visible(el))continue
      for(const child of el.children)if(visible(child)&&!near(mid(box(el)),mid(box(child))))issues.push('vertical alignment '+child.id)
    }
    for(const el of document.querySelectorAll('button:has(.crossIcon),#send .primary')){
      if(!visible(el))continue
      const r=box(el),v=box(el.querySelector('svg'))
      if(!near(mid(r),mid(v))||!near(r.left+r.right,v.left+v.right))issues.push(el.id+' icon')
    }
    const done=document.getElementById('devicesDone')
    if(visible(done)){
      const title=box(document.querySelector('#devicesTitle')),tabs=box(document.querySelector('#devices .tabs'))
      if(title.bottom>tabs.top&&title.right>tabs.left)issues.push('title overlaps tabs')
    }
    if(visible(done)&&innerHeight>305&&box(done).bottom>innerHeight)issues.push('footer clipped')
    return issues
  })
  assert.deepEqual(issues,[],scene+' '+JSON.stringify(issues))
}
try{
  for(const colorScheme of ['light','dark']){
    const p=await browser.newPage({colorScheme})
    p.setDefaultTimeout(6000)
    p.on('pageerror',e=>errors.push(e.name))
    await p.addInitScript(()=>{
      const devices=navigator.mediaDevices
      const list=devices.enumerateDevices.bind(devices)
      devices.enumerateDevices=async()=>window.conceal?[]:(await list()).map(({deviceId,kind},i)=>({
        deviceId,kind,label:'Устройство '+i+' с очень длинным названием для проверки выравнивания'
      }))
    })
    await p.goto(url)
    await p.fill('#label','Тестовая комната')
    await p.fill('#nick','Участник')
    for(const [width,height] of [[1440,900],[920,680],[820,510],[568,320],[375,720],[320,568]]){
      const size=colorScheme+'-'+width
      await p.setViewportSize({width,height})
      await check(p,size+' entry')
      if(width===1440||width===320)await snap(p,size+'entry')
      await p.click('#entrySound')
      await p.waitForFunction(()=>audioinput.options.length>1)
      assert.ok(await p.isHidden('#micLevel'))
      await check(p,size+' sound')
      const position=await p.locator('#soundTab').boundingBox()
      if(width===920||width===320)await snap(p,size+'sound')
      await p.selectOption('#audioinput',{index:1})
      await p.waitForSelector('#tryMic:enabled')
      await p.click('#tryMic')
      await p.waitForFunction(()=>micLevel.value>0)
      await check(p,size+' active')
      if(width===920||width===320)await snap(p,size+'active')
      await p.click('#tryMic')
      assert.ok(await p.isHidden('#micLevel'))
      await p.click('#tryOutput')
      await p.waitForSelector('#tryOutput.testing')
      await check(p,size+' tone')
      await p.click('#videoTab')
      assert.ok(!await p.isVisible('#tryOutput.testing'))
      await check(p,size+' video')
      assert.deepEqual(await p.locator('#soundTab').boundingBox(),position)
      if(width===920||width===320||width===568)await snap(p,size+'video')
      await p.keyboard.press('Escape')
      await p.waitForSelector('#devices',{state:'hidden'})
      assert.equal(await p.inputValue('#label'),'Тестовая комната')
      assert.equal(await p.inputValue('#nick'),'Участник')
      assert.equal(await p.evaluate(()=>document.activeElement.id),'entrySound')
    }
    await p.evaluate(()=>window.conceal=true)
    await p.click('#entrySound')
    await p.waitForSelector('#allowDevices')
    await check(p,colorScheme+' no permission')
    await snap(p,colorScheme+'access')
    await p.click('#devicesDone')
    await p.click('#byLink')
    await p.fill('#link','invalid')
    await p.click('#join')
    await p.waitForSelector('#notice')
    await snap(p,colorScheme+'error')
    await check(p,colorScheme+' invalid')
    assert.ok(await p.evaluate(()=>document.getElementById('link').getBoundingClientRect().bottom<=document.getElementById('notice').getBoundingClientRect().top))
    await p.click('#new')
    assert.equal(await p.inputValue('#label'),'Тестовая комната')
    await p.click('#byLink')
    assert.equal(await p.inputValue('#link'),'invalid')
    assert.ok(await p.isHidden('#notice'))
    await p.close()
    console.log(colorScheme+' · 6 sizes · alignment, preview, permission, error, focus, draft OK')
  }
  assert.deepEqual(errors,[])
}finally{await browser.close();server.close()}
