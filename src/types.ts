import type { Allergen, DietaryEvidence } from "./lib/dietary";

// Shared types — must stay in sync with worker/src/index.js JSON schema.

export type DishFlag =
  | "spicy"
  | "raw"
  | "offal"
  | "contains_nuts"
  | "contains_shellfish"
  | "contains_gluten"
  | "contains_dairy"
  | "vegetarian"
  | "vegan"
  | "house_special";

export interface PrintedMenuAddon {
  original_name: string;
  translated_name?: string;
  price: string | null;
}

export interface Dish {
  menu_addons?: PrintedMenuAddon[]; // printed options; not included in cart base price
  printed_markers?: string[];     // literal menu codes, not interpreted as ingredients or allergy evidence
  printed_note_translated?: string | null; // display copy; never server handoff or dietary evidence
  printed_note?: string | null;   // exact source text, when preserved by the scanner
  category?: string | null;    // translated section heading used by the app
  original_category?: string | null; // section exactly as printed, for server handoff
  original_name: string;       // as printed on the menu, original script
  romanized: string | null;    // e.g. "wan tan lo mein"
  translated_name: string;     // target app language
  description: string;         // one plain sentence: what it actually is
  ingredients?: string[];      // optional for scans saved before v0.5.3
  menu_allergens?: Allergen[]; // positive menu clues only; omission is not an absence claim
  dietary_evidence?: DietaryEvidence[]; // opt-in scan metadata; missing on older scans
  price: string | null;        // as printed, e.g. "48"
  price_gbp?: string | null;   // legacy GBP conversion for older app versions
  converted_price?: string | null; // conversion in ScanResult.display_currency
  spice_level: 0 | 1 | 2 | 3;
  flags: DishFlag[];
  worth_it: string | null;     // one-line ordering advice
  image_url: string | null;    // resolved by the worker (cached lookup)
  image_query: string;         // fallback query if image_url is null
}

export interface ScanResult {
  cuisine: string;             // e.g. "Cantonese"
  currency: string | null;     // ISO code guessed from the menu, e.g. "HKD"
  display_currency?: string | null; // currency selected by the user
  menu_language: string;       // e.g. "Traditional Chinese"
  dishes: Dish[];
  details_pending?: boolean;   // compact test scan omitted nonessential generated copy
  page_count?: number;         // locally merged multi-page scan
  photo_job?: PhotoJob;
}

export type DishPhotoState = "queued" | "running" | "ready" | "failed" | "limit" | "not_requested";

export interface PhotoJobStatus {
  images: (string | null)[];
  pending: number;
  unavailable: number;
  states?: DishPhotoState[];
}

export type PhotoJobSource = "configured" | "legacy";

export interface PhotoJob extends PhotoJobStatus {
  id: string;
  // Set by the client from the successful scan request, not by the Worker.
  source?: PhotoJobSource;
}

export type Screen =
  | { name: "scan" }
  | { name: "results"; result: ScanResult; savedScan?: { id: string; language: string }; offerFastScan?: boolean }
  | { name: "orderHistory" }
  | { name: "profile" };
