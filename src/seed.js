import {readFileSync} from 'node:fs'
const data=JSON.parse(readFileSync(new URL('../data/seed.sample.json',import.meta.url)))
const key=s=>s.toLowerCase().replace(/\s/g,'').normalize('NFD').replace(/\p{M}/gu,'')
const id=(prefix,i)=>prefix+String(i+1).padStart(3,'0')
export function seed(db={}) {
  const s=data.setting
  db.settings??={name:s['TÊN QUÁN'],address:s['ĐỊA CHỈ'],phone:s['ĐIỆN THOẠI'],email:s.EMAIL,
    vat:0,included:true,cutoff:'02:00'}
  const groups=[...new Set(data.menu.map(m=>m.group))]
  const add=(k,row)=>{
    const a=db[k]??=[]
    if(!a.some(r=>r.id===row.id)) a.push({...row,active:true})
  }
  data.areas.forEach((a,i)=>{
    add('areas',{id:id('A',i),name:a.name})
    a.tables.forEach((name,j)=>add('tables',{id:id('T',i*100+j),area_id:id('A',i),name}))
  })
  groups.forEach((name,i)=>add('groups',{id:id('G',i),name}))
  data.menu.forEach(({name,group,unit,price},i)=>{
    const code=id('M',i)
    const twin=data.menu.filter(m=>key(m.name)===key(name)).length>1
    add('menu',{id:code,group_id:id('G',groups.indexOf(group)),code,stock:null,
      name:twin?name+' · '+code:name,unit,price})
  })
  for(const k of ['orders','payments','shifts','cash','prints','audit','reversals','stock_log']) db[k]??=[]
  db.v??=0
  db.keys??={}
  db.counters??={}
  return db
}
