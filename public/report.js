function check(ok,message) {if(!ok)throw Error(message)}
export function csv(rows) {
  function escape(x) {
    let s=String(x??'')
    if(typeof x==='string' && /^(?:[\t\n\r]|[\s\p{Cf}]*[=+@\-＝＋－＠])/u.test(s)) s="'"+s
    return '"'+s.replaceAll('"','""')+'"'
  }
  return '\uFEFF'+rows.map(r=>r.map(escape).join(',')).join('\r\n')+'\r\n'
}
// A payment covers a consecutive interval of the bill. Reversals unwind
// exactly the same interval. No fractional VND, even across business dates.
export function summarize(events) {
  const r={net:0,cash:0,bank:0,gross:0,returned:0,days:{},week:[0,0,0,0,0,0,0],items:[],events:[]}
  const items=new Map()
  for(const {lines,...e} of events) {
    r.events.push(e)
    r.net+=e.amount
    r[e.method]+=e.amount
    if(e.amount>0) r.gross+=e.amount
    else r.returned-=e.amount
    const d=e.business_date
    r.days[d]=(r.days[d]||0)+e.amount
    r.week[(new Date(d).getUTCDay()+6)%7]+=e.amount
    let at=0
    for(const l of lines) {
      const start=Math.max(at,e.before_amount)
      const end=Math.min(at+l.amount,e.before_amount+Math.abs(e.amount))
      at+=l.amount
      if(end<=start) continue
      const key=JSON.stringify([l.code,l.name,l.group_name,l.unit,l.price])
      const row=items.get(key)||{code:l.code,name:l.name,group:l.group_name,price:l.price,unit:l.unit,qty:0,amount:0}
      row.amount+=(end-start)*Math.sign(e.amount)
      if(end===at) row.qty+=l.qty*Math.sign(e.amount)
      items.set(key,row)
    }
  }
  r.items=[...items.values()].sort((a,b)=>b.amount-a.amount)
  check(r.items.reduce((s,i)=>s+i.amount,0)===r.net,'Lệch đối soát món',500)
  return r
}
export function exportReport(r,mode) {
  return mode==='items' ? csv([['Mã','Nhóm','Tên món','ĐVT','Đơn giá','SL đã thu đủ dòng','Doanh thu'],
    ...r.items.map(x=>[x.code,x.group,x.name,x.unit,x.price,x.qty,x.amount])]) :
    csv([['Ngày KD','Thời điểm','Số phiếu','Bàn','Ca','Phương thức','Số tiền','Khách đưa','Thối','Loại','Mã giao dịch','Đảo của'],
    ...r.events.map(x=>[x.business_date,x.at,x.number,x.table_name,x.shift_id,x.method,x.amount,x.tender,x.change,x.kind,x.id,x.original_id])])
}
