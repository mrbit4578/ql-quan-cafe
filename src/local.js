import {randomUUID as uuid} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {check,num,str,dayAt,range} from './shared.js'

const row=(rows,id)=>rows.find(x=>x.id===id)
const sum=(rows,k)=>rows.reduce((s,x)=>s+x[k],0)
function active(rows,id) {
  const r=row(rows,id)
  check(r?.active,'Đã ẩn hoặc không tồn tại')
  return r
}
function table(db,id) {
  const t=active(db.tables,id)
  active(db.areas,t.area_id)
  return t
}
function open(db,id) {
  return db.orders.find(o=>o.status==='OPEN' && o.table_id===id)
}
function calc(o) {
  const live=o.lines.filter(l=>!l.cancel)
  for(const l of live) {
    const base=l.price*l.qty
    l.saving=Math.min(base-1,Math.round(base*o.discount/100))
    const net=base-l.saving
    l.tax=Math.round(net*l.vat/(l.included?100+l.vat:100))
    l.amount=net+(l.included?0:l.tax)
  }
  o.subtotal=live.reduce((s,l)=>s+l.price*l.qty,0)
  o.saving=sum(live,'saving')
  o.tax=sum(live,'tax')
  o.total=sum(live,'amount')
  check(o.total<=999999999,'Phiếu vượt giới hạn 999.999.999 đ')
}
function bill(db,id) {
  const o=row(db.orders,id)
  check(o,'Không có phiếu',404)
  const reversal=db.reversals.find(r=>r.order_id===id)??null
  return {...o,state:reversal?.kind??o.status,reversal,
    events:db.payments.filter(p=>p.order_id===id),
    prints:db.prints.filter(p=>p.order_id===id && p.kind!=='TEMP').length}
}
function drawer(db,shift) {
  const matches=e=>e.shift_id===shift.id
  const cash=sum(db.payments.filter(e=>matches(e)&&e.method==='cash'),'amount')
  const bank=sum(db.payments.filter(e=>matches(e)&&e.method==='bank'),'amount')
  const movements=sum(db.cash.filter(matches),'amount')
  return {...shift,cash,bank,movements,expected:shift.opening+cash+movements}
}
function adminSave(db,p) {
  if(p.entity==='settings') {
    check(/^([01]\d|2[0-3]):[0-5]\d$/.test(p.cutoff) && typeof p.included==='boolean')
    db.settings={name:str(p.name),phone:str(p.phone),address:str(p.address,240),email:str(p.email),
      cutoff:p.cutoff,vat:num(p.vat,0,100),included:p.included}
    return 'settings'
  }
  check(['areas','groups','tables','menu'].includes(p.entity))
  const rows=db[p.entity]
  const old=p.id?row(rows,p.id):null
  check(!p.id || old,'Không tìm thấy')
  const id=old?.id||uuid(), name=str(p.name)
  check(typeof p.active==='boolean')
  const val={id,name,active:p.active}
  if(p.entity==='menu') {
    check(row(db.groups,p.group_id))
    Object.assign(val,{group_id:p.group_id,unit:str(p.unit,24),price:num(p.price,1,9999999),
      stock:old?.stock??null,code:old?.code||'X'+id.slice(0,8)})
  } else {
    if(p.entity==='tables') {
      check(row(db.areas,p.area_id) && !open(db,id),'Bàn đang phục vụ hoặc khu vực không tồn tại')
      val.area_id=p.area_id
    }
    if(p.entity==='areas' && !val.active)
      check(!db.tables.some(t=>t.area_id===id && open(db,t.id)),'Khu vực đang phục vụ')
    check(!rows.some(x=>x.id!==id && x.area_id===val.area_id && x.name.toLowerCase()===name.toLowerCase()),'Tên bị trùng')
  }
  if(old) Object.assign(old,val)
  else rows.push(val)
  return id
}
// Stock counts available sale units. A null balance means tracking is disabled.
function adjust(db,item,mode,qty,reason,actor,at,order_id=null) {
  check(item && ['sale','cancel','in','out','set','off'].includes(mode))
  const before_qty=item.stock
  const automatic=mode==='sale'||mode==='cancel'
  if(automatic && before_qty===null)return
  if(!automatic){
    if(mode==='off'||before_qty===null) {
      check(!db.orders.some(o=>o.status==='OPEN'&&o.lines.some(l=>!l.cancel&&l.code===item.code)),
        'Hãy hoàn tất phiếu đang dùng món trước khi bật hoặc tắt kho')
    }
    if(mode!=='set') check(before_qty!==null,'Cần đặt tồn đầu trước')
    if(mode!=='off')num(qty,mode==='set'?0:1)
  }
  const after_qty=mode==='off'?null:mode==='set'?qty:before_qty+(mode==='out'?-qty:qty)
  if(after_qty!==null)check(Number.isInteger(after_qty)&&after_qty>=0&&after_qty<=999999999,'Không đủ tồn hoặc vượt giới hạn kho')
  item.stock=after_qty
  db.stock_log.push({id:uuid(),item_id:item.id,mode,at,actor,order_id,reason,before_qty,after_qty})
}
export function localRPC(db,me,action,p={},at=new Date().toISOString()) {
  check(me?.id && ['admin','cashier','waiter'].includes(me.role),'Chưa đăng nhập',401)
  const admin=me.role==='admin', till=me.role!=='waiter'
  const allow=ok=>check(ok,'Không đủ quyền',403)
  const business_date=dayAt(at,db.settings.cutoff)
  const shift=db.shifts.find(s=>!s.closed_at)
  if(action==='state') {
    const {v,settings,areas,tables,groups,menu}=db
    if(p.v===v && p.day===business_date && p.role===me.role) return {same:true}
    return {v,day:business_date,me,settings,areas,tables,groups,menu,stock_log:admin?db.stock_log.slice(-100).reverse():[],
      orders:db.orders.filter(o=>o.status==='OPEN').map(o=>bill(db,o.id)),
      shift:shift?(till?drawer(db,shift):{id:shift.id}):null,
      shifts:till?db.shifts.slice(-30).reverse().map(s=>drawer(db,s)):[],
      cash:till?db.cash.filter(c=>c.shift_id===shift?.id):[]}
  }
  if(action==='bill') {
    const b=bill(db,p.id)
    allow(till || b.status==='OPEN')
    return b
  }
  if(action==='audit') {
    allow(admin)
    return db.audit.filter(a=>!p.before||a.v<p.before).slice(-100).reverse()
  }
  if(action==='report') {
    allow(till)
    range(p)
    return db.payments.filter(e=>e.business_date>=p.from && e.business_date<=p.to)
      .map(e=>{
        const o=row(db.orders,e.order_id)
        return {...e,number:o.number,table_name:o.table_name,lines:o.lines.filter(l=>!l.cancel)}
      })
  }
  check(action==='write')
  const {op,key,v}=p
  check(typeof key==='string' && /^[a-zA-Z0-9_-]{12,80}$/.test(key),'Thiếu khóa gửi lại')
  const token=me.id+':'+key
  const last=db.keys[token]
  if(last) {
    check(isDeepStrictEqual(last.p,p),'Khóa đã dùng cho nội dung khác',409)
    return last.result
  }
  check(v===db.v,'Dữ liệu đã thay đổi, tải lại trước khi thao tác',409)
  check(['stock','start','close','cash','save','open','add','cancel','discount','move','merge','pay','reverse','print'].includes(op))
  if(op==='stock'||op==='save'||op==='reverse') allow(admin)
  else if(!['open','add','print'].includes(op)) allow(till)
  const actor=me.id
  const reason=()=>str(p.reason,240)
  const result={v:v+1}
  if(op==='save') {
    if(p.entity==='menu' && p.id) result.old_price=row(db.menu,p.id)?.price
    result.id=adminSave(db,p)
  }
  else if(op==='stock') {
    check(['set','off','in','out'].includes(p.mode))
    adjust(db,row(db.menu,p.item_id),p.mode,p.qty,reason(),actor,at)
    result.id=p.item_id
  }
  else if(op==='start') {
    check(!shift,'Đang có ca mở',409)
    const id=uuid()
    db.shifts.push({id,opening:num(p.opening),opened_at:at,opened_by:actor,closed_at:null})
    result.id=id
  } else {
    if(op!=='print') check(shift,'Cần mở ca trước',409)
    const shift_id=shift?.id
    if(op==='cash') {
      check(['in','out'].includes(p.type))
      db.cash.push({id:uuid(),shift_id,at,actor,reason:reason(),amount:num(p.amount,1)*(p.type==='in'?1:-1)})
    } else if(op==='close') {
      check(!db.orders.some(o=>o.status==='OPEN'),'Còn bàn chưa thanh toán',409)
      const expected=drawer(db,shift).expected
      const counted=num(p.counted,0,99999999999)
      Object.assign(shift,{closed_at:at,closed_by:actor,counted,difference:counted-expected})
      result.difference=shift.difference
    } else {
      let o=row(db.orders,p.id)
      if(op==='open') {
        const t=table(db,p.table_id)
        check(!open(db,t.id),'Bàn đã có phiếu',409)
        db.counters[business_date]=(db.counters[business_date]||0)+1
        const number=business_date.replaceAll('-','')+'-'+String(db.counters[business_date]).padStart(4,'0')
        o={id:uuid(),shift_id,number,table_id:t.id,table_name:t.name,status:'OPEN',opened_at:at,
          closed_at:null,discount:0,reason:null,merged_into:null,shop:{...db.settings},lines:[],paid:0}
        db.orders.push(o)
      }
      check(o,'Không tìm thấy phiếu',404)
      result.id=o.id
      const order_id=o.id
      if(op==='print') {
        check(['PAID','OPEN'].includes(o.status))
        if(o.status==='PAID') allow(till)
        const b=bill(db,o.id)
        const kind=o.status==='OPEN'?'TEMP':b.prints?'REPRINT':'BILL'
        db.prints.push({order_id,at,actor,kind})
        Object.assign(result,{kind,count:kind==='TEMP'?db.prints.filter(x=>x.order_id===o.id && x.kind==='TEMP').length:b.prints+1})
      } else if(op==='reverse') {
        check(o.status==='PAID' && !db.reversals.some(x=>x.order_id===o.id),'Không thể đảo phiếu này',409)
        check(['VOID','REFUNDED'].includes(p.kind))
        db.reversals.push({order_id,shift_id,actor,at,kind:p.kind,reason:reason()})
        for(const e of db.payments.filter(x=>x.order_id===o.id)) {
          db.payments.push({...e,id:uuid(),original_id:e.id,amount:-e.amount,kind:p.kind,
            tender:0,change:0,shift_id,actor,at,business_date})
        }
      } else {
        check(o.status==='OPEN' && o.shift_id===shift_id,'Phiếu đã khóa',409)
        check(!o.paid||op==='pay','Đã thu một phần, chỉ được thu tiếp',409)
        if(op==='open'||op==='add') {
          const m=active(db.menu,p.item_id), g=active(db.groups,m.group_id)
          adjust(db,m,'sale',-num(p.qty,1,999),o.number,actor,at,order_id)
          const {vat,included}=db.settings
          o.lines.push({id:uuid(),code:m.code,name:m.name,unit:m.unit,group_name:g.name,price:m.price,
            vat,included,qty:num(p.qty,1,999),at,actor,cancel:null})
        } else if(op==='cancel') {
          const l=row(o.lines,p.line_id)
          check(l && !l.cancel,'Dòng đã hủy hoặc không tồn tại')
          l.cancel={reason:reason(),actor,at}
          const qty=num(p.qty??0,0,999)
          adjust(db,db.menu.find(m=>m.code===l.code),'cancel',l.qty-qty,l.cancel.reason,actor,at,order_id)
          if(qty) o.lines.push({...l,id:uuid(),at,actor,qty,cancel:null})
          if(o.lines.every(l=>l.cancel)) Object.assign(o,{status:'CANCELLED',closed_at:at})
        } else if(op==='discount') {
          o.discount=num(p.percent,0,admin?50:10)
          o.reason=reason()
        } else if(op==='move'||op==='merge') {
          result.from=o.table_id
          const t=table(db,p.target)
          check(t.id!==o.table_id)
          const dest=open(db,t.id)
          if(op==='move') {
            check(!dest,'Bàn đích có khách',409)
            Object.assign(o,{table_id:t.id,table_name:t.name})
          } else {
            check(dest && !dest.paid && !dest.discount && !o.discount && dest.shift_id===shift_id,
              'Cần bàn đang phục vụ, chưa thu tiền và chưa giảm giá',409)
            dest.lines.push(...o.lines)
            dest.lines.sort((a,b)=>a.at.localeCompare(b.at))
            calc(dest)
            Object.assign(o,{status:'MERGED',closed_at:at,merged_into:dest.id,lines:[]})
            result.id=dest.id
          }
        } else if(op==='pay') {
          check(['cash','bank'].includes(p.method))
          const amount=num(p.amount,1,o.total-o.paid)
          const tender=p.method==='cash'?num(p.tender,amount,9999999999):amount
          const change=tender-amount
          db.payments.push({id:uuid(),order_id,shift_id,actor,at,method:p.method,amount,tender,change,
            kind:'PAY',business_date,before_amount:o.paid,original_id:null})
          o.paid+=amount
          if(o.paid===o.total) Object.assign(o,{closed_at:at,status:'PAID'})
          Object.assign(result,{change,remaining:o.total-o.paid})
        }
        if(o.status!=='MERGED') calc(o)
      }
    }
  }
  db.v++
  db.audit.push({v:db.v,at,actor,role:me.role,op,details:p,result})
  db.keys[token]={p,result}
  return result
}
