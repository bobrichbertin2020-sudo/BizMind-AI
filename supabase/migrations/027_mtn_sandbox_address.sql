-- ============================================================
-- 027: MTN MoMo sandbox moved to the Ericsson developer API address.
-- Keys from the MoMo developer portal are refused on the old
-- sandbox.momodeveloper.mtn.com host and accepted on
-- ericssondeveloperapi.azure-api.net (checked 29 Dec 2026).
-- Only changes the saved address if it is still the old default.
-- Safe to re-run.
-- ============================================================
UPDATE public.payment_providers
   SET config = jsonb_set(config, '{base_url}', '"https://ericssondeveloperapi.azure-api.net"')
 WHERE provider = 'MTN_MOMO'
   AND environment = 'sandbox'
   AND COALESCE(config ->> 'base_url', '') IN ('', 'https://sandbox.momodeveloper.mtn.com');
