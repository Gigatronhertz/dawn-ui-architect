const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';
console.log('[api] Backend URL:', API_URL);

export type IntakeData = {
  origin: string;
  destination: string;
  /**
   * Nightly room ceiling in naira. Caps the hotel search and the AI's hotel
   * pick — it is deliberately NOT a whole-trip budget, since transport,
   * activity and meal prices are whatever they actually cost.
   */
  hotelBudgetPerNight: number;
  days: number;
  squadSize: number;
  accommodationType: string;
  dateFlexibility: string;
  dealbreakers: string;
  transport?: string;
  vibe?: string;
  specificDates?: string;
  roundTrip?: boolean;
};

export type Attraction = {
  id: number; state: string; name: string; fee_min: number; fee_max: number; fee_note: string | null;
  /** Points into the image store — run it through imageUrl() before rendering, same as other stored photos. */
  imageUrl?: string | null;
  address?: string | null;
  phone?: string | null;
  google_maps_link?: string | null;
  description?: string | null;
  source_url?: string | null;
};

export type Activity = { time: string; title: string; cost_per_person: number };
export type PlanDay = { day: number; title: string; activities: Activity[] };

export type TripPlan = {
  hotel: { name: string; area: string; price_per_night: number; rating: number; perks: string[]; imageUrl?: string | null };
  transport: { operator: string; type: string; price_per_person: number; depart_time: string; arrive_time: string; pickup: string; logo?: string | null };
  days: PlanDay[];
  date_options: { id: string; label: string; sub: string }[];
  cost_breakdown: { transport_total: number; lodging_total: number; food_total: number; activities_total: number; buffer: number; total: number; per_person: number };
  highlights: string[];
  offline_note: string;
  /** Present only on curated trips — the ones Karije picked and runs. */
  curated?: {
    experienceId: string;
    name:         string;
    tagline:      string;
    location:     string;
    imageId:      string;
    included:     string[];
    groupMin:     number;
    groupMax:     number;
    /** Men's and women's prices per person, when the trip has them. */
    genderPrices?: { male: number; female: number } | null;
    /** Worded as a trip or an event. */
    kind?: 'trip' | 'event';
  } | null;
};

export type ScrapedFlightOffer = { price: number; airline: string | null; logo?: string | null; stops: number | null; duration: string | null; roundTrip: boolean };
export type ScrapedFlights = { available: boolean; cheapestNGN: number; averageNGN: number; cheapestAirline: string; directAvailable: boolean; offers: ScrapedFlightOffer[]; source: string };
export type GTHotel = { name: string; pricePerNight: number; rating: number | null; stars: number | null; deal: string | null; amenities: string[]; location: string | null; imageUrl?: string | null };
export type GTRental = { name: string; pricePerNight: number; type: string | null; sleeps: number | null; bedrooms: number | null; amenities: string[] };
/** Google Places–sourced hotel — ratings/address/phone, no live pricing (see backend/services/googleMaps.js). */
export type GHotel = { name: string; address: string; rating: number | null; ratingCount: number; priceLevel: string | null; phone: string | null; estimatedNightNGN: number | null; imageUrl?: string | null };
export type GIGMTrip = { operator: string; departureTime: string | null; arrivalTime: string | null; price: number; class: string; seatsAvailable: number; terminal: string | null };
export type ScrapedData = { flights: ScrapedFlights | null; gtHotels: GTHotel[]; gHotels?: GHotel[]; gtRentals: GTRental[]; gigmTrips: GIGMTrip[]; localAttractions?: Attraction[] };

export type PlanResponse = { tripId: string; plan: TripPlan; scraped?: ScrapedData };
export type ConfirmResponse = { tripId: string; destination: string; squadSize: number; emailSent: boolean; selectedDate?: string | null };

export type UserPlan = {
  /** The photo to show on the plan's card (worked out by the server). */
  imageUrl?: string | null;
  tripId:           string;
  origin:           string | null;
  destination:      string | null;
  days:             number | null;
  squadSize:        number | null;
  status:           string;
  plan:             TripPlan | null;
  createdAt:        number;
  participantCount: number;
  paidCount:        number;
  totalCollected:   number;
  selectedDate?:    string | null;
  /** The trip's date has passed (only kept on the list if someone paid). */
  past?:            boolean;
};

/** A trip this account has a place on (GET /api/auth/trips). */
export type PlanPaymentPerson = {
  id: string;
  name: string | null; email: string | null; phone: string | null;
  gender: "male" | "female" | null;
  status: "paid" | "paying_monthly" | "part_paid" | "not_paid" | "released" | "refund_requested" | "refunded";
  price: number; paidAmount: number; ticketCode: string | null;
  refundRequestedAt: number | null; refundedAt: number | null;
  joinedAt: number; paidAt: number | null;
};
export type PlanPayments = {
  tripId: string; name: string; kind: "trip" | "event"; date: string | null; squadSize: number | null;
  genderPrices: { male: number; female: number } | null; monthly: boolean;
  totals: { joined: number; paidInFull: number; collected: number; expected: number; men: number; women: number; refundRequests: number; refunded: number };
  cancelled: { at: number; reason: string | null } | null;
  /** Karije runs this trip (planned from a Karije listing): nobody is paid out. */
  karijeRuns?: boolean;
  /** Karije's fee comes off what's collected; the rest is sent to the organiser. Null when Karije runs it. */
  money: null | {
    collected: number; karijeFee: number; feePercent: number; due: number; paidOut: number; outstanding: number;
    payouts: { amount: number; reference: string | null; at: number | null }[];
  };
  people: PlanPaymentPerson[];
};
export type Ticket = {
  code: string; name: string | null; gender: "male" | "female" | null; paid: boolean; tripId: string;
  refunded?: boolean; cancelled?: boolean;
  itemName: string; kind: "trip" | "event"; date: string | null; location: string | null;
};

