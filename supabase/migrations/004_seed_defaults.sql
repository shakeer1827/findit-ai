-- =============================================================================
-- FindIt AI - Default Categories, Weights & Initial Verified Institutions
-- Migration: 004_seed_defaults.sql
-- =============================================================================

-- Required 14 Item Categories
INSERT INTO item_categories (slug, name, icon_name, description, sort_order) VALUES
  ('identification-cards', 'Identification cards', 'id-card', 'Student IDs, employee badges, driver licenses, passports', 1),
  ('mobile-phones', 'Mobile phones', 'smartphone', 'Smartphones and mobile devices', 2),
  ('laptops', 'Laptops', 'laptop', 'Laptops, notebooks, and tablets', 3),
  ('chargers', 'Chargers', 'plug-zap', 'Phone chargers, laptop adapters, power banks, cables', 4),
  ('wallets', 'Wallets', 'wallet', 'Wallets, purses, and cardholders', 5),
  ('watches', 'Watches', 'watch', 'Wristwatches and smartwatches', 6),
  ('bags', 'Bags', 'backpack', 'Backpacks, handbags, laptop sleeves, luggage', 7),
  ('books', 'Books', 'book-open', 'Textbooks, notebooks, folders, binders', 8),
  ('keys', 'Keys', 'key-round', 'Room keys, vehicle keys, keychains', 9),
  ('water-bottles', 'Water bottles', 'cup-soda', 'Insulated flasks, bottles, tumblers', 10),
  ('earphones', 'Earphones', 'headphones', 'Earbuds, headphones, charging cases', 11),
  ('clothing', 'Clothing', 'shirt', 'Jackets, hoodies, scarves, caps, eyewear', 12),
  ('jewellery', 'Jewellery', 'gem', 'Rings, bracelets, chains, earrings', 13),
  ('other-personal-belongings', 'Other personal belongings', 'package', 'Umbrellas, calculators, sports gear, and other items', 14)
ON CONFLICT (slug) DO NOTHING;

-- Platform Default Matching Weights (Configurable by Super Admin / Institution Admin)
INSERT INTO matching_weights_config (
  institution_id, image_weight, description_weight, attributes_weight, location_weight, datetime_weight,
  strong_threshold, possible_threshold, low_threshold
)
SELECT NULL, 0.30, 0.25, 0.20, 0.15, 0.10, 0.78, 0.52, 0.30
WHERE NOT EXISTS (SELECT 1 FROM matching_weights_config WHERE institution_id IS NULL);

-- Starter Institutions for Multi-Institution Onboarding Selection
INSERT INTO institutions (
  name, code, institution_type, domain, city, state, country, address,
  latitude, longitude, contact_office_name, is_verified, allow_cross_institution_matching
) VALUES
  (
    'Central University of Technology', 'CUT-MAIN', 'university', 'cut.edu',
    'Bengaluru', 'Karnataka', 'India', 'Main Academic Campus, Central Avenue',
    12.9716, 77.5946, 'Student Welfare & Lost Property Desk', TRUE, TRUE
  ),
  (
    'National Institute of Engineering & Sciences', 'NIES-NORTH', 'college', 'nies.edu',
    'Bengaluru', 'Karnataka', 'India', 'North Innovation Park Road',
    13.0213, 77.5670, 'Campus Security & Lost Property Office', TRUE, TRUE
  ),
  (
    'Metro City Transit & Public Hub', 'MCTH-01', 'railway', 'metrohub.org',
    'Bengaluru', 'Karnataka', 'India', 'Central Concourse Terminal 1',
    12.9784, 77.5712, 'Terminal Lost & Found Helpdesk', TRUE, TRUE
  )
ON CONFLICT (code) DO NOTHING;
