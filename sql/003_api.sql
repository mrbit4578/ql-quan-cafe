-- Re-apply this small gateway after restoring a cafe-only dump.
begin;
create or replace function public.cafe_rpc(action text,p jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  -- RLS on members restricts this query to the caller's active row.
  if not exists(select from cafe.members where id=auth.uid()) then
    raise exception using errcode='PT403',message='Tài khoản chưa được phân quyền';
  end if;
  return cafe.run(action,p);
end $$;
revoke all on function public.cafe_rpc(text,jsonb) from public,anon;
grant execute on function public.cafe_rpc(text,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
