import http from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
const types={'.png':'image/png','.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'}
export const server=http.createServer(async(req,res)=>{
  const path=req.url.split(/[?#]/)[0]
  const file=path==='/'?'index.html':path.slice(1)
  if(!/^[a-z0-9-]+\.[a-z]+$/.test(file)||!types[extname(file)])return res.writeHead(404).end()
  try{const data=await readFile('docs/'+file);res.writeHead(200,{'Content-Type':types[extname(file)]+'; charset=utf-8'}).end(data)}
  catch{res.writeHead(404).end()}
})
server.listen(Number(process.env.PORT??4198),'127.0.0.1')