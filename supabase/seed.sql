-- BIZMIND AI — Rwanda Seed Data
-- Run after all migrations

-- ============================================================
-- COUNTRIES
-- ============================================================
INSERT INTO public.countries (code, name, currency_code, currency_symbol, flag_emoji, is_active, sort_order) VALUES
  ('RW', 'Rwanda', 'RWF', 'RWF', '🇷🇼', true, 1),
  ('KE', 'Kenya', 'KES', 'KSh', '🇰🇪', false, 2),
  ('UG', 'Uganda', 'UGX', 'USh', '🇺🇬', false, 3),
  ('TZ', 'Tanzania', 'TZS', 'TSh', '🇹🇿', false, 4),
  ('NG', 'Nigeria', 'NGN', '₦', '🇳🇬', false, 5),
  ('GH', 'Ghana', 'GHS', '₵', '🇬🇭', false, 6)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  currency_code = EXCLUDED.currency_code,
  currency_symbol = EXCLUDED.currency_symbol,
  flag_emoji = EXCLUDED.flag_emoji;

-- ============================================================
-- RWANDA DISTRICTS / CITIES
-- ============================================================
INSERT INTO public.cities (country_code, name, district, is_active) VALUES
  -- Kigali
  ('RW', 'Kigali', 'Kigali City', true),
  ('RW', 'Nyarugenge', 'Kigali City', true),
  ('RW', 'Gasabo', 'Kigali City', true),
  ('RW', 'Kicukiro', 'Kigali City', true),
  -- Northern Province
  ('RW', 'Musanze', 'Northern Province', true),
  ('RW', 'Gicumbi', 'Northern Province', true),
  ('RW', 'Rulindo', 'Northern Province', true),
  ('RW', 'Gakenke', 'Northern Province', true),
  ('RW', 'Burera', 'Northern Province', true),
  -- Southern Province
  ('RW', 'Huye', 'Southern Province', true),
  ('RW', 'Muhanga', 'Southern Province', true),
  ('RW', 'Nyanza', 'Southern Province', true),
  ('RW', 'Ruhango', 'Southern Province', true),
  ('RW', 'Kamonyi', 'Southern Province', true),
  ('RW', 'Nyamagabe', 'Southern Province', true),
  ('RW', 'Nyaruguru', 'Southern Province', true),
  ('RW', 'Gisagara', 'Southern Province', true),
  -- Eastern Province
  ('RW', 'Rwamagana', 'Eastern Province', true),
  ('RW', 'Kayonza', 'Eastern Province', true),
  ('RW', 'Ngoma', 'Eastern Province', true),
  ('RW', 'Kirehe', 'Eastern Province', true),
  ('RW', 'Bugesera', 'Eastern Province', true),
  ('RW', 'Gatsibo', 'Eastern Province', true),
  ('RW', 'Nyagatare', 'Eastern Province', true),
  -- Western Province
  ('RW', 'Rubavu', 'Western Province', true),
  ('RW', 'Rusizi', 'Western Province', true),
  ('RW', 'Nyamasheke', 'Western Province', true),
  ('RW', 'Karongi', 'Western Province', true),
  ('RW', 'Rutsiro', 'Western Province', true),
  ('RW', 'Ngororero', 'Western Province', true)
ON CONFLICT DO NOTHING;

-- ============================================================
-- INDUSTRIES (Rwanda-specific and global)
-- ============================================================

-- Top-level industries (global)
INSERT INTO public.industries (name, slug, description, country_code, icon, sort_order) VALUES
  ('Agriculture & Farming', 'agriculture', 'Crop farming, livestock, agro-processing', NULL, '🌾', 1),
  ('Food & Beverages', 'food-beverages', 'Restaurants, cafes, food processing, catering', NULL, '🍽️', 2),
  ('Retail & Trading', 'retail-trading', 'Shops, supermarkets, wholesale, import/export', NULL, '🛒', 3),
  ('Technology & ICT', 'technology', 'Software, hardware, mobile apps, IT services', NULL, '💻', 4),
  ('Healthcare & Pharma', 'healthcare', 'Clinics, pharmacies, health products', NULL, '🏥', 5),
  ('Education & Training', 'education', 'Schools, tutoring, professional training', NULL, '📚', 6),
  ('Construction & Real Estate', 'construction', 'Building, property development, architecture', NULL, '🏗️', 7),
  ('Transport & Logistics', 'transport', 'Freight, taxi services, delivery, storage', NULL, '🚛', 8),
  ('Tourism & Hospitality', 'tourism', 'Hotels, lodges, tourism operators, travel', NULL, '🏨', 9),
  ('Finance & Insurance', 'finance', 'Microfinance, insurance, financial services', NULL, '💰', 10),
  ('Manufacturing', 'manufacturing', 'Industrial production, crafts, assembly', NULL, '🏭', 11),
  ('Beauty & Personal Care', 'beauty', 'Salons, spas, cosmetics, barber shops', NULL, '💄', 12),
  ('Arts, Crafts & Culture', 'arts-crafts', 'Artwork, crafts, cultural products, music', NULL, '🎨', 13),
  ('Energy & Environment', 'energy', 'Solar, clean energy, waste management', NULL, '⚡', 14),
  ('Media & Communications', 'media', 'Journalism, advertising, marketing', NULL, '📡', 15),
  ('Legal & Professional Services', 'legal', 'Law, accounting, consulting', NULL, '⚖️', 16),
  ('Non-Profit & Social Enterprise', 'nonprofit', 'NGOs, community organizations', NULL, '🤝', 17)
