import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {server} from './server.js'
import {validRoll,rollText} from './dice.js'

await mkdir('test-results',{recursive:true})
const url=(process.env.TEST_SITE||'http://127.0.0.1:'+(process.env.PORT||4198)+'/')+'#v3.'+randomBytes(24).toString('hex')+'.Studio'
const browser=await chromium.launch({args:['--no-proxy-server']})
const errors=[]
async function guest(i,width,height,theme){
  const p=await browser.newPage({viewport:{width,height},colorScheme:theme,reducedMotion:i===2?'reduce':'no-preference'})
  p.on('pageerror',e=>errors.push(e.message.slice(0,100)))
  p.setDefaultTimeout(25000)
  await p.goto(url)
  await p.uncheck('#entryMic')
  await p.fill('#nick','Гость '+i)
  await p.click('#join')
  await p.click('#chatBtn')
  return p
}
const shot=(p,name)=>p.screenshot({path:'test-results/dice-'+name+'.png'})
async function check(p){
  const issues=await p.evaluate(()=>{
    const list=[]
    for(const el of document.querySelectorAll('#chatPanel,#send,#composer,#messages,#choice,#diceMenu,.outcome,.options,#draw')){
      if(el.getClientRects().length&&el.scrollWidth>el.clientWidth+1)list.push(el.id||el.className)
    }
    for(const el of document.querySelectorAll('#attach,#dice,#send .primary,#choiceClose')){
      if(!el.getClientRects().length)continue
      const a=el.getBoundingClientRect(),b=el.querySelector('svg').getBoundingClientRect()
      if(Math.abs(a.left+a.right-b.left-b.right)>2||Math.abs(a.top+a.bottom-b.top-b.bottom)>2)list.push(el.id+' icon')
    }
    return list
  })
  assert.deepEqual(issues,[])
}
const choose=async p=>{await p.click('#dice');await p.click('#chooseGame')}
const results=p=>p.locator('.roll').evaluateAll(nodes=>nodes.map(el=>[el.querySelector('.cube').dataset.value,el.textContent]))
const send=async(p,text)=>{await p.fill('#msg',text);await p.press('#msg','Enter')}
try{
  for(const value of [0,7,2.3,'2',-1])assert.ok(!validRoll({value,options:[]}))
  assert.ok(!validRoll({value:3,options:['A','B']}))
  assert.ok(!validRoll({value:1,options:['A','a']}))
  assert.ok(validRoll({value:6,options:[]}))
  assert.match(rollText({value:2,options:['A','B']}),/2 — B/)
  const a=await guest(1,1180,760,'dark')
  const b=await guest(2,320,640,'light')
  await a.waitForSelector('#tiles article:nth-child(2)')
  await b.click('#close')
  await a.fill('#msg','Черновик')
  await a.click('#dice')
  await check(a)
  await shot(a,'menu')
  assert.equal(await a.locator('#dice').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(211, 187, 255)')
  await a.keyboard.press('Escape')
  assert.ok(await a.isHidden('#diceMenu'))
  assert.ok(await a.isVisible('#chatPanel'))
  await a.click('#dice')
  await a.click('#throwDie')
  assert.equal(await a.inputValue('#msg'),'Черновик')
  await a.waitForSelector('.rolling')
  await a.evaluate(()=>{
    window.first=document.querySelector('.cube')
    for(const animation of first.closest('.roll').getAnimations({subtree:true})){
      animation.pause()
      animation.currentTime=309
    }
  })
  await a.locator('#messages').screenshot({path:'test-results/dice-motion.png'})
  await a.evaluate(()=>first.closest('.roll').getAnimations({subtree:true}).forEach(animation=>animation.play()))
  await a.press('#msg','Enter')
  assert.ok(await a.evaluate(()=>first===document.querySelector('.cube')))
  await b.waitForSelector('#chatBtn.unread')
  await b.click('#chatBtn')
  await b.waitForSelector('.roll')
  assert.equal(await b.locator('.rolling').count(),0)
  await a.waitForSelector('.rolling',{state:'detached'})
  assert.deepEqual(await results(a),await results(b))
  await send(b,'Во что сыграем?')
  await choose(b)
  await check(b)
  await shot(b,'form')
  for(const invalid of ['','А','Вариант\nвариант','1\n2\n3\n4\n5\n6\n7','A'.repeat(61)+'\nB']){
    await b.fill('#choices',invalid)
    await b.click('#draw .primary')
    assert.ok(await b.isVisible('#choiceError'))
  }
  await shot(b,'error')
  const games=['Шахматы','Нарды','Домино']
  await b.fill('#choices',games.join('\n'))
  await b.click('#choiceClose')
  assert.ok(await b.evaluate(()=>document.activeElement.id==='dice'))
  await choose(b)
  assert.equal(await b.inputValue('#choices'),games.join('\n'))
  await b.click('#draw .primary')
  await a.waitForSelector('.winner')
  await a.waitForSelector('.rolling',{state:'detached'})
  await a.click('.options summary')
  await b.click('.options summary')
  const n=Number((await results(b))[1][0])
  assert.equal(await a.innerText('.winner'),games[n-1])
  assert.deepEqual(await a.locator('.options li').allTextContents(),games)
  assert.deepEqual(await results(a),await results(b))
  await check(a);await check(b)
  await shot(a,'result');await shot(b,'small')
  console.log('Same result, real-time roll, draft, menu, validation and reduced motion OK')
  await send(a,'🎲')
  await b.waitForFunction(()=>document.querySelectorAll('.roll').length===3)
  await send(a,'🎲 ещё')
  assert.equal(await a.locator('.roll').count(),3)
  await choose(a)
  await a.fill('#choices','A'.repeat(60)+'\n<игра>\n3\n4\n5\n6')
  await a.click('#draw .primary')
  await b.waitForFunction(()=>document.querySelectorAll('.roll').length===4)
  assert.equal(await b.locator('.options li').nth(4).textContent(),'<игра>')
  await b.locator('.options summary').last().click()
  await check(b)
  const c=await guest(3,912,670,'light')
  await c.waitForFunction(()=>document.querySelectorAll('.roll').length===4)
  assert.equal(await c.locator('.rolling').count(),0)
  assert.deepEqual(await results(c),await results(a))
  assert.equal(await c.locator('#messages > div').count(),7)
  const copy=await results(c)
  await a.close();await b.close()
  await c.reload()
  await c.click('.savedRow button:first-child')
  await c.click('#join');await c.click('#chatBtn')
  assert.deepEqual(await results(c),copy)
  assert.equal(await c.locator('.rolling').count(),0)
  assert.deepEqual(errors,[])
  console.log('Emoji, plain text, late join, persisted history without peers OK')
}finally{await browser.close();server.close()}
