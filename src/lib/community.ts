import { ApiError, imageUrl, session } from "@/lib/api";
import { tripImageUrl } from "@/lib/tripImage";

/**
 * The community side of Karije: open plans, the city feed and map, the wall,
 * rooms and chat. Server rules live in backend/routes/community.js.
 */

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3000";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = session.get();
  const res = await fetch(`${API_URL}/api/community${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: { error?: string; code?: string } & Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(data.error || "Something went wrong.", res.status, data.code);
  return data as T;
}

import type { FaceConfig } from "@/components/city/Face";

export type Person = { id: string; handle: string | null; name: string; photo: string | null; face?: FaceConfig | null; verified: boolean };

export type MyProfile = Person & { bio: string; public: boolean; adultConfirmed: boolean; ready: boolean; banned: boolean };

export type CityInfo = { city: string; center: [number, number]; areas: { name: string; lat: number; lng: number }[] };

export type GeoPlace = {
  id?: string; label: string; address: string; area: string | null; lat: number; lng: number; exact: boolean; provider: "google" | "local";
};

export type Plan = {
  kind: "plan"; id: string; title: string; body: string; city: string; area: string | null; venue: string | null;
  startsAt: number; spots: number; spotsLeft: number; going: number; cost: number; eventId: string | null;
  tripId: string | null; image: string | null; photos?: string[]; lat?: number | null; lng?: number | null; status: string; host: Person; createdAt: number;
  myStatus: "host" | "pending" | "approved" | "declined" | "left" | null; roomId: string; saved?: boolean;
  goingPeople?: Person[]; requests?: { person: Person; message: string; at: number }[];
  event?: { id: string; name: string; date: string | null; location: string; ticketUrl: string | null; image: string | null } | null;
};

export type FeedEvent = {
  kind: "event"; id: string; title: string; body: string; venue: string; date: string | null; at: number | null;
  image: string | null; ticketUrl: string | null; priceMin: number; priceMax: number; genderPricing?: boolean; priceMale?: number | null; priceFemale?: number | null; plans: number; saved: boolean;
};
export type FeedTrip = {
  kind: "trip"; id: string; title: string; body: string; venue: string; date: string | null; at: number | null;
  image: string | null; agency: string; perPerson: number; days: number; saved: boolean;
};
export type FeedItem = (Plan & { at: number }) | FeedEvent | FeedTrip;

export type MapPin = {
  kind: "plan" | "event" | "nightlife" | "people" | "trip" | "agency" | "place"; id: string; title: string; sub: string; lat: number; lng: number;
  image?: string | null; photos?: string[]; area?: string | null; at?: number;
  /** A plan host's face; the people free in an area (face or photo). */
  face?: FaceConfig | null; who?: { photo: string | null; face: FaceConfig | null }[];
  /** Plans: the cover photo, the host's first name and how many are going. */
  cover?: string | null; host?: string | null; going?: number;
};

export type WallStatus = { person: Person; text: string; area: string | null; at: number; expiresAt: number; mine: boolean };

export type RoomSummary = {
  id: string; kind: "plan" | "area" | "dm" | "trip"; city: string | null; area: string | null; name: string; tripId?: string | null;
  with: Person | null; request: "sent" | "received" | null; lastMessage: string | null; lastAt: number | null; unread: boolean;
};
export type AreaRoom = { id: string; name: string; area: string | null; city: string; recentMessages: number; joined: boolean };
export type ChatMessage = {
  id: number; kind?: "text" | "photo" | "sticker"; body: string; at: number; mine: boolean; from: Person | null;
  image?: string | null; sticker?: string | null;
};
export type RoomDetail = {
  id: string; kind: "plan" | "area" | "dm" | "trip"; name: string; postId: string | null; tripId?: string | null; with: Person | null; joined: boolean;
  request: "sent" | "received" | null;
};
export type Notification = { id: number; kind: string; title: string; body: string | null; link: string | null; at: number; read: boolean };

export type ReportReason = "spam" | "scam" | "harassment" | "inappropriate" | "unsafe" | "underage" | "other";

const q = (o: Record<string, string | number | null | undefined>) =>
  "?" + Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");

export const community = {
  areas: () => call<{ cities: CityInfo[] }>("GET", "/areas"),
  me: () => call<{ profile: MyProfile | null; unreadNotifications: number }>("GET", "/me"),
  updateMe: (body: { name?: string; handle?: string; bio?: string; face?: FaceConfig | null; public?: boolean; confirmAdult?: boolean; acceptRules?: boolean }) =>
    call<{ profile: MyProfile }>("PATCH", "/me", body),
  uploadPhoto: async (file: File) => {
    const token = session.get();
    const res = await fetch(`${API_URL}/api/community/me/photo`, {
      method: "POST", headers: { "Content-Type": file.type, ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || "Upload failed.", res.status);
    return data as { photo: string };
  },
  /** What's at a point on the map (Google when the key works, else the nearest area). */
  reverseGeo: (city: string, lat: number, lng: number) => call<{ place: GeoPlace }>("GET", `/geo/reverse${q({ city, lat: String(lat), lng: String(lng) })}`),
  /** Places matching typed text in this city. */
  searchGeo: (city: string, text: string) => call<{ results: GeoPlace[]; provider: "google" | "local" }>("GET", `/geo/search${q({ city, q: text })}`),
  /** A photo for a plan, before posting it. Returns the id to send with createPlan. */
  uploadPlanPhoto: async (file: Blob) => {
    const token = session.get();
    const res = await fetch(`${API_URL}/api/community/uploads/plan-photo`, {
      method: "POST", headers: { "Content-Type": file.type || "image/jpeg", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: file,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(data.error || "Upload failed.", res.status);
    return data as { id: string; url: string };
  },
  person: (handle: string) => call<{ person: Person & { bio: string }; hosting: { id: string; title: string; city: string; area: string | null; starts_at: number; spots: number; image: string | null }[]; stats?: { hosted: number; went: number }; status?: { text: string; area: string | null } | null }>("GET", `/people/${encodeURIComponent(handle)}`),

  feed: (city: string, area?: string | null) => call<{ city: string; area: string | null; items: FeedItem[] }>("GET", `/feed${q({ city, area })}`),
  /** `places` adds the venue library (for building your own day out). */
  map: (city: string, places = false) => call<{ city: string; center: [number, number]; pins: MapPin[] }>("GET", `/map${q({ city, places: places ? 1 : null })}`),
  online: (city: string) => call<{ online: number | null }>("GET", `/online${q({ city })}`),

  createPlan: (body: { title: string; body?: string; city: string; area?: string | null; venue?: string; lat?: number | null; lng?: number | null; photos?: string[]; startsAt: number; spots: number; cost?: number; eventId?: string | null }) =>
    call<{ post: Plan }>("POST", "/posts", body),
  plan: (id: string) => call<{ post: Plan }>("GET", `/posts/${encodeURIComponent(id)}`),
  updatePlan: (id: string, body: { title?: string; body?: string; spots?: number; status?: "open" | "closed"; venue?: string; lat?: number; lng?: number; photos?: string[] }) =>
    call<{ post: Plan }>("PATCH", `/posts/${encodeURIComponent(id)}`, body),
  ask: (id: string, message?: string) => call<{ status: string }>("POST", `/posts/${encodeURIComponent(id)}/ask`, { message }),
  answer: (id: string, userId: string, approve: boolean) => call<{ ok: true }>("POST", `/posts/${encodeURIComponent(id)}/answer`, { userId, approve }),
  leave: (id: string) => call<{ ok: true }>("POST", `/posts/${encodeURIComponent(id)}/leave`, {}),

  myPlans: () => call<{ plans: Plan[] }>("GET", "/me/plans"),
  wall: (city: string, area?: string | null) =>
    call<{ statuses: WallStatus[]; mine: { text: string; area: string | null; expiresAt: number } | null }>("GET", `/wall${q({ city, area })}`),
  setStatus: (text: string, city: string, area?: string | null) => call<{ ok: true; expiresAt: number }>("PUT", "/status", { text, city, area }),
  clearStatus: () => call<{ ok: true }>("DELETE", "/status"),

  rooms: (city: string) => call<{ mine: RoomSummary[]; areas: AreaRoom[] }>("GET", `/rooms${q({ city })}`),
  room: (id: string, after?: number) =>
    call<{ room: RoomDetail; messages: ChatMessage[]; last: number; seenUpTo?: number | null }>("GET", `/rooms/${encodeURIComponent(id)}${after ? q({ after }) : ""}`),
  send: (id: string, body: string) => call<{ message: ChatMessage }>("POST", `/rooms/${encodeURIComponent(id)}/messages`, { body }),
  sendSticker: (id: string, sticker: string) => call<{ message: ChatMessage }>("POST", `/rooms/${encodeURIComponent(id)}/messages`, { sticker }),
  sendPhoto: (id: string, photo: string, body?: string) => call<{ message: ChatMessage }>("POST", `/rooms/${encodeURIComponent(id)}/messages`, { photo, body }),
  joinRoom: (id: string, leave = false) => call<{ ok: true }>("POST", `/rooms/${encodeURIComponent(id)}/join`, { leave }),
  dm: (userId: string, body: string) => call<{ roomId: string; request: string | null }>("POST", `/dm/${encodeURIComponent(userId)}`, { body }),
  acceptDm: (roomId: string, accept: boolean) => call<{ ok: true }>("POST", `/rooms/${encodeURIComponent(roomId)}/accept`, { accept }),

  report: (kind: "post" | "message" | "status" | "user", id: string, reason: ReportReason, details?: string) =>
    call<{ ok: true }>("POST", "/report", { kind, id, reason, details }),
  block: (userId: string, unblock = false) => call<{ ok: true }>("POST", `/block/${encodeURIComponent(userId)}`, { unblock }),
  blocked: () => call<{ people: Person[] }>("GET", "/blocked"),
  save: (kind: "plan" | "event" | "trip", id: string, remove = false) => call<{ ok: true }>("POST", "/saves", { kind, id, remove }),
  notifications: () => call<{ notifications: Notification[] }>("GET", "/notifications"),
  readNotifications: () => call<{ ok: true }>("POST", "/notifications/read", {}),
};

/** A photo or image path from the API, as a full URL. */
export const pic = (p: string | null | undefined) => (p ? imageUrl(p) : null);

/** An event, venue or trip picture: our own upload, a full URL, or an Unsplash id. */
export const art = (ref: string | null | undefined, w = 600, h = 450) =>
  !ref ? null : ref.startsWith("/api/") ? imageUrl(ref) : tripImageUrl(ref, w, h);

/** "Sat 19 Dec, 1 pm" in Lagos time. */
export function when(unix: number) {
  return new Date(unix * 1000).toLocaleString("en-NG", {
    timeZone: "Africa/Lagos", weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  }).replace(":00", "");
}

/** "5m", "3h", "2d" ago. */
export function ago(unix: number) {
  const s = Math.max(0, Math.floor(Date.now() / 1000) - unix);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

const CITY_KEY = "karije_city";
export const savedCity = () => { try { return localStorage.getItem(CITY_KEY) || "Lagos"; } catch { return "Lagos"; } };
export const rememberCity = (c: string) => { try { localStorage.setItem(CITY_KEY, c); } catch { /* private mode */ } };