ON CONFLICT (slug, country_code) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  icon = EXCLUDED.icon;

-- Rwanda-specific agriculture sub-sectors
INSERT INTO public.industries (name, slug, description, parent_id, country_code, icon, sort_order)
SELECT
  sub.name, sub.slug, sub.description,
  p.id as parent_id, 'RW', sub.icon, sub.sort_order
FROM (VALUES
  ('Coffee Production', 'coffee-rw', 'Rwanda specialty coffee farming and processing', '☕', 1),
  ('Tea Production', 'tea-rw', 'Tea plantation and processing', '🍵', 2),
  ('Horticulture', 'horticulture-rw', 'Vegetables, flowers, fruits for export', '🌿', 3),
  ('Dairy Farming', 'dairy-rw', 'Milk production and dairy products', '🐄', 4),
  ('Poultry', 'poultry-rw', 'Chicken, eggs, broiler farming', '🐔', 5)
) AS sub(name, slug, description, icon, sort_order)
JOIN public.industries p ON p.slug = 'agriculture' AND p.country_code IS NULL
ON CONFLICT DO NOTHING;

-- ============================================================
-- SUBSCRIPTION PLANS
-- ============================================================
INSERT INTO public.subscription_plans (name, slug, description, price_rwf, interval, features, limits, sort_order) VALUES
  (
    'Free',
    'free',
    'Get started with basic business intelligence tools',
    0,
    'monthly',
    '["Business discovery (3/month)", "Basic market research", "1 business profile", "AI advisor (10 messages/day)", "Community support"]',
    '{"businesses": 1, "ai_messages_per_day": 10, "business_ideas_per_month": 3, "storage_mb": 100}',
    1
  ),
  (
    'Starter',
    'starter',
    'For early-stage entrepreneurs building their first business',
    5000,
    'monthly',
    '["Business discovery (unlimited)", "Full market research", "3 business profiles", "AI advisor (100 messages/day)", "Business plan generator", "Financial calculator", "Email support"]',
    '{"businesses": 3, "ai_messages_per_day": 100, "business_ideas_per_month": -1, "storage_mb": 1000}',
    2
  ),
  (
    'Professional',
    'professional',
    'For growing businesses that need advanced intelligence',
    15000,
    'monthly',
    '["Everything in Starter", "10 business profiles", "Competitor analysis", "Advanced financial forecasts", "AI advisor (500 messages/day)", "Business management (sales, inventory)", "Priority support", "PDF export"]',
    '{"businesses": 10, "ai_messages_per_day": 500, "business_ideas_per_month": -1, "storage_mb": 10000}',
    3
  ),
  (
    'Business',
    'business',
    'For established businesses and teams managing multiple ventures',
    40000,
    'monthly',
    '["Everything in Professional", "Unlimited businesses", "Team collaboration", "Research API access", "Custom AI training data", "Dedicated account manager", "24/7 priority support", "White-label reports"]',
    '{"businesses": -1, "ai_messages_per_day": -1, "business_ideas_per_month": -1, "storage_mb": 100000}',
    4
  )
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  price_rwf = EXCLUDED.price_rwf,
  features = EXCLUDED.features,
  limits = EXCLUDED.limits;

-- ============================================================
-- RWANDA COUNTRY SETTINGS
-- ============================================================
INSERT INTO public.country_settings (country_code, setting_key, setting_value) VALUES
  ('RW', 'default_language', 'en'),
  ('RW', 'supported_languages', '["en", "rw", "fr"]'),
  ('RW', 'tax_rate', '18'),
  ('RW', 'tax_name', 'VAT'),
  ('RW', 'rdb_registration_required', 'true'),
  ('RW', 'mobile_money_providers', '["MTN_MOMO_RW", "AIRTEL_MONEY_RW"]'),
  ('RW', 'business_registration_body', 'Rwanda Development Board (RDB)'),
  ('RW', 'central_bank', 'National Bank of Rwanda (BNR)'),
  ('RW', 'statistics_body', 'National Institute of Statistics of Rwanda (NISR)'),
  ('RW', 'trade_ministry', 'Ministry of Trade and Industry (MINICOM)')
ON CONFLICT (country_code, setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value;

-- ============================================================
-- INITIAL AI MODEL VERSION RECORD
-- ============================================================
INSERT INTO public.ai_model_versions (version_name, provider, model_id, embedding_model, configuration, is_active, notes)
VALUES (
  'v1.0.0-gpt4o',
  'openai',
  'gpt-4o',
  'text-embedding-3-small',
  '{"temperature": 0.7, "max_tokens": 4096, "top_p": 1}',
  true,
  'Initial production model — BIZMIND AI launch version'
)
ON CONFLICT DO NOTHING;
