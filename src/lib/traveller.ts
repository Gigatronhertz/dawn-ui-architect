import { api, session } from "@/lib/api";

/**
 * The details a traveller gives when they join a trip — name, email, phone —
 * remembered so they never type them twice. Signed in, they live on the
 * account (and follow them to any device); otherwise on this device.
 */
export type TravellerDetails = { name: string; email: string; phone: string };

const KEY = "karije_traveller";
const empty: TravellerDetails = { name: "", email: "", phone: "" };

function readLocal(): TravellerDetails {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (v && typeof v === "object") return { name: String(v.name || ""), email: String(v.email || ""), phone: String(v.phone || "") };
  } catch { /* private mode, or bad JSON */ }
  return { ...empty };
}

/** What we know about this traveller: the account's details first, then this device's. */
export async function loadTraveller(): Promise<TravellerDetails> {
  const local = readLocal();
  const token = session.get();
  if (!token) return local;
  try {
    const p = await api.getProfile(token);
    return { name: p.name || local.name, email: p.email || local.email, phone: p.phone || local.phone };
  } catch {
    return local;
  }
}

/** Remember these details on this device (the server saves them to the account on join). */
export function rememberTraveller(d: Partial<TravellerDetails>) {
  const cur = readLocal();
  const next = {
    name:  d.name?.trim()  || cur.name,
    email: d.email?.trim() || cur.email,
    phone: d.phone?.trim() || cur.phone,
  };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode */ }
}

/** Forget them on this device (signing out on a shared phone). */
export function forgetTraveller() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
}
