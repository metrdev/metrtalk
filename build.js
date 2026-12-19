import {build} from 'esbuild'
import {cp, readFile, writeFile} from 'node:fs/promises'
await cp('public','docs',{recursive:true})
await build({entryPoints:['app.js'],bundle:true,format:'esm',outfile:'docs/app.js',minify:true,legalComments:'eof'})
const packages=['trystero','@trystero-p2p/core','@trystero-p2p/nostr','@noble/secp256k1']
const notices=await Promise.all(packages.map(async p=>p+'\n'+await readFile('node_modules/'+p+'/LICENSE','utf8')))
await writeFile('docs/NOTICE.txt',notices.join('\n\n'))