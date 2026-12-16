-- Fresh database, run as migration owner. Never expose schema cafe in the Data API.
begin;
create schema cafe;
revoke all on schema cafe from public, anon, authenticated;
grant usage on schema cafe to authenticated;
set local search_path=pg_catalog,cafe,pg_temp;
create table cafe.members (
  id uuid primary key, name text not null, role text not null check(role in ('admin','cashier','waiter')),
  active boolean not null default true
);
create table cafe.control (id int primary key check(id=1), v bigint not null);
insert into cafe.control values(1,0);
create table cafe.settings (
  id int primary key check(id=1), name text not null, address text not null, phone text not null, email text not null,
  vat int not null check(vat between 0 and 100), included boolean not null,
  cutoff text not null check(cutoff ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
);
create table cafe.areas(id text primary key,name text not null, active boolean not null);
create unique index area_name on areas(lower(name));
create table cafe.tables(id text primary key,area_id text not null references areas,
  name text not null, active boolean not null);
create unique index table_name on tables(area_id,lower(name));
create table cafe.menu_groups(id text primary key,name text not null,active boolean not null);
create unique index group_name on menu_groups(lower(name));
create table cafe.menu_items(id text primary key, group_id text not null references menu_groups, code text unique not null,
  name text not null,unit text not null,price int not null check(price between 1 and 9999999),active boolean not null,stock bigint check(stock between 0 and 999999999));
create table cafe.shifts (
  id text primary key, opened_at timestamptz not null, opened_by uuid not null, opening bigint not null check(opening>=0),
  closed_at timestamptz, closed_by uuid, counted bigint, difference bigint
);
create unique index single_shift on shifts((1)) where closed_at is null;
create table cafe.cash (
  id text primary key, shift_id text not null references shifts, at timestamptz not null, actor uuid not null,
  amount bigint not null check(amount<>0),reason text not null
);
create index on cash(shift_id);
create table cafe.counters(business_date date primary key, value bigint not null);
create table cafe.orders(
  id text primary key, number text not null unique, shift_id text not null references shifts,
  table_id text not null references tables, table_name text not null,
  status text not null check(status in ('OPEN','PAID','MERGED','CANCELLED')),
  opened_at timestamptz not null, closed_at timestamptz, merged_into text references orders,
  discount int not null default 0 check(discount between 0 and 50), reason text,
  shop jsonb not null, subtotal bigint not null default 0, saving bigint not null default 0,
  tax bigint not null default 0, total bigint not null default 0 check(total between 0 and 999999999),
  paid bigint not null default 0 check(paid between 0 and total),
  check ((status='MERGED')=(merged_into is not null)),
  check ((status='OPEN')=(closed_at is null)),
  check (status<>'PAID' or (paid=total and total>0))
);
create unique index one_open_per_table on orders(table_id) where status='OPEN';
create table cafe.order_items(
  id text primary key,order_id text not null references orders, code text not null, name text not null,
  group_name text not null, unit text not null, price int not null, qty int not null check(qty between 1 and 999),
  vat int not null,included boolean not null, at timestamptz not null,actor uuid not null
);
create index on order_items(order_id,at);
create table cafe.cancellations(
  line_id text primary key references order_items, actor uuid not null, at timestamptz not null,
  reason text not null check(length(trim(reason))>0)
);
create table cafe.reversals(
  order_id text primary key references orders,shift_id text not null references shifts,actor uuid not null,
  at timestamptz not null,kind text not null check(kind in ('VOID','REFUNDED')),reason text not null
);
create table cafe.payments(
  id text primary key,order_id text not null references orders,shift_id text not null references shifts,
  at timestamptz not null,actor uuid not null,business_date date not null,
  method text not null check(method in ('bank','cash')), amount bigint not null,
  tender bigint not null,change bigint not null check(change>=0),
  before_amount bigint not null check(before_amount>=0),kind text not null,original_id text unique references payments,
  check((kind='PAY' and amount>0 and tender-amount=change and original_id is null)
    or (kind in ('VOID','REFUNDED') and amount<0 and original_id is not null and change=0 and tender=0))
);
create index on payments(shift_id);
create index on payments(order_id);
create index on payments(business_date);
create table cafe.prints(order_id text not null references orders, at timestamptz not null,actor uuid not null,
  kind text not null check(kind in ('TEMP','BILL','REPRINT')));
create index on prints(order_id);
create table cafe.stock_moves(
  id text primary key, item_id text not null references menu_items, mode text not null,
  at timestamptz not null, actor uuid not null, order_id text references orders, reason text not null,
  before_qty bigint, after_qty bigint
);
create index on stock_moves(at desc);
create table cafe.audit_log (
  v bigint primary key, at timestamptz not null, actor uuid not null, role text not null,
  op text not null, details jsonb not null, result jsonb not null
);
-- Replay is scoped to the signed-in person, including across devices.
create unique index replay on audit_log(actor,(details->>'key'));

create function cafe.guard() returns trigger language plpgsql set search_path=pg_catalog,cafe,pg_temp as $$
begin
  if tg_op='UPDATE' then
    if tg_table_name='orders' then
      if old.status='OPEN' then return new; end if;
    elsif tg_table_name='shifts' then
      if old.closed_at is null then return new; end if;
    elsif tg_table_name='order_items' then
      if (to_jsonb(old)-'order_id')=(to_jsonb(new)-'order_id')
        and (select count(*) from orders where id in(old.order_id,new.order_id) and status='OPEN' and paid=0)=2
        then return new; end if;
    end if;
  end if;
  raise exception using errcode='PT409', message='Bản ghi đã khóa';
end $$;
do $$
declare t text;
begin
  foreach t in array array['stock_moves','orders','shifts','order_items','cash','payments','cancellations','prints','reversals','audit_log'] loop
    execute format('create trigger immutable_data before update or delete on cafe.%I for each row execute function cafe.guard()',t);
  end loop;
  for t in select tablename from pg_tables where schemaname='cafe' loop
    execute format('alter table cafe.%I enable row level security',t);
  end loop;
end $$;
revoke all on all tables in schema cafe from public,anon,authenticated;
grant select on members to authenticated;
create policy own_membership on members for select to authenticated using (id=auth.uid() and active);
-- No direct client policies on business tables. Mutation rights only via the checked RPC.
create function cafe.must(ok boolean,msg text default 'Dữ liệu không hợp lệ',code text default 'PT400')
returns void language plpgsql as $$
begin
  if ok is not true then raise exception using errcode=code,message=msg; end if;
end $$;
create function cafe.n(x jsonb,lo bigint default 0,hi bigint default 999999999) returns bigint
language plpgsql as $$
begin
  perform cafe.must(jsonb_typeof(x)='number' and x::text ~ '^[0-9]{1,12}$','Cần số nguyên VND hoặc số lượng hợp lệ');
  perform cafe.must(x::text::bigint between lo and hi,'Số ngoài giới hạn');
  return x::text::bigint;
end $$;
create function cafe.txt(x jsonb,lim int default 120) returns text language plpgsql as $$
declare s text:=regexp_replace(x#>>'{}','^[[:space:]]+|[[:space:]]+$','','g');
begin
  perform cafe.must(jsonb_typeof(x)='string' and length(s) between 1 and lim,'Thiếu nội dung hoặc vượt độ dài');
  return s;
end $$;
create function cafe.day_at(t timestamptz,cutoff text) returns date language sql stable as $$
  select ((t at time zone 'Asia/Ho_Chi_Minh') - (cutoff::time - time '00:00'))::date
$$;
create view cafe.lines as
with base as (
  select l.*,to_jsonb(c) as cancel, l.price::bigint*l.qty as base,
    least(l.price::bigint*l.qty-1,round(l.price::numeric*l.qty*o.discount/100)::bigint) as saving
  from order_items l join orders o on o.id=l.order_id left join cancellations c on c.line_id=l.id
), taxed as (
  select base.*,round((base-saving)::numeric*vat/(case when included then 100+vat else 100 end))::bigint as tax from base
)
select taxed.*,base-saving+case when included then 0 else tax end as amount from taxed;
create function cafe.calc(oid text) returns void language sql set search_path=pg_catalog,cafe,pg_temp as $$
  update orders set subtotal=a.subtotal,saving=a.saving,tax=a.tax,total=a.total from (
    select coalesce(sum(base),0) subtotal, coalesce(sum(saving),0) saving,
      coalesce(sum(tax),0) tax,coalesce(sum(amount),0) total from lines where order_id=oid and cancel is null
  ) a where id=oid and status='OPEN'
$$;
create function cafe.bill(oid text) returns jsonb language sql stable set search_path=pg_catalog,cafe,pg_temp as $$
  select to_jsonb(o)||jsonb_build_object('state',coalesce(r.kind,o.status),'reversal',to_jsonb(r),
    'lines',coalesce((select jsonb_agg(to_jsonb(l) order by l.at,l.id) from lines l where l.order_id=o.id),'[]'),
    'events',coalesce((select jsonb_agg(to_jsonb(e) order by e.at,e.id) from payments e where e.order_id=o.id),'[]'),
    'prints',(select count(*) from prints where order_id=o.id and kind<>'TEMP'))
  from orders o left join reversals r on r.order_id=o.id where o.id=oid
$$;
create view cafe.drawers as
select s.*, a.cash,a.bank,b.movements,s.opening+a.cash+b.movements expected
from shifts s cross join lateral (
 select coalesce(sum(amount) filter(where method='cash'),0) cash,
        coalesce(sum(amount) filter(where method='bank'),0) bank from payments where shift_id=s.id
) a cross join lateral (select coalesce(sum(amount),0) movements from cash where shift_id=s.id) b;
revoke all on lines,drawers from public,authenticated,anon;
create function cafe.save_master(p jsonb) returns text language plpgsql set search_path=pg_catalog,cafe,pg_temp as $$
declare
  ent text:=p->>'entity'; uid text:=coalesce(nullif(p->>'id',''),gen_random_uuid()::text);
  nm text:=txt(p->'name'); enabled boolean; is_new boolean:=nullif(p->>'id','') is null;
begin
  if ent='settings' then
    perform must(jsonb_typeof(p->'included')='boolean');
    update settings set name=nm,address=txt(p->'address',240),phone=txt(p->'phone'),email=txt(p->'email'),
      vat=n(p->'vat',0,100),included=(p->>'included')::boolean,cutoff=txt(p->'cutoff') where id=1;
    return 'settings';
  end if;
  perform must(jsonb_typeof(p->'active')='boolean');
  enabled:=(p->>'active')::boolean;
  if ent='areas' then
    perform must(enabled or not exists(select from tables t join orders o on o.table_id=t.id
      where t.area_id=uid and o.status='OPEN'),'Khu đang có khách');
    if is_new then insert into areas values(uid,nm,enabled);
    else update areas set name=nm,active=enabled where id=uid; end if;
  elsif ent='tables' then
    perform must(not exists(select from orders where table_id=uid and status='OPEN'),'Bàn đang phục vụ');
    if is_new then insert into tables values(uid,txt(p->'area_id'),nm,enabled);
    else update tables set area_id=txt(p->'area_id'),name=nm,active=enabled where id=uid; end if;
  elsif ent='groups' then
    if is_new then insert into menu_groups values(uid,nm,enabled);
    else update menu_groups set name=nm,active=enabled where id=uid; end if;
  elsif ent='menu' then
    if is_new then
      insert into menu_items values(uid,txt(p->'group_id'),'X'||left(uid,8),nm,txt(p->'unit',24),n(p->'price',1,9999999),enabled);
    else
      update menu_items set group_id=txt(p->'group_id'),name=nm,unit=txt(p->'unit',24),
        price=n(p->'price',1,9999999),active=enabled where id=uid;
    end if;
  else perform must(false); end if;
  perform must(found,'Không tìm thấy bản ghi');
  return uid;
end $$;

create function cafe.adjust(iid text,mode_in text,qty_in bigint,why text,who uuid,ts timestamptz,oid text default null)
returns void language plpgsql set search_path=pg_catalog,cafe,pg_temp as $$
declare m menu_items; balance bigint;
begin
  select * into m from menu_items where id=iid for update;
  perform must(found,'Không tìm thấy món');
  if mode_in in ('sale','cancel') then
    if m.stock is null then return; end if;
  else
    if mode_in='off' or m.stock is null then
      perform must(not exists(select from lines l join orders o on o.id=l.order_id
        where l.code=m.code and l.cancel is null and o.status='OPEN'),
        'Hãy hoàn tất phiếu đang dùng món trước khi bật hoặc tắt kho');
    end if;
    perform must(mode_in='set' or m.stock is not null,'Cần đặt tồn đầu trước');
  end if;
  balance:=case mode_in when 'off' then null when 'set' then qty_in when 'out' then m.stock-qty_in else m.stock+qty_in end;
  perform must(balance is null or balance between 0 and 999999999,'Không đủ tồn hoặc vượt giới hạn kho');
  update menu_items set stock=balance where id=iid;
  insert into stock_moves values(gen_random_uuid()::text,iid,mode_in,ts,who,oid,why,m.stock,balance);
end $$;

create function cafe.run(action text,p jsonb) returns jsonb language plpgsql security definer
set search_path=pg_catalog,cafe,pg_temp as $$
declare
  who uuid:=auth.uid(); me members; till boolean; admin boolean;
  clock_at timestamptz; biz date; sh shifts; cfg settings; ver bigint;
  cmd text:=p->>'op'; oldreq audit_log; res jsonb; oid text:=p->>'id';
  src orders; dest orders; tab tables; item order_items; qty_new int;
  serial_no bigint; val bigint; tendered bigint; delta bigint; label text; cnt bigint; active_shift jsonb;
begin
  select * into me from members where id=who and active;
  perform must(found,'Tài khoản chưa được phân quyền','PT403');
  till:=me.role in ('cashier','admin'); admin:=me.role='admin';
  -- Single register: a shared lock keeps each read consistent. All writes
  -- take this lock first, then shift, order(s) and affected tables.
  if action='write' then
    select v into ver from control where id=1 for update;
    perform must(jsonb_typeof(p)='object' and octet_length(p::text)<=16384
      and jsonb_typeof(p->'key')='string' and p->>'key' ~ '^[a-zA-Z0-9_-]{12,80}$','Thiếu khóa gửi lại');
    select * into oldreq from audit_log where actor=who and details->>'key'=p->>'key';
    if found then
      perform must(oldreq.details=p,'Khóa đã dùng cho nội dung khác','PT409');
      return oldreq.result;
    end if;
    perform must(p->'v'=to_jsonb(ver),'Dữ liệu đã thay đổi, vui lòng tải lại','PT409');
    perform must(cmd in ('stock','save','start','cash','close','open','add','cancel','pay','discount','print','merge','move','reverse'));
    perform must(admin or (cmd not in ('stock','save','reverse') and (till or cmd in ('open','add','print'))),
      'Không đủ quyền','PT403');
    select * into sh from shifts where closed_at is null for update;
  else
    select v into ver from control where id=1 for share;
    select * into sh from shifts where closed_at is null;
  end if;
  select * into strict cfg from settings where id=1;
  clock_at:=clock_timestamp();
  biz:=day_at(clock_at,cfg.cutoff);
  if action='state' then
    if p->'v'=to_jsonb(ver) and p->>'day'=biz::text and p->>'role'=me.role then
      return '{"same":true}';
    end if;
    if sh.id is not null then
      if till then select to_jsonb(d) into active_shift from drawers d where id=sh.id;
      else active_shift:=jsonb_build_object('id',sh.id); end if;
    end if;
    return jsonb_build_object('v',ver,'day',biz,'me',to_jsonb(me),'settings',to_jsonb(cfg)-'id',
      'areas',coalesce((select jsonb_agg(a order by a.id) from areas a),'[]'),
      'tables',coalesce((select jsonb_agg(t order by t.id) from tables t),'[]'),
      'groups',coalesce((select jsonb_agg(g order by g.id) from menu_groups g),'[]'),
      'menu',coalesce((select jsonb_agg(m order by m.id) from menu_items m),'[]'),
      'stock_log',case when admin then coalesce((select jsonb_agg(r order by r.at desc)
        from (select * from stock_moves order by at desc limit 100) r),'[]') else '[]'::jsonb end,
      'orders',coalesce((select jsonb_agg(bill(o.id) order by o.opened_at) from orders o where o.status='OPEN'),'[]'),
      'shift',active_shift,
      'shifts',case when till then coalesce((select jsonb_agg(d order by d.opened_at desc)
        from (select * from drawers order by opened_at desc limit 30)d),'[]') else '[]'::jsonb end,
      'cash',case when till then coalesce((select jsonb_agg(c order by c.at) from cash c where c.shift_id=sh.id),'[]') else '[]'::jsonb end);
  elsif action='audit' then
    perform must(admin,'Không đủ quyền','PT403');
    return coalesce((select jsonb_agg(a order by a.v desc) from
      (select * from audit_log where v<coalesce((p->>'before')::bigint,ver+1) order by v desc limit 100)a),'[]');
  elsif action='bill' then
    res:=bill(oid);
    perform must(res is not null,'Không có phiếu','PT404');
    perform must(till or res->>'status'='OPEN','Không đủ quyền','PT403');
    return res;
  elsif action='report' then
    perform must(till,'Không đủ quyền','PT403');
    perform must((p->>'to')::date-(p->>'from')::date between 0 and 365,'Kỳ vượt 366 ngày');
    return coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('number',o.number,'table_name',o.table_name,
      'lines',(select jsonb_agg(jsonb_build_object('code',l.code,'name',l.name,'group_name',l.group_name,'price',l.price,
       'unit',l.unit,'qty',l.qty,'amount',l.amount) order by l.at,l.id) from lines l
       where l.order_id=o.id and l.cancel is null)) order by e.at,e.id)
      from payments e join orders o on o.id=e.order_id
      where business_date between (p->>'from')::date and (p->>'to')::date),'[]');
  end if;
  perform must(action='write');
  res:=jsonb_build_object('v',ver+1);
  if cmd='save' then
    if p->>'entity'='menu' and nullif(p->>'id','') is not null then
      res:=res||jsonb_build_object('old_price',(select price from menu_items where id=p->>'id'));
    end if;
    res:=res||jsonb_build_object('id',save_master(p));
  elsif cmd='stock' then
    perform must(p->>'mode' in ('set','off','in','out'));
    perform adjust(p->>'item_id',p->>'mode',case when p->>'mode'='off' then null else
      n(p->'qty',case when p->>'mode'='set' then 0 else 1 end) end,txt(p->'reason',240),who,clock_at);
    res:=res||jsonb_build_object('id',p->>'item_id');
  elsif cmd='start' then
    perform must(sh.id is null,'Đang có ca mở','PT409');
    insert into shifts(id,opening,opened_at,opened_by)
      values(gen_random_uuid()::text,n(p->'opening'),clock_at,who) returning * into sh;
    res:=res||jsonb_build_object('id',sh.id);
  else
    perform must(sh.id is not null or cmd='print','Cần mở ca trước','PT409');
    if cmd='cash' then
      perform must(p->>'type' in ('in','out'));
      insert into cash values(gen_random_uuid()::text,sh.id,clock_at,who,
        n(p->'amount',1)*case when p->>'type'='in' then 1 else -1 end,txt(p->'reason',240));
    elsif cmd='close' then
      perform must(not exists(select from orders where status='OPEN'),'Còn bàn chưa thanh toán','PT409');
      val:=n(p->'counted',0,99999999999);
      select val-expected into delta from drawers where id=sh.id;
      update shifts set closed_at=clock_at,closed_by=who,counted=val,difference=delta where id=sh.id;
      res:=res||jsonb_build_object('difference',delta);
    else
      if cmd='open' then
        select t.* into tab from tables t join areas a on a.id=t.area_id
          where t.id=p->>'table_id' and t.active and a.active for update of t;
        perform must(found,'Bàn không hoạt động');
        perform must(not exists(select from orders where table_id=tab.id and status='OPEN'),'Bàn đã có phiếu','PT409');
        insert into counters values (biz,1) on conflict(business_date) do update set value=counters.value+1
          returning value into serial_no;
        oid:=gen_random_uuid()::text;
        insert into orders(id,number,shift_id,table_id,table_name,status,opened_at,shop) values(
          oid,to_char(biz,'YYYYMMDD')||'-'||lpad(serial_no::text,greatest(4,length(serial_no::text)),'0'),
          sh.id,tab.id,tab.name,'OPEN',clock_at,to_jsonb(cfg)-'id');
      end if;
      select * into src from orders where id=oid for update;
      perform must(found,'Không tìm thấy phiếu','PT404');
      res:=res||jsonb_build_object('id',oid);
      if cmd='print' then
        perform must(src.status in ('OPEN','PAID'));
        perform must(till or src.status='OPEN','Không đủ quyền','PT403');
        select count(*)+1 into cnt from prints where order_id=oid and (kind='TEMP')=(src.status='OPEN');
        label:=case when src.status='OPEN' then 'TEMP' when cnt=1 then 'BILL' else 'REPRINT' end;
        insert into prints values (oid,clock_at,who,label);
        res:=res||jsonb_build_object('kind',label,'count',cnt);
      elsif cmd='reverse' then
        perform must(src.status='PAID' and not exists(select from reversals where order_id=oid),
          'Không thể đảo phiếu này','PT409');
        perform must(p->>'kind' in ('VOID','REFUNDED'));
        insert into reversals values(oid,sh.id,who,clock_at,p->>'kind',txt(p->'reason',240));
        insert into payments select gen_random_uuid()::text,oid,sh.id,clock_at,who,biz,e.method,
          -e.amount,0,0,e.before_amount,p->>'kind',e.id from payments e where order_id=oid and kind='PAY';
      else
        perform must(src.status='OPEN' and src.shift_id=sh.id,'Phiếu đã khóa','PT409');
        perform must(src.paid=0 or cmd='pay','Đã thu một phần, chỉ được thu tiếp','PT409');
        if cmd in ('open','add') then
          insert into order_items select gen_random_uuid()::text,oid,m.code,m.name,g.name,m.unit,m.price,
            n(p->'qty',1,999),cfg.vat,cfg.included,clock_at,who from menu_items m join menu_groups g on g.id=m.group_id
            where m.id=p->>'item_id' and m.active and g.active;
          perform must(found,'Món không hoạt động');
          perform adjust(p->>'item_id','sale',-n(p->'qty',1,999),src.number,who,clock_at,oid);
          perform calc(oid);
        elsif cmd='cancel' then
          select * into item from order_items where order_id=oid and id=p->>'line_id' for update;
          perform must(found and not exists(select from cancellations where line_id=item.id),'Dòng không hợp lệ');
          insert into cancellations values(item.id,who,clock_at,txt(p->'reason',240));
          qty_new:=n(coalesce(p->'qty','0'::jsonb),0,999);
          perform adjust((select id from menu_items where code=item.code),'cancel',item.qty-qty_new,
            txt(p->'reason',240),who,clock_at,oid);
          if qty_new>0 then
            insert into order_items values(gen_random_uuid()::text,oid,item.code,item.name,item.group_name,
              item.unit,item.price,qty_new,item.vat,item.included,clock_at,who);
          end if;
          perform calc(oid);
          if not exists(select from lines where order_id=oid and cancel is null) then
            update orders set status='CANCELLED',closed_at=clock_at where id=oid;
          end if;
        elsif cmd='discount' then
          update orders set discount=n(p->'percent',0,case when admin then 50 else 10 end),reason=txt(p->'reason',240)
            where id=oid;
          perform calc(oid);
        elsif cmd in ('move','merge') then
          res:=res||jsonb_build_object('from',src.table_id);
          perform must(src.table_id<>p->>'target');
          perform 1 from tables where id in (src.table_id,p->>'target') order by id for update;
          select t.* into tab from tables t join areas a on a.id=t.area_id
            where t.id=p->>'target' and t.active and a.active;
          perform must(found,'Bàn đích không hoạt động');
          select * into dest from orders where table_id=tab.id and status='OPEN' for update;
          if cmd='move' then
            perform must(dest.id is null,'Bàn đích có khách','PT409');
            update orders set table_id=tab.id,table_name=tab.name where id=oid;
          else
            perform must(dest.id is not null and dest.paid=0 and dest.shift_id=sh.id and dest.discount=0 and src.discount=0,
              'Cần bàn có khách, chưa thu tiền và chưa giảm giá','PT409');
            update order_items set order_id=dest.id where order_id=oid;
            perform calc(dest.id);
            update orders set status='MERGED',closed_at=clock_at,merged_into=dest.id where id=oid;
            res:=res||jsonb_build_object('id',dest.id);
          end if;
        elsif cmd='pay' then
          perform must(p->>'method' in ('cash','bank'));
          val:=n(p->'amount',1,src.total-src.paid);
          tendered:=case when p->>'method'='cash' then n(p->'tender',val,9999999999) else val end;
          insert into payments values(gen_random_uuid()::text,oid,sh.id,clock_at,who,biz,p->>'method',val,
            tendered,tendered-val,src.paid,'PAY',null);
          delta:=src.total-src.paid-val;
          update orders set paid=paid+val,status=case when delta=0 then 'PAID' else 'OPEN' end,
            closed_at=case when delta=0 then clock_at end where id=oid;
          res:=res||jsonb_build_object('change',tendered-val,'remaining',delta);
        end if;
      end if;
    end if;
  end if;
  update control set v=ver+1 where id=1;
  insert into audit_log values(ver+1,clock_at,who,me.role,cmd,p,res);
  return res;
exception when unique_violation then
  raise exception using errcode='PT409',message='Dữ liệu trùng hoặc phiếu đã thay đổi';
when check_violation or foreign_key_violation or data_exception or not_null_violation then
  raise exception using errcode='PT400',message='Dữ liệu hoặc giới hạn không hợp lệ';
end $$;
revoke all on all functions in schema cafe from public,authenticated,anon;
grant execute on function cafe.run(text,jsonb) to authenticated;
commit;
