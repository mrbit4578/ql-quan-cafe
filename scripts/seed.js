import {seed} from '../src/seed.js'
import {writeFileSync} from 'node:fs'
const d=seed()
const sql=['-- Generated from data/seed.sample.json. Keeps edited rows on rerun.','begin;']
for(const [name,rows] of Object.entries({settings:[{id:1,...d.settings}],areas:d.areas,tables:d.tables,menu_groups:d.groups,menu_items:d.menu})) {
  const cols=Object.keys(rows[0])
  const values=rows.map(r=>'('+cols.map(c=>r[c]===null?'null':typeof r[c]==='string'?"'"+r[c].replaceAll("'","''")+"'":r[c]).join(', ')+')')
  sql.push('insert into cafe.'+name+' ('+cols.join(', ')+') values\n'+values.join(',\n')+'\non conflict (id) do nothing;')
}
writeFileSync(new URL('../sql/002_seed.sql',import.meta.url),sql.join('\n')+'\ncommit;\n')
