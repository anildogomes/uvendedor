UPDATE public.brand_logos
   SET hidden_from_store = false,
       updated_at = now()
 WHERE company_id = '58bd1f80-6bba-4abb-9939-aeece6883f6a'
   AND hidden_from_store = true
   AND logo_url IS NULL;
