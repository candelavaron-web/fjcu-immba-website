-- =============================================================
-- Management dashboard (class #14, part 2)
--
-- One read-only function. It reads existing tables and writes
-- nothing, and it refuses anybody who is not an administrator —
-- the rule lives here, not in the page, because "read-only" is
-- not the same as "open to everyone".
--
-- Decisions that have to be made before any number is believable:
--
--   Date field.  Money is counted on completed_at, not created_at:
--                an order placed in November and completed in
--                December is December's revenue. The status mix,
--                on the other hand, is counted on created_at —
--                "of the orders placed in this period, how did
--                they end up?" is the question that chart answers.
--   Status.      Only 'completed' orders count as value. A placed
--                order is a promise, not a sale.
--   Unit.        New Taiwan dollars, as stored.
--   Time zone.   Days are Taipei days. The database stores UTC, so
--                every boundary is converted explicitly; otherwise
--                an order placed at 9am in Taipei lands on the
--                previous day in the chart.
--   Buckets.     Up to 92 days the line is drawn per day, which covers
--                every preset on the page, so no point of the trend is a
--                part-month sitting next to whole ones. Longer ranges
--                fall back to months.
--   Zero.        Average order value returns 0, not an error, when
--                there are no completed orders in the range.
-- =============================================================

create or replace function public.rpc_dashboard(p_from date, p_to date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from     timestamptz;
  v_to       timestamptz;
  v_days     integer;
  v_bucket   text;
  v_orders   integer;
  v_value    numeric;
  v_aov      numeric;
  v_bar      jsonb;
  v_pie      jsonb;
  v_line     jsonb;
  v_lowstock integer;
  v_pending  integer;
  v_stuck    integer;
  v_users    integer;
begin
  if not public.is_admin() then
    raise exception 'Not allowed: the dashboard is for administrators.'
      using errcode = '42501';
  end if;

  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Choose a start date on or before the end date.'
      using errcode = '22023';
  end if;

  -- Taipei days, half-open: [from 00:00, to+1 00:00)
  v_from := (p_from::timestamp) at time zone 'Asia/Taipei';
  v_to   := ((p_to + 1)::timestamp) at time zone 'Asia/Taipei';

  v_days   := (p_to - p_from) + 1;
  v_bucket := case when v_days <= 92 then 'day' else 'month' end;

  -- ---------- KPI 1 and 2: completed orders and their value ----------
  select count(*), coalesce(sum(total), 0)
    into v_orders, v_value
  from public.orders
  where status = 'completed'
    and completed_at >= v_from
    and completed_at <  v_to;

  -- ---------- KPI 3: average order value, zero-safe ----------
  v_aov := case when v_orders = 0 then 0 else round(v_value / v_orders, 2) end;

  -- ---------- Bar: value by product category ----------
  -- Read from order_items, because one order can hold several
  -- categories and the money belongs to the line, not the order.
  select coalesce(jsonb_agg(jsonb_build_object('label', c, 'value', v)
                            order by v desc), '[]'::jsonb)
    into v_bar
  from (
    select coalesce(nullif(oi.category, ''), 'Other') as c,
           sum(oi.subtotal)                           as v
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'completed'
      and o.completed_at >= v_from
      and o.completed_at <  v_to
    group by 1
  ) t;

  -- ---------- Pie: how the orders placed in this period ended up ----------
  select coalesce(jsonb_agg(jsonb_build_object('label', s, 'value', n)
                            order by n desc), '[]'::jsonb)
    into v_pie
  from (
    select status as s, count(*) as n
    from public.orders
    where created_at >= v_from
      and created_at <  v_to
    group by 1
  ) t;

  -- ---------- Line: value over time, with the empty days kept ----------
  -- generate_series puts the quiet days back in: a gap in a trend
  -- line is information, and dropping it flatters the chart.
  select coalesce(jsonb_agg(jsonb_build_object(
           'label', to_char(d, case when v_bucket = 'day' then 'DD Mon' else 'Mon YYYY' end),
           'key',   to_char(d, 'YYYY-MM-DD'),
           'value', v) order by d), '[]'::jsonb)
    into v_line
  from (
    select g.d, coalesce(sum(o.total), 0) as v
    from generate_series(
           date_trunc(v_bucket, p_from::timestamp),
           date_trunc(v_bucket, p_to::timestamp),
           ('1 ' || v_bucket)::interval
         ) g(d)
    left join public.orders o
           on o.status = 'completed'
          and o.completed_at >= v_from
          and o.completed_at <  v_to
          and date_trunc(v_bucket, o.completed_at at time zone 'Asia/Taipei') = g.d
    group by g.d
  ) s;

  -- ---------- Action alerts: about now, not about the range ----------
  -- A queue that needs attention does not care which month you are
  -- looking at, so these three deliberately ignore the date filter.
  select count(*) into v_lowstock
  from public.products
  where status = 'active' and quantity <= 1;

  select count(*) into v_pending
  from public.shop_profiles
  where seller_status = 'pending';

  select count(*) into v_stuck
  from public.orders
  where (status = 'awaiting_payment' and created_at < now() - interval '3 days')
     or (status = 'shipped'          and shipped_at < now() - interval '7 days');

  select count(*) into v_users from public.shop_profiles;

  return jsonb_build_object(
    'range', jsonb_build_object('from', p_from, 'to', p_to,
                                'days', v_days, 'bucket', v_bucket),
    'kpi', jsonb_build_object(
      'completed_orders', v_orders,
      'transaction_value', v_value,
      'average_order_value', v_aov,
      -- Transaction value is not the platform's money. At a 5% fee,
      -- NT$100,000 of trade is NT$5,000 of revenue.
      'platform_revenue', round(v_value * 0.05, 2),
      'registered_users', v_users
    ),
    'bar',  v_bar,
    'pie',  v_pie,
    'line', v_line,
    'alerts', jsonb_build_object(
      'low_stock', v_lowstock,
      'pending_sellers', v_pending,
      'stuck_orders', v_stuck
    ),
    'generated_at', now()
  );
end;
$$;

revoke all on function public.rpc_dashboard(date, date) from public, anon;
grant execute on function public.rpc_dashboard(date, date) to authenticated;
