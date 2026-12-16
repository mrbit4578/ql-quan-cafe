export function check(ok, message='Dữ liệu không hợp lệ', status=400) {
  if (!ok) throw Object.assign(new Error(message),{status})
}
export function num(n,min=0,max=999999999) {
  check(Number.isSafeInteger(n) && n>=min && n<=max,'Số nguyên ngoài giới hạn')
  return n
}
export function str(s,max=120) {
  check(typeof s==='string' && s.trim() && s.length<=max,'Thiếu nội dung hoặc vượt độ dài')
  return s.trim()
}
let vietnamClock
export function dayAt(now, cutoff='02:00') {
  // Convert the server instant to the wall clock first, then apply the store cutoff.
  vietnamClock??=new Intl.DateTimeFormat('en-CA',{
    timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  })
  const parts=Object.fromEntries(vietnamClock.formatToParts(new Date(now)).map(i=>[i.type,i.value]))
  const day = Date.UTC(+parts.year,+parts.month-1,+parts.day)
  return new Date(day - (parts.hour+':'+parts.minute<cutoff ? 86400000:0)).toISOString().slice(0,10)
}
export function range(p) {
  for (const s of [p.from,p.to]) check(/^\d{4}-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s,'Ngày không hợp lệ')
  check(p.from<=p.to && Date.parse(p.to)-Date.parse(p.from)<=365*86400000,'Chọn tối đa 366 ngày')
}
export {csv,summarize,exportReport} from '../public/report.js'
