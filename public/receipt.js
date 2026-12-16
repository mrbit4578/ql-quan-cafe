export const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
export const money=n=>Number(n).toLocaleString('vi-VN')+' ₫'
export const when=t=>t?new Date(t).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}):'—'
export const states={OPEN:'Đang phục vụ',CANCELLED:'Đã hủy',MERGED:'Đã gộp',PAID:'Đã thanh toán',VOID:'Đã đảo phiếu',REFUNDED:'Đã hoàn tiền'}
export function receipt(b,info) {
  const title={TEMP:'PHIẾU TẠM',BILL:'HÓA ĐƠN',REPRINT:'BẢN IN LẠI'}[info.kind]
  const s=b.shop
  const pair=(a,c,cls='')=>`<div class="pair ${cls}"><span>${a}</span><strong>${c}</strong></div>`
  return `<article class="receipt">
    <header><h2>${esc(s.name)}</h2>${esc(s.address)}<br>ĐT ${esc(s.phone)}
    <h3>${title}</h3>${info.kind==='REPRINT'?'HÓA ĐƠN · Lần in '+info.count+'<br>':''}
    ${info.kind==='TEMP'?'Chưa thanh toán đủ':states[b.state]}</header>
    ${pair('Số phiếu',esc(b.number))}${pair('Bàn '+esc(b.table_name),'Ca '+esc(b.shift_id.slice(0,8)))}
    ${pair('Vào',when(b.opened_at))}${b.closed_at?pair('Ra',when(b.closed_at)):''}
    <hr>${b.lines.filter(l=>!l.cancel).map(l=>`<section><b>${esc(l.name)}</b>
      ${pair(l.qty+' '+esc(l.unit)+' × '+money(l.price),money(l.amount))}
      <small>VAT ${l.vat}% ${l.included?'đã gồm':'cộng thêm'} · ${money(l.tax)}${l.saving?' · Giảm '+money(l.saving):''}</small></section>`).join('')}
    <hr>${pair('Giá niêm yết',money(b.subtotal))}
    ${b.discount?pair('Giảm '+b.discount+'%','−'+money(b.saving)):''}
    ${pair('VAT cộng thêm',money(b.total-b.subtotal+b.saving))}
    ${pair('TỔNG CỘNG',money(b.total),'grand')}
    ${pair('Tổng thuế trong phiếu',money(b.tax))}
    <hr>${b.events.map(e=>pair((e.method==='bank'?'Chuyển khoản':'Tiền mặt'),money(e.amount))+
      (e.method==='cash'&&e.amount>0?pair('Khách đưa',money(e.tender))+pair('Thối lại',money(e.change)):'')).join('')}
    ${b.status==='OPEN'?pair('Còn phải thu',money(b.total-b.paid),'grand'):''}
    ${b.reversal?'<p>'+states[b.state]+' · '+when(b.reversal.at)+'<br>'+esc(b.reversal.reason)+'</p>':''}
    <hr><center>Cảm ơn quý khách!<br>Hẹn gặp lại.</center></article>`
}
