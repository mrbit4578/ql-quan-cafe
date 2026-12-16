import {seed} from '../src/seed.js'
import {writeFileSync} from 'node:fs'
const {settings,areas,tables,groups,menu}=seed()
const body=v=>"'"+JSON.stringify(v).replaceAll("'","''")+"'"
const rows=menu.map(x=>"INSERT OR IGNORE INTO menu_items(id,body) VALUES ('"+x.id+"',"+body(x)+");")
writeFileSync(new URL('../data/seed.d1.sql',import.meta.url),[
  '-- Only missing IDs are added. Do not seed before disaster recovery.',
  "INSERT OR IGNORE INTO control(id,v,catalog_v,cutoff,live) VALUES (1,0,0,'02:00',NULL);",
  'INSERT OR IGNORE INTO catalog(id,body) VALUES (1,'+body({settings,areas,tables,groups})+');',
  ...rows,''
].join('\n'))
