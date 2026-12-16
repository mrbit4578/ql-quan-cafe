import {Miniflare,convertV4MiniflareOptions} from 'miniflare'
import {build} from 'esbuild'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {makeStaff} from './staff.js'
const schema=readFileSync('migrations/0001_pos.sql','utf8')
const seed=readFileSync('data/seed.d1.sql','utf8')
export const demo={admin:'QuanLy!2026',cashier:'ThuNgan!2026',waiter:'PhucVu!2026'}
export const branches=[{id:'ct',name:'Cần Thơ',binding:'DB'},{id:'sg',name:'Sài Gòn',binding:'DB_SG'}]
export const lines=s=>s.split('\n').filter(x=>x && !x.startsWith('--'))
export async function simulate({persist=false}={}){
  const bundle=async entry=>(await build({entryPoints:[entry],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022'})).outputFiles[0].text
  const opts={compatibilityDate:'2026-06-01',modules:true}
  const config=convertV4MiniflareOptions({
    workers:[{name:'pages',...opts,script:await bundle('scripts/gateway.js'),serviceBindings:{POS:'api'}},
    {name:'api',...opts,script:await bundle('worker/index.js'),
      d1Databases:{DB:'cafe-ct',DB_SG:'cafe-sg'},r2Buckets:{VAULT:'cafe-backup'},
      bindings:{SITES:JSON.stringify(branches),LOCAL_DEMO:JSON.stringify(demo),LOCAL_STATS:'1'}}]
  })
  if(persist)config.resourcePersistencePath=process.env.POS_LOCAL_DIR||'.wrangler/pos-simulator'
  const mf=new Miniflare(config)
  try {
    const dbs={}
    for(const {id,binding} of branches){
      const db=dbs[id]=await mf.getD1Database(binding,'api')
      if(!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='control'").first()){
        const sqlite=new DatabaseSync(':memory:')
        sqlite.exec(schema)
        const schemaSQL=sqlite.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all().map(r=>r.sql)
        sqlite.close()
        const people=[]
        for(const [role,password] of Object.entries(demo)){
          const {sql}=await makeStaff(role,role,role,password)
          people.push(...sql.split(';\n').filter(Boolean))
        }
        for(const part of [schemaSQL,lines(seed),lines(seed),people])
          for(let j=0;j<part.length;j+=35) await db.batch(part.slice(j,j+35).map(t=>db.prepare(t)))
      }
    }
    return {mf,dbs}
  } catch(e){await mf.dispose();throw e}
}
