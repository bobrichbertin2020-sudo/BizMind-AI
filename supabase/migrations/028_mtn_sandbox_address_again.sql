-- 028: MTN sandbox settings were saved again with the retired host after 027 ran.
-- Point any saved MTN config that still uses the old sandbox host at the current one. Safe to re-run.
UPDATE public.payment_providers
   SET config = jsonb_set(COALESCE(config, '{}'::jsonb), '{base_url}', '"https://ericssondeveloperapi.azure-api.net"'),
       updated_at = now()
 WHERE provider = 'MTN_MOMO'
   AND COALESCE(config ->> 'base_url', '') ILIKE '%sandbox.momodeveloper.mtn.com%';
