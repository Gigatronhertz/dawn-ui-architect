/**
 * Client for planning a trip together (backend/routes/tripTools.js): roles,
 * co-editing, polls, costs, comments, plus reviews, Book now, the wallet,
 * Pro discount codes and sign-up questions, flights and currencies.
 *
 * Someone on a trip is recognised by their account, by the owner key this
 * browser kept when it made the trip, or by the place id it kept when they
 * joined. Every trip call sends whichever of those this browser has.
 */
import { ownerKeys, type PlanDay } from "@/lib/api";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";
const SESSION_KEY = "msgo_token";

export class TogetherError extends Error {
  status: number; code?: string; data?: unknown;
  constructor(message: string, status: number, code?: string, data?: unknown) { super(message); this.status = status; this.code = code; this.data = data; }
}

function token(): string | null { try { return localStorage.getItem(SESSION_KEY); } catch { return null; } }
export function placeId(tripId: string): string | null { try { return localStorage.getItem(`msgo_pid_${tripId}`); } catch { return null; } }

function headers(tripId?: string, json = true): Record<string, string> {
  const h: Record<string, string> = json ? { "Content-Type": "application/json" } : {};
  const t = token(); if (t) h.Authorization = `Bearer ${t}`;
  if (tripId) {
    const ok = ownerKeys.get(tripId); if (ok) h["x-owner-key"] = ok;
    const pid = placeId(tripId); if (pid) h["x-participant"] = pid;
  }
  return h;
}

async function call<T>(method: string, path: string, body?: unknown, tripId?: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { method, headers: headers(tripId), body: body === undefined ? undefined : JSON.stringify(body) });
  let data: { error?: string; code?: string } | null = null; try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new TogetherError(data?.error || "Something went wrong. Try again.", res.status, data?.code, data);
  return data as T;
}

// ── Types ───────────────────────────────────────────────────────────────────
export type Role = "owner" | "editor" | "viewer";
export type Member = { key: string; name: string; role: Role };
export type Poll = {
  id: string; kind: "dates" | "places" | "hotels" | "activities" | "other"; question: string; options: string[];
  counts: number[]; total: number; myVote: number | null; closed: boolean; winner: number | null; createdBy: string; createdAt: number;
};
export type Expense = { id: string; kind: "expense" | "settlement"; description: string; amount: number; currency: string; amountTrip: number; paidBy: string; splitAmong: string[]; createdBy: string; createdAt: number };
export type Costs = { items: Expense[]; spent: number; balances: Record<string, number>; transfers: { from: string; to: string; amount: number }[] };
export type Comment = { id: string; target: string; by: string; name: string; body: string; at: number };
export type Currency = { code: string; symbol: string; name: string; where: string; nairaPerUnit: number };
export type Together = {
  me: Member; members: Member[]; planVersion: number; canEditPlan: boolean; currency: string; currencies: Currency[];
  polls: Poll[]; costs: Costs; comments: Comment[]; chatRoom: string;
};

export const together = {
  get: (tripId: string) => call<Together>("GET", `/api/trips/${encodeURIComponent(tripId)}/together`, undefined, tripId),
  setRole: (tripId: string, key: string, role: "editor" | "viewer") => call<{ ok: true }>("PUT", `/api/trips/${encodeURIComponent(tripId)}/roles`, { key, role }, tripId),
  savePlan: (tripId: string, version: number, days: PlanDay[]) => call<{ ok: true; version: number; days: PlanDay[] }>("PUT", `/api/trips/${encodeURIComponent(tripId)}/plan`, { version, days }, tripId),
  setCurrency: (tripId: string, currency: string) => call<{ ok: true }>("PUT", `/api/trips/${encodeURIComponent(tripId)}/currency`, { currency }, tripId),
  newPoll: (tripId: string, p: { kind: Poll["kind"]; question: string; options: string[] }) => call<{ polls: Poll[] }>("POST", `/api/trips/${encodeURIComponent(tripId)}/polls`, p, tripId),
  vote: (tripId: string, pollId: string, option: number) => call<{ polls: Poll[] }>("POST", `/api/trips/${encodeURIComponent(tripId)}/polls/${pollId}/vote`, { option }, tripId),
  closePoll: (tripId: string, pollId: string, apply: boolean) => call<{ polls: Poll[]; winner: number | null; dateSet: string | null }>("POST", `/api/trips/${encodeURIComponent(tripId)}/polls/${pollId}/close`, { apply }, tripId),
  addExpense: (tripId: string, e: { description: string; amount: number; currency: string; paidBy: string; splitAmong: string[] }) => call<{ costs: Costs }>("POST", `/api/trips/${encodeURIComponent(tripId)}/expenses`, e, tripId),
  removeExpense: (tripId: string, id: string) => call<{ costs: Costs }>("DELETE", `/api/trips/${encodeURIComponent(tripId)}/expenses/${id}`, undefined, tripId),
  settle: (tripId: string, from: string, to: string, amount: number) => call<{ costs: Costs }>("POST", `/api/trips/${encodeURIComponent(tripId)}/settle`, { from, to, amount }, tripId),
  comment: (tripId: string, target: string, body: string) => call<{ comment: Comment }>("POST", `/api/trips/${encodeURIComponent(tripId)}/comments`, { target, body }, tripId),
  uncomment: (tripId: string, id: string) => call<{ ok: true }>("DELETE", `/api/trips/${encodeURIComponent(tripId)}/comments/${id}`, undefined, tripId),
};

