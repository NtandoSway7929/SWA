-- Restore the pre-existing R4,500 Launch Page package alongside Essentials.
-- This is a forward-only correction: the original service row and its ID remain intact.
-- Historical quote and invoice line snapshots are not rewritten.

begin;

update public.services
   set description = 'One-page responsive website, up to six content sections.',
       category = 'Digital Presence',
       pricing_type = 'fixed',
       default_price = 4500,
       minimum_price = 4500,
       maximum_price = 4500,
       price_label = 'R4,500',
       recurring_interval = 'none',
       active = true,
       updated_at = now()
 where lower(name) = lower('Website Design — Launch Page');

do $$
begin
    if not exists (
        select 1
          from public.services
         where lower(name) = lower('Website Design — Launch Page')
           and active = true
           and pricing_type = 'fixed'
           and default_price = 4500
           and minimum_price = 4500
           and maximum_price = 4500
           and price_label = 'R4,500'
    ) then
        raise exception 'The existing Launch Page service row could not be restored safely.';
    end if;
end
$$;

commit;