export type MyTrip = {
  tripId:        string;
  participantId: string;
  /** For a Karije trip from Explore: the experience it was made from. */
  curatedId?:    string | null;
  name:          string;
  destination:   string | null;
  days:          number | null;
  date:          string | null;
  past:          boolean;
  status:        "paid" | "paying_monthly" | "part_paid" | "reserved" | "joined" | "released";
  price:         number;
  paidAmount:    number;
  nextDueAt:     number | null;
  reservedUntil: number | null;
  joinedAt:      number;
};

export type Profile = { email: string; name: string | null; phone: string | null };

/** Returned by GET /api/public/plan/:tripId — safe to show without auth */
export type PublicPlanResponse = {
  cancelled?: boolean;
  kind?: "trip" | "event";
  genderPrices?: { male: number; female: number } | null;
  /** Venue or meeting point an organiser set. */
  location?: string | null;
  /** The person running a trip they planned from a Karije listing. */
  organiserName?: string | null;
  /** Present only when an agency owns the trip — null for a squad's own plan. */
  agency:           PlanAgency | null;
  tripId:           string;
  origin:           string | null;
  destination:      string | null;
  days:             number | null;
  squadSize:        number | null;
  hotel:            TripPlan['hotel'];
  transport:        TripPlan['transport'];
  highlights:       string[];
  days_plan:        PlanDay[];
  cost_breakdown:   TripPlan['cost_breakdown'];
  participantCount: number;
  selectedDate:     string | null;
  /** The trip date has passed: no joining. */
  past?:            boolean;
  paidCount:        number;
  totalCollected:   number;
  paymentsEnabled:  boolean;
  /** Present when Karije is booking this friend trip: its price and pay-by date. */
  managed?:         { price: number; payBy: string | null } | null;
  participants:     { name: string | null; paid: boolean; confirmed?: boolean; createdAt: number }[];
  /** Places confirmed by a payment (in full, or a first instalment). */
  confirmedCount?:  number;
  /** True when joining only reserves a place until the first payment. */
  reservesPlaces?:  boolean;
  /** Hours an unpaid place is held on this trip. */
  reservationHours?: number;
  /** Present only on curated trips — the Karije-run ones. */
  curated: {
    experienceId: string;
    name:         string;
    tagline:      string;
    location:     string;
    imageId:      string;
    included:     string[];
    groupMin:     number;
    groupMax:     number;
    /** Men's and women's prices per person, when the trip has them. */
    genderPrices?: { male: number; female: number } | null;
    /** Worded as a trip or an event. */
    kind?: 'trip' | 'event';
  } | null;
  /** Headcount the squad must reach for the trip to run. Null when not applicable. */
  groupMin: number | null;
  /** Whether — and how — this trip can be paid off monthly. Only ever true
   *  when `agency` is set; the trip's own creator opts in per trip. */
  installmentsEnabled:  boolean;
  installmentMinMonths: number;
  installmentMaxMonths: number;
  installmentMinAmount: number | null;
  /** What the price covers — set by the agency, or a curated trip's own list. */
  included: string[];
  /** Questions an agency asks everyone joining. */
  form?: { id: string; label: string; type: "text" | "choice" | "yesno"; options?: string[]; required: boolean }[] | null;
  /** The currency the squad plans in (Karije still charges naira), and the rates. */
  currency?: string;
  currencies?: { code: string; symbol: string; name: string; where: string; nairaPerUnit: number }[];
  /** The organiser's own trip name and cover photo, when set. */
  title?: string | null;
  coverUrl?: string | null;
  /** Goes up each time someone saves an edit to the plan. */
  planVersion?: number;
  agentId?: string | null;
  experienceId?: string | null;
  /** YYYY-MM-DD date payment closes, when the agency set one. */
  payBy: string | null;
};

export type SquadMember = {
  name:           string | null;
  email:          string | null;
  waNumber:       string | null;
  paid:           boolean;
  amount:         number | null;
  paidAt:         number | null;
  wantsReminders: boolean;
  joinedAt:       number;
  /** How many automated nudges have gone out to this person. */
  remindersSent:  number;
  lastRemindedAt: number | null;
};

export type SquadResponse = {
  tripId:   string;
  groupMin: number | null;
  /** Unpaid first — those are the ones who need chasing. */
  squad:    SquadMember[];
};

export type ParticipantsResponse = {
  count:          number;
  paidCount:      number;
  confirmedCount?: number;
  totalCollected: number;
  names:          string[];
};

/** Returned by POST /api/plan — job is created, work runs in background */
export type CreatePlanResponse = { tripId: string; status: 'generating' };

/** Polled via GET /api/plan/:tripId */
export type PollPlanResponse = {
  tripId:       string;
  status:       'generating' | 'plan_review' | 'awaiting_group' | 'error';
  plan?:        TripPlan;
  scraped?:     ScrapedData | null;
  intake?:      IntakeData | null;
  error?:       string;
  // Present when status === 'awaiting_group' (trip already confirmed)
  confirmed?:    boolean;
  destination?:  string | null;
  squadSize?:    number | null;
  selectedDate?: string | null;
};

/**
 * Turn a backend image path into something an <img> can load. The API is on a
 * different origin in production, so a relative path would point at the
 * frontend and 404.
 */
