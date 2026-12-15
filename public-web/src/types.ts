export interface PublicProperty {
  id: number;
  slug: string;
  listing_code: string;
  title: string;
  condo_name: string;
  listing_type: 'rent' | 'sale';
  property_type: 'condo' | 'house' | 'townhouse' | 'penthouse' | 'land' | 'commercial';
  price: number;
  currency: string;
  bedrooms: number;
  bathrooms: number;
  size_sqm: number;
  floor: string;
  district: string;
  bts_mrt: string;
  address: string;
  pet_friendly: boolean;
  furnished: string;
  highlights: string[];
  description: string;
  ai_summary: string;
  images: string[];
  thumbnail_url: string;
  contact_line: string;
  contact_phone: string;
  contact_whatsapp: string;
  status: string;
  view_count: number;
  created_at: string;
}

export interface PublicSearchFilters {
  q?: string;
  listing_type?: string;
  property_type?: string;
  min_price?: number;
  max_price?: number;
  bedrooms?: number | null;
  bathrooms?: number | null;
  min_sqm?: number;
  max_sqm?: number;
  district?: string;
  bts_mrt?: string;
  pet_friendly?: boolean | null;
  sort?: string;
}

export interface PublicFacets {
  districts: string[];
  bts_stations: string[];
  total_published: number;
}

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  filters?: PublicSearchFilters;
  properties?: PublicProperty[];
  nearby_properties?: PublicProperty[];
  total?: number;
  ai_used?: boolean;
  model_used?: string;
  animateReveal?: boolean;
}
