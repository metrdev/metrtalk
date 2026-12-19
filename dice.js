const $=id=>document.getElementById(id)
const clean=s=>s.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim()
function problem(options){
  if(options.length<2||options.length>6)return 'Введите от 2 до 6 вариантов.'
  if(options.some(s=>s.length>60))return 'Сократите каждый вариант до 60 символов.'
  if(new Set(options.map(s=>s.toLowerCase())).size!==options.length)return 'Уберите повторяющиеся варианты.'
}
export function validRoll(roll){
  const list=roll?.options
  return Array.isArray(list)&&list.length<=6&&Number.isInteger(roll.value)&&
    roll.value>=1&&roll.value<=(list.length||6)&&(!list.length||
    (list.every(s=>typeof s==='string'&&s.length>0&&s.length<=60&&s===clean(s))&&!problem(list)))
}
// A plain text result remains readable in clients without dice support.
export function rollText({value,options}){
  const result='🎲 Выпало '+value
  return options.length?result+' — '+options[value-1]+'\n'+options.map((s,i)=>(i+1)+'. '+s).join('\n'):result
}
function draw(count){
  const byte=new Uint8Array(1)
  do{crypto.getRandomValues(byte)}while(byte[0]>=256-256%count)
  return 1+byte[0]%count
}

export function setupDice(post){
  const menu=$('diceMenu'),button=$('dice'),dialog=$('choice'),input=$('choices'),error=$('choiceError')
  function hide(){
    menu.hidden=true
    button.setAttribute('aria-expanded','false')
  }
  function roll(options=[]){
    const result={value:draw(options.length||6),options}
    post(rollText(result),result)
  }
  button.onclick=()=>{
    if(!menu.hidden)return hide()
    menu.hidden=false
    button.setAttribute('aria-expanded','true')
    $('throwDie').focus()
  }
  const outside=e=>{
    if(!menu.hidden&&!menu.contains(e.target)&&!button.contains(e.target))hide()
  }
  document.addEventListener('pointerdown',outside)
  document.addEventListener('focusin',outside)
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!menu.hidden){
      e.stopImmediatePropagation()
      hide()
      button.focus()
    }
  },true)
  $('throwDie').onclick=()=>{
    hide()
    roll()
    button.focus()
  }
  $('chooseGame').onclick=()=>{
    hide()
    button.focus()
    dialog.showModal()
  }
  $('choiceClose').onclick=()=>dialog.close()
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
  input.oninput=()=>{
    error.hidden=true
    input.removeAttribute('aria-invalid')
  }
  $('draw').onsubmit=e=>{
    e.preventDefault()
    const options=input.value.split('\n').map(clean).filter(Boolean)
    const message=problem(options)
    if(message){
      error.textContent=message
      error.hidden=false
      input.setAttribute('aria-invalid','true')
      input.focus()
      error.scrollIntoView({block:'nearest'})
      return
    }
    dialog.close()
    roll(options)
  }
  return {roll,hide}
}

function part(parent,tag,cls,text){
  const node=document.createElement(tag)
  node.className=cls
  if(text)node.textContent=text
  parent.append(node)
  return node
}
export function renderRoll(line,{value,options},live){
  const row=part(line,'section','roll')
  const stage=part(row,'span','dieStage')
  stage.setAttribute('aria-hidden','true')
  const cube=part(stage,'span','cube')
  cube.dataset.value=value
  const result=part(row,'span','outcome')
  part(result,options.length?'span':'strong','score','Выпало '+value)
  if(options.length){
    part(result,'strong','winner',options[value-1])
    const details=part(line,'details','options')
    part(details,'summary','','Все варианты · '+options.length)
    const list=part(details,'ol','')
    options.forEach((s,i)=>part(list,'li',i+1===value?'selected':'',s))
    details.ontoggle=()=>{if(details.open)details.scrollIntoView({block:'nearest'})}
  }
  const face=n=>part(cube,'i','face dots'+n)
  if(live&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
    for(let n=1;n<=6;n++)face(n)
    row.classList.add('rolling')
    cube.onanimationend=()=>{
      row.classList.remove('rolling')
      cube.replaceChildren()
      face(value)
      cube.onanimationend=null
    }
  }else face(value)
}