export function imageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  return `${API_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

export type AiCreditStatus = {
  isPro: boolean;
  credits: number;
  freeUsed: boolean;
  packPrice: number;
  packCredits: number;
};

export type AgentProfile = {
  phone: string;
  agencyName: string;
  waNumber?: string;
  color: string;
  tagline?: string;
  /** Points into the image store; run it through imageUrl() before rendering. */
  logo_image_id?: string | null;
  /** 'pending' until an admin reviews the agency's KYC documents — trips stay
   *  buildable and shareable throughout, they just don't show up in the
   *  public catalog (/api/listings) until this is 'verified'. */
  verification_status?: 'pending' | 'verified' | 'rejected';
  nin?: string | null;
  id_document_image_id?: string | null;
  business_doc_image_id?: string | null;
  /** JSON string, e.g. '{"instagram":"https://instagram.com/..."}'. */
  social_links?: string | null;
  payout_bank_code?: string | null;
  payout_account_no?: string | null;
  payout_account_name?: string | null;
  /** ₦10k/month billing. 'exempt' is the default for every agency onboarded
   *  before this shipped, and stays that way until an admin or the agency's
   *  own "Add billing" flow moves it — never set implicitly. */
  subscription_status?: 'exempt' | 'active' | 'past_due' | 'suspended';
  subscription_next_charge_at?: number | null;
  subscription_failed_attempts?: number;
};

/** GET /api/pro/billing — this agency's subscription status + charge history. */
export type ProBilling = {
  status: 'exempt' | 'active' | 'past_due' | 'suspended';
  nextChargeAt: number | null;
  failedAttempts: number;
  amount: number;
  charges: { amount: number; reference: string; status: string; createdAt: number }[];
};

export type TripRow = {
  id: string;
  origin: string | null;
  destination: string | null;
  days: number | null;
  squad_size: number | null;
  status: string;
  created_at: number;
  paid_count: number;
  total_members: number;
  total_collected: number;
  /** Set when the trip is owned by an agency rather than a squad organiser. */
  agent_id?: string | null;
  title?: string | null;
  summary?: string | null;
  listed?: number | null;
  selected_date?: string | null;
  /** Unix seconds the agency marked this done, or null while it's still active. */
  completed_at?: number | null;
  /** Times the public share link has been opened. */
  view_count?: number;
};

export type DashboardSummary = {
  active_trips: number;
  trips_completed: number;
  total_collected: number;
  pending_payments: number;
  revenue_mtd: number;
  /** Times any of this agency's share links have been opened. */
  total_views: number;
  /** Of everyone who opened a link, the % who joined — null with no traffic yet. */
  join_rate_pct: number | null;
  /** Of everyone who joined, the % who paid — null with no joins yet. */
  payment_rate_pct: number | null;
  /** The trip that has collected the most so far, or null before anything has. */
  top_trip: { id: string; title: string; collected: number } | null;
};

export type DashboardData = {
  // wa_number is the raw agents column, snake_case as the row comes back —
  // the dashboard reads it, and leaving it off the type made that a build error.
  agent: AgentProfile & { agency_name: string; wa_number?: string };
  trips: TripRow[];
  summary: DashboardSummary;
};

/** A failed request, keeping the HTTP status and any machine-readable `code`. */
export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function post<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new ApiError(data.error || 'Request failed', res.status, data.code);
  return data as T;
}

async function get<T>(path: string, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data as T;

}

async function patch<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data as T;
}

async function put<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new ApiError(data.error || 'Request failed', res.status, data.code);
  return data as T;
}

async function del<T>(path: string, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { method: 'DELETE', headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data as T;
}

function bearer(token: string) { return { Authorization: `Bearer ${token}` }; }

// ── Trip owner keys ────────────────────────────────────────────────────────
// A trip planned before signing in comes back with a private owner key. Only
// this browser has it, and the server asks for it before letting anyone
// claim, confirm or attach that trip — the trip id alone is in every share link.
const OWNER_KEY_PREFIX = 'karije_owner_';

export const ownerKeys = {
  get: (tripId: string): string | undefined => {
    try { return localStorage.getItem(OWNER_KEY_PREFIX + tripId) || undefined; } catch { return undefined; }
  },
  save: (tripId: string, key?: string | null) => {
    if (!key) return;
    try { localStorage.setItem(OWNER_KEY_PREFIX + tripId, key); } catch { /* private mode */ }
  },
};

/** Remember the owner key a create call hands back, then pass the result on. */
function keepOwnerKey<T extends { tripId: string; ownerKey?: string | null }>(p: Promise<T>): Promise<T> {
  return p.then((r) => { ownerKeys.save(r.tripId, r.ownerKey); return r; });
}

// ── Session token helpers ──────────────────────────────────────────────────
const TOKEN_KEY = 'msgo_token';

export const session = {
  /** Store the JWT returned at sign-in */
  save:   (token: string) => localStorage.setItem(TOKEN_KEY, token),
  /** Retrieve the stored JWT (null if not signed in) */
  get:    ()              => localStorage.getItem(TOKEN_KEY),
  /** Remove the JWT (sign out) */
  clear:  ()              => localStorage.removeItem(TOKEN_KEY),
};

// ── Payment settings and friend-trip options ────────────────────────────────

export type Bank = { name: string; code: string };

export type CollectionTier = 'none' | 'notify' | 'managed';
export type ManagedStatus = 'requested' | 'quoted' | 'accepted' | 'declined';

/** A friend trip's chosen option and any fee waiting to be paid. */
export type TripCollection = {
  tier: CollectionTier;
  feesWaived: boolean;
  /** A Reminders fee started but not yet paid: its Paystack checkout. */
  pendingFee: { tier: CollectionTier; amount: number; reference: string; checkoutUrl: string | null } | null;
  /** "Karije books it": the request and Karije's quote. */
  managed: { status: ManagedStatus | null; price: number | null; payBy: string | null; note: string | null } | null;
};

export type PaymentsConfig = {
  provider: 'paystack';
  /** Whether bank accounts can be checked with the bank (Paystack configured). */
  bankLookup: boolean;
  feesWaived: boolean;
  tiers: Record<CollectionTier, { amount: number; listAmount: number; label: string }>;
};

/** A trip shape an agency saved to run again. */
export type TripTemplate = {
  id: string;
  name: string;
  city: string | null;
  squadSize: number;
  dayCount: number;
  perPerson: number;
  included: string[];
  days: { activities: AgencyStop[] }[];
  createdAt: number;
};

/** One stop on an agency-built day. */
export type AgencyStop = { time: string; title: string; cost_per_person: number };

/** One traveller on an agency trip, as the dashboard sees them. */
export type AgencySquadMember = {
  id: string;
  name: string | null;
  email: string | null;
  waNumber: string | null;
  paid: boolean;
  amount: number | null;
  paidAt: number | null;
  wantsReminders: boolean;
  joinedAt: number;
  remindersSent: number;
  lastRemindedAt: number | null;
  /** Paystack reference, so a payment can be matched against a statement. */
  reference: string | null;
  paymentPlan: "full" | "installment";
  installmentMonths: number | null;
  /** Running total actually received — only populated for installment payers. */
  paidAmount: number | null;
  nextDueAt: number | null;
  /** How many payments this traveller has made. */
  paymentsMade?: number;
  /** confirmed: paid something · reserved: joined, not paid yet · released: never paid in time. */
  status?: "confirmed" | "reserved" | "released";
  reservedUntil?: number | null;
};

/** One trip's money position — returned by both /api/pro/money and the admin equivalent. */
export type ProMoneyTrip = {
  tripId: string; name: string; destination: string | null; tripDate: string | null;
  paidCount: number; squadSize: number; collected: number;
  dueToOrganiser: number; paidOut: number; outstanding: number;
  readyToDisburse: boolean;
  payoutAccountName: string | null;
  payoutAccount?: { bankCode: string | null; accountNo: string; accountName: string } | null;
};
export type ProPayout = {
  id: string; amount: number; note: string | null; status: string;
  reference: string | null; created_at: number; paid_at: number | null;
};

export type AgencyTripDetail = {
  /** The agency that owns the trip — its own branding, for the header. */
  agency: { name: string; color: string | null; logoUrl: string | null };
  trip: {
    id: string; title: string | null; summary: string | null; city: string;
    genderPrices?: { male: number; female: number } | null; kind?: "trip" | "event";
    days: number; squadSize: number; listed: boolean; status: string;
    selectedDate: string | null; createdAt: number; perPerson: number;
    completedAt: number | null; viewCount: number;
    coverImageId: string | null; coverUrl: string | null;
    installmentsEnabled: boolean;
    installmentMinMonths: number;
    installmentMaxMonths: number;
    installmentMinAmount: number | null;
    /** The price the agency set; the same figure as perPerson. */
    pricePerPerson: number;
    /** The agency's own running cost from stop notes. Never shown to travellers. */
    stopCosts: number;
    /** True once anyone has paid — the price can't change after that. */
    priceLocked: boolean;
    included: string[];
    payBy: string | null;
    /** Hours an unpaid place is held before it's released. */
    reservationHours?: number;
  };
  plan: TripPlan | null;
  squad: AgencySquadMember[];
  /** The trip's money position, from the ledger. */
  money: {
    collected: number; dueToOrganiser: number;
    paidOut: number; outstanding: number;
  } | null;
  summary: { joined: number; paid: number; pending: number; collected: number; confirmed?: number; reserved?: number; released?: number };
};

/** A trip an agency has chosen to list in the Karije catalog. */
export type AgencyListing = {
  kind: 'agency_trip';
  id: string; name: string; tagline: string; location: string;
  days: number; groupMax: number | null; date: string | null;
  perPerson: number; imageId: string | null; colorFallback: string;
  agency: string; href: string;
  agentId?: string;
  /** Relative image path, or null when the agency has not uploaded one. */
  agencyLogo: string | null;
  /** The organiser's public profile is at /o/:organiserHandle. */
  organiserHandle?: string | null;
  /** Set when this trip can be paid off monthly. */
  monthly?: { minMonths: number; maxMonths: number } | null;
};

/** A verified agency shown on the home page's showcase — GET /api/agencies. */
export type PublicAgency = {
  id: string;
  name: string;
  tagline: string | null;
  color: string | null;
  logoUrl: string | null;
  tripCount: number;
  instagram: string | null;
  website: string | null;
};

/** The agency running a trip, shown on its public plan. */
export type PlanAgency = {
  /** The organiser's public profile is at /o/:handle; null until they're verified. */
  handle?: string | null;
  name: string;
  tagline: string | null;
  color: string | null;
  logoUrl: string | null;
  waNumber: string | null;
};

export const api = {
  /** Fire-and-forget: creates the job, returns tripId immediately. */
  createPlan:   (intake: IntakeData, email?: string, waNumber?: string, token?: string | null) =>
    keepOwnerKey(post<CreatePlanResponse & { ownerKey?: string | null }>(
      '/api/plan',
      { ...intake, ...(email ? { email } : {}), ...(waNumber ? { waNumber } : {}) },
      token ? bearer(token) : undefined,
    )),

  /** How the next AI plan gets paid for: free plan left, pack credits, or Pro. */
  getAiCredits: (token?: string | null) =>
    get<AiCreditStatus>('/api/ai-credits', token ? bearer(token) : undefined),

  /** Start a Paystack checkout for a pack of AI plans. */
  buyAiCredits: (token: string) =>
    post<{ reference: string; url: string }>('/api/ai-credits/checkout', {}, bearer(token)),

  /** Confirm a pack purchase on return from Paystack. */
  verifyAiCredits: (reference: string, token: string) =>
    post<AiCreditStatus>('/api/ai-credits/verify', { reference }, bearer(token)),
  /** Poll until status is 'plan_review' or 'error'. */
  pollPlan:     (tripId: string)     => get<PollPlanResponse>(`/api/plan/${tripId}`),
  /** @deprecated Use createPlan + pollPlan instead. Kept for any legacy callers. */
  generatePlan: (intake: IntakeData) => post<PlanResponse>('/api/plan', intake),
  getGigmBuses: (from: string, to: string, date?: string) =>
    get<{ from: string; to: string; count: number; trips: GIGMTrip[] }>(
      `/api/buses?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${date ? `&date=${date}` : ''}`
    ),
  confirmPlan: (tripId: string, plan: TripPlan, email?: string, selectedDate?: string) =>
    post<ConfirmResponse>('/api/confirm', { tripId, plan, email, selectedDate: selectedDate || null, ownerKey: ownerKeys.get(tripId) },
      session.get() ? bearer(session.get()!) : undefined),
  /** Save a push subscription, email and/or WhatsApp number to notify when the plan is ready. */
  subscribeNotify: (tripId: string, opts: { subscription?: object; email?: string; waNumber?: string }) =>
    post<{ ok: boolean }>('/api/notify/subscribe', { tripId, ...opts, ownerKey: ownerKeys.get(tripId) },
      session.get() ? bearer(session.get()!) : undefined),

  /** Link a completed trip to the signed-in user's account. */
  linkPlan:   (tripId: string, token: string) =>
    post<{ ok: boolean }>('/api/auth/link-plan', { tripId, ownerKey: ownerKeys.get(tripId) }, bearer(token)),

  /** Save a curated trip to the signed-in user's plans. */
  addCuratedToPlan: (
    id: string,
    opts: { days: number; squadSize: number },
    token: string,
  ) =>
    post<{ ok: boolean; tripId: string; perPerson: number; total: number; days: number }>(
      `/api/experiences/${encodeURIComponent(id)}/add-to-plan`, opts, bearer(token)
    ),

  /**
   * Same trip, no account needed — used to get a shareable id before sending a
   * curated trip to a squad. Sharing needs something to link to, and requiring
   * a sign-in first is what left the share message with no link in it.
   */
  createShareTrip: (id: string, opts: { days: number; squadSize: number }, token?: string | null) =>
    keepOwnerKey(post<{ ok: boolean; tripId: string; perPerson: number; total: number; days: number; ownerKey?: string | null; owned?: boolean }>(
      `/api/experiences/${encodeURIComponent(id)}/share-trip`, opts, token ? bearer(token) : undefined
    )),

  /**
   * Adopt a trip that nobody owns yet — how a plan made before signing up ends
   * up in the planner's My Plans instead of being stranded.
   */
  claimTrip: (tripId: string, token: string) =>
    post<{ ok: boolean; tripId: string; claimed: boolean }>(
      `/api/plan/${encodeURIComponent(tripId)}/claim`, { ownerKey: ownerKeys.get(tripId) }, bearer(token)
    ),

  /** Ask the AI to fill the day schedule. Leaves transport and hotel alone. */
  draftDays: (tripId: string, opts: { transport?: string; vibe?: string } = {}) =>
    post<{ ok: boolean; days: PlanDay[]; highlights: string[] }>(
      `/api/plan/${encodeURIComponent(tripId)}/draft-days`, opts
    ),

  /**
   * A few places that would go well with what's already planned. Always drawn
   * from the real venue table, so prices are never invented.
   */
  suggestVenues: (body: { city: string; added: string[]; vibe?: string | null }) =>
    post<{ suggestions: (Attraction & { reason: string | null })[] }>('/api/suggest-venues', body),

  /** Venues for one city, for the build-your-own planner. No auth needed. */
  getAttractions: (city: string) =>
    get<{ city: string; state: string; attractions: Attraction[] }>(
      `/api/attractions?city=${encodeURIComponent(city)}`
    ),

  /** Save a day out the squad built themselves. Returns the shareable trip id. */
  saveCustomTrip: (
    body: { city: string; squadSize: number; days: { activities: Activity[] }[] },
    token: string,
  ) =>
    post<{ ok: boolean; tripId: string; perPerson: number; total: number }>(
      '/api/custom-trip', body, bearer(token)
    ),

  /** The organiser's view of one trip — who's in, who's paid, how to reach them. */
  getSquad: (tripId: string, token: string) =>
    get<SquadResponse>(`/api/auth/plans/${encodeURIComponent(tripId)}/squad`, bearer(token)),

  /** Fetch all plans saved by the authenticated user. */
  getMyPlans: (token: string) =>
    get<{ plans: UserPlan[]; organiserTools?: boolean; needsPayoutAccount?: boolean; payoutTrips?: number }>('/api/auth/plans', bearer(token)),
  /** Where Karije pays me for trips I organise. */
  getPayout: (token: string) =>
    get<{ account: { bankCode: string; bankName: string; accountNumber: string; accountName: string } | null }>('/api/auth/payout', bearer(token)),
  savePayout: (body: { bankCode: string; bankName: string; accountNumber: string }, token: string) =>
    put<{ ok: true; account: { bankCode: string; bankName: string; accountNumber: string; accountName: string } }>('/api/auth/payout', body, bearer(token)),
  /** Organiser view (switched on by admin): everyone on a trip I planned and what they've paid. */
  getPlanPayments: (tripId: string, token: string) =>
    get<PlanPayments>(`/api/auth/plans/${encodeURIComponent(tripId)}/payments`, bearer(token)),
  /** Change the group size or date of a trip I planned. */
  updateMyPlan: (tripId: string, body: { squadSize?: number; selectedDate?: string | null }, token: string) =>
    patch<{ ok: true; squadSize: number; selectedDate: string | null }>(`/api/auth/plans/${encodeURIComponent(tripId)}`, body, bearer(token)),
  /** Delete a trip I planned (only while nobody has paid). */
  /** Ask Karije to refund someone on my trip who has dropped out. */
  requestRefund: (tripId: string, participantId: string, token: string) =>
    post<{ requested: true }>(`/api/auth/plans/${encodeURIComponent(tripId)}/people/${encodeURIComponent(participantId)}/refund`, {}, bearer(token)),
  /** Cancel a trip I planned: nobody else can join, and everyone who paid is refunded by Karije. */
  cancelMyPlan: (tripId: string, reason: string, token: string) =>
    post<{ cancelled: true; toRefund: number }>(`/api/auth/plans/${encodeURIComponent(tripId)}/cancel`, { reason }, bearer(token)),
  deleteMyPlan: (tripId: string, token: string) =>
    del<{ ok: true }>(`/api/auth/plans/${encodeURIComponent(tripId)}`, bearer(token)),
  /** A ticket, by its code: what the door checks. */
  getTicket: (code: string) =>
    get<{ ticket: Ticket }>(`/api/tickets/${encodeURIComponent(code)}`),

  /** Verify token and return profile. */
  getMe: (token: string) =>
    get<{ uid: string; email: string; name: string | null; photoUrl: string | null; planCount: number }>(
      '/api/auth/me', bearer(token)
    ),

  /** Saved details: name and phone, so a traveller types them once. */
  getProfile: (token: string) => get<Profile>('/api/auth/profile', bearer(token)),
  updateProfile: (body: { name?: string | null; phone?: string | null }, token: string) =>
    patch<Profile>('/api/auth/profile', body, bearer(token)),
  /** Every trip this account has a place on. */
  getMyTrips: (token: string) => get<{ trips: MyTrip[] }>('/api/auth/trips', bearer(token)),
  /** This account's place on one trip, if it has one. */
  getMyPlace: (tripId: string, token: string) =>
    get<{ place: MyTrip | null }>(`/api/auth/trips/${encodeURIComponent(tripId)}`, bearer(token)),

  /** Fetch the public (confirmed) plan — no auth needed. */
  getPublicPlan:  (tripId: string) =>
    get<PublicPlanResponse>(`/api/public/plan/${tripId}`),
  /**
   * Squad member joins the plan — no auth needed. Returns participantId for payment.
   * `remindMe` marks someone who is in but not paying yet, so the follow-up
   * knows to chase them.
   */
  joinPlan: (
    tripId: string,
    opts: { name?: string; email?: string; waNumber?: string; remindMe?: boolean; gender?: "male" | "female" } = {},
  ) =>
    post<{ ok: boolean; count: number; participantId: string; reservedUntil?: number | null; alreadyIn?: boolean }>(
      `/api/public/plan/${tripId}/join`,
      {
        name:     opts.name     || null,
        email:    opts.email    || null,
        waNumber: opts.waNumber || null,
        remindMe: !!opts.remindMe,
        gender:   opts.gender   || null,
      },
      // Signed in: the place goes on their account.
      session.get() ? bearer(session.get()!) : undefined,
    ),
  /**
   * Whether this person has actually paid, according to the server.
   * The `?paid=1` the browser comes back with only means "returned from
   * Paystack" — it says nothing about whether money moved.
   */
  getMyPaymentStatus: (tripId: string, participantId: string) =>
    get<{
      paid: boolean; amount: number | null; paidAt: number | null; hasEmail: boolean;
      paymentPlan: "full" | "installment"; installmentMonths: number | null;
      paidAmount: number | null; remaining: number | null; nextDueAt: number | null;
      autopay?: boolean; autopayCard?: string | null; autopayStopped?: boolean;
      confirmed?: boolean; released?: boolean; reservedUntil?: number | null;
    }>(
      `/api/public/plan/${tripId}/participant/${participantId}`
    ),

  /**
   * Where "Pay now" goes once we already know who someone is.
   *
   * The backend resolves this to a live Paystack checkout, reading the email
   * captured when they joined — so nobody is asked for it a second time. Not a
   * fetch: it's a link the browser follows, ending on Paystack. Also where an
   * installment subscriber's next monthly payment link goes — the backend
   * already knows to charge the next slice instead of the full amount.
   */
  payLink: (participantId: string, opts: { full?: boolean } = {}) =>
    `${API_URL}/pay/${participantId}${opts.full ? "?full=1" : ""}`,

  /** Poll for live participant count and payment stats. */
  getParticipants: (tripId: string) =>
    get<ParticipantsResponse>(`/api/public/plan/${tripId}/participants`),
  /** Initiate Paystack payment for a squad member's share — or, for someone
   *  on an installment plan, their next monthly slice (or the full remaining
   *  balance, with `payInFull`). Returns authorization_url. */
  initPayment: (tripId: string, opts: { participantId: string; email: string; name?: string; payInFull?: boolean }) =>
    post<{ authorization_url: string; reference: string }>(`/api/public/plan/${tripId}/pay`, opts),

  /** Puts a participant on a monthly installment plan instead of paying in
   *  full — pro-agency trips only. First installment is due immediately;
   *  payLink()/initPayment() already know to charge the next slice once this
   *  has been called. */
  subscribeInstallment: (tripId: string, opts: { participantId: string; months: number; autopay?: boolean }) =>
    post<{ ok: boolean; amount: number; months: number; installmentAmount: number; autopay: boolean }>(
      `/api/public/plan/${tripId}/subscribe`, opts
    ),
  /** Turn instalment auto-pay on or off. Off also forgets the saved card. */
  setAutopay: (tripId: string, participantId: string, enabled: boolean) =>
    post<{ ok: boolean; autopay: boolean }>(
      `/api/public/plan/${tripId}/participant/${participantId}/autopay`, { enabled }
    ),

  /** Send a magic sign-in link to the given email. Returns preview URL if Resend not configured. */
  sendMagicLink: (opts: { email: string; tripId?: string; redirect?: string }) =>
    post<{ ok: boolean; preview?: string }>('/auth/magic', { ...opts, ownerKey: opts.tripId ? ownerKeys.get(opts.tripId) : undefined }),

  /** Create a new Karije account (email + password). Sends a verification email. */
  signup: (opts: { email: string; password: string; tripId?: string }) =>
    post<{ ok: boolean; preview?: string }>('/auth/signup', { ...opts, ownerKey: opts.tripId ? ownerKeys.get(opts.tripId) : undefined }),

  /** Sign in with email + password. Returns a JWT on success. */
  login: (opts: { email: string; password: string }) =>
    post<{ ok: boolean; token: string }>('/auth/login', opts),

  /** Fetch published curated experiences for a state. */
  getExperiences: (state = 'Lagos') =>
    get<{ experiences: import('./experienceTypes').Experience[] }>(`/api/experiences?state=${encodeURIComponent(state)}`),

  /** Curated nightlife venues for one city — Explore's "Nightlife" section. */
  getNightlifeVenues: (city: string) =>
    get<{ venues: import('./experienceTypes').NightlifeVenue[] }>(`/api/nightlife?city=${encodeURIComponent(city)}`),

  /** Curated events for one city — Explore's "What's on" section. */
  getEvents: (city: string) =>
    get<{ events: import('./experienceTypes').EventItem[] }>(`/api/events?city=${encodeURIComponent(city)}`),

  /** One event by id, any city — for the standalone event page. */
  getEvent: (id: string) =>
    get<{ event: import('./experienceTypes').EventItem }>(`/api/events/${encodeURIComponent(id)}`),

  /** Create or update the agency profile tied to the authenticated user. */
  setupPro: (
    payload: { agencyName: string; tagline?: string; phone: string; waNumber?: string; color?: string },
    token: string,
  ) => post<{ ok: boolean; agent: AgentProfile }>('/api/pro/setup', payload, bearer(token)),

  /** Get the agency profile for the authenticated user (404 if not set up). */
  getProMe: (token: string) =>
    get<{ agent: AgentProfile & { agency_name: string; wa_number?: string } }>('/api/pro/me', bearer(token)),

  /** Get the full agency dashboard (agent + trips + summary) for the authenticated user. */
  getProDashboard: (token: string) =>
    get<DashboardData>('/api/pro/dashboard', bearer(token)),

  joinWaitlist: (payload: { phone: string; source: string }) => post<{ ok: boolean }>('/api/waitlist', payload),

  // ── Agency branding ──────────────────────────────────────────────────────
  /** Upload the agency logo. Send the raw File — the mime comes from its type. */
  uploadAgencyLogo: async (file: File, token: string) => {
    const res = await fetch(`${API_URL}/api/pro/logo`, {
      method: 'POST',
      headers: { 'Content-Type': file.type, Authorization: `Bearer ${token}` },
      body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not upload the logo.');
    return data as { ok: boolean; logoImageId: string; url: string };
  },

  /** Drop the logo. The stored image stays, so live plans keep rendering. */
  removeAgencyLogo: (token: string) =>
    del<{ ok: boolean }>('/api/pro/logo', bearer(token)),

  /** This agency's own trips holding money — the same ledger the admin panel sees, scoped to them. */
  getProMoney: (token: string) =>
    get<{ trips: ProMoneyTrip[]; totals: { collected: number; paidOut: number; outstanding: number } }>('/api/pro/money', bearer(token)),

  /** One of this agency's trips: full money position + payout history. */
  getProMoneyTrip: (tripId: string, token: string) =>
    get<ProMoneyTrip & { payouts: ProPayout[] }>(`/api/pro/money/${tripId}`, bearer(token)),

  /** The agency's own saved payout account — copied onto each new trip at creation time. */
  updatePayout: (payload: { bankCode?: string; bankName?: string; accountNo: string; accountName?: string }, token: string) =>
    patch<{ ok: boolean; agent: AgentProfile }>('/api/pro/payout', payload, bearer(token)),

  /** This agency's ₦10k/month subscription status + charge history. */
  getBilling: (token: string) => get<ProBilling>('/api/pro/billing', bearer(token)),

  /** Mints the one-time card-capture checkout that starts billing. Browser
   *  navigation to authorization_url, same as any other Paystack checkout. */
  setupBilling: (token: string) =>
    post<{ authorization_url: string; reference: string }>('/api/pro/billing/setup', {}, bearer(token)),

  /** NIN + social links — never verification_status; only the admin panel sets that. */
  updateVerification: (payload: { nin?: string; socialLinks?: Record<string, string> }, token: string) =>
    patch<{ ok: boolean; agent: AgentProfile }>('/api/pro/verification', payload, bearer(token)),

  uploadVerificationDocument: async (kind: 'id' | 'business', file: File, token: string) => {
    const res = await fetch(`${API_URL}/api/pro/verification/documents/${kind}`, {
      method: 'POST',
      headers: { 'Content-Type': file.type, Authorization: `Bearer ${token}` },
      body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not upload that document.');
    return data as { ok: boolean; imageId: string };
  },

  uploadTripCover: async (tripId: string, file: File, token: string) => {
    const res = await fetch(`${API_URL}/api/pro/trips/${tripId}/cover`, {
      method: 'POST',
      headers: { 'Content-Type': file.type, Authorization: `Bearer ${token}` },
      body: file,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not upload the cover photo.');
    return data as { ok: boolean; coverImageId: string; url: string };
  },

  // ── Agency-owned trips ───────────────────────────────────────────────────
  /** Create a trip the agency owns, at the price the agency sets. */
  createAgencyTrip: (
    payload: {
      title: string; summary?: string; city: string; squadSize: number;
      listed?: boolean; selectedDate?: string | null;
      pricePerPerson: number; included?: string[]; payBy?: string | null;
      days: { activities: AgencyStop[] }[];
      /** Quick builder: trip or event, men's/women's prices, venue, a plain schedule, and how many days. */
      kind?: "trip" | "event";
      genderPrices?: { male: number; female: number };
      location?: string;
      schedule?: { time: string; title: string }[];
      dayCount?: number;
      /** Also keep this trip's shape as a reusable template. */
      saveAsTemplate?: boolean;
      templateName?: string;
      /** Monthly-payment settings — omit to leave installments off. */
      installmentsEnabled?: boolean;
      installmentMinMonths?: number;
      installmentMaxMonths?: number;
      installmentMinAmount?: number | null;
    },
    token: string,
  ) => post<{ ok: boolean; tripId: string; perPerson: number; total: number; templateId: string | null }>(
    '/api/pro/trips', payload, bearer(token),
  ),

  /** Templates this agency has saved. */
  listTripTemplates: (token: string) =>
    get<{ templates: TripTemplate[] }>('/api/pro/templates', bearer(token)),

  /** Save a shape as a template outside of creating a trip. */
  createTripTemplate: (
    payload: { name: string; city?: string; squadSize?: number; days: { activities: AgencyStop[] }[] },
    token: string,
  ) => post<{ ok: boolean; template: TripTemplate }>('/api/pro/templates', payload, bearer(token)),

  deleteTripTemplate: (templateId: string, token: string) =>
    del<{ ok: boolean }>(`/api/pro/templates/${templateId}`, bearer(token)),

  /** The agency's view of one of its trips: itinerary, travellers, money. */
  getAgencyTrip: (tripId: string, token: string) =>
    get<AgencyTripDetail>(`/api/pro/trips/${tripId}`, bearer(token)),

  /** Edit a trip, including flipping it on or off the Karije catalog, or
   *  marking/unmarking it done — moves it to the Completed tab without
   *  touching anything a traveller who already paid could be relying on. */
  updateAgencyTrip: (
    tripId: string,
    payload: {
      title?: string; summary?: string; listed?: boolean; squadSize?: number;
      selectedDate?: string; days?: { activities: AgencyStop[] }[]; completed?: boolean;
      reservationHours?: number;
      pricePerPerson?: number; included?: string[]; payBy?: string | null;
      installmentsEnabled?: boolean;
      installmentMinMonths?: number;
      installmentMaxMonths?: number;
      installmentMinAmount?: number | null;
    },
    token: string,
  ) => patch<{ ok: boolean; trip: { id: string; title: string; listed: boolean; completedAt: number | null } }>(
    `/api/pro/trips/${tripId}`, payload, bearer(token),
  ),

  /** Absolute URL of the traveller CSV. Needs the token as a header, so fetch it. */
  agencyTripCsvUrl: (tripId: string) => `${API_URL}/api/pro/trips/${tripId}/travellers.csv`,

  /** Chase unpaid travellers now. Omit participantIds to chase everyone unpaid. */
  remindAgencyTrip: (tripId: string, participantIds: string[] | undefined, token: string) =>
    post<{
      ok: boolean; sent: number; skipped?: number; message?: string;
      results: { participantId: string; ok: boolean; channel?: string; reason?: string }[];
    }>(`/api/pro/trips/${tripId}/remind`, participantIds ? { participantIds } : {}, bearer(token)),

  /** The public catalog: Karije experiences plus listed agency trips. */
  getListings: (city?: string) =>
    get<{ experiences: import('./experienceTypes').Experience[]; agencyTrips: AgencyListing[] }>(
      city ? `/api/listings?city=${encodeURIComponent(city)}` : '/api/listings',
    ),

  // ── Payment settings ─────────────────────────────────────────────────────
  getPaymentsConfig: () => get<PaymentsConfig>('/api/payments/config'),
  getBanks: () => get<{ banks: Bank[] }>('/api/banks'),
  resolveBank: (payload: { bankCode: string; accountNumber: string }, token: string) =>
    post<{ accountName: string; accountNumber: string }>('/api/banks/resolve', payload, bearer(token)),
  getTripCollection: (tripId: string, token: string) =>
    get<TripCollection>(`/api/auth/plans/${tripId}/collection`, bearer(token)),
  setTripCollection: (tripId: string, tier: CollectionTier, token: string) =>
    post<TripCollection>(`/api/auth/plans/${tripId}/collection`, { tier }, bearer(token)),
  /** The organiser accepts or declines Karije's price for booking their trip. */
  answerManagedQuote: (tripId: string, accept: boolean, token: string) =>
    post<TripCollection>(`/api/auth/plans/${tripId}/managed`, { accept }, bearer(token)),

  /** Verified agencies with at least one listed trip — the home page's
   *  "agencies we work with" showcase. */
  getAgencies: () => get<{ agencies: PublicAgency[] }>('/api/agencies'),
};

// ── Organiser public profiles ────────────────────────────────────────────────

export type OrganiserCard = {
  handle: string;
  name: string;
  tagline: string | null;
  logoUrl: string | null;
  color: string | null;
  /** Their most recent trip's cover, else their newest gallery photo. */
  coverUrl: string | null;
  /** Open trips still to come. */
  tripCount: number;
  rating: { avg: number | null; count: number };
  latestTripTitle: string | null;
};

export type OrganiserProfileData = {
  organiser: OrganiserCard & { bio: string | null; instagram: string | null; waNumber: string | null; memberSince: number | null };
  openTrips: AgencyListing[];
  pastTrips: { id: string; title: string; destination: string; date: string | null; coverUrl: string | null }[];
  gallery: { id: string; url: string; caption: string | null; tripTitle: string | null; takenOn: string | null }[];
  reviews: { rating: number; body: string | null; name: string; at: number }[];
};

export type GalleryPhoto = {
  id: string; url: string | null; caption: string; tripId: string | null; tripTitle: string | null; takenOn: string | null; position: number;
};

export type MyOrganiserProfile = {
  handle: string; bio: string; instagram: string; public: boolean; url: string;
  gallery: GalleryPhoto[]; galleryMax: number;
  trips: { id: string; title: string; date: string | null }[];
};

export const organisersApi = {
  list: () => get<{ organisers: OrganiserCard[] }>('/api/organisers'),
  /** Throws ApiError with status 404 when there is no such (verified) organiser. */
  profile: async (handle: string) => {
    const res = await fetch(`${API_URL}/api/organisers/${encodeURIComponent(handle)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || 'Request failed', res.status, data.code);
    return data as OrganiserProfileData;
  },
  mine: (token: string) => get<{ profile: MyOrganiserProfile }>('/api/pro/profile', bearer(token)),
  save: (payload: { bio?: string; instagram?: string; handle?: string }, token: string) =>
    put<{ ok: boolean; profile: MyOrganiserProfile }>('/api/pro/profile', payload, bearer(token)),
  upload: async (file: File, token: string) => {
    const res = await fetch(`${API_URL}/api/pro/gallery`, {
      method: 'POST',
      headers: { 'Content-Type': file.type, Authorization: `Bearer ${token}` },
      body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || (res.status === 413 ? 'That photo is over 4MB.' : 'Could not upload that photo.'), res.status, data.code);
    return data as { ok: boolean; photo: GalleryPhoto };
  },
  update: (id: string, payload: { caption?: string; tripId?: string | null; takenOn?: string | null }, token: string) =>
    patch<{ ok: boolean; profile: MyOrganiserProfile }>(`/api/pro/gallery/${id}`, payload, bearer(token)),
  move: (id: string, direction: 'up' | 'down', token: string) =>
    post<{ ok: boolean; profile: MyOrganiserProfile }>(`/api/pro/gallery/${id}/move`, { direction }, bearer(token)),
  remove: (id: string, token: string) =>
    del<{ ok: boolean; profile: MyOrganiserProfile }>(`/api/pro/gallery/${id}`, bearer(token)),
};