// ── Reviews ─────────────────────────────────────────────────────────────────
export type ReviewKind = "experience" | "agency" | "trip";
export type Reviews = { avg: number | null; count: number; canReview: boolean; mine: { rating: number; body: string | null } | null; items: { id: string; rating: number; body: string | null; at: number; name: string }[] };
export const reviews = {
  get: (kind: ReviewKind, id: string) => call<Reviews>("GET", `/api/reviews?kind=${kind}&id=${encodeURIComponent(id)}`),
  summary: (kind: ReviewKind, ids: string[]) => call<{ summary: Record<string, { avg: number; count: number }> }>("GET", `/api/reviews/summary?kind=${kind}&ids=${ids.map(encodeURIComponent).join(",")}`),
  post: (kind: ReviewKind, id: string, rating: number, body: string) => call<{ ok: true }>("POST", "/api/reviews", { kind, id, rating, body }),
};

// ── Book now ────────────────────────────────────────────────────────────────
export type Bookable = { bookable: boolean; reason?: string; price?: number; min?: number; max?: number; left?: number };
export type Booking = { reference: string; status: "pending" | "confirmed" | "failed"; code: string | null; item: string; itemId: string; date: string; quantity: number; total: number; name: string };
export const booking = {
  check: (id: string, date?: string) => call<Bookable>("GET", `/api/book/experience/${encodeURIComponent(id)}${date ? `?date=${date}` : ""}`),
  start: (b: { id: string; date: string; quantity: number; name: string; email: string; phone?: string }) =>
    call<{ reference: string; authorization_url: string; total: number }>("POST", "/api/book", { kind: "experience", ...b }),
  get: (reference: string) => call<Booking>("GET", `/api/bookings/${encodeURIComponent(reference)}`),
};

