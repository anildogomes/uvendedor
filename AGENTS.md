- Financial reporting derives from active CONVERTED quotes and quote items scoped to the active company; use the existing RLS client and owner-only finance access because reports contain sensitive costs.
- Report gross profit is an estimate based on current product costs, not a historical accounting ledger, because order lines have no cost snapshot or payment settlement record.
- Shared site footer belongs in the root layout; pages should not duplicate its credit.

- Cross-company resale: resold products link to the original via products.source_product_id and are synced by a DB trigger; only SaaS admins (profiles.role=admin) import via server functions using the admin client after a role check, because other companies are outside RLS.
- Keep the audit route directly accessible from the Users page, not as a sidebar entry; this preserves existing links while making Users its navigation home.
