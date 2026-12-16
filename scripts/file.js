import {backup,restore,dbPath} from '../src/file.js'
const [op,path,target]=process.argv.slice(2)
if(op==='backup') {
  const out=path||dbPath()+'.'+Date.now()+'.bak'
  backup(dbPath(),out)
  console.log(out)
} else if(op==='restore' && path && target) {
  restore(path,target)
  console.log(target)
} else throw Error('npm run backup -- [file.bak] | npm run restore -- file.bak new.json')
