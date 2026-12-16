-- Optional. Edit before running as database owner in a Supabase project.
-- First create confirmed users in Authentication. Use their actual email addresses.
-- This only maps auth UUIDs, never stores passwords.
begin;
with staff(email,display_name,access_role) as (
  values ('owner@example.invalid','Quản lý','admin'),
         ('cashier@example.invalid','Thu ngân 01','cashier'),
         ('waiter@example.invalid','Phục vụ 01','waiter')
)
insert into cafe.members(id,name,role,active)
select u.id,s.display_name,s.access_role,true
from auth.users u join staff s on lower(u.email)=lower(s.email)
on conflict (id) do update set name=excluded.name,role=excluded.role,active=true;
select id,name,role,active from cafe.members order by name;
commit;
-- To revoke access immediately, update cafe.members set active=false where id='<user uuid>';
