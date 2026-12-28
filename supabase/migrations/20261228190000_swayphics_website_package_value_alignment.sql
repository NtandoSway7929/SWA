-- Align the value and scope of the two entry-level website offers.
-- This updates catalogue descriptions only; prices, active status, service IDs,
-- and historical quote/invoice snapshots remain unchanged.

begin;

update public.services
   set description = 'Complete Essentials Plus package: R2,950 total for up to three standard responsive pages, typically Home, Services and Contact, with a straightforward consistent layout, direct contact/social links and basic SEO. The client supplies the final approved copy, logo and images. This is a standard multi-page presence; conversion strategy, copywriting, enquiry forms and advanced integrations are excluded. Select this instead of, not in addition to, Website Design — Essentials.',
       updated_at = now()
 where lower(name) = lower('Website Design — Essentials Plus')
   and active = true
   and pricing_type = 'fixed'
   and default_price = 2950
   and minimum_price = 2950
   and maximum_price = 2950;

update public.services
   set description = 'R4,500 bespoke conversion-focused landing page for one offer or campaign: focused conversion planning, custom page structure and visual design, up to 600 words of copy based on client-approved facts, one primary conversion route, basic on-page SEO, responsive/CTA checks and two consolidated revision rounds. Not a general multi-page website; hosting, paid advertising, campaign management, forms, booking, payment processing and advanced integrations are excluded.',
       updated_at = now()
 where lower(name) = lower('Website Design — Launch Page')
   and active = true
   and pricing_type = 'fixed'
   and default_price = 4500
   and minimum_price = 4500
   and maximum_price = 4500;

do $$
begin
    if not exists (
        select 1
          from public.services
         where lower(name) = lower('Website Design — Essentials Plus')
           and active = true
           and pricing_type = 'fixed'
           and default_price = 2950
           and minimum_price = 2950
           and maximum_price = 2950
           and description like '%client supplies the final approved copy, logo and images%'
           and description like '%conversion strategy, copywriting, enquiry forms and advanced integrations are excluded%'
    ) then
        raise exception 'Essentials Plus scope alignment failed or its approved R2,950 price changed.';
    end if;

    if not exists (
        select 1
          from public.services
         where lower(name) = lower('Website Design — Launch Page')
           and active = true
           and pricing_type = 'fixed'
           and default_price = 4500
           and minimum_price = 4500
           and maximum_price = 4500
           and description like '%bespoke conversion-focused landing page%'
           and description like '%focused conversion planning%'
           and description like '%up to 600 words%'
           and description like '%two consolidated revision rounds%'
    ) then
        raise exception 'Launch Page scope alignment failed or its original R4,500 price changed.';
    end if;
end
$$;

commit;
