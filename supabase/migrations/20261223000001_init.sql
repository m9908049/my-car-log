-- 내 차 정비일지: 저장 구조와 보안 규칙
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- 사용자별 기록. 항목(data)이 늘어나도 표를 바꾸지 않아도 되도록 jsonb로 보관
create table public.docs (
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  col text not null check (col in ('cars','shops','items','records','odo','todos','alerts')),
  id text not null check (length(id) between 1 and 80),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 65536),
  updated_at timestamptz not null default now(),
  primary key (owner, col, id)
);
alter table public.docs enable row level security;
create policy "own docs read" on public.docs for select to authenticated using ((select auth.uid()) = owner);
create policy "own docs insert" on public.docs for insert to authenticated with check ((select auth.uid()) = owner);
create policy "own docs update" on public.docs for update to authenticated using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
create policy "own docs delete" on public.docs for delete to authenticated using ((select auth.uid()) = owner);
revoke all on public.docs from anon;
grant select, insert, update, delete on public.docs to authenticated;
grant all on public.docs to service_role;
alter publication supabase_realtime add table public.docs;

-- 차종별 교환 주기 근거: 로그인한 사람은 읽기만, 수정은 관리자만
create table public.rules (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.rules enable row level security;
create policy "rules read" on public.rules for select to authenticated using (true);
revoke all on public.rules from anon, authenticated;
grant select on public.rules to authenticated;
grant all on public.rules to service_role;

-- 알람을 받을 기기
create table public.push_subs (
  owner uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null check (endpoint like 'https://%' and length(endpoint) < 1000),
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  primary key (owner, endpoint)
);
alter table public.push_subs enable row level security;
create policy "own subs read" on public.push_subs for select to authenticated using ((select auth.uid()) = owner);
create policy "own subs insert" on public.push_subs for insert to authenticated with check ((select auth.uid()) = owner);
create policy "own subs update" on public.push_subs for update to authenticated using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
create policy "own subs delete" on public.push_subs for delete to authenticated using ((select auth.uid()) = owner);
revoke all on public.push_subs from anon;
grant select, insert, update, delete on public.push_subs to authenticated;
grant all on public.push_subs to service_role;

-- 서버만 쓰는 값: 화면(API)에서는 접근할 수 없음
create table private.config (k text primary key, v text not null);
create table private.invites (code_hash text primary key, uses_left int not null, seed jsonb, created_at timestamptz not null default now());
create table private.notified (owner uuid not null references auth.users(id) on delete cascade, car text not null, item text not null, sent_at timestamptz not null default now(), primary key (owner, car, item));
create table private.usage (owner uuid not null references auth.users(id) on delete cascade, day date not null default current_date, n int not null default 0, primary key (owner, day));
create table private.attempts (day date primary key default current_date, n int not null default 0);
alter table private.config enable row level security;
alter table private.invites enable row level security;
alter table private.notified enable row level security;
alter table private.usage enable row level security;
alter table private.attempts enable row level security;
insert into private.config values ('cron_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

-- 아래 함수는 모두 service_role(서버 함수)만 부를 수 있음
create function public.srv_config(p_k text, p_v text default null) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if p_v is not null then insert into private.config values (p_k, p_v) on conflict (k) do nothing; end if;
  return (select v from private.config where k = p_k);
end $$;

-- 초대코드가 맞는지 확인하고 한 번 차감. 하루 시도 횟수를 제한해 마구 넣어 보는 것을 막음
create function public.srv_invite_take(p_hash text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_n int; v_ok boolean;
begin
  insert into private.attempts values (current_date, 1) on conflict (day) do update set n = private.attempts.n + 1 returning n into v_n;
  if v_n > 200 then return false; end if;
  update private.invites set uses_left = uses_left - 1 where code_hash = p_hash and uses_left > 0 returning true into v_ok;
  return coalesce(v_ok, false);
end $$;
create function public.srv_invite_back(p_hash text) returns void
language sql security definer set search_path = '' as $$ update private.invites set uses_left = uses_left + 1 where code_hash = p_hash $$;
-- 초대코드에 붙은 기존 기록을 새 계정으로 옮김(한 번만)
create function public.srv_invite_seed(p_hash text, p_owner uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_n int;
begin
  select seed into v from private.invites where code_hash = p_hash for update;
  if v is null then return 0; end if;
  insert into public.docs (owner, col, id, data) select p_owner, e->>'col', e->>'id', e->'data' from jsonb_array_elements(v) e on conflict do nothing;
  get diagnostics v_n = row_count;
  update private.invites set seed = null where code_hash = p_hash;
  return v_n;
end $$;

create function public.srv_scan_count(p_owner uuid, p_max int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  insert into private.usage values (p_owner, current_date, 1) on conflict (owner, day) do update set n = private.usage.n + 1 returning n into v_n;
  return v_n <= p_max;
end $$;

-- 오늘 알릴 소모품: 때가 된 것 중 처음이거나 마지막 알림에서 7일이 지난 것
create function public.srv_due() returns table (owner uuid, car text, car_name text, item text, name text, kind text)
language sql security definer set search_path = '' as $$
  select d.owner, d.id, d.data->>'name', e->>'item', e->>'name', e->>'kind'
  from public.docs d cross join lateral jsonb_array_elements(d.data->'list') e
  left join private.notified n on n.owner = d.owner and n.car = d.id and n.item = e->>'item'
  where d.col = 'alerts' and jsonb_typeof(d.data->'list') = 'array'
    and (e->>'date') <= to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD')
    and (n.sent_at is null or n.sent_at < now() - interval '6 days 12 hours')
    and exists (select 1 from public.push_subs s where s.owner = d.owner)
$$;
create function public.srv_mark(p_owner uuid, p_car text, p_items text[]) returns void
language sql security definer set search_path = '' as $$
  insert into private.notified (owner, car, item, sent_at) select p_owner, p_car, x, now() from unnest(p_items) x
  on conflict (owner, car, item) do update set sent_at = now()
$$;
-- 교환했거나 예정으로 바꿔 목록에서 빠진 것은 기록을 지워, 다음 차례에 다시 알림
create function private.clear_notified() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.col = 'alerts' then
    delete from private.notified n where n.owner = new.owner and n.car = new.id
      and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(new.data->'list') = 'array' then new.data->'list' else '[]'::jsonb end) e
        where e->>'item' = n.item and (e->>'date') <= to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD'));
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger docs_touch before insert or update on public.docs for each row execute function private.clear_notified();

do $$ declare f text; begin
  foreach f in array array['srv_config(text,text)','srv_invite_take(text)','srv_invite_back(text)','srv_invite_seed(text,uuid)','srv_scan_count(uuid,int)','srv_due()','srv_mark(uuid,text,text[])'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
revoke execute on function private.clear_notified() from public, anon, authenticated;

-- 내 차 사진: 비공개 보관함, 본인 폴더만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('cars', 'cars', false, 1048576, array['image/jpeg']);
create policy "own car photo read" on storage.objects for select to authenticated using (bucket_id = 'cars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own car photo add" on storage.objects for insert to authenticated with check (bucket_id = 'cars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own car photo change" on storage.objects for update to authenticated using (bucket_id = 'cars' and (storage.foldername(name))[1] = (select auth.uid())::text) with check (bucket_id = 'cars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own car photo remove" on storage.objects for delete to authenticated using (bucket_id = 'cars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 매일 오전 9시(한국 시간)에 알람 확인
select cron.schedule('car-log-notify', '0 0 * * *', $c$
  select net.http_post(
    url := 'https://hwnbknxmlanepvbqfxqx.supabase.co/functions/v1/notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select v from private.config where k = 'cron_key')),
    body := '{}'::jsonb)
$c$);
