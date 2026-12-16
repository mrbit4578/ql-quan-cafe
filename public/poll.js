export function delayFor(page,shift,idleMs,failures) {
  if(failures)return Math.min(120000,15000*2**Math.min(failures-1,3))
  if(!shift||idleMs>=120000)return 60000
  return page==='floor'?10000:30000
}
