SELECT public.collect_company_usage();
WITH u AS (SELECT m.user_id, m.company_id, m.role, m.is_manager, p.role prole FROM memberships m JOIN profiles p ON p.id=m.user_id WHERE m.status='ACTIVE')
SELECT u.prole, u.role, u.is_manager,
  (SELECT count(*) FROM companies c WHERE set_config('request.jwt.claim.sub', u.user_id::text, true) IS NOT NULL AND public.can_view_company_usage(c.id)) companies_visible,
  (SELECT count(*) FROM companies c WHERE c.id<>u.company_id AND set_config('request.jwt.claim.sub', u.user_id::text, true) IS NOT NULL AND public.can_view_company_usage(c.id)) other_companies_visible,
  (SELECT count(*) FROM company_usage_daily) rows_total,
  (SELECT count(*) FROM company_usage_daily GROUP BY metric_date ORDER BY 1 DESC LIMIT 1) rows_today
FROM u ORDER BY 1,2;