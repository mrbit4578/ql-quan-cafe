import {summarize,exportReport} from './report.js'
import {delayFor} from './poll.js'
import {esc as h,money as m,when,receipt,states} from './receipt.js'
const $=s=>document.querySelector(s)
const root=$('#root'),modal=$('#modal')
const icons={
  floor:'M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z',
  shift:'M3 7h18v14H3zM6 7V3h12v4M7 11h10M6 16h3m5 0h3',
  report:'M4 20V10m7 10V4m7 16v-7M2 21h20',
  admin:'M4 6h7m5 0h4M4 12h2m5 0h9M4 18h9m5 0h2M11 4h5v4h-5zM6 10h5v4H6zM13 16h5v4h-5z',
  audit:'M4 7V3m0 4h4M4 7a9 9 0 1 1-1 9M12 7v6l4 2',
  back:'M20 12H4m6-6-6 6 6 6',out:'M9 4H4v16h5m-1-8h13l-5-5m5 5-5 5',
  print:'M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1',
  arrow:'m9 6 6 6-6 6',move:'M3 7h17l-4-4M21 17H4l4 4',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6',
  date:'M3 5h18v16H3zM7 3v4m10-4v4M3 10h18M7 15h3',
  coffee:'M3 9h13v4a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM16 10h2a3 3 0 1 1 0 6h-2M3 22h16M7 6c-3-2 2-2 0-5m5 5c-3-2 2-2 0-5',
  soda:'M9 3h6v3l3 5v10H6V11l3-5zM9 6h6M6 12h12M6 17h12',
  juice:'M5 7h14l-2 14H7zM6 12h12m-7 2 4-11h4',
  smoothie:'M5 9h14l-2 12H7zM4 9h16M6 9a6 6 0 1 1 12 0M14 4l4-3',
  plus:'M5 12h14M12 5v14',check:'m4 12 5 5L20 6',
  edit:'m3 21 5-1L21 7l-4-4L4 16zM14 6l4 4',
  close:'M5 5l14 14M19 5 5 19',discount:'M4 20 20 4M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  bill:'M5 22V3l3 2 4-2 4 2 3-2v19l-3-2-4 2-4-2zM9 10h6m-6 5h4'
}
const ico=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" class="icon"><path d="${icons[k]}"/></svg>`
const btn=(action,label,cls='',val='',extra='')=>`<button type="button" class="${cls}" data-a="${action}" data-id="${h(val)}" ${extra}>${label}</button>`
const closeBtn=btn('dismiss',ico('close'),'ghost square','','aria-label="Đóng"')
const pair=(label,value,cls='')=>`<div class="pair ${cls}"><span>${label}</span><strong>${value}</strong></div>`
const input=(name,label,value='',type='text',more='')=>`<label>${label}<input type="${type}" name="${name}" value="${h(value)}" required ${type==='number'?'min="0" step="1" inputmode="numeric"':''} ${more}></label>`
const select=(name,label,list,val)=>`<label>${label}<select name="${name}" required>${list.map(([v,l])=>`<option value="${h(v)}" ${val===v?'selected':''}>${h(l)}</option>`).join('')}</select></label>`
const today=s=>s.split('-').reverse().join('/')
const addDays=(s,n)=>new Date(Date.parse(s)+86400000*n).toISOString().slice(0,10)
const roles={admin:'Quản trị',cashier:'Thu ngân',waiter:'Phục vụ'}
const titles={floor:'Sơ đồ bàn',shift:'Ca làm việc',report:'Doanh thu',admin:'Quản lý',audit:'Nhật ký'}
const entities={menu:'Thực đơn',stock:'Tồn kho',groups:'Nhóm món',areas:'Khu vực',tables:'Bàn',settings:'Quán & thuế'}
const ops={stock:'Điều chỉnh kho',open:'Mở bàn',add:'Thêm món',cancel:'Sửa / hủy món',move:'Chuyển bàn',merge:'Gộp bàn',save:'Sửa danh mục',pay:'Thanh toán',print:'In phiếu',reverse:'Đảo giao dịch',discount:'Giảm giá',cash:'Thu chi',start:'Mở ca',close:'Chốt ca'}
let sites=[],branch='',s,demo,local=false,page='floor',area,table,filter='all',group='',search='',qty=1,entity='menu',busy=false,polling=false
let report,log=[],period,chartMode='day',dialogSubmit,pending,connected=true,timeout,epoch=0
const till=()=>s.me.role!=='waiter'
const find=(key,id)=>s[key].find(r=>r.id===id)
const order=t=>s.orders.find(o=>o.table_id===t)
const activeTables=()=>s.tables.filter(t=>t.active && find('areas',t.area_id)?.active)
const empty=t=>`<div class="empty">${t}</div>`
const price=(label,n)=>pair(label,m(n))
const status=t=>{connected=t;const dot=$('#connection');if(dot){dot.className=t?'live':'down';dot.textContent=t?'Đã đồng bộ':'Mất kết nối'}}
function message(msg,bad=false) {
  const el=$('#toast')
  clearTimeout(timeout)
  el.className=bad?'bad':''
  el.textContent=msg
  el.hidden=false
  timeout=setTimeout(()=>el.hidden=true,4200)
}
const syncInfo=()=>({view:page,user:s?.me.id,catalog_v:s?.catalog_v})
async function reportData(p){
  const events=[]
  let cursor,ceiling
  do {
    const part=await api('report',{...p,cursor,ceiling})
    events.push(...part.items)
    cursor=part.cursor
    ceiling=part.ceiling
  } while(cursor)
  return summarize(events)
}
async function api(action,p={}) {
  let res
  try {
    res=await fetch('/api/pos',{method:'POST',headers:{'Content-Type':'application/json','X-POS':'1',...(branch?{'X-POS-Branch':branch}:{})},
      body:JSON.stringify({action,p,...(action==='write'?{sync:syncInfo()}:{})}),signal:AbortSignal.timeout(22000)})
  } catch {status(false);throw Error('Mất kết nối. Kiểm tra mạng và đối soát trước khi thu lại.')}
  if(!res.ok) {
    const out=await res.json().catch(()=>({}))
    if(res.status===401 && s) login()
    throw Object.assign(Error(out.error||'Dịch vụ tạm gián đoạn'),{status:res.status})
  }
  status(true)
  return action==='csv'?res.blob():res.json()
}
function error(e) {
  if(modal.open && $('#modal .error')) $('#modal .error').textContent=e.message
  else if($('#login-error')) $('#login-error').textContent=e.message
  else message(e.message,true)
}
function login() {
  epoch++
  clearTimeout(timer)
  s=null;page='floor';table=null;pending=null;report=null;period=null;log=[]
  modal.close();$('#paper').innerHTML=''
  root.innerHTML=`<main class="login">
    <aside class="intro"><div class="brand"><img src="/logo.svg" alt="">Thu Xưa</div>
    <section><div class="eyebrow">CẦN THƠ &nbsp; / &nbsp; CÀ PHÊ THU XƯA</div>
    <h1>Một ngày mới<br><i>ở quầy quen.</i></h1></section>
    <div class="cup-art"><div></div></div><div class="saucer"></div></aside>
    <section class="login-form"><form id="login"><h2>Đăng nhập</h2><p>Vào quầy quản lý bán hàng</p>
    ${sites.length>1?select('branch','Chi nhánh',sites.map(x=>[x.id,x.name]),branch):''}
    ${input('email',local?'Tài khoản':'Email','',local?'text':'email','autocomplete="username"')}
    ${input('password','Mật khẩu','','password','autocomplete="current-password"')}
    <div class="error" id="login-error"></div><button class="primary">Vào quầy ${ico('arrow')}</button>
    ${local?`<div class="demo"><b>Dùng thử trên máy này</b><div>${Object.entries(roles).map(([id,l])=>btn('demo',l,'',id)).join('')}</div></div>`:''}
    </form></section></main>`
}
function show(title,body,submit,callback) {
  dialogSubmit=callback
  modal.innerHTML=`<form id="dialog-form"><div class="pair"><h2>${h(title)}</h2>${closeBtn}</div>${body}
    <div class="error" role="alert"></div>
    ${submit?`<button class="primary wide">${submit}</button>`:''}</form>`
  if(!modal.open)modal.showModal()
}
function remember(p) {
  pending=p
  if(s) {
    const k='pos:'+branch+':'+s.me.id
    if(p) sessionStorage.setItem(k,JSON.stringify(p))
    else sessionStorage.removeItem(k)
  }
}
async function refresh(force=true,snapshot) {
  const e=epoch
  const r=snapshot||await api('state',{...syncInfo(),...(!force&&s?{v:s.v,day:s.day,role:s.me.role}:{})})
  if(e!==epoch || r.same)return
  if(!force && (busy||modal.open||pending))return
  if(s && s.me.id!==r.me.id){
    login()
    throw Error('Tài khoản của tab đã thay đổi. Vui lòng đăng nhập lại.')
  }
  if(!s)pending=JSON.parse(sessionStorage.getItem('pos:'+branch+':'+r.me.id)||'null')
  if(!force && table && order(table)?.id!==r.orders.find(o=>o.table_id===table)?.id) {
    table=null
    message('Phiếu của bàn đã đổi trên máy khác. Hãy chọn lại bàn.',true)
  }
  if(!r.menu)Object.assign(r,{areas:s.areas,tables:s.tables,settings:s.settings,groups:s.groups,menu:s.menu})
  if(r.updatedItem){
    r.menu=[...r.menu]
    const i=r.menu.findIndex(x=>x.id===r.updatedItem.id)
    r.menu[i<0?r.menu.length:i]=r.updatedItem
  }
  s=r
  if(!s.areas.some(x=>x.id===area&&x.active))area=s.areas.find(x=>x.active)?.id
  if(!activeTables().some(x=>x.id===table))table=null
  if((page==='admin'||page==='audit')&&s.me.role!=='admin'||!till()&&page!=='floor')page='floor'
  if(page==='report')await loadReport()
  if(page==='audit')log=await api('audit')
  render()
}
async function write(op,data={},retry=false) {
  if(pending&&!retry)throw Error('Cần xác minh giao dịch đang chờ')
  const p=retry?pending:{...data,v:s.v,op,key:crypto.randomUUID()}
  remember(p)
  epoch++
  let result
  try {result=await api('write',p)}
  catch(e) {
    if(e.status && e.status<500)remember(null)
    if(e.status===409 || pending) {
      modal.close()
      if(s) {render();await refresh().catch(()=>{})}
    }
    throw e
  }
  remember(null)
  modal.close()
  if(['merge','move'].includes(p.op)) {
    table=p.target;area=find('tables',table).area_id
  }
  if(p.op==='close'||p.op==='pay'&&!result.remaining)table=null
  if(p.op==='cancel' && !p.qty && order(table)?.lines.filter(l=>!l.cancel).length===1)table=null
  if(p.op==='close')message('Đã chốt ca · Chênh lệch '+m(result.difference))
  else if(p.op==='pay')message('Thối lại '+m(result.change)+' · Còn thu '+m(result.remaining))
  else if(p.op!=='print')message('Đã lưu · '+ops[p.op])
  await refresh(true,result.snapshot)
  if(p.op==='print') {
    const b=await api('bill',{id:p.id})
    if(result.kind==='TEMP' && (b.status!=='OPEN'||result.v!==s.v))
      throw Error('Phiếu đã thay đổi, vui lòng kiểm tra trước khi in tạm lại.')
    $('#paper').innerHTML=receipt(b,result)
    window.print()
  } else if(p.op==='pay' && !result.remaining) {
    await viewBill(p.id,'Thối lại '+m(result.change))
  }
  return result
}
function render() {
  const pages=Object.keys(titles).filter(k=>k==='floor'||till()&&(['shift','report'].includes(k)||s.me.role==='admin'))
  const n=sites.length>1?sites.find(x=>x.id===branch)?.name:s.settings.name
  const selected=table?find('tables',table):null
  const title=page==='floor'&&selected?'Gọi món':titles[page]
  root.innerHTML=`<div class="shell"><aside class="rail">
    <div class="brand"><img src="/logo.svg" alt=""><span>${h(n)}</span></div>
    <nav>${pages.map(k=>btn('page',ico(k)+'<span>'+titles[k]+'</span>',k===page?'current':'',k,'aria-label="'+titles[k]+'" title="'+titles[k]+'"')).join('')}</nav>
    <footer><div class="profile"><b>${h(s.me.name)}</b><small>${roles[s.me.role]}${local?' · Local':''}</small></div>
    ${btn('logout',ico('out'),'square ghost','','aria-label="Đăng xuất" title="Đăng xuất"')}</footer>
    </aside>
    <main class="work">
    <div class="top"><div><div class="meta">${ico('date')} ${today(s.day)} <span id="connection"></span></div>
      <h1>${title}</h1>${sites.length>1?'<small>'+h(n)+'</small>':''}</div>
    <div class="tools">${till()?btn(s.shift?'shift':'start',ico('shift')+(s.shift?'Ca đang mở':'Mở ca'),s.shift?'soft':'primary'):''}
    ${btn('logout',ico('out'),'mobile square','','aria-label="Đăng xuất"')}</div></div>
    ${pending?`<div class="notice">Chưa rõ kết quả “${h(ops[pending.op])}”. ${btn('retry','Xác minh với cùng mã gửi')}</div>`:''}
    ${!s.shift && page==='floor'?`<div class="notice">${till()?'Mở ca để bắt đầu nhận món.':'Chờ thu ngân mở ca để nhận món.'}</div>`:''}
    ${({floor,shift,report:reports,admin,audit})[page]()}</main></div>`
  status(connected)
  schedule()
}
function floor() {
  const t=find('tables',table)
  const all=activeTables()
  const inArea=all.filter(t=>t.area_id===area)
  const count=inArea.filter(t=>order(t.id)).length
  const list=inArea.filter(t=>filter==='all'||!!order(t.id)===(filter==='busy'))
  return `<div class="pos ${t?'picked':''}"><section class="left">
    ${t?menu():`<div class="tabs areas">${s.areas.filter(a=>a.active).map(a=>btn('area',h(a.name)+' <span>'+all.filter(t=>t.area_id===a.id).length+'</span>',area===a.id?'on':'',a.id)).join('')}</div>
    <div class="filters">${[['all','Tất cả',inArea.length],['free','Trống',inArea.length-count],['busy','Có khách',count]].map(([id,name,n])=>btn('filter',`<i class="dot ${id}"></i>${name} (${n})`,filter===id?'chosen':'',id)).join('')}</div>
    <div class="tables">${list.map(t=>{
      const o=order(t.id)
      return btn('table',`<div class="tablemark"><i></i><b>${h(t.name)}</b><i></i></div>
      ${o?`<strong>${m(o.total-o.paid)}</strong><small>${o.paid?'Thu một phần':when(o.opened_at).slice(0,5)}</small>`:'<span>Trống</span>'}`,
      'desk '+(o?'occupied':''),t.id)
    }).join('')}</div>${list.length?'':empty('Không có bàn phù hợp')}`}
    </section><aside class="panel ticket" id="ticket">${t?ticket(t):overview(all)}</aside>
    ${t?btn('scroll-ticket',ico('bill')+' Bàn '+h(t.name)+' · '+m(order(t.id)?.total||0),'mobile primary float'):''}</div>`
}
function overview(all) {
  return `<div class="pad"><div class="pair"><h2>Tại quầy</h2>${ico('coffee')}</div>
    <div class="overview"><div><strong>${s.orders.length}</strong> Có khách</div><div><strong>${all.length-s.orders.length}</strong> Bàn trống</div></div>
    <h3>Đang phục vụ</h3>
    ${s.orders.length?s.orders.map(o=>btn('table',`<div><b>Bàn ${h(o.table_name)}</b><small>${h(o.number)}</small></div><strong>${m(o.total-o.paid)}</strong> ${ico('arrow')}`,'row',o.table_id)).join(''):
    `<div class="rest">${ico('coffee')}<h3>Chưa có bàn mở</h3><p>Chọn một bàn trên sơ đồ để gọi món đầu tiên.</p></div>`}</div>`
}
function menu() {
  return `<div class="listhead">${btn('back',ico('back')+' Sơ đồ','back')}
    <label class="search">${ico('search')}<input type="search" placeholder="Tìm món hoặc mã" aria-label="Tìm món" id="search" value="${h(search)}"></label></div>
    <div class="tabs">${btn('group','Tất cả',!group?'on':'')}${s.groups.filter(g=>g.active).map(g=>btn('group',h(g.name),group===g.id?'on':'',g.id)).join('')}</div>
    <div class="quantity">Số lượng mỗi lần thêm ${btn('qty','−','','-1')}<input aria-label="Số lượng" type="number" min="1" max="999" id="qty" value="${qty}">${btn('qty','+','','1')}</div>
    <div id="products">${products()}</div>`
}
function products() {
  const norm=x=>x.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d')
  const list=s.menu.filter(x=>x.active && find('groups',x.group_id)?.active && (!group||x.group_id===group)&&norm(x.name+' '+x.code).includes(norm(search)))
  return list.length?list.map(x=>btn('add',`<div class="pair"><span class="beverage g${h(x.group_id)}">${ico(({G002:'soda',G003:'juice',G004:'soda',G005:'smoothie'})[x.group_id]||'coffee')}</span>
    <small>${h(x.code)} · ${h(x.unit)}${x.stock!=null?'<br>Còn '+x.stock:''}</small></div>
    <strong>${h(x.name)}</strong><div class="pair"><b>${m(x.price)}</b>${ico('plus')}</div>`,
    'product',x.id,x.stock===0||!s.shift||order(table)?.paid?'disabled':'')).join(''):empty('Không tìm thấy món')
}
function totals(b) {
  return `<div class="summary">${price('Giá niêm yết',b.subtotal)}
    ${b.discount?price('Giảm '+b.discount+'%',-b.saving):''}
    ${price('VAT cộng thêm',b.total-b.subtotal+b.saving)}
    ${pair('Tổng cộng',m(b.total),'grand')}
    ${b.paid?price('Đã thu',b.paid)+price('Còn lại',b.total-b.paid):''}</div>`
}
function ticket(t) {
  const o=order(t.id)
  return `<div class="pad"><div class="pair"><div><small>${h(find('areas',t.area_id).name)}</small><h2>Bàn ${h(t.name)}</h2></div>
    ${btn('back',ico('close'),'square ghost','','aria-label="Đóng bàn"')}</div>
    ${!o?`<div class="rest">${ico('bill')}<h3>Phiếu mới</h3><p>Chọn món để mở bàn. Giá và thuế sẽ lưu theo từng dòng.</p></div>`:
    `<div class="meta">${h(o.number)} · ${when(o.opened_at)}</div>
    <div class="lines">${o.lines.map(l=>`<div class="line ${l.cancel?'cancelled':''}"><div><b>${l.qty} × ${h(l.name)}</b>
      <small>${l.cancel?'Đã hủy · '+h(l.cancel.reason)+' · '+when(l.cancel.at)+' · '+h(l.cancel.actor.slice(0,8)):m(l.price)+' · VAT '+l.vat+'% '+(l.included?'đã gồm':'cộng thêm')}</small></div>
      ${!l.cancel?`<strong>${m(l.amount)}</strong>${till()&&!o.paid?btn('edit-line',ico('edit'),'square ghost',l.id,'aria-label="Sửa hoặc hủy món"'):''}`:''}</div>`).join('')}</div>
    ${totals(o)}
    <div class="actions">${btn('view',ico('bill')+' Phiếu tạm','',o.id)}
      ${till()&&!o.paid?btn('transfer',ico('move')+' Chuyển / gộp')+btn('discount',ico('discount')+' Giảm giá'):''}</div>
      ${till()?btn('pay','Thanh toán · '+m(o.total-o.paid),'primary wide'):''}`}
    ${btn('scroll-menu','↑ Quay lại thực đơn','mobile wide')}</div>`
}
const card=(name,val)=>`<div class="panel stat"><small>${name}</small><strong>${val}</strong></div>`
const grid=(heads,rows)=>rows.length?`<div class="scroll"><table><thead><tr>${heads.map(x=>'<th>'+x+'</th>').join('')}</tr></thead>
  <tbody>${rows.map(a=>'<tr>'+a.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`:empty('Chưa có dữ liệu')
