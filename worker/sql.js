// Per-request tracking only. Never write counters back to D1.
export function connect(db) {
  const stats={reads:0,writes:0,queries:0,batches:0}
  function meter(r){
    stats.queries++
    stats.reads+=r.meta.rows_read
    stats.writes+=r.meta.rows_written
    return r.results
  }
  const stmt=(sql,...args)=>args.length?db.prepare(sql).bind(...args):db.prepare(sql)
  const all=async(...args)=>meter(await stmt(...args).all())
  const one=async(...args)=>(await all(...args))[0]
  const batch=async specs=>{
    stats.batches++
    const out=await db.batch(specs.map(a=>stmt(...a)))
    return out.map(meter)
  }
  return {one,all,batch,stats}
}