// ── Wallet ──────────────────────────────────────────────────────────────────
export type WalletKind = "booking" | "flight" | "stay" | "bus" | "ticket" | "visa" | "passport" | "insurance" | "other";
export type WalletItem = { id: string; kind: WalletKind; title: string; provider: string | null; reference: string | null; startsOn: string | null; endsOn: string | null; tripId: string | null; notes: string | null; hasFile: boolean; fileMime: string | null; fromKarije: boolean; createdAt: number };
export type WalletDraft = Partial<Pick<WalletItem, "kind" | "title" | "provider" | "reference" | "startsOn" | "endsOn" | "tripId" | "notes">>;
export const wallet = {
  list: () => call<{ items: WalletItem[] }>("GET", "/api/wallet"),
  add: (d: WalletDraft) => call<{ item: WalletItem }>("POST", "/api/wallet", d),
  update: (id: string, d: WalletDraft) => call<{ item: WalletItem }>("PUT", `/api/wallet/${id}`, d),
  remove: (id: string) => call<{ ok: true }>("DELETE", `/api/wallet/${id}`),
  parse: (text: string) => call<{ draft: WalletDraft }>("POST", "/api/wallet/parse", { text }),
  upload: async (id: string, file: File) => {
    const res = await fetch(`${API_URL}/api/wallet/${id}/file`, { method: "POST", headers: { ...headers(undefined, false), "Content-Type": file.type }, body: file });
    if (!res.ok) { let d: { error?: string } | null = null; try { d = await res.json(); } catch { /* */ } throw new TogetherError(d?.error || "Upload failed.", res.status); }
  },
  /** A private file can't be a plain link (it needs the sign-in header), so fetch it and open the blob. */
  open: async (id: string) => {
    const res = await fetch(`${API_URL}/api/wallet/${id}/file`, { headers: headers(undefined, false) });
    if (!res.ok) throw new TogetherError("Could not open the file.", res.status);
    const url = URL.createObjectURL(await res.blob());
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
};

// ── Pro organiser tools ─────────────────────────────────────────────────────
export type DiscountCode = { id: string; code: string; tripId: string | null; percentOff: number | null; amountOff: number | null; maxUses: number | null; used: number; expiresOn: string | null; active: boolean };
export type FormQuestion = { id: string; label: string; type: "text" | "choice" | "yesno"; options?: string[]; required: boolean };
export const pro = {
  discounts: () => call<{ codes: DiscountCode[] }>("GET", "/api/pro/discounts"),
  addDiscount: (d: { code: string; percentOff?: number | null; amountOff?: number | null; maxUses?: number | null; tripId?: string | null; expiresOn?: string | null }) => call<{ codes: DiscountCode[] }>("POST", "/api/pro/discounts", d),
  stopDiscount: (id: string) => call<{ codes: DiscountCode[] }>("DELETE", `/api/pro/discounts/${id}`),
  setForm: (tripId: string, questions: FormQuestion[]) => call<{ questions: FormQuestion[] }>("PUT", `/api/pro/trips/${encodeURIComponent(tripId)}/form`, { questions }),
  answers: (tripId: string) => call<{ questions: FormQuestion[]; answers: { name: string | null; email: string | null; discountCode: string | null; answers: Record<string, string> }[] }>("GET", `/api/pro/trips/${encodeURIComponent(tripId)}/answers`),
};
export const signup = {
  status: (tripId: string, participantId: string) => call<{ paid: boolean; paidAmount: number | null; amount: number | null; discountCode: string | null; discountAmount: number; formAnswered: boolean; released: boolean }>("GET", `/api/public/plan/${encodeURIComponent(tripId)}/participant/${encodeURIComponent(participantId)}`),
  applyCode: (tripId: string, participantId: string, code: string) => call<{ code: string; discount: number; price: number }>("POST", `/api/public/plan/${encodeURIComponent(tripId)}/discount`, { participantId, code }),
  answer: (tripId: string, participantId: string, answers: Record<string, string>) => call<{ ok: true }>("POST", `/api/public/plan/${encodeURIComponent(tripId)}/participant/${encodeURIComponent(participantId)}/answers`, { answers }),
};

// ── Flights ─────────────────────────────────────────────────────────────────
export type FlightRequest = { id: string; origin: string; destination: string; departOn: string; returnOn: string | null; adults: number; cabin: string; payPlan: "full" | "monthly"; months: number | null; status: string; quote: number | null; quoteNote: string | null; createdAt: number };
export const flights = {
  list: () => call<{ requests: FlightRequest[] }>("GET", "/api/flights/requests"),
  request: (f: { origin: string; destination: string; departOn: string; returnOn?: string; adults: number; cabin: string; payPlan: "full" | "monthly"; months?: number; tripId?: string }) =>
    call<{ request: FlightRequest }>("POST", "/api/flights/requests", f),
};

// ── Money ───────────────────────────────────────────────────────────────────
const SYMBOL: Record<string, string> = { NGN: "₦", GHS: "GH₵", XOF: "CFA ", USD: "$" };
export function money(n: number, cur = "NGN") {
  return `${SYMBOL[cur] ?? `${cur} `}${Math.round(n).toLocaleString("en-NG")}`;
}
/** Naira to another currency, using the rates the server sent. */
export function fromNaira(naira: number, cur: string, list: Currency[]) {
  const r = list.find((c) => c.code === cur)?.nairaPerUnit || 1;
  return Math.round(naira / r);
}