function shift() {
  const a=s.shift
  return `${a?`<div class="cards">${card('Tiền đầu ca',m(a.opening))+card('Tiền mặt ròng',m(a.cash))+card('Chuyển khoản ròng',m(a.bank))+card('Tiền két dự kiến',m(a.expected))}</div>
  <section class="panel pad"><div class="pair wrap"><div><h2>Thu chi tiền mặt</h2><small>Ca ${a.id.slice(0,8)} · Mở lúc ${when(a.opened_at)}</small></div>
  <div class="actions">${btn('cash','+ Thu chi')+btn('close','Chốt ca','primary')}</div></div>
  ${grid(['Thời gian','Lý do','Số tiền','Người ghi'],s.cash.map(c=>[when(c.at),h(c.reason),m(c.amount),h(c.actor)]))}</section>`:
  `<section class="panel pad"><h2>Chưa có ca đang mở</h2><p>Nhập tiền đầu ca để bắt đầu phục vụ.</p>${btn('start','Mở ca','primary')}</section>`}
  <section class="panel pad"><h2>30 ca gần nhất</h2>
    ${grid(['Mã ca','Bắt đầu','Kết thúc','Đầu ca','Thu chi','Tiền mặt','CK','Dự kiến','Kiểm đếm','Chênh'],s.shifts.map(x=>[h(x.id.slice(0,8)),when(x.opened_at),when(x.closed_at),m(x.opening),m(x.movements),m(x.cash),m(x.bank),m(x.expected),x.closed_at?m(x.counted):'—',x.closed_at?m(x.difference):'—']))}</section>`
}
function setPeriod(mode) {
  let from=s.day
  if(mode==='week')from=addDays(s.day,-((new Date(s.day).getUTCDay()+6)%7))
  if(mode==='month')from=s.day.slice(0,8)+'01'
  period={mode,from,to:s.day}
}
async function loadReport(){
  if(!period || period.mode!=='custom')setPeriod(period?.mode||'today')
  report=await reportData(period)
}
function bars(title,rows) {
  const max=Math.max(...rows.map(x=>Math.abs(x[1])),1)
  return `<article class="panel pad"><h3>${title}</h3><div class="bars">${rows.map(([label,n])=>`<div class="bar"><span>${h(label)}</span>
    <div><i class="${n<0?'negative':''}" style="width:${Math.abs(n)/max*100}%"></i></div><b>${m(n)}</b></div>`).join('')||empty('Chưa có khoản thu')}</div></article>`
}
function reports() {
  const r=report
  const times={}
  for(const [d,n] of Object.entries(r.days)) {
    const key=chartMode==='month'?d.slice(0,7):chartMode==='week'?addDays(d,-((new Date(d).getUTCDay()+6)%7)):d
    times[key]=(times[key]||0)+n
  }
  return `<div class="range"><div class="tabs">${[['today','Hôm nay'],['week','Tuần này'],['month','Tháng này']].map(([k,v])=>btn('period',v,period.mode===k?'on':'',k)).join('')}</div>
    <form id="range">${input('from','Từ',period.from,'date')+input('to','Đến',period.to,'date')}<button>Áp dụng</button></form></div>
  <div class="cards">${card('Doanh thu ròng',m(r.net))+card('Tiền mặt',m(r.cash))+card('Chuyển khoản',m(r.bank))+card('Hoàn / hủy',m(r.returned))}</div>
  <div class="tabs">${[['day','Ngày'],['week','Tuần'],['month','Tháng']].map(([k,v])=>btn('chart',v,k===chartMode?'on':'',k)).join('')}</div>
  <div class="charts">${bars(chartMode==='week'?'Theo tuần · ngày đầu tuần':'Theo thời gian',Object.entries(times).sort())}
    ${bars('Theo thứ',r.week.map((n,i)=>[i===6?'Chủ nhật':'Thứ '+(i+2),n]))}${bars('Theo món',r.items.map(x=>[x.name,x.amount]))}</div>
  <section class="panel pad"><div class="pair wrap"><h2>Lịch sử thanh toán</h2>${btn('csv','Xuất CSV giao dịch','','events')}</div>
    <p>Chọn số phiếu để xem, in lại hoặc hoàn tiền. Bấm Áp dụng để cập nhật dữ liệu.</p>
    ${grid(['Số phiếu','Bàn','Ngày KD','Thời điểm','Loại','Phương thức','Số tiền'],[...r.events].reverse().map(e=>[btn('view',h(e.number),'link',e.order_id),h(e.table_name),today(e.business_date),when(e.at),states[e.kind]||'Thu',e.method==='cash'?'Tiền mặt':'Chuyển khoản',m(e.amount)]))}</section>
  <section class="panel pad"><div class="pair wrap"><h2>Doanh thu theo món</h2>${btn('csv','Xuất CSV món','','items')}</div>
    <p>Doanh thu ghi theo từng lần thu. Số lượng ghi khi thu đủ dòng món.</p>
    ${grid(['Mã','Nhóm','Món','ĐVT','Giá','SL','Doanh thu'],r.items.map(x=>[h(x.code),h(x.group),h(x.name),h(x.unit),m(x.price),x.qty,m(x.amount)]))}</section>`
}
const modes={set:'Đặt tồn',in:'Nhập',out:'Xuất',off:'Tắt theo dõi',sale:'Gọi món',cancel:'Chỉnh món'}
function inventory(){
  return `<section class="panel pad"><h2>Tồn kho theo đơn vị bán</h2>
    <p>Số lượng khả dụng giảm khi nhận món và tăng khi hủy món. Hoàn tiền không tự nhập lại kho.</p>
    ${grid(['Mã','Món','ĐVT','Tồn khả dụng',''],s.menu.map(x=>[h(x.code),h(x.name),h(x.unit),x.stock??'Chưa theo dõi',btn('stock',ico('edit')+' Điều chỉnh','ghost',x.id)]))}</section>
    <section class="panel pad"><h2>100 thay đổi kho gần nhất</h2>
    ${grid(['Thời điểm','Mã','Loại','Trước','Sau','Lý do / Phiếu','Người ghi'],s.stock_log.map(x=>[when(x.at),h(find('menu',x.item_id)?.code),modes[x.mode],x.before_qty??'—',x.after_qty??'—',h(x.reason),h(x.actor)]))}</section>`
}
function admin() {
  const cfg=s.settings
  const tabs=`<div class="tabs">${Object.entries(entities).map(([k,l])=>btn('entity',l,k===entity?'on':'',k)).join('')}</div>`
  if(entity==='stock')return tabs+inventory()
  return `${tabs}<section class="panel pad"><div class="pair"><h2>${entities[entity]}</h2>${btn('edit',entity==='settings'?'Chỉnh sửa':'+ Thêm','primary')}</div>
    ${entity==='settings'?`<div class="summary">${pair('Tên quán',h(cfg.name))+pair('Địa chỉ',h(cfg.address))+pair('Điện thoại',h(cfg.phone))+pair('Email',h(cfg.email))+pair('Thuế VAT',cfg.vat+'% · '+(cfg.included?'Đã gồm':'Cộng thêm'))+pair('Giờ cắt ngày',h(cfg.cutoff)+' · Việt Nam')}</div>`:
    grid(['Tên',...(entity==='menu'?['Mã','Nhóm','ĐVT','Giá']:entity==='tables'?['Khu vực']:[]),'Hiển thị',''],s[entity].map(x=>[h(x.name),
      ...(entity==='menu'?[h(x.code),h(find('groups',x.group_id)?.name),h(x.unit),m(x.price)]:entity==='tables'?[h(find('areas',x.area_id)?.name)]:[]),
      x.active?'Đang dùng':'Ẩn',btn('edit',ico('edit')+' Sửa','ghost',x.id)]))}</section>`
}
function edit(id) {
  const cfg=entity==='settings'
  const x=cfg?s.settings:find(entity,id)||{active:true}
  const options=k=>s[k].map(y=>[y.id,y.name+(y.active?'':' (ẩn)')])
  let fields=input('name','Tên',x.name)
  if(cfg) fields+=input('address','Địa chỉ',x.address)+input('phone','Điện thoại',x.phone)+
    input('email','Email',x.email,'email')+input('cutoff','Giờ cắt ngày kinh doanh',x.cutoff,'time')+
    input('vat','Thuế VAT (%)',x.vat,'number','max="100"')+select('included','Giá niêm yết',[['yes','Đã gồm VAT'],['no','Chưa gồm VAT']],x.included?'yes':'no')
  else {
    if(entity==='menu')fields+=select('group_id','Nhóm',options('groups'),x.group_id)+input('unit','Đơn vị',x.unit||'LY')+input('price','Giá (đ)',x.price,'number','max="9999999"')
    if(entity==='tables')fields+=select('area_id','Khu vực',options('areas'),x.area_id)
    fields+=select('active','Hiển thị',[['yes','Đang dùng'],['no','Ẩn']],x.active?'yes':'no')
  }
  show(entities[entity],fields,'Lưu thay đổi',f=>{
    if(cfg){f.vat=+f.vat;f.included=f.included==='yes'}
    else {f.active=f.active==='yes';if(entity==='menu')f.price=+f.price}
    return write('save',{entity,id,...f})
  })
}
function audit() {
  return `<section class="panel pad"><h2>Nhật ký thao tác</h2>
    ${grid(['Lần','Thời gian','Người dùng','Thao tác','Chi tiết'],log.map(a=>[a.v,when(a.at),
      h(a.actor)+'<small>'+roles[a.role]+'</small>',h(ops[a.op])+ (a.result.kind?' · '+h(a.result.kind):''),
      `<details><summary>${h(a.details.reason||a.details.name||'Xem dữ liệu')}</summary><pre>${h(JSON.stringify({request:a.details,result:a.result},null,2))}</pre></details>`]))}
    <div class="actions">${btn('audit-first','Mới nhất')}${log.length===100?btn('audit-more','Cũ hơn'):''}</div></section>`
}
async function viewBill(id,note='') {
  const b=await api('bill',{id})
  show(states[b.state],`${note?'<div class="notice">'+h(note)+'</div>':''}
    ${receipt(b,{kind:b.status==='OPEN'?'TEMP':'BILL'})}
    <div class="actions">${btn('print',ico('print')+(b.status==='OPEN'?' In tạm':b.prints?' In lại ('+b.prints+')':' In hóa đơn'),'primary',b.id)}
    ${s.me.role==='admin' && b.state==='PAID'&&s.shift?btn('reverse','Hủy / hoàn tiền','danger',b.id):''}</div>`)
}
const reason=input('reason','Lý do','','text','maxlength="240"')
function pay(o) {
  const left=o.total-o.paid
  show('Thanh toán · '+o.table_name,totals(o)+select('method','Phương thức',[['cash','Tiền mặt'],['bank','Chuyển khoản']])+
    input('amount','Thu lần này (đ)',left,'number','max="'+left+'"')+input('tender','Khách đưa (đ)',left,'number')+
    '<p id="payment-note">Nhập số nhỏ hơn để chia thanh toán. Sau khi thu, phiếu sẽ khóa sửa món.</p>',
    'Xác nhận thu',f=>write('pay',{id:o.id,amount:+f.amount,method:f.method,...(f.method==='cash'?{tender:+f.tender}:{})}))
}
async function action(a,id) {
  const o=order(table)
  switch(a) {
    case 'logout':await api('logout');login();return
    case 'retry':return write(null,{},true)
    case 'dismiss':return modal.close()
    case 'page':page=id;table=null;filter='all';await refresh();return
    case 'shift':page='shift';await refresh();return
    case 'area':area=id;filter='all';break
    case 'filter':filter=id;break
    case 'table':table=id;area=find('tables',id).area_id;group=search='';qty=1;window.scrollTo(0,0);break
    case 'back':table=null;window.scrollTo(0,0);break
    case 'group':group=id;break
    case 'qty':qty=Math.max(1,Math.min(999,qty+Number(id)));$('#qty').value=qty;return
    case 'scroll-ticket':return $('#ticket').scrollIntoView({behavior:'smooth'})
    case 'scroll-menu':return window.scrollTo({top:0,behavior:'smooth'})
    case 'start':return show('Mở ca',input('opening','Tiền đầu ca (đ)',0,'number'),'Xác nhận mở ca',f=>write('start',{opening:+f.opening}))
    case 'cash':return show('Thu chi tiền mặt',select('type','Loại',[['in','Thu tiền'],['out','Chi tiền']])+input('amount','Số tiền (đ)','','number')+reason,'Ghi sổ',f=>write('cash',{...f,amount:+f.amount}))
    case 'close':return show('Chốt và khóa ca',price('Tiền két dự kiến',s.shift.expected)+input('counted','Tiền thực đếm (đ)','','number')+'<p>Đã chốt sẽ không thể chỉnh sửa.</p>','Xác nhận chốt ca',f=>write('close',{counted:+f.counted}))
    case 'add':
      if(!$('#qty').reportValidity()||!$('#qty').value)return
      qty=+$('#qty').value
      {const count=qty;qty=1
      return write(o?'add':'open',{...(o?{id:o.id}:{table_id:table}),item_id:id,qty:count})}
    case 'edit-line':{
      const l=o.lines.find(x=>x.id===id)
      return show(l.name,input('qty','Số lượng mới · Nhập 0 để hủy',l.qty,'number','max="999"')+reason,
        'Lưu điều chỉnh',f=>write('cancel',{id:o.id,line_id:l.id,qty:+f.qty,reason:f.reason}))
    }
    case 'transfer':{
      const list=activeTables().filter(t=>t.id!==table)
      return show('Chuyển / gộp bàn',select('target','Bàn đích',list.map(t=>[t.id,find('areas',t.area_id).name+' · '+t.name+(order(t.id)?' · Gộp':' · Chuyển')]))+
        '<p>Chọn bàn trống để chuyển. Bàn có khách sẽ nhận tất cả món từ phiếu này. Gỡ giảm giá trước khi gộp.</p>',
        'Xác nhận',f=>write(order(f.target)?'merge':'move',{id:o.id,target:f.target}))
    }
    case 'discount':{
      const cap=s.me.role==='admin'?50:10
      return show('Giảm giá',input('percent','Tỷ lệ % · tối đa '+cap+'%',o.discount,'number','max="'+cap+'"')+reason,
        'Áp dụng',f=>write('discount',{id:o.id,percent:+f.percent,reason:f.reason}))
    }
    case 'view':return viewBill(id)
    case 'print':return write('print',{id})
    case 'pay':return pay(o)
    case 'reverse':return show('Hủy / hoàn toàn bộ',select('kind','Nghiệp vụ',[['REFUNDED','Hoàn tiền'],['VOID','Hủy phiếu sai']])+reason+
      '<p>Hệ thống ghi bút toán âm vào ca hiện tại. Cần tự hoàn tiền mặt hoặc chuyển khoản cho khách.</p>',
      'Xác nhận ghi đảo',f=>write('reverse',{id,...f}))
    case 'stock':{
      const x=find('menu',id)
      const list=x.stock==null?['set']:['in','out','set','off']
      return show(x.name,select('mode','Điều chỉnh tồn kho',list.map(k=>[k,modes[k]]))+
        input('qty','Số lượng ('+h(x.unit)+')',0,'number')+reason,'Ghi nhận',
        f=>write('stock',{item_id:id,mode:f.mode,qty:+f.qty,reason:f.reason}))
    }
    case 'entity':entity=id;break
    case 'edit':return edit(id)
    case 'period':setPeriod(id);await loadReport();break
    case 'chart':chartMode=id;break
    case 'audit-first':log=await api('audit');break
    case 'audit-more':log=await api('audit',{before:log.at(-1).v});break
    case 'csv':{
      const blob=new Blob([exportReport(report,id)],{type:'text/csv;charset=utf-8'})
      const link=document.createElement('a')
      link.href=URL.createObjectURL(blob);link.download=`${id}-${period.from}-${period.to}.csv`;link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),3000)
      return
    }
  }
  render()
}
async function guard(fn) {
  if(busy)return
  busy=true
  document.body.setAttribute('aria-busy','true')
  try {await fn()}catch(e){error(e)}
  finally{busy=false;document.body.removeAttribute('aria-busy')}
}
document.addEventListener('click',e=>{
  const el=e.target.closest('button[data-a]')
  if(!el)return
  const {a,id}=el.dataset
  if(a==='demo') {
    $('#login [name=email]').value=id
    $('#login [name=password]').value=demo[id]
    return
  }
  guard(()=>action(a,id))
})
document.addEventListener('submit',e=>{
  e.preventDefault()
  const f=Object.fromEntries(new FormData(e.target))
  guard(async()=>{
    if(e.target.id==='login') {
      branch=f.branch||sites[0].id
      sessionStorage.setItem('pos-site',branch)
      await api('login',f);await refresh()
    }
    else if(e.target.id==='range') {
      const r=await reportData(f)
      period={...f,mode:'custom'};report=r;render()
    } else if(dialogSubmit)await dialogSubmit(f)
  })
})
document.addEventListener('input',e=>{
  if(e.target.id==='search'){search=e.target.value;$('#products').innerHTML=products()}
  if(e.target.name==='mode'){
    const qty=$('#modal [name=qty]')
    qty.parentElement.hidden=qty.disabled=e.target.value==='off'
  }
  if(e.target.name==='method'){
    const bank=e.target.value==='bank'
    const t=$('#modal [name=tender]')
    t.disabled=bank;t.parentElement.hidden=bank
    $('#payment-note').textContent=bank?'Chỉ xác nhận sau khi kiểm tra tiền đã vào tài khoản.':'Có thể nhập một phần số tiền cần thu.'
  }
  if(e.target.id==='qty')qty=Number(e.target.value)||1
})
window.addEventListener('afterprint',()=>{$('#paper').innerHTML=''})
window.addEventListener('offline',()=>status(false))
let timer,lastInput=Date.now(),failures=0
function schedule(ms){
  clearTimeout(timer)
  if(document.hidden||!s||['audit','report'].includes(page))return
  timer=setTimeout(tick,ms??delayFor(page,!!s.shift,Date.now()-lastInput,failures))
}
async function tick(){
  if(!s||document.hidden)return
  if(busy||polling||modal.open||pending||document.activeElement?.matches('input,select'))return schedule()
  polling=true
  try{await refresh(false);failures=0}
  catch(e){if(e.status===403){login();error(e)}else{status(false);failures++}}
  finally{polling=false;schedule()}
}
for(const type of ['pointerdown','keydown'])document.addEventListener(type,()=>{
  if(s && Date.now()-lastInput>120000)schedule(1000)
  lastInput=Date.now()
})
document.addEventListener('visibilitychange',()=>schedule(500))
window.addEventListener('online',()=>schedule(500))
try {
  const mode=await api('mode');local=mode.local;demo=mode.demo;sites=mode.branches
  branch=sites.find(x=>x.id===sessionStorage.getItem('pos-site'))?.id||sites[0].id
  try{await refresh()} catch(e){login();if(e.status!==401)error(e)}
} catch(e){root.innerHTML=empty('Không kết nối được máy chủ. Hãy tải lại trang.')}
