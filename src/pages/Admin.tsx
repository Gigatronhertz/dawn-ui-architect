/**
 * Karije admin panel — /admin
 *
 * One admin key unlocks every section. Sections are tabs, each managing its
 * own list/form state:
 *   Experiences → curated trips shown on /start/explore (all states)
 *   Attractions → the attraction price table the AI planner quotes from
 */
import { useCallback, useEffect, useState } from "react";
import { KarijeLogo } from "@/components/Nav";
import { tripImageUrl } from "@/lib/tripImage";
import {
  type Experience,
  type DaySchedule,
  EMPTY_EXPERIENCE,
  type NightlifeVenue,
  EMPTY_NIGHTLIFE_VENUE,
  NIGHTLIFE_VIBES,
  type WeeklyProgramEntry,
  DAYS_OF_WEEK,
  type EventItem,
  EMPTY_EVENT,
  EVENT_CATEGORIES,
  genderPriceText,
} from "@/lib/experienceTypes";

const API = import.meta.env.VITE_API_URL || "http://localhost:3000";

type Tab = "experiences" | "planned" | "accounts" | "nightlife" | "events" | "attractions" | "money" | "agents" | "revenue" | "risk" | "bookings" | "received" | "community";

type MoneyTrip = {
  tripId: string; name: string; destination: string | null; tripDate: string | null;
  paidCount: number; squadSize: number; collected: number;
  dueToOrganiser: number; paidOut: number; outstanding: number;
  /** Karije's fee on an organiser's trip (services/fees.js). */
  karijeFee?: number;
  /** All seats filled and paid — the signal for "safe to release the full balance now". */
  readyToDisburse: boolean;
  payoutAccountName: string | null;
  /** Only present on the single-trip detail fetch (GET /admin/money/:tripId), not the list. */
  payoutAccount?: { bankCode: string | null; accountNo: string; accountName: string } | null;
};
type Payout = {
  id: string; amount: number; note: string | null; status: string;
  reference: string | null; created_at: number; paid_at: number | null;
};

const naira = (n: number) => `₦${Number(n || 0).toLocaleString()}`;

// ── Admin API helpers ──────────────────────────────────────────────────────────

function adminHeaders(key: string) {
  return { "Content-Type": "application/json", "X-Admin-Key": key };
}

/** POST JSON; a refusal keeps its code so the caller can ask "do it anyway?". */
class AdminError extends Error { constructor(message: string, public code?: string) { super(message); } }
async function adminPost<T>(path: string, key: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST", headers: { ...adminHeaders(key), "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new AdminError(json?.error || `HTTP ${res.status}`, json?.code);
  return json as T;
}
/** Run a refund; if Karije has already paid the organiser, ask before covering it. */
async function withHoldingCheck<T>(run: (force: boolean) => Promise<T>): Promise<T | null> {
  try { return await run(false); } catch (e) {
    if (e instanceof AdminError && e.code === "HOLDING_SHORT") {
      if (!window.confirm(`${e.message}\n\nRefund anyway?`)) return null;
      return await run(true);
    }
    throw e;
  }
}

async function apiFetch<T>(path: string, key: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { ...adminHeaders(key), ...(init?.headers as Record<string, string> ?? {}) },
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
  return json as T;
}

// ── Shared options ─────────────────────────────────────────────────────────────

const CATEGORIES = ['adventure', 'culture', 'nature', 'leisure', 'food', 'nightlife'] as const;
const CAT_EMOJI: Record<string, string> = {
  adventure: '⛵', culture: '🎭', nature: '🌿', leisure: '🏖️', food: '🍽️', nightlife: '🎉',
};

/** Every state the attractions table covers — also the trip destination list. */
const ALL_STATES = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Abuja', 'Bauchi', 'Bayelsa', 'Benue',
  'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'Gombe',
  'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos',
  'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers',
  'Sokoto', 'Taraba', 'Yobe', 'Zamfara',
];

const inp = "w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-600/30";
const labelCls = "block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1";
const section = "bg-white border border-gray-200 rounded-xl p-6 space-y-5";

// ── Reusable list editor ───────────────────────────────────────────────────────

function ListEditor({
  label,
  items,
  onChange,
  placeholder = "Add item…",
}: {
  label: string;
  items: string[];
  onChange: (items: string[]) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</label>
      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              e.preventDefault();
              onChange([...items, draft.trim()]);
              setDraft("");
            }
          }}
          placeholder={placeholder}
          className="flex-1 border border-gray-200 rounded px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500/30"
        />
        <button
          type="button"
          onClick={() => { if (draft.trim()) { onChange([...items, draft.trim()]); setDraft(""); } }}
          className="px-3 py-2 bg-gray-800 text-white rounded text-sm hover:bg-gray-700"
        >
          + Add
        </button>
      </div>
      {items.map((item, i) => (
        <div key={i} className="flex items-center gap-2 bg-gray-50 border border-gray-100 rounded px-3 py-1.5">
          <span className="flex-1 text-sm">{item}</span>
          <button
            type="button"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            className="text-gray-400 hover:text-red-500 text-xs"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

// ── Weekly program editor (nightlife venues) ───────────────────────────────────
// What's on which night — Wednesday karaoke, Friday party night, that sort of
// thing. Shown on the venue's detail view so someone can plan around it.

function WeeklyProgramEditor({
  items,
  onChange,
}: {
  items: WeeklyProgramEntry[];
  onChange: (items: WeeklyProgramEntry[]) => void;
}) {
  const [day, setDay] = useState<string>(DAYS_OF_WEEK[0]);
  const [activity, setActivity] = useState("");

  function add() {
    if (!activity.trim()) return;
    onChange([...items, { day, activity: activity.trim() }]);
    setActivity("");
  }

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide">
        Weekly program <span className="text-gray-400 normal-case font-normal">(what's on, which night)</span>
      </label>
      <div className="flex gap-2">
        <select
          value={day}
          onChange={(e) => setDay(e.target.value)}
          className="border border-gray-200 rounded px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/30"
        >
          {DAYS_OF_WEEK.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
        <input
          value={activity}
          onChange={(e) => setActivity(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
          placeholder="Karaoke Night"
          className="flex-1 border border-gray-200 rounded px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-500/30"
        />
        <button
          type="button"
          onClick={add}
          disabled={!activity.trim()}
          className="px-3 py-2 bg-gray-800 text-white rounded text-sm hover:bg-gray-700 disabled:opacity-40"
        >
          + Add
        </button>
      </div>
      {items.map((entry, i) => (
        <div key={i} className="flex items-center gap-2 bg-gray-50 border border-gray-100 rounded px-3 py-1.5">
          <span className="text-xs font-medium text-gray-500 w-20 shrink-0">{entry.day}</span>
          <span className="flex-1 text-sm">{entry.activity}</span>
          <button
            type="button"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            className="text-gray-400 hover:text-red-500 text-xs"
          >
            ✕
          </button>
        </div>
      ))}
      {items.length === 0 && (
        <p className="text-xs text-gray-400">Nothing added — shown only if this venue has a regular line-up.</p>
      )}
    </div>
  );
}

// ── Schedule editor (experiences) ──────────────────────────────────────────────

function ScheduleEditor({
  label,
  items,
  onChange,
}: {
  label: string;
  items: DaySchedule[];
  onChange: (items: DaySchedule[]) => void;
}) {
  function update(i: number, field: keyof DaySchedule, val: string) {
    onChange(items.map((s, j) => j === i ? { ...s, [field]: val } : s));
  }
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</label>
      {items.map((s, i) => (
        <div key={i} className="grid grid-cols-[80px,1fr,1fr,28px] gap-2 bg-gray-50 border border-gray-100 rounded p-2">
          <input
            value={s.time}
            onChange={(e) => update(i, "time", e.target.value)}
            placeholder="HH:MM"
            className="border border-gray-200 rounded px-2 py-1 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-green-500/40"
          />
          <input
            value={s.activity}
            onChange={(e) => update(i, "activity", e.target.value)}
            placeholder="Activity name"
            className="border border-gray-200 rounded px-2 py-1 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-green-500/40"
          />
          <input
            value={s.details || ""}
            onChange={(e) => update(i, "details", e.target.value)}
            placeholder="Details (optional)"
            className="border border-gray-200 rounded px-2 py-1 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-green-500/40"
          />
          <button
            type="button"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            className="text-gray-300 hover:text-red-500 text-xs self-center"
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => onChange([...items, { time: "", activity: "", details: "" }])}
        className="text-xs text-green-700 hover:underline"
      >
        + Add schedule item
      </button>
    </div>
  );
}

// ── Photo upload ───────────────────────────────────────────────────────────────

/**
 * Shrink a photo in the browser before upload.
 *
 * Phones produce 4–12MB images; the biggest place they're shown is a hero strip
 * about 1200px wide. Resizing here is what keeps DB-stored photos viable — it's
 * the difference between ~300KB and several megabytes a row.
 */
async function shrinkImage(file: File, maxEdge = 1600, quality = 0.82): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale  = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process the image.");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();

  const blob = await new Promise<Blob | null>(resolve =>
    canvas.toBlob(resolve, "image/jpeg", quality)
  );
  if (!blob) throw new Error("Could not process the image.");
  return blob;
}

function PhotoField({
  value,
  onChange,
  adminKey,
}: {
  value: string;
  onChange: (v: string) => void;
  adminKey: string;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr]   = useState("");
  const [note, setNote] = useState("");

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setErr("");
    setNote("");
    try {
      const blob = await shrinkImage(file);
      const res  = await fetch(`${API}/admin/trip-images`, {
        method:  "POST",
        headers: { "Content-Type": "image/jpeg", "X-Admin-Key": adminKey },
        body:    blob,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `Upload failed (${res.status})`);
      onChange(json.url);
      const kb = Math.round(json.bytes / 1024);
      setNote(`Uploaded — ${kb}KB (from ${Math.round(file.size / 1024)}KB original)`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label className={labelCls}>Photo</label>
      <p className="text-xs text-gray-400 mb-2">
        Upload a picture of the actual place. Large photos are shrunk automatically.
      </p>

      <div className="flex items-center gap-3">
        <label className={`px-4 py-2 rounded-lg text-sm font-medium cursor-pointer transition ${
          busy ? "bg-gray-200 text-gray-400" : "bg-gray-800 text-white hover:bg-gray-700"
        }`}>
          {busy ? "Uploading…" : value ? "Replace photo" : "Choose photo"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={busy}
            onChange={e => { handleFile(e.target.files?.[0]); e.target.value = ""; }}
            className="hidden"
          />
        </label>
        {value && (
          <button
            type="button"
            onClick={() => { onChange(""); setNote(""); }}
            className="text-xs text-gray-500 hover:text-red-600"
          >
            Remove
          </button>
        )}
      </div>

      {note && <p className="text-xs text-green-700 mt-2">{note}</p>}
      {err  && <p className="text-xs text-red-500 mt-2">{err}</p>}

      {value && (
        <img
          src={tripImageUrl(value, 480, 200)}
          alt="preview"
          className="mt-3 h-28 w-full object-cover rounded"
          onError={e => { (e.target as HTMLImageElement).style.display = "none"; }}
        />
      )}

      <details className="mt-3">
        <summary className="text-xs text-gray-400 cursor-pointer">Or paste a link instead</summary>
        <input
          value={value}
          onChange={e => onChange(e.target.value)}
          className={`${inp} mt-2`}
          placeholder="https://… or an Unsplash photo ID"
        />
      </details>
    </div>
  );
}

// ── Per-day plan editor ────────────────────────────────────────────────────────

/**
 * Day-by-day editor for a trip's itinerary.
 *
 * Replaces what used to be a raw JSON textarea. Day 1 edits the base schedule;
 * every later day either repeats Day 1 or gets its own plan. Overrides are
 * keyed by day index (Day 2 → key 1), matching how Explore renders them —
 * the operator never sees the key, only "Day 2".
 */
function DayPlanEditor({
  maxDays,
  schedule,
  overrides,
  onScheduleChange,
  onOverridesChange,
}: {
  maxDays: number;
  schedule: DaySchedule[];
  overrides: Record<number, DaySchedule[]>;
  onScheduleChange: (v: DaySchedule[]) => void;
  onOverridesChange: (v: Record<number, DaySchedule[]>) => void;
}) {
  const days = Array.from({ length: Math.max(1, maxDays) }, (_, i) => i + 1);

  function customise(dayIdx: number) {
    // Start from a copy of Day 1 so the operator edits rather than starts blank.
    onOverridesChange({ ...overrides, [dayIdx]: schedule.map(s => ({ ...s })) });
  }

  function resetToDay1(dayIdx: number) {
    const next = { ...overrides };
    delete next[dayIdx];
    onOverridesChange(next);
  }

  return (
    <div className="space-y-3">
      {days.map(day => {
        const idx        = day - 1;
        const custom     = overrides[idx] !== undefined;
        const isFirstDay = day === 1;

        return (
          <div key={day} className="border border-gray-200 rounded-lg overflow-hidden">
            <div className="flex items-center justify-between bg-gray-50 px-4 py-2.5 border-b border-gray-200">
              <span className="font-medium text-sm text-gray-800">Day {day}</span>
              {isFirstDay && !custom ? (
                <span className="text-xs text-gray-400">Everyone's starting point</span>
              ) : custom ? (
                <button
                  type="button"
                  onClick={() => resetToDay1(idx)}
                  className="text-xs text-gray-500 hover:text-red-600"
                >
                  ✕ Use the Day 1 plan instead
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => customise(idx)}
                  className="text-xs text-green-700 hover:underline font-medium"
                >
                  + Give this day its own plan
                </button>
              )}
            </div>

            <div className="p-4">
              {isFirstDay && !custom ? (
                <ScheduleEditor label="" items={schedule} onChange={onScheduleChange} />
              ) : custom ? (
                <ScheduleEditor
                  label=""
                  items={overrides[idx]}
                  onChange={v => onOverridesChange({ ...overrides, [idx]: v })}
                />
              ) : (
                <p className="text-sm text-gray-400 py-2">
                  Same plan as Day 1 — {schedule.length} stop{schedule.length === 1 ? "" : "s"}.
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Experiences section ────────────────────────────────────────────────────────

function ExperiencesSection({ adminKey }: { adminKey: string }) {
  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [loading, setLoading] = useState(false);
  const [listErr, setListErr] = useState("");
  const [stateFilter, setStateFilter] = useState("All");
  const [editing, setEditing] = useState<Experience | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [formErr, setFormErr] = useState("");

  useEffect(() => {
    setLoading(true);
    setListErr("");
    apiFetch<{ experiences: Experience[] }>("/admin/experiences", adminKey)
      .then(d => setExperiences(d.experiences))
      .catch(e => setListErr(e.message))
      .finally(() => setLoading(false));
  }, [adminKey]);

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
    try {
      await apiFetch(`/admin/experiences/${id}`, adminKey, { method: "DELETE" });
      setExperiences(prev => prev.filter(e => e.id !== id));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  async function handleSave(exp: Experience) {
    setFormBusy(true);
    setFormErr("");
    try {
      const isNew = !experiences.find(e => e.id === exp.id);
      const result = await apiFetch<{ ok: boolean; experience: Experience }>(
        isNew ? "/admin/experiences" : `/admin/experiences/${exp.id}`,
        adminKey,
        { method: isNew ? "POST" : "PUT", body: JSON.stringify(exp) }
      );
      setExperiences(prev => isNew
        ? [...prev, result.experience]
        : prev.map(e => e.id === exp.id ? result.experience : e));
      setEditing(null);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setFormBusy(false);
    }
  }

  /**
   * Move a trip one place earlier or later in its state's list. Swaps the two
   * sort_order values and saves both, so the order the operator sees on the
   * cards is the order the public page renders.
   */
  async function move(exp: Experience, dir: -1 | 1) {
    const group = experiences
      .filter(e => e.state === exp.state)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const i = group.findIndex(e => e.id === exp.id);
    const swap = group[i + dir];
    if (!swap) return;

    // Positions can collide (seeded rows share values), so renumber the pair
    // from their index rather than trusting the stored numbers.
    const a = { ...exp,  sortOrder: i + dir };
    const b = { ...swap, sortOrder: i };
    setExperiences(prev => prev.map(e => e.id === a.id ? a : e.id === b.id ? b : e));

    try {
      await Promise.all([a, b].map(t =>
        apiFetch(`/admin/experiences/${t.id}`, adminKey, { method: "PUT", body: JSON.stringify(t) })
      ));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not save the new order.");
      setExperiences(prev => prev.map(e => e.id === exp.id ? exp : e.id === swap.id ? swap : e));
    }
  }

  if (editing) {
    return (
      <ExperienceForm
        initial={editing}
        onSave={handleSave}
        onCancel={() => { setEditing(null); setFormErr(""); }}
        busy={formBusy}
        error={formErr}
        adminKey={adminKey}
      />
    );
  }

  const filtered = experiences
    .filter(e => stateFilter === "All" || e.state === stateFilter)
    .sort((a, b) => a.state.localeCompare(b.state) || a.sortOrder - b.sortOrder);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
        <div className="flex gap-2 flex-wrap">
          {["All", ...Array.from(new Set(experiences.map(e => e.state))).sort()].map(s => (
            <button
              key={s}
              onClick={() => setStateFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                stateFilter === s
                  ? "bg-[#2F4A33] text-[#F7F1E7]"
                  : "bg-white border border-gray-200 text-gray-600 hover:border-gray-400"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <button
          onClick={() => setEditing({ id: `exp_${Date.now()}`, ...EMPTY_EXPERIENCE } as Experience)}
          className="bg-[#2F4A33] text-[#F7F1E7] px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition"
        >
          + New experience
        </button>
      </div>

      {loading && <p className="text-sm text-gray-500">Loading…</p>}
      {listErr && <p className="text-sm text-red-500">{listErr}</p>}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-16 text-gray-400">
          <div className="text-4xl mb-3">📭</div>
          <p className="text-sm">No experiences for {stateFilter}. Create one above.</p>
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map(exp => (
          <div key={exp.id} className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow">
            <div className="h-32 relative" style={{ backgroundColor: exp.colorFallback }}>
              {exp.imageId && (
                <img
                  src={tripImageUrl(exp.imageId, 480, 200)}
                  alt={exp.name}
                  className="w-full h-full object-cover"
                  onError={e => { (e.target as HTMLImageElement).style.display = "none"; }}
                />
              )}
              <div className="absolute top-2 left-2 flex gap-1.5">
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${exp.published ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {exp.published ? "Published" : "Draft"}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/80 text-gray-600 font-medium">
                  {CAT_EMOJI[exp.category]} {exp.category}
                </span>
              </div>

              {/* Reorder — what shows first on the public page */}
              <div className="absolute top-2 right-2 flex gap-1">
                <button
                  type="button"
                  onClick={() => move(exp, -1)}
                  title="Show this earlier"
                  className="w-7 h-7 grid place-items-center rounded-full bg-white/90 text-gray-700 hover:bg-white hover:text-green-700 shadow-sm text-sm"
                >
                  ↑
                </button>
                <button
                  type="button"
                  onClick={() => move(exp, 1)}
                  title="Show this later"
                  className="w-7 h-7 grid place-items-center rounded-full bg-white/90 text-gray-700 hover:bg-white hover:text-green-700 shadow-sm text-sm"
                >
                  ↓
                </button>
              </div>
            </div>

            <div className="p-4">
              <div className="text-[10px] text-gray-400 font-mono mb-1">{exp.id}</div>
              <h3 className="font-semibold text-gray-900">{exp.name}</h3>
              <p className="text-xs text-gray-500 mt-0.5 truncate">{exp.tagline}</p>

              <div className="flex items-center justify-between mt-3">
                <div>
                  <span className="font-mono text-sm text-gray-800">
                    {exp.genderPricing && exp.priceMale && exp.priceFemale
                      ? `M ₦${Number(exp.priceMale).toLocaleString()} · F ₦${Number(exp.priceFemale).toLocaleString()}`
                      : `₦${exp.pricePerPersonPerDay.toLocaleString()}`}
                  </span>
                  <span className="text-[10px] text-gray-400">/p·day</span>
                </div>
                <span className="text-[10px] text-gray-400">
                  {exp.maxDays === 1 ? "1 day" : `Up to ${exp.maxDays} days`} · {exp.state}
                </span>
              </div>

              <div className="flex gap-2 mt-4">
                <button
                  onClick={() => setEditing(exp)}
                  className="flex-1 text-center border border-gray-200 rounded-lg py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition"
                >
                  Edit
                </button>
                <button
                  onClick={() => handleDelete(exp.id, exp.name)}
                  className="flex-1 text-center border border-red-100 rounded-lg py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Nightlife section ─────────────────────────────────────────────────────────
// Curated venues for Explore's "Nightlife in {city}" section — the same
// list/create/edit/delete/reorder shape as Trips, minus the day-by-day plan.

function NightlifeSection({ adminKey }: { adminKey: string }) {
  const [venues, setVenues] = useState<NightlifeVenue[]>([]);
  const [loading, setLoading] = useState(false);
  const [listErr, setListErr] = useState("");
  const [stateFilter, setStateFilter] = useState("All");
  const [editing, setEditing] = useState<NightlifeVenue | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [formErr, setFormErr] = useState("");

  useEffect(() => {
    setLoading(true);
    setListErr("");
    apiFetch<{ venues: NightlifeVenue[] }>("/admin/nightlife", adminKey)
      .then(d => setVenues(d.venues))
      .catch(e => setListErr(e.message))
      .finally(() => setLoading(false));
  }, [adminKey]);

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
    try {
      await apiFetch(`/admin/nightlife/${id}`, adminKey, { method: "DELETE" });
      setVenues(prev => prev.filter(v => v.id !== id));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  async function handleSave(v: NightlifeVenue) {
    setFormBusy(true);
    setFormErr("");
    try {
      const isNew = !venues.find(x => x.id === v.id);
      const result = await apiFetch<{ ok: boolean; venue: NightlifeVenue }>(
        isNew ? "/admin/nightlife" : `/admin/nightlife/${v.id}`,
        adminKey,
        { method: isNew ? "POST" : "PUT", body: JSON.stringify(v) }
      );
      setVenues(prev => isNew ? [...prev, result.venue] : prev.map(x => x.id === v.id ? result.venue : x));
      setEditing(null);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setFormBusy(false);
    }
  }

  async function move(v: NightlifeVenue, dir: -1 | 1) {
    const group = venues.filter(x => x.state === v.state).sort((a, b) => a.sortOrder - b.sortOrder);
    const i = group.findIndex(x => x.id === v.id);
    const swap = group[i + dir];
    if (!swap) return;

    const a = { ...v,    sortOrder: i + dir };
    const b = { ...swap, sortOrder: i };
    setVenues(prev => prev.map(x => x.id === a.id ? a : x.id === b.id ? b : x));

    try {
      await Promise.all([a, b].map(x =>
        apiFetch(`/admin/nightlife/${x.id}`, adminKey, { method: "PUT", body: JSON.stringify(x) })
      ));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not save the new order.");
      setVenues(prev => prev.map(x => x.id === v.id ? v : x.id === swap.id ? swap : x));
    }
  }

  if (editing) {
    return (
      <NightlifeForm
        initial={editing}
        onSave={handleSave}
        onCancel={() => { setEditing(null); setFormErr(""); }}
        busy={formBusy}
        error={formErr}
        adminKey={adminKey}
      />
    );
  }

  const filtered = venues
    .filter(v => stateFilter === "All" || v.state === stateFilter)
    .sort((a, b) => a.state.localeCompare(b.state) || a.sortOrder - b.sortOrder);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
        <div className="flex gap-2 flex-wrap">
          {["All", ...Array.from(new Set(venues.map(v => v.state))).sort()].map(s => (
            <button
              key={s}
              onClick={() => setStateFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                stateFilter === s
                  ? "bg-[#2F4A33] text-[#F7F1E7]"
                  : "bg-white border border-gray-200 text-gray-600 hover:border-gray-400"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <button
          onClick={() => setEditing({ id: `night_${Date.now()}`, ...EMPTY_NIGHTLIFE_VENUE } as NightlifeVenue)}
          className="bg-[#2F4A33] text-[#F7F1E7] px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition"
        >
          + New venue
        </button>
      </div>

      {loading && <p className="text-sm text-gray-500">Loading…</p>}
      {listErr && <p className="text-sm text-red-500">{listErr}</p>}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-16 text-gray-400">
          <div className="text-4xl mb-3">🌙</div>
          <p className="text-sm">No nightlife venues for {stateFilter}. Add one above.</p>
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map(v => (
          <div key={v.id} className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow">
            <div className="h-32 relative" style={{ backgroundColor: v.colorFallback }}>
              {v.imageId && (
                <img
                  src={tripImageUrl(v.imageId, 480, 200)}
                  alt={v.name}
                  className="w-full h-full object-cover"
                  onError={e => { (e.target as HTMLImageElement).style.display = "none"; }}
                />
              )}
              <div className="absolute top-2 left-2 flex gap-1.5">
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${v.published ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {v.published ? "Published" : "Draft"}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/80 text-gray-600 font-medium">
                  🌙 {v.vibe}
                </span>
              </div>
              <div className="absolute top-2 right-2 flex gap-1">
                <button type="button" onClick={() => move(v, -1)} title="Show this earlier" className="w-7 h-7 grid place-items-center rounded-full bg-white/90 text-gray-700 hover:bg-white hover:text-green-700 shadow-sm text-sm">↑</button>
                <button type="button" onClick={() => move(v, 1)} title="Show this later" className="w-7 h-7 grid place-items-center rounded-full bg-white/90 text-gray-700 hover:bg-white hover:text-green-700 shadow-sm text-sm">↓</button>
              </div>
            </div>

            <div className="p-4">
              <div className="text-[10px] text-gray-400 font-mono mb-1">{v.id}</div>
              <h3 className="font-semibold text-gray-900">{v.name}</h3>
              <p className="text-xs text-gray-500 mt-0.5 truncate">{v.tagline}</p>

              <div className="flex items-center justify-between mt-3">
                <span className="text-xs font-mono text-gray-800">
                  {genderPriceText(v) ?? (v.feeMax > 0 ? `₦${v.feeMin.toLocaleString()}–₦${v.feeMax.toLocaleString()}` : "Free entry")}
                </span>
                <span className="text-[10px] text-gray-400">{v.state}</span>
              </div>

              <div className="flex gap-2 mt-4">
                <button onClick={() => setEditing(v)} className="flex-1 text-center border border-gray-200 rounded-lg py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition">Edit</button>
                <button onClick={() => handleDelete(v.id, v.name)} className="flex-1 text-center border border-red-100 rounded-lg py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition">Delete</button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Events section ─────────────────────────────────────────────────────────────
// Curated events for Explore's "What's on" section. Same shape as Nightlife,
// with a date and a ticket link in place of a vibe tag.

function EventsSection({ adminKey }: { adminKey: string }) {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [listErr, setListErr] = useState("");
  const [stateFilter, setStateFilter] = useState("All");
  const [editing, setEditing] = useState<EventItem | null>(null);
  const [formBusy, setFormBusy] = useState(false);
  const [formErr, setFormErr] = useState("");

  // Registrations panel — WhatsApp numbers captured on the standalone event
  // page, stored in the waitlist table under source `event:<id>`.
  const [regEvent, setRegEvent] = useState<EventItem | null>(null);
  const [registrations, setRegistrations] = useState<{ phone: string; created_at: number }[]>([]);
  const [regLoading, setRegLoading] = useState(false);
  const [regErr, setRegErr] = useState("");

  async function viewRegistrations(ev: EventItem) {
    setRegEvent(ev);
    setRegLoading(true);
    setRegErr("");
    try {
      const d = await apiFetch<{ registrations: { phone: string; created_at: number }[] }>(
        `/admin/events/${ev.id}/registrations`, adminKey
      );
      setRegistrations(d.registrations);
    } catch (err) {
      setRegErr(err instanceof Error ? err.message : "Could not load registrations.");
    } finally {
      setRegLoading(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    setListErr("");
    apiFetch<{ events: EventItem[] }>("/admin/events", adminKey)
      .then(d => setEvents(d.events))
      .catch(e => setListErr(e.message))
      .finally(() => setLoading(false));
  }, [adminKey]);

  async function handleDelete(id: string, name: string) {
    if (!confirm(`Delete "${name}"? This cannot be undone.`)) return;
    try {
      await apiFetch(`/admin/events/${id}`, adminKey, { method: "DELETE" });
      setEvents(prev => prev.filter(e => e.id !== id));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Delete failed.");
    }
  }

  async function handleSave(ev: EventItem) {
    setFormBusy(true);
    setFormErr("");
    try {
      const isNew = !events.find(x => x.id === ev.id);
      const result = await apiFetch<{ ok: boolean; event: EventItem }>(
        isNew ? "/admin/events" : `/admin/events/${ev.id}`,
        adminKey,
        { method: isNew ? "POST" : "PUT", body: JSON.stringify(ev) }
      );
      setEvents(prev => isNew ? [...prev, result.event] : prev.map(x => x.id === ev.id ? result.event : x));
      setEditing(null);
    } catch (err) {
      setFormErr(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setFormBusy(false);
    }
  }

  async function move(ev: EventItem, dir: -1 | 1) {
    const group = events.filter(x => x.state === ev.state).sort((a, b) => a.sortOrder - b.sortOrder);
    const i = group.findIndex(x => x.id === ev.id);
    const swap = group[i + dir];
    if (!swap) return;

    const a = { ...ev,   sortOrder: i + dir };
    const b = { ...swap, sortOrder: i };
    setEvents(prev => prev.map(x => x.id === a.id ? a : x.id === b.id ? b : x));

    try {
      await Promise.all([a, b].map(x =>
        apiFetch(`/admin/events/${x.id}`, adminKey, { method: "PUT", body: JSON.stringify(x) })
      ));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not save the new order.");
      setEvents(prev => prev.map(x => x.id === ev.id ? ev : x.id === swap.id ? swap : x));
    }
  }

  if (editing) {
    return (
      <EventForm
        initial={editing}
        onSave={handleSave}
        onCancel={() => { setEditing(null); setFormErr(""); }}
        busy={formBusy}
        error={formErr}
        adminKey={adminKey}
      />
    );
  }

  const filtered = events
    .filter(e => stateFilter === "All" || e.state === stateFilter)
    .sort((a, b) => a.state.localeCompare(b.state) || a.sortOrder - b.sortOrder);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
        <div className="flex gap-2 flex-wrap">
          {["All", ...Array.from(new Set(events.map(e => e.state))).sort()].map(s => (
            <button
              key={s}
              onClick={() => setStateFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                stateFilter === s
                  ? "bg-[#2F4A33] text-[#F7F1E7]"
                  : "bg-white border border-gray-200 text-gray-600 hover:border-gray-400"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <button
          onClick={() => setEditing({ id: `evt_${Date.now()}`, ...EMPTY_EVENT } as EventItem)}
          className="bg-[#2F4A33] text-[#F7F1E7] px-4 py-2 rounded-lg text-sm font-medium hover:opacity-90 transition"
        >
          + New event
        </button>
      </div>

      {loading && <p className="text-sm text-gray-500">Loading…</p>}
      {listErr && <p className="text-sm text-red-500">{listErr}</p>}

      {!loading && filtered.length === 0 && (
        <div className="text-center py-16 text-gray-400">
          <div className="text-4xl mb-3">🎟️</div>
          <p className="text-sm">No events for {stateFilter}. Add one above.</p>
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map(ev => (
          <div key={ev.id} className="bg-white border border-gray-200 rounded-xl overflow-hidden shadow-sm hover:shadow-md transition-shadow">
            <div className="h-32 relative" style={{ backgroundColor: ev.colorFallback }}>
              {ev.imageId && (
                <img
                  src={tripImageUrl(ev.imageId, 480, 200)}
                  alt={ev.name}
                  className="w-full h-full object-cover"
                  onError={e => { (e.target as HTMLImageElement).style.display = "none"; }}
                />
              )}
              <div className="absolute top-2 left-2 flex gap-1.5">
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${ev.published ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {ev.published ? "Published" : "Draft"}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/80 text-gray-600 font-medium capitalize">
                  🎟️ {ev.category}
                </span>
              </div>
              <div className="absolute top-2 right-2 flex gap-1">
                <button type="button" onClick={() => move(ev, -1)} title="Show this earlier" className="w-7 h-7 grid place-items-center rounded-full bg-white/90 text-gray-700 hover:bg-white hover:text-green-700 shadow-sm text-sm">↑</button>
                <button type="button" onClick={() => move(ev, 1)} title="Show this later" className="w-7 h-7 grid place-items-center rounded-full bg-white/90 text-gray-700 hover:bg-white hover:text-green-700 shadow-sm text-sm">↓</button>
              </div>
            </div>

            <div className="p-4">
              <div className="text-[10px] text-gray-400 font-mono mb-1">{ev.id}</div>
              <h3 className="font-semibold text-gray-900">{ev.name}</h3>
              <p className="text-xs text-gray-500 mt-0.5 truncate">{ev.tagline}</p>

              <div className="flex items-center justify-between mt-3">
                <span className="text-xs font-mono text-gray-800">
                  {ev.eventDate ? new Date(ev.eventDate).toLocaleDateString() : "Date TBA"}
                </span>
                <span className="text-[10px] text-gray-400">{ev.state}</span>
              </div>

              <div className="flex gap-2 mt-4">
                <button onClick={() => setEditing(ev)} className="flex-1 text-center border border-gray-200 rounded-lg py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition">Edit</button>
                <button onClick={() => viewRegistrations(ev)} className="flex-1 text-center border border-gray-200 rounded-lg py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition">Registrations</button>
                <button onClick={() => handleDelete(ev.id, ev.name)} className="flex-1 text-center border border-red-100 rounded-lg py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition">Delete</button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Registrations panel */}
      {regEvent && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-6" onClick={() => setRegEvent(null)}>
          <div className="bg-white rounded-xl max-w-md w-full max-h-[80vh] overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-semibold text-gray-900">{regEvent.name}</h3>
              <button onClick={() => setRegEvent(null)} className="text-gray-400 hover:text-gray-700 text-lg leading-none">✕</button>
            </div>
            <p className="text-xs text-gray-500 mb-4">Who registered interest via WhatsApp</p>

            {regLoading && <p className="text-sm text-gray-500">Loading…</p>}
            {regErr && <p className="text-sm text-red-500">{regErr}</p>}
            {!regLoading && !regErr && registrations.length === 0 && (
              <p className="text-sm text-gray-400">No registrations yet.</p>
            )}
            {!regLoading && registrations.length > 0 && (
              <ul className="divide-y divide-gray-100">
                {registrations.map((r, i) => (
                  <li key={i} className="py-2.5 flex items-center justify-between text-sm">
                    <a href={`https://wa.me/${r.phone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="font-mono text-gray-900 hover:text-green-700 hover:underline">
                      {r.phone}
                    </a>
                    <span className="text-[10px] text-gray-400">{new Date(r.created_at * 1000).toLocaleDateString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Money section ──────────────────────────────────────────────────────────────

/**
 * What Karije is holding and who it belongs to.
 *
 * Payouts are recorded here rather than executed here: the bank transfer
 * happens in your banking app, and this is the record of it. Nothing leaves an
 * account because someone clicked a button in a browser.
 */
function MoneySection({ adminKey }: { adminKey: string }) {
  const [trips, setTrips]   = useState<MoneyTrip[]>([]);
  const [totals, setTotals] = useState({ collected: 0, paidOut: 0, outstanding: 0, karijeFee: 0 });
  const [loading, setLoad]  = useState(true);
  const [err, setErr]       = useState("");
  const [openTrip, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoad(true);
    apiFetch<{ trips: MoneyTrip[]; totals: typeof totals }>("/admin/money", adminKey)
      .then(d => { setTrips(d.trips); setTotals(d.totals); })
      .catch(e => setErr(e.message))
      .finally(() => setLoad(false));
  }, [adminKey]);

  useEffect(load, [load]);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      {/* Position at a glance */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        {[
          { label: "Collected",       value: totals.collected,   hint: "from squad members" },
          { label: "Karije's fees",   value: totals.karijeFee ?? 0, hint: "kept from organisers' payouts" },
          { label: "Paid out",        value: totals.paidOut,     hint: "paid to agencies" },
          { label: "Still to pay",    value: totals.outstanding, hint: "owed right now", accent: true },
        ].map(s => (
          <div key={s.label} className={`rounded-xl border p-4 ${s.accent ? "border-amber-300 bg-amber-50" : "border-gray-200 bg-white"}`}>
            <div className="text-[11px] uppercase tracking-wide text-gray-500">{s.label}</div>
            <div className="text-xl font-semibold text-gray-900 mt-1 tabular-nums">{naira(s.value)}</div>
            <div className="text-[11px] text-gray-400 mt-0.5">{s.hint}</div>
          </div>
        ))}
      </div>

      {err && <p className="text-sm text-red-600 mb-4">{err}</p>}
      {loading && <p className="text-sm text-gray-400">Loading…</p>}

      {!loading && trips.length === 0 && (
        <div className="text-center py-16 text-gray-400">
          <div className="text-4xl mb-3">💸</div>
          <p className="text-sm">No money collected yet. Trips appear here once someone pays.</p>
        </div>
      )}

      <div className="space-y-2">
        {trips.map(t => (
          <div key={t.tripId} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
            <button
              onClick={() => setOpen(openTrip === t.tripId ? null : t.tripId)}
              className="w-full flex items-center gap-4 p-4 text-left hover:bg-gray-50 transition"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <div className="font-medium text-gray-900 truncate">{t.name}</div>
                  {t.outstanding > 0 && (
                    <span className={`shrink-0 text-[10px] font-medium px-2 py-0.5 rounded-full border ${
                      t.readyToDisburse
                        ? "bg-green-50 text-green-700 border-green-200"
                        : "bg-gray-50 text-gray-500 border-gray-200"
                    }`}>
                      {t.readyToDisburse ? "✓ Ready to pay out" : `Collecting — ${t.paidCount}/${t.squadSize || "?"} paid`}
                    </span>
                  )}
                </div>
                <div className="text-xs text-gray-500 mt-0.5">
                  {t.paidCount} paid · {naira(t.collected)} in
                  {t.tripDate ? ` · ${t.tripDate}` : ""}
                  {t.payoutAccountName ? ` · ${t.payoutAccountName}` : " · no payout account"}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className={`font-semibold tabular-nums ${t.outstanding > 0 ? "text-amber-700" : "text-green-700"}`}>
                  {naira(t.outstanding)}
                </div>
                <div className="text-[10px] text-gray-400">{t.outstanding > 0 ? "to pay out" : "settled"}</div>
              </div>
              <span className="text-gray-400 text-xs">{openTrip === t.tripId ? "▲" : "▼"}</span>
            </button>

            {openTrip === t.tripId && (
              <TripMoneyDetail tripId={t.tripId} adminKey={adminKey} onChange={load} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Revenue ──────────────────────────────────────────────────────────────── */

type SubStatus = "exempt" | "active" | "past_due" | "suspended";
type RevenueReport = {
  thisMonth: { organiserFees?: number; subscriptions: number; aiPlans: number; total: number };
  allTime:   { organiserFees?: number; subscriptions: number; aiPlans: number; total: number };
  feePercent?: number;
  subscriptions: {
    counts: Record<SubStatus, number>;
    agencies: {
      id: string; agency_name: string; email: string | null; status: SubStatus;
      next_charge_at: number | null; failed_attempts: number; total_paid: number; last_paid_at: number | null;
    }[];
    charges: { id: string; agency_name: string | null; amount: number; reference: string; status: string; created_at: number }[];
  };
  aiPlans: {
    packs: number; revenue: number; creditsSold: number;
    plansGenerated: { free: number; credit: number; pro: number };
    purchases: { id: string; email: string | null; amount: number; credits: number; reference: string; created_at: number }[];
  };
  monthly: { month: string; organiserFees?: number; subscriptions: number; aiPlans: number; total: number }[];
};

const SUB_BADGE: Record<SubStatus, string> = {
  active:    "bg-green-50 text-green-700 border-green-200",
  past_due:  "bg-amber-50 text-amber-700 border-amber-200",
  suspended: "bg-red-50 text-red-700 border-red-200",
  exempt:    "bg-gray-50 text-gray-500 border-gray-200",
};
const SUB_LABEL: Record<SubStatus, string> = {
  active: "Active", past_due: "Past due", suspended: "Suspended", exempt: "Exempt",
};
const fmtDay = (ts: number | null) => ts ? new Date(ts * 1000).toLocaleDateString() : "—";
const fmtMonth = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" });

function RevenueCard({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="bg-white border border-gray-200 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-gray-100">
        <h2 className="font-semibold text-gray-900">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

// ── Payments received ────────────────────────────────────────────────────────

type ReceivedPayment = {
  id: string; amount: number; reference: string; at: number;
  tripId: string; tripName: string; seller: string;
  traveller: { name: string | null; email: string | null }; what: string;
};

/** Every payment as it lands — recorded automatically from Paystack. */
type AdminPerson = {
  id: string;
  name: string | null; email: string | null; phone: string | null; gender: "male" | "female" | null;
  status: "paid" | "paying_monthly" | "part_paid" | "not_paid" | "released" | "refund_requested" | "refunded";
  price: number; paidAmount: number; ticketCode: string | null; joinedAt: number; paidAt: number | null;
};
const PERSON_STATUS: Record<AdminPerson["status"], string> = {
  paid: "Paid in full", paying_monthly: "Paying monthly", part_paid: "Part paid", not_paid: "Not paid", released: "Place expired",
  refund_requested: "Refund asked for", refunded: "Refunded",
};

/** "Who's in": everyone on a trip and where their payment stands. Loads when opened. */
function TripPeople({ adminKey, tripId, onChanged, startOpen = false }: { adminKey: string; tripId: string; onChanged?: () => void; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [d, setD] = useState<{ people: AdminPerson[]; totals: { joined: number; paidInFull: number; collected: number; expected: number; men: number; women: number } } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const fetchPeople = useCallback(() => apiFetch<NonNullable<typeof d>>(`/admin/trips/${tripId}/people`, adminKey).then(setD).catch(e => setErr(e.message)), [adminKey, tripId]);
  useEffect(() => { if (startOpen) fetchPeople(); }, [startOpen, fetchPeople]);
  function toggle() {
    setOpen(o => !o);
    if (!d) fetchPeople();
  }
  async function refund(p: AdminPerson) {
    if (!window.confirm(`Refund ${p.name || "this person"} ${naira(p.paidAmount)} through Paystack? It goes back to the card or account they paid with.`)) return;
    setBusy(p.id); setErr("");
    try {
      await withHoldingCheck(force => adminPost(`/admin/participants/${p.id}/refund`, adminKey, { force }));
      await fetchPeople(); onChanged?.();
    } catch (e) { setErr(e instanceof Error ? e.message : "Refund failed."); await fetchPeople(); }
    finally { setBusy(null); }
  }
  return (
    <div className="mt-2">
      <button type="button" onClick={toggle} className="text-xs font-medium text-gray-700 underline">{open ? "Hide" : "Who's in and who's paid"}</button>
      {open && (
        <div className="mt-2 rounded-lg border border-gray-200 overflow-x-auto">
          {err && <p className="p-3 text-xs text-red-600">{err}</p>}
          {!d && !err && <p className="p-3 text-xs text-gray-400">Loading…</p>}
          {d && (d.people.length === 0 ? <p className="p-3 text-xs text-gray-500">Nobody has joined yet.</p> : (
            <>
              <p className="px-3 pt-2 text-xs text-gray-600">{d.totals.paidInFull} of {d.totals.joined} paid in full · {naira(d.totals.collected)} of {naira(d.totals.expected)} collected{d.totals.men + d.totals.women > 0 ? ` · ${d.totals.men} men, ${d.totals.women} women` : ""}</p>
              <table className="w-full text-xs mt-1">
                <thead><tr className="text-left text-gray-500">{["Name", "Contact", "M/F", "Status", "Paid", "Ticket", ""].map((h, i) => <th key={i} className="px-3 py-1.5 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {d.people.map((p) => (
                    <tr key={p.id} className={`border-t border-gray-100 ${p.status === "refund_requested" ? "bg-amber-50" : ""}`}>
                      <td className="px-3 py-1.5 font-medium text-gray-900">{p.name || "—"}</td>
                      <td className="px-3 py-1.5 text-gray-600">{[p.email, p.phone].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="px-3 py-1.5">{p.gender === "male" ? "M" : p.gender === "female" ? "F" : "—"}</td>
                      <td className={`px-3 py-1.5 ${p.status === "paid" ? "text-green-700 font-medium" : "text-gray-700"}`}>{PERSON_STATUS[p.status]}</td>
                      <td className="px-3 py-1.5 tabular-nums">{naira(p.paidAmount)} / {naira(p.price)}</td>
                      <td className="px-3 py-1.5 font-mono">{p.ticketCode || "—"}</td>
                      <td className="px-3 py-1.5 text-right">
                        {p.paidAmount > 0 && p.status !== "refunded" && (
                          <button type="button" disabled={busy === p.id} onClick={() => refund(p)}
                            className={`rounded px-2 py-1 font-medium disabled:opacity-50 ${p.status === "refund_requested" ? "bg-amber-600 text-white" : "border border-gray-300 text-gray-700"}`}>
                            {busy === p.id ? "Refunding…" : `Refund ${naira(p.paidAmount)}`}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ))}
        </div>
      )}
    </div>
  );
}

type AdminUser = {
  id: string; email: string; name: string | null; phone: string | null; createdAt: number; lastSeenAt: number | null; verified: boolean;
  type: "traveller" | "organiser" | "agency" | "banned"; organiserTools: boolean;
  agency: { id: string; name: string; status: string | null } | null;
  tripsPlanned: number; places: number; paidTotal: number;
  payout: { bank: string | null; accountNumber: string; accountName: string | null } | null;
};
const TYPE_LABEL: Record<AdminUser["type"], { label: string; cls: string }> = {
  traveller: { label: "Traveller", cls: "bg-gray-100 text-gray-700" },
  organiser: { label: "Organiser", cls: "bg-yellow-100 text-yellow-800" },
  agency:    { label: "Agency",    cls: "bg-blue-100 text-blue-800" },
  banned:    { label: "Banned",    cls: "bg-red-100 text-red-700" },
};
const fmtJoined = (ts: number) => new Date(ts * 1000).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" });

/** Every account, its type, what it has done, and the switch to make it an organiser. */
function AccountsSection({ adminKey }: { adminKey: string }) {
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [type, setType] = useState<"all" | AdminUser["type"]>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    apiFetch<{ users: AdminUser[] }>("/admin/users", adminKey).then(d => setUsers(d.users)).catch(e => setErr(e.message));
  }, [adminKey]);
  const [deleting, setDeleting] = useState<string | null>(null);
  async function deleteAccount(u: AdminUser) {
    const typed = window.prompt(`Delete ${u.email}'s account for good?\n\nThey're signed out everywhere, and their profile, posts and trips are removed. Payments stay on record. They can sign up again later as a new, empty account.\n\nType DELETE to confirm.`);
    if (typed?.trim().toUpperCase() !== "DELETE") return;
    setDeleting(u.id); setErr("");
    try {
      await apiFetch(`/admin/users/${u.id}`, adminKey, { method: "DELETE" });
      setUsers(prev => prev?.filter(x => x.id !== u.id) ?? null);
      if (openId === u.id) setOpenId(null);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not delete the account."); }
    finally { setDeleting(null); }
  }

  if (!users) return <div className="mx-auto max-w-6xl px-6 py-8 text-sm text-gray-400">{err || "Loading…"}</div>;
  const needle = q.trim().toLowerCase();
  const rows = users.filter(u => (type === "all" || u.type === type) && (!needle || [u.email, u.name, u.phone, u.agency?.name].some(v => (v || "").toLowerCase().includes(needle))));
  const count = (t: AdminUser["type"]) => users.filter(u => u.type === t).length;
  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[{ k: "Accounts", v: users.length }, { k: "Travellers", v: count("traveller") }, { k: "Organisers", v: count("organiser") }, { k: "Agencies", v: count("agency") }, { k: "Banned", v: count("banned") }].map(c => (
          <div key={c.k} className="bg-white border border-gray-200 rounded-xl p-4"><div className="text-xs text-gray-500">{c.k}</div><div className="text-xl font-semibold text-gray-900 tabular-nums">{c.v}</div></div>
        ))}
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
      <div className="flex flex-wrap gap-2 items-center">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, email, phone or agency" className="flex-1 min-w-[220px] rounded-lg border border-gray-300 px-3 py-2 text-sm" />
        {(["all", "traveller", "organiser", "agency", "banned"] as const).map(t => (
          <button key={t} type="button" onClick={() => setType(t)} className={`rounded-full px-3 py-1.5 text-xs font-medium border ${type === t ? "bg-gray-900 text-white border-gray-900" : "border-gray-300 text-gray-700"}`}>
            {t === "all" ? "All" : TYPE_LABEL[t].label}
          </button>
        ))}
      </div>
      <p className="text-xs text-gray-500">Anyone who has planned a trip is an organiser: they see a Payments page for it in My Plans, and Karije settles them at their bank account. Agency accounts are managed in the Agencies tab.</p>
      <div className="space-y-2">
        {rows.map(u => (
          <div key={u.id} className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="flex flex-wrap gap-3 items-start justify-between">
              <button type="button" onClick={() => setOpenId(id => id === u.id ? null : u.id)} className="text-left min-w-0">
                <div className="font-semibold text-gray-900">{u.name || u.email} <span className={`ml-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${TYPE_LABEL[u.type].cls}`}>{TYPE_LABEL[u.type].label}</span></div>
                <div className="text-xs text-gray-500 mt-0.5">{u.email}{u.phone ? ` · ${u.phone}` : ""}{u.agency ? ` · ${u.agency.name}` : ""}</div>
                <div className="text-xs text-gray-500 mt-0.5">Joined {fmtJoined(u.createdAt)}{u.verified ? "" : " · email not verified"} · {u.tripsPlanned} planned · {u.places} joined · {naira(u.paidTotal)} paid</div>
              </button>
              {u.type === "organiser" && (
                <div className="text-xs text-gray-600 text-right">
                  <div className="font-medium text-gray-800">Bank account</div>
                  {u.payout ? <>{u.payout.accountName} · {u.payout.bank || "Bank"} · <span className="font-mono">{u.payout.accountNumber}</span></> : <span className="text-amber-700">Not added yet</span>}
                </div>
              )}
            </div>
            {openId === u.id && <>
              <AccountDetail adminKey={adminKey} userId={u.id} />
              <div className="mt-3 border-t border-gray-100 pt-3">
                <button type="button" disabled={deleting === u.id} onClick={() => deleteAccount(u)}
                  className="rounded border border-red-300 text-red-700 px-3 py-1.5 text-xs font-medium hover:bg-red-50 disabled:opacity-50">
                  {deleting === u.id ? "Deleting…" : "Delete account"}
                </button>
              </div>
            </>}
          </div>
        ))}
        {rows.length === 0 && <p className="text-sm text-gray-500">No accounts match.</p>}
      </div>
    </div>
  );
}

function AccountDetail({ adminKey, userId }: { adminKey: string; userId: string }) {
  type D = {
    planned: { tripId: string; name: string; status: string; date: string | null; squadSize: number | null; joined: number; paidCount: number; collected: number }[];
    joined: { tripId: string; name: string; date: string | null; paid: boolean; paidAmount: number; gender: string | null; ticketCode: string | null }[];
  };
  const [d, setD] = useState<D | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { apiFetch<D>(`/admin/users/${userId}`, adminKey).then(setD).catch(e => setErr(e.message)); }, [adminKey, userId]);
  if (err) return <p className="mt-3 text-xs text-red-600">{err}</p>;
  if (!d) return <p className="mt-3 text-xs text-gray-400">Loading…</p>;
  return (
    <div className="mt-3 grid md:grid-cols-2 gap-4 border-t border-gray-100 pt-3">
      <div>
        <div className="text-xs font-semibold text-gray-700 mb-1">Trips they planned ({d.planned.length})</div>
        {d.planned.length === 0 ? <p className="text-xs text-gray-500">None.</p> : d.planned.map(t => (
          <div key={t.tripId} className="text-xs py-1.5 border-b border-gray-100">
            <a href={`/plan/${t.tripId}`} target="_blank" rel="noreferrer" className="font-medium text-gray-900 underline">{t.name}</a>
            <span className="text-gray-500"> · {t.date || "no date"} · {t.joined} joined{t.squadSize ? ` of ${t.squadSize}` : ""} · {t.paidCount} paid · {naira(t.collected)}</span>
            <TripPeople adminKey={adminKey} tripId={t.tripId} />
          </div>
        ))}
      </div>
      <div>
        <div className="text-xs font-semibold text-gray-700 mb-1">Trips they joined ({d.joined.length})</div>
        {d.joined.length === 0 ? <p className="text-xs text-gray-500">None.</p> : d.joined.map((t, i) => (
          <div key={i} className="text-xs py-1.5 border-b border-gray-100">
            <a href={`/plan/${t.tripId}`} target="_blank" rel="noreferrer" className="font-medium text-gray-900 underline">{t.name}</a>
            <span className="text-gray-500"> · {t.date || "no date"} · {t.paid ? "paid in full" : t.paidAmount > 0 ? `${naira(t.paidAmount)} paid so far` : "not paid"}{t.gender ? ` · ${t.gender}` : ""}{t.ticketCode ? ` · ${t.ticketCode}` : ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type PlannedTrip = {
  tripId: string; name: string; kind: "trip" | "event"; date: string | null; squadSize: number | null; createdAt: number;
  joined: number; paidCount: number; collected: number; monthlyOff: boolean;
  money: { collected: number; karijeFee: number; due: number; paidOut: number; outstanding: number; overpaid: number };
  /** Planned from a Karije listing after Karije started running its own: nobody is paid out. */
  karijeRuns?: boolean;
  cancelled: { at: number; reason: string | null } | null;
  refundRequests: number;
  owner: { id: string; email: string | null; name: string | null; organiserTools: boolean;
    payout: { bank: string | null; accountNumber: string; accountName: string | null } | null } | null;
};

/** Trips people planned from Karije listings, with the switches admin controls on each. */
function PlannedTripsSection({ adminKey }: { adminKey: string }) {
  const [trips, setTrips] = useState<PlannedTrip[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [fee, setFee] = useState<{ percent: number; cap: number } | null>(null);
  const [settleFor, setSettleFor] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [peopleKey, setPeopleKey] = useState(0);
  const [editFor, setEditFor] = useState<string | null>(null);
  const [form, setForm] = useState({ title: "", squadSize: "", date: "" });
  const load = useCallback(() => {
    apiFetch<{ trips: PlannedTrip[]; feePercent: number; feeCap: number }>("/admin/planned-trips", adminKey)
      .then(d => { setTrips(d.trips); setFee({ percent: d.feePercent, cap: d.feeCap }); }).catch(e => setErr(e.message));
  }, [adminKey]);
  useEffect(() => { load(); }, [load]);

  async function settle(t: PlannedTrip) {
    const n = Math.round(Number(amount.replace(/[^\d.]/g, "")));
    if (!n) { setErr("Enter the amount you sent."); return; }
    setBusy(t.tripId); setErr("");
    try {
      await adminPost(`/admin/money/${t.tripId}/payout`, adminKey, { amount: n, reference: ref.trim() || null, note: "Settled organiser" });
      setSettleFor(null); setAmount(""); setRef(""); load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not record it."); }
    finally { setBusy(null); }
  }

  async function refundAll(t: PlannedTrip) {
    const onlyRequested = !t.cancelled;
    if (!window.confirm(onlyRequested ? `Refund the ${t.refundRequests} people the organiser asked about through Paystack?` : `Refund everyone who paid for ${t.name} through Paystack?`)) return;
    setBusy(t.tripId); setErr("");
    try {
      const r = await withHoldingCheck(force => adminPost<{ refunded: number; people: number; failed: { error: string }[] }>(`/admin/trips/${t.tripId}/refund-all`, adminKey, { force, onlyRequested }));
      if (r?.failed.length) setErr(`Refunded ${r.people}; ${r.failed.length} failed: ${r.failed[0].error}`);
      load(); setPeopleKey(k => k + 1);
    } catch (e) { setErr(e instanceof Error ? e.message : "Refunds failed."); }
    finally { setBusy(null); }
  }

  async function saveEdit(t: PlannedTrip) {
    setBusy(t.tripId); setErr("");
    try {
      await apiFetch(`/admin/planned-trips/${t.tripId}`, adminKey, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: form.title, squadSize: Number(form.squadSize), selectedDate: form.date || null }),
      });
      setEditFor(null); load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save."); }
    finally { setBusy(null); }
  }

  async function remove(t: PlannedTrip) {
    if (!window.confirm(`Delete ${t.name}? ${t.owner?.name || t.owner?.email || "The organiser"} and their group won't see it any more.`)) return;
    setBusy(t.tripId); setErr("");
    try { await apiFetch(`/admin/planned-trips/${t.tripId}`, adminKey, { method: "DELETE" }); load(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not delete."); }
    finally { setBusy(null); }
  }

  async function cancel(t: PlannedTrip) {
    const reason = window.prompt(`Cancel ${t.name}? Nobody else can join or pay, and everyone is emailed. Reason to tell them (optional):`, "");
    if (reason === null) return;
    setBusy(t.tripId); setErr("");
    try { await adminPost(`/admin/trips/${t.tripId}/cancel`, adminKey, { reason }); load(); setPeopleKey(k => k + 1); }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not cancel."); }
    finally { setBusy(null); }
  }

  async function setMonthly(t: PlannedTrip, off: boolean) {
    try {
      await apiFetch(`/admin/trips/${t.tripId}/monthly`, adminKey, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ off }) });
      setTrips(prev => prev?.map(x => x.tripId === t.tripId ? { ...x, monthlyOff: off } : x) ?? null);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save."); }
  }

  if (!trips) return <div className="mx-auto max-w-6xl px-6 py-8 text-sm text-gray-400">{err || "Loading…"}</div>;
  const needle = q.trim().toLowerCase();
  const rows = needle ? trips.filter(t => [t.name, t.owner?.email, t.owner?.name].some(v => (v || "").toLowerCase().includes(needle))) : trips;
  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-4">
      <p className="text-sm text-gray-600">Every trip someone planned from one of your listings. New ones are run by Karije: everyone pays Karije and nobody is paid out. Older ones (no "Karije runs it" tag) are run by whoever planned them: everyone pays Karije, Karije keeps its fee{fee ? ` (${fee.percent}%${fee.cap ? `, at most ${naira(fee.cap)} per organiser a month` : ""})` : ""}, and you send them the rest at the bank account shown, then mark it settled here. Refunds go back through Paystack.</p>
      {err && <p className="text-sm text-red-600">{err}</p>}
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by trip or planner's email" className="w-full max-w-md rounded-lg border border-gray-300 px-3 py-2 text-sm" />
      {rows.length === 0 ? <p className="text-sm text-gray-500">No planned trips yet.</p> : (
        <div className="space-y-2">
          {rows.map(t => (
            <div key={t.tripId} className="bg-white border border-gray-200 rounded-xl p-4 flex flex-wrap gap-4 items-start justify-between">
              <div className="min-w-0">
                <div className="font-semibold text-gray-900">{t.name} <span className="text-[10px] uppercase text-gray-400 ml-1">{t.kind}</span>
                  {t.karijeRuns && <span className="ml-2 rounded bg-yellow-100 text-yellow-900 text-[11px] px-1.5 py-0.5 font-medium">Karije runs it</span>}
                  {t.cancelled && <span className="ml-2 rounded bg-red-100 text-red-700 text-[11px] px-1.5 py-0.5 font-medium">Cancelled</span>}
                  {t.refundRequests > 0 && <span className="ml-2 rounded bg-amber-100 text-amber-800 text-[11px] px-1.5 py-0.5 font-medium">{t.refundRequests} refund{t.refundRequests > 1 ? "s" : ""} asked for</span>}
                </div>
                {t.cancelled?.reason && <div className="text-xs text-gray-500 mt-0.5">Reason: {t.cancelled.reason}</div>}
                <div className="text-xs text-gray-500 mt-0.5">
                  {t.owner ? <>Planned by <b>{t.owner.name || t.owner.email}</b>{t.owner.name && t.owner.email ? ` (${t.owner.email})` : ""}</> : "Planner not signed in"}
                  {" · "}{t.date || "no date"} · {t.joined} joined{t.squadSize ? ` of ${t.squadSize}` : ""} · {t.paidCount} paid · {naira(t.collected)}
                </div>
                {t.karijeRuns ? (
                  <div className="mt-2 text-xs text-gray-700 tabular-nums">Collected <b>{naira(t.money.collected)}</b> for Karije · shared by {t.owner?.name || t.owner?.email || "a user"}, who isn't paid out</div>
                ) : <div className="mt-2 text-xs text-gray-700 tabular-nums">
                  Collected {naira(t.money.collected)} − Karije fee {naira(t.money.karijeFee)} = <b>{naira(t.money.due)}</b> for the organiser · sent {naira(t.money.paidOut)} ·{" "}
                  {t.money.overpaid > 0
                    ? <b className="text-red-700">Organiser was paid {naira(t.money.overpaid)} too much (people were refunded after)</b>
                    : <b className={t.money.outstanding > 0 ? "text-amber-700" : "text-green-700"}>{t.money.outstanding > 0 ? `Owed ${naira(t.money.outstanding)}` : "Settled"}</b>}
                </div>}
                <a href={`/plan/${t.tripId}`} target="_blank" rel="noreferrer" className="text-xs text-blue-600 underline">Open trip page</a>
                <TripPeople key={peopleKey} adminKey={adminKey} tripId={t.tripId} onChanged={load} />
              </div>
              <div className="flex flex-col gap-2 text-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={!t.monthlyOff} onChange={e => setMonthly(t, !e.target.checked)} className="h-4 w-4" />
                  Monthly payments
                </label>
                {!t.karijeRuns && <div className="text-xs text-gray-600 max-w-[16rem]">
                  <div className="font-medium text-gray-800">Pay the organiser to</div>
                  {t.owner?.payout ? <>{t.owner.payout.accountName} · {t.owner.payout.bank || "Bank"} · <span className="font-mono">{t.owner.payout.accountNumber}</span></> : <span className="text-amber-700">No bank details yet</span>}
                </div>}
                {t.money.outstanding > 0 && !t.cancelled && (settleFor === t.tripId ? (
                  <div className="space-y-1.5 max-w-[16rem]">
                    <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="numeric" aria-label="Amount sent" placeholder="Amount sent"
                      className="w-full rounded border border-gray-300 px-2 py-1 text-sm tabular-nums" />
                    <input value={ref} onChange={e => setRef(e.target.value)} aria-label="Transfer reference" placeholder="Transfer reference (optional)"
                      className="w-full rounded border border-gray-300 px-2 py-1 text-sm" />
                    <div className="flex gap-2">
                      <button type="button" disabled={busy === t.tripId} onClick={() => settle(t)} className="rounded bg-gray-900 text-white px-3 py-1 text-xs font-medium disabled:opacity-50">Record transfer</button>
                      <button type="button" onClick={() => setSettleFor(null)} className="text-xs text-gray-600 underline">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" disabled={!t.owner?.payout} title={t.owner?.payout ? "" : "They haven't added bank details yet"}
                    onClick={() => { setSettleFor(t.tripId); setAmount(String(t.money.outstanding)); setRef(""); }}
                    className="rounded bg-gray-900 text-white px-3 py-1.5 text-xs font-medium disabled:opacity-40">
                    Mark {naira(t.money.outstanding)} as settled
                  </button>
                ))}
                {t.money.collected > 0 && (t.cancelled || t.refundRequests > 0) && (
                  <button type="button" disabled={busy === t.tripId} onClick={() => refundAll(t)}
                    className="rounded bg-amber-600 text-white px-3 py-1.5 text-xs font-medium disabled:opacity-50">
                    {t.cancelled ? "Refund everyone who paid" : "Refund all who asked"}
                  </button>
                )}
                {editFor === t.tripId ? (
                  <div className="space-y-1.5 max-w-[16rem] text-xs">
                    <label className="block">Name<input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm" /></label>
                    <label className="block">Group size<input value={form.squadSize} inputMode="numeric" onChange={e => setForm(f => ({ ...f, squadSize: e.target.value }))} className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm tabular-nums" /></label>
                    <label className="block">Date<input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm" /></label>
                    <div className="flex gap-2">
                      <button type="button" disabled={busy === t.tripId} onClick={() => saveEdit(t)} className="rounded bg-gray-900 text-white px-3 py-1 font-medium disabled:opacity-50">Save</button>
                      <button type="button" onClick={() => setEditFor(null)} className="text-gray-600 underline">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" onClick={() => { setEditFor(t.tripId); setForm({ title: t.name, squadSize: String(t.squadSize || ""), date: t.date || "" }); }}
                    className="rounded border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-800 text-left">Edit trip</button>
                )}
                {!t.cancelled && (
                  <button type="button" disabled={busy === t.tripId} onClick={() => cancel(t)} className="text-xs text-red-700 underline text-left">Cancel this trip</button>
                )}
                <button type="button" disabled={busy === t.tripId} onClick={() => remove(t)} className="text-xs text-red-700 underline text-left">Delete trip</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ReceivedSection({ adminKey }: { adminKey: string }) {
  const [data, setData] = useState<{ totals: { today: number; month: number; allTime: number }; payments: ReceivedPayment[] } | null>(null);
  const [err, setErr]   = useState("");
  const [q, setQ]       = useState("");

  const load = useCallback(() => {
    apiFetch<{ totals: { today: number; month: number; allTime: number }; payments: ReceivedPayment[] }>("/admin/payments", adminKey)
      .then(setData).catch(e => setErr(e.message));
  }, [adminKey]);
  useEffect(() => {
    load();
    const id = setInterval(load, 30_000); // new payments appear without a refresh
    return () => clearInterval(id);
  }, [load]);

  if (!data) return <div className="mx-auto max-w-6xl px-6 py-8 text-sm text-gray-400">{err || "Loading…"}</div>;
  const needle = q.trim().toLowerCase();
  const rows = needle
    ? data.payments.filter(p => [p.tripName, p.seller, p.traveller.name, p.traveller.email, p.reference].some(v => (v || "").toLowerCase().includes(needle)))
    : data.payments;
  const th = "text-left text-[11px] uppercase tracking-wide text-gray-500 font-medium px-4 py-2";
  const td = "px-4 py-2.5 text-sm text-gray-800 align-top";

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-5">
      <div className="grid grid-cols-3 gap-3">
        {[{ label: "Today", v: data.totals.today }, { label: "This month", v: data.totals.month }, { label: "All time", v: data.totals.allTime }].map(t => (
          <div key={t.label} className="bg-white border border-gray-200 rounded-xl p-4">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-xl font-semibold text-gray-900 tabular-nums">{naira(t.v)}</div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-gray-600">Recorded automatically when Paystack confirms a payment. Settlements to your bank are net of Paystack's fees.</p>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search trip, traveller, reference"
          className="text-sm border border-gray-300 rounded-lg px-3 py-2 w-64 shrink-0" />
      </div>
      {err && <div className="text-sm text-red-600">{err}</div>}
      <div className="bg-white border border-gray-200 rounded-xl overflow-x-auto">
        <table className="w-full min-w-[760px]">
          <thead className="border-b border-gray-200">
            <tr><th className={th}>When</th><th className={th}>Traveller</th><th className={th}>Trip</th><th className={th}>What</th><th className={`${th} text-right`}>Amount</th><th className={th}>Reference</th></tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td className={`${td} text-gray-500`} colSpan={6}>No payments yet.</td></tr>}
            {rows.map(p => (
              <tr key={p.id} className="border-t border-gray-100">
                <td className={`${td} whitespace-nowrap text-gray-600`}>{new Date(p.at * 1000).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                <td className={td}><div>{p.traveller.name || "—"}</div><div className="text-xs text-gray-500">{p.traveller.email}</div></td>
                <td className={td}><a href={`/plan/${p.tripId}`} target="_blank" rel="noreferrer" className="underline">{p.tripName}</a><div className="text-xs text-gray-500">{p.seller}</div></td>
                <td className={td}>{p.what}</td>
                <td className={`${td} text-right tabular-nums font-medium`}>{naira(p.amount)}</td>
                <td className={`${td} font-mono text-[11px] text-gray-500`}>{p.reference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── "Karije books it" requests ───────────────────────────────────────────────

type BookingRequest = {
  tripId: string; destination: string | null; origin: string | null; days: number | null; squadSize: number | null;
  date: string | null; planEstimate: number | null; hotel: string | null; transport: string | null;
  organiser: { name: string | null; email: string | null; phone: string | null };
  status: "requested" | "quoted" | "accepted" | "declined" | null; price: number | null; payBy: string | null;
  note: string | null; requestedAt: number | null; joined: number; collected: number;
};

/** Friend trips whose organiser asked Karije to book them: quote a price, or decline. */
function BookingsSection({ adminKey }: { adminKey: string }) {
  const [trips, setTrips] = useState<BookingRequest[] | null>(null);
  const [err, setErr]     = useState("");
  const [open, setOpen]   = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [payBy, setPayBy] = useState("");
  const [note, setNote]   = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<{ trips: BookingRequest[] }>("/admin/managed", adminKey)
      .then(d => setTrips(d.trips))
      .catch(e => setErr(e.message));
  }, [adminKey]);
  useEffect(load, [load]);

  async function act(tripId: string, kind: "quote" | "decline") {
    setSaving(true); setErr("");
    try {
      await apiFetch(`/admin/managed/${tripId}/${kind}`, adminKey, {
        method: "POST",
        body: JSON.stringify(kind === "quote" ? { pricePerPerson: Number(price.replace(/[^\d]/g, "")), payBy, note } : { note }),
      });
      setOpen(null); setPrice(""); setPayBy(""); setNote("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save that.");
    } finally {
      setSaving(false);
    }
  }

  if (!trips) return <div className="mx-auto max-w-4xl px-6 py-8 text-sm text-gray-400">{err || "Loading…"}</div>;
  const badge: Record<string, string> = {
    requested: "bg-amber-100 text-amber-800", quoted: "bg-blue-100 text-blue-800",
    accepted: "bg-green-100 text-green-800", declined: "bg-gray-100 text-gray-600",
  };

  return (
    <div className="mx-auto max-w-4xl px-6 py-8 space-y-5">
      <div className="bg-white border border-gray-200 rounded-xl p-5">
        <h2 className="text-lg font-semibold text-gray-900">Karije books it</h2>
        <p className="text-sm text-gray-600 mt-1">
          Friend trips whose organiser asked Karije to book and run them. Quote a price per person (your margin included)
          and a pay-by date; the organiser accepts, then friends pay Karije. Book the suppliers yourself and record
          payouts to them in Money.
        </p>
      </div>
      {err && <div className="text-sm text-red-600">{err}</div>}
      {trips.length === 0 && <div className="text-sm text-gray-500 px-1">No requests yet.</div>}
      {trips.map(t => (
        <div key={t.tripId} className="bg-white border border-gray-200 rounded-xl p-4 space-y-2">
          <div className="flex items-start gap-3">
            <span className={`shrink-0 text-[11px] font-semibold uppercase px-2 py-0.5 rounded ${badge[t.status || "declined"]}`}>{t.status}</span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-gray-900">
                {t.origin ? `${t.origin} → ` : ""}{t.destination || "Trip"} · {t.days ?? "?"} days · {t.squadSize ?? "?"} people{t.date ? ` · ${t.date}` : ""}
              </div>
              <div className="text-xs text-gray-600 mt-0.5">
                Organiser: {[t.organiser.name, t.organiser.email, t.organiser.phone].filter(Boolean).join(" · ") || "—"}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">
                Plan estimate {t.planEstimate ? naira(t.planEstimate) : "—"} per person{t.hotel ? ` · ${t.hotel}` : ""}{t.transport ? ` · ${t.transport}` : ""}
                {" · "}<a href={`/plan/${t.tripId}`} target="_blank" rel="noreferrer" className="underline">open plan</a>
              </div>
              {t.price != null && (
                <div className="text-xs text-gray-700 mt-1">
                  Quoted {naira(t.price)} per person, pay by {t.payBy}{t.note ? ` — ${t.note}` : ""} · {t.joined} joined · {naira(t.collected)} collected
                </div>
              )}
            </div>
            {(t.status === "requested" || t.status === "quoted") && open !== t.tripId && (
              <button onClick={() => { setOpen(t.tripId); setPrice(t.price ? String(t.price) : ""); setPayBy(t.payBy || ""); setNote(t.note || ""); }}
                className="shrink-0 text-xs font-medium px-3 py-1.5 rounded-lg border border-gray-300 hover:border-gray-500">
                {t.status === "quoted" ? "Change quote" : "Quote"}
              </button>
            )}
          </div>
          {open === t.tripId && (
            <div className="grid sm:grid-cols-3 gap-2 pt-1">
              <input value={price} onChange={e => setPrice(e.target.value)} inputMode="numeric" placeholder="Price per person (₦)"
                className="text-sm border border-gray-300 rounded-lg px-3 py-2" />
              <input type="date" value={payBy} onChange={e => setPayBy(e.target.value)}
                className="text-sm border border-gray-300 rounded-lg px-3 py-2" />
              <input value={note} onChange={e => setNote(e.target.value)} placeholder="Note to organiser (optional)"
                className="text-sm border border-gray-300 rounded-lg px-3 py-2" />
              <div className="sm:col-span-3 flex flex-wrap gap-2">
                <button onClick={() => act(t.tripId, "quote")} disabled={saving || !price || !payBy}
                  className="text-sm font-medium px-4 py-2 rounded-lg bg-gray-900 text-white disabled:opacity-50">{saving ? "Saving…" : "Send quote"}</button>
                <button onClick={() => act(t.tripId, "decline")} disabled={saving}
                  className="text-sm px-4 py-2 rounded-lg border border-gray-300">Decline</button>
                <button onClick={() => setOpen(null)} className="text-sm px-3 py-2 text-gray-600">Cancel</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ── Risk flags ───────────────────────────────────────────────────────────────

type RiskFlag = {
  id: string; type: string; level: "high" | "medium"; tripId: string | null; at: number | null;
  summary: string; detail: string;
  review: { status: "cleared" | "escalated" | "reported"; note: string; reviewer: string | null; at: number } | null;
};

const RISK_LABEL: Record<string, string> = {
  large_payment: "Large payment",
  rapid_bookings: "Many bookings, short time",
  many_places_one_payer: "Many places, one contact",
  payout_change_after_paid: "Payout account changed",
  unverified_supplier_paid: "Unverified supplier paid",
};

/** Flags from docs/AML_RISK_POLICY.md: high before any payout, medium within 2 business days. */
type CommunityReport = {
  kind: "post" | "message" | "status" | "user"; id: string; reports: number; reasons: string[]; details: string | null;
  firstAt: number; lastAt: number; content: { title?: string; body?: string; text?: string } | null;
  user: { id: string; name: string | null; handle: string | null; email: string; banned: boolean; joinedAt: number; priorRemovals: number } | null;
};

/** Reports from the community side. Three reports hide something until it's dealt with here. */
function CommunitySection({ adminKey }: { adminKey: string }) {
  const [reports, setReports] = useState<CommunityReport[] | null>(null);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    apiFetch<{ reports: CommunityReport[]; stats: Record<string, number> }>("/admin/community/reports", adminKey)
      .then(d => { setReports(d.reports); setStats(d.stats || {}); })
      .catch(e => setErr(e.message));
  }, [adminKey]);
  useEffect(load, [load]);
  async function act(r: CommunityReport, action: "dismiss" | "remove" | "ban") {
    if (action === "ban" && !window.confirm(`Ban ${r.user?.handle || r.user?.email}? Their plans and status come down and they can't post again.`)) return;
    try {
      await apiFetch(`/admin/community/reports/${r.kind}/${encodeURIComponent(r.id)}`, adminKey, { method: "POST", body: JSON.stringify({ action }) });
      load();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't do that."); }
  }
  const date = (t: number) => new Date(t * 1000).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  return (
    <div className="mx-auto max-w-4xl px-6 py-8 space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {[["profiles", "Public profiles"], ["open_plans", "Open plans"], ["statuses", "On the wall"], ["messages_24h", "Messages (24h)"], ["banned", "Banned"]].map(([k, l]) => (
          <div key={k} className="rounded-xl border border-gray-200 bg-white p-4"><div className="text-2xl font-semibold">{stats[k] ?? 0}</div><div className="text-xs text-gray-500">{l}</div></div>
        ))}
      </div>
      {err && <p className="text-sm text-red-600">{err}</p>}
      <h2 className="text-lg font-semibold">Open reports</h2>
      {reports?.length === 0 && <p className="text-sm text-gray-500">Nothing to review. 🎉</p>}
      <ul className="space-y-3">
        {reports?.map(r => (
          <li key={`${r.kind}:${r.id}`} className="rounded-xl border border-gray-200 bg-white p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded bg-gray-900 text-white px-2 py-0.5 uppercase">{r.kind}</span>
              <span className={`rounded px-2 py-0.5 ${r.reports >= 3 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{r.reports} report{r.reports === 1 ? "" : "s"}{r.reports >= 3 ? " · hidden" : ""}</span>
              {r.reasons.map(x => <span key={x} className="rounded bg-gray-100 px-2 py-0.5">{x}</span>)}
              <span className="text-gray-400 ml-auto">{date(r.lastAt)}</span>
            </div>
            <div className="text-sm">
              {r.content?.title && <div className="font-semibold">{r.content.title}</div>}
              {(r.content?.body || r.content?.text) && <div className="whitespace-pre-wrap">{r.content.body || r.content.text}</div>}
              {!r.content && <div className="text-gray-400">(content already gone)</div>}
            </div>
            {r.details && <div className="text-xs text-gray-500">Reporter notes: {r.details}</div>}
            {r.user && (
              <div className="text-xs text-gray-600">
                By {r.user.name || "—"} {r.user.handle ? `@${r.user.handle}` : ""} · {r.user.email} · joined {date(r.user.joinedAt)}
                {r.user.priorRemovals > 0 && <span className="text-red-600"> · {r.user.priorRemovals} earlier removal{r.user.priorRemovals === 1 ? "" : "s"}</span>}
                {r.user.banned && <span className="text-red-600"> · banned</span>}
              </div>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button onClick={() => act(r, "dismiss")} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm">Dismiss</button>
              {r.kind !== "user" && <button onClick={() => act(r, "remove")} className="rounded-lg bg-gray-900 text-white px-3 py-1.5 text-sm">Remove it</button>}
              {r.user && !r.user.banned && <button onClick={() => act(r, "ban")} className="rounded-lg bg-red-600 text-white px-3 py-1.5 text-sm">Remove and ban</button>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RiskSection({ adminKey }: { adminKey: string }) {
  const [flags, setFlags]   = useState<RiskFlag[] | null>(null);
  const [limit, setLimit]   = useState(0);
  const [err, setErr]       = useState("");
  const [show, setShow]     = useState<"open" | "all">("open");
  const [open, setOpen]     = useState<string | null>(null);
  const [status, setStatus] = useState<"cleared" | "escalated" | "reported">("cleared");
  const [note, setNote]     = useState("");
  const [reviewer, setReviewer] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    apiFetch<{ flags: RiskFlag[]; thresholds: { largePayment: number } }>("/admin/risk/flags", adminKey)
      .then(d => { setFlags(d.flags); setLimit(d.thresholds.largePayment); })
      .catch(e => setErr(e.message));
  }, [adminKey]);
  useEffect(load, [load]);

  async function save(id: string) {
    setSaving(true); setErr("");
    try {
      const d = await apiFetch<{ flags: RiskFlag[] }>(`/admin/risk/flags/${encodeURIComponent(id)}/review`, adminKey, {
        method: "POST", body: JSON.stringify({ status, note, reviewer }),
      });
      setFlags(d.flags); setOpen(null); setNote("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save the review.");
    } finally {
      setSaving(false);
    }
  }

  if (!flags) return <div className="mx-auto max-w-4xl px-6 py-8 text-sm text-gray-400">{err || "Loading…"}</div>;
  const openFlags = flags.filter(f => !f.review);
  const list = show === "open" ? openFlags : flags;
  const date = (t: number | null) => t ? new Date(t * 1000).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "";

  return (
    <div className="mx-auto max-w-4xl px-6 py-8 space-y-5">
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-2">
        <h2 className="text-lg font-semibold text-gray-900">Risk flags</h2>
        <p className="text-sm text-gray-600">
          Activity the AML risk policy says someone must look at. <strong>High</strong>: review before paying anything out on that trip.
          <strong> Medium</strong>: review within 2 business days. Large-payment threshold: {naira(limit)}.
        </p>
        <div className="flex gap-2 pt-1">
          {(["open", "all"] as const).map(s => (
            <button key={s} onClick={() => setShow(s)}
              className={`text-xs font-medium px-3 py-1.5 rounded-full border ${show === s ? "bg-gray-900 text-white border-gray-900" : "border-gray-300 text-gray-700"}`}>
              {s === "open" ? `To review (${openFlags.length})` : `All (${flags.length})`}
            </button>
          ))}
        </div>
      </div>

      {err && <div className="text-sm text-red-600">{err}</div>}
      {list.length === 0 && <div className="text-sm text-gray-500 px-1">Nothing to review.</div>}

      <div className="space-y-3">
        {list.map(f => (
          <div key={f.id} className="bg-white border border-gray-200 rounded-xl p-4 space-y-2">
            <div className="flex items-start gap-3">
              <span className={`shrink-0 text-[11px] font-semibold uppercase px-2 py-0.5 rounded ${f.level === "high" ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-800"}`}>{f.level}</span>
              <div className="min-w-0 flex-1">
                <div className="text-xs text-gray-500">{RISK_LABEL[f.type] || f.type}{f.at ? ` · ${date(f.at)}` : ""}{f.tripId ? ` · trip ${f.tripId.slice(0, 8)}` : ""}</div>
                <div className="text-sm font-medium text-gray-900">{f.summary}</div>
                <div className="text-xs text-gray-600 mt-0.5 break-words">{f.detail}</div>
              </div>
              {!f.review && open !== f.id && (
                <button onClick={() => { setOpen(f.id); setStatus("cleared"); setNote(""); }}
                  className="shrink-0 text-xs font-medium px-3 py-1.5 rounded-lg border border-gray-300 hover:border-gray-500">Review</button>
              )}
            </div>
            {f.review && (
              <div className="text-xs text-gray-600 bg-gray-50 rounded-lg px-3 py-2">
                <span className="font-semibold capitalize">{f.review.status}</span>
                {f.review.reviewer ? ` by ${f.review.reviewer}` : ""} · {date(f.review.at)} — {f.review.note}
              </div>
            )}
            {open === f.id && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  {(["cleared", "escalated", "reported"] as const).map(s => (
                    <button key={s} onClick={() => setStatus(s)}
                      className={`text-xs px-3 py-1.5 rounded-full border capitalize ${status === s ? "bg-gray-900 text-white border-gray-900" : "border-gray-300 text-gray-700"}`}>
                      {s === "reported" ? "Reported to NFIU" : s}
                    </button>
                  ))}
                </div>
                <textarea value={note} onChange={e => setNote(e.target.value)} rows={3}
                  placeholder="What you checked and why you decided this"
                  className="w-full text-sm border border-gray-300 rounded-lg px-3 py-2" />
                <div className="flex gap-2">
                  <input value={reviewer} onChange={e => setReviewer(e.target.value)} placeholder="Your name"
                    className="flex-1 text-sm border border-gray-300 rounded-lg px-3 py-2" />
                  <button onClick={() => save(f.id)} disabled={saving || !note.trim()}
                    className="text-sm font-medium px-4 py-2 rounded-lg bg-gray-900 text-white disabled:opacity-50">{saving ? "Saving…" : "Save review"}</button>
                  <button onClick={() => setOpen(null)} className="text-sm px-3 py-2 text-gray-600">Cancel</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function RevenueSection({ adminKey }: { adminKey: string }) {
  const [data, setData]    = useState<RevenueReport | null>(null);
  const [err, setErr]      = useState("");
  const [loading, setLoad] = useState(true);
  const [subFilter, setSubFilter] = useState<SubStatus | "all">("all");
  const [showCharges, setShowCharges] = useState(false);

  const load = useCallback(() => {
    setLoad(true);
    apiFetch<RevenueReport>("/admin/revenue", adminKey)
      .then(setData)
      .catch(e => setErr(e.message))
      .finally(() => setLoad(false));
  }, [adminKey]);

  useEffect(load, [load]);

  if (loading && !data) return <div className="mx-auto max-w-6xl px-6 py-8 text-sm text-gray-400">Loading…</div>;
  if (err) return <div className="mx-auto max-w-6xl px-6 py-8 text-sm text-red-600">{err}</div>;
  if (!data) return null;

  const agencies = data.subscriptions.agencies.filter(a => subFilter === "all" || a.status === subFilter);
  const th = "text-left text-[11px] uppercase tracking-wide text-gray-500 font-medium px-4 py-2";
  const td = "px-4 py-2.5 text-sm text-gray-800";

  return (
    <div className="mx-auto max-w-6xl px-6 py-8 space-y-6">
      {/* This month, by stream */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {[
          { label: "This month",        value: data.thisMonth.total,         hint: `${naira(data.allTime.total)} all time`, accent: true },
          { label: `Organiser fees (${data.feePercent ?? 2}%)`, value: data.thisMonth.organiserFees ?? 0, hint: `${naira(data.allTime.organiserFees ?? 0)} all time` },
          { label: "Pro subscriptions (old)", value: data.thisMonth.subscriptions, hint: `${naira(data.allTime.subscriptions)} all time` },
          { label: "AI plan packs",     value: data.thisMonth.aiPlans,       hint: `${naira(data.allTime.aiPlans)} all time` },
        ].map(s => (
          <div key={s.label} className={`rounded-xl border p-4 ${s.accent ? "border-green-300 bg-green-50" : "border-gray-200 bg-white"}`}>
            <div className="text-[11px] uppercase tracking-wide text-gray-500">{s.label}</div>
            <div className="text-xl font-semibold text-gray-900 mt-1 tabular-nums">{naira(s.value)}</div>
            <div className="text-[11px] text-gray-400 mt-0.5">{s.hint}</div>
          </div>
        ))}
      </div>

      {/* Month by month */}
      <RevenueCard title="Month by month" right={<button onClick={load} className="text-xs text-gray-500 hover:text-gray-800">Refresh</button>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px]">
            <thead className="bg-gray-50/60">
              <tr><th className={th}>Month</th><th className={th}>Organiser fees</th><th className={th}>Subscriptions</th><th className={th}>AI packs</th><th className={th}>Total</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {[...data.monthly].reverse().map(m => (
                <tr key={m.month}>
                  <td className={td}>{fmtMonth(m.month)}</td>
                  <td className={`${td} tabular-nums`}>{naira(m.organiserFees ?? 0)}</td>
                  <td className={`${td} tabular-nums`}>{naira(m.subscriptions)}</td>
                  <td className={`${td} tabular-nums`}>{naira(m.aiPlans)}</td>
                  <td className={`${td} tabular-nums font-semibold`}>{naira(m.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </RevenueCard>

      {/* Subscriptions */}
      <RevenueCard
        title="Pro subscriptions"
        right={
          <div className="flex flex-wrap gap-1.5">
            {(["all", "active", "past_due", "suspended", "exempt"] as const).map(f => (
              <button
                key={f}
                onClick={() => setSubFilter(f)}
                className={`text-xs px-2.5 py-1 rounded-full border transition ${subFilter === f ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"}`}
              >
                {f === "all" ? `All (${data.subscriptions.agencies.length})` : `${SUB_LABEL[f]} (${data.subscriptions.counts[f] ?? 0})`}
              </button>
            ))}
          </div>
        }
      >
        {agencies.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-gray-400">No agencies here.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px]">
              <thead className="bg-gray-50/60">
                <tr><th className={th}>Agency</th><th className={th}>Status</th><th className={th}>Total paid</th><th className={th}>Last paid</th><th className={th}>Next charge</th><th className={th}>Failed tries</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {agencies.map(a => (
                  <tr key={a.id}>
                    <td className={td}>
                      <div className="font-medium text-gray-900">{a.agency_name}</div>
                      {a.email && <div className="text-xs text-gray-400">{a.email}</div>}
                    </td>
                    <td className={td}>
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${SUB_BADGE[a.status] || SUB_BADGE.exempt}`}>{SUB_LABEL[a.status] || a.status}</span>
                    </td>
                    <td className={`${td} tabular-nums`}>{naira(a.total_paid)}</td>
                    <td className={td}>{fmtDay(a.last_paid_at)}</td>
                    <td className={td}>{a.status === "exempt" ? "—" : fmtDay(a.next_charge_at)}</td>
                    <td className={`${td} tabular-nums ${a.failed_attempts > 0 ? "text-amber-700 font-medium" : ""}`}>{a.failed_attempts}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="border-t border-gray-100">
          <button onClick={() => setShowCharges(v => !v)} className="w-full px-4 py-2.5 text-left text-xs text-gray-500 hover:text-gray-800">
            {showCharges ? "▲ Hide" : "▼ Show"} charge history ({data.subscriptions.charges.length})
          </button>
          {showCharges && (
            data.subscriptions.charges.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-gray-400">No charges yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px]">
                  <thead className="bg-gray-50/60">
                    <tr><th className={th}>Date</th><th className={th}>Agency</th><th className={th}>Amount</th><th className={th}>Result</th><th className={th}>Reference</th></tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.subscriptions.charges.map(c => (
                      <tr key={c.id}>
                        <td className={td}>{fmtDay(c.created_at)}</td>
                        <td className={td}>{c.agency_name || "—"}</td>
                        <td className={`${td} tabular-nums`}>{naira(c.amount)}</td>
                        <td className={`${td} ${c.status === "success" ? "text-green-700" : "text-red-600"}`}>{c.status === "success" ? "Paid" : "Failed"}</td>
                        <td className={`${td} text-xs text-gray-400 font-mono`}>{c.reference}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}
        </div>
      </RevenueCard>

      {/* AI plans */}
      <RevenueCard title="AI plan packs — ₦500 for 3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-4">
          {[
            { label: "Packs sold",     value: String(data.aiPlans.packs) },
            { label: "Revenue",        value: naira(data.aiPlans.revenue) },
            { label: "Paid plans used", value: `${data.aiPlans.plansGenerated.credit} of ${data.aiPlans.creditsSold}` },
            { label: "Free / Pro plans", value: `${data.aiPlans.plansGenerated.free} / ${data.aiPlans.plansGenerated.pro}` },
          ].map(s => (
            <div key={s.label} className="rounded-lg border border-gray-200 p-3">
              <div className="text-[11px] uppercase tracking-wide text-gray-500">{s.label}</div>
              <div className="text-lg font-semibold text-gray-900 mt-0.5 tabular-nums">{s.value}</div>
            </div>
          ))}
        </div>
        {data.aiPlans.purchases.length > 0 && (
          <div className="overflow-x-auto border-t border-gray-100">
            <table className="w-full min-w-[520px]">
              <thead className="bg-gray-50/60">
                <tr><th className={th}>Date</th><th className={th}>Buyer</th><th className={th}>Amount</th><th className={th}>Plans</th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.aiPlans.purchases.map(p => (
                  <tr key={p.id}>
                    <td className={td}>{fmtDay(p.created_at)}</td>
                    <td className={td}>{p.email || "—"}</td>
                    <td className={`${td} tabular-nums`}>{naira(p.amount)}</td>
                    <td className={`${td} tabular-nums`}>{p.credits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </RevenueCard>
    </div>
  );
}

function TripMoneyDetail({ tripId, adminKey, onChange }: {
  tripId: string; adminKey: string; onChange: () => void;
}) {
  const [data, setData] = useState<(MoneyTrip & { payouts: Payout[] }) | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote]     = useState("");
  const [busy, setBusy]     = useState(false);
  const [err, setErr]       = useState("");

  const load = useCallback(() => {
    apiFetch<MoneyTrip & { payouts: Payout[] }>(`/admin/money/${tripId}`, adminKey)
      .then(setData)
      .catch(e => setErr(e.message));
  }, [tripId, adminKey]);

  useEffect(load, [load]);

  async function recordPayout() {
    setBusy(true); setErr("");
    try {
      await apiFetch(`/admin/money/${tripId}/payout`, adminKey, {
        method: "POST",
        body: JSON.stringify({ amount: Number(amount), note: note || null }),
      });
      setAmount(""); setNote("");
      load(); onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not record that payout.");
    } finally { setBusy(false); }
  }

  if (!data) return <div className="px-4 pb-4 text-xs text-gray-400">Loading…</div>;

  return (
    <div className="border-t border-gray-100 p-4 space-y-4 bg-gray-50/60">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
        {[
          ["Collected", data.collected],
          ["Karije's fee", data.karijeFee ?? 0],
          ["Due to organiser", data.dueToOrganiser],
          ["Already paid out", data.paidOut],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <div className="text-[11px] text-gray-500">{label}</div>
            <div className="tabular-nums font-medium text-gray-900">{naira(Number(value))}</div>
          </div>
        ))}
      </div>

      {/* Record a release */}
      {data.outstanding > 0 && (
        <div className={`bg-white border rounded-lg p-3 ${data.readyToDisburse ? "border-green-300" : "border-gray-200"}`}>
          <div className={`text-xs font-medium mb-1 ${data.readyToDisburse ? "text-green-700" : "text-gray-700"}`}>
            {data.readyToDisburse
              ? `✓ All ${data.squadSize} seats paid — ready to release ${naira(data.outstanding)}`
              : `Still collecting — ${data.paidCount}/${data.squadSize || "?"} paid`}
          </div>
          {data.payoutAccount && (
            <div className="text-[11px] text-gray-500 mb-2">
              Pay to: <span className="font-medium text-gray-700">{data.payoutAccount.accountName}</span>
              {" "}· {data.payoutAccount.accountNo}
              {data.payoutAccount.bankCode ? ` (${data.payoutAccount.bankCode})` : ""}
            </div>
          )}
          {!data.payoutAccount && (
            <div className="text-[11px] text-amber-600 mb-2">
              No payout account on file yet — the agency needs to add one under Pro → Settings.
            </div>
          )}
          <div className="text-xs font-medium text-gray-700 mb-2">
            Record a payout — {naira(data.outstanding)} outstanding
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="number" min={1} max={data.outstanding} value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder="Amount"
              className="w-28 border border-gray-200 rounded px-2 py-1.5 text-sm text-gray-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-green-600/30"
            />
            <input
              value={note} onChange={e => setNote(e.target.value)}
              placeholder="What for? e.g. bus deposit"
              className="flex-1 min-w-[10rem] border border-gray-200 rounded px-2 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-600/30"
            />
            <button
              onClick={recordPayout}
              disabled={busy || !amount}
              className="px-4 py-1.5 bg-gray-900 text-white rounded text-sm hover:bg-gray-700 disabled:opacity-40"
            >
              {busy ? "Saving…" : "Record"}
            </button>
            <button
              onClick={() => setAmount(String(data.outstanding))}
              className="px-3 py-1.5 border border-gray-200 rounded text-xs text-gray-600 hover:border-gray-400"
            >
              Pay all
            </button>
          </div>
          <p className="text-[11px] text-gray-400 mt-2">
            Make the transfer in your bank first, then record it here.
          </p>
          {err && <p className="text-xs text-red-600 mt-2">{err}</p>}
        </div>
      )}

      {data.payouts.length > 0 && (
        <div>
          <div className="text-[11px] uppercase tracking-wide text-gray-500 mb-1.5">Payout history</div>
          <ul className="space-y-1">
            {data.payouts.map(p => (
              <li key={p.id} className="flex items-center gap-3 text-xs bg-white border border-gray-100 rounded px-3 py-2">
                <span className="tabular-nums font-medium text-gray-900">{naira(p.amount)}</span>
                <span className="flex-1 text-gray-500 truncate">{p.note || "—"}</span>
                <span className="text-gray-400">
                  {p.paid_at ? new Date(p.paid_at * 1000).toLocaleDateString() : "pending"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// ── Agencies section (verified onboarding) ──────────────────────────────────────

type Agent = {
  id: string;
  agency_name: string;
  email: string | null;
  phone: string;
  wa_number: string | null;
  tagline: string | null;
  verification_status: "pending" | "verified" | "rejected";
  nin: string | null;
  id_document_image_id: string | null;
  business_doc_image_id: string | null;
  social_links: string | null;
  verified_at: number | null;
  created_at: number;
  subscription_status: "exempt" | "active" | "past_due" | "suspended";
  subscription_next_charge_at: number | null;
  subscription_failed_attempts: number;
};

const SUBSCRIPTION_STATUS_STYLE: Record<Agent["subscription_status"], string> = {
  exempt:    "bg-gray-50 text-gray-600 border-gray-200",
  active:    "bg-green-50 text-green-700 border-green-200",
  past_due:  "bg-amber-50 text-amber-700 border-amber-200",
  suspended: "bg-red-50 text-red-700 border-red-200",
};

const STATUS_STYLE: Record<Agent["verification_status"], string> = {
  pending:  "bg-amber-50 text-amber-700 border-amber-200",
  verified: "bg-green-50 text-green-700 border-green-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
};

function AgentsSection({ adminKey }: { adminKey: string }) {
  const [agents, setAgents]   = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr]         = useState("");
  const [open, setOpen]       = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    apiFetch<{ agents: Agent[] }>("/admin/agents", adminKey)
      .then(d => setAgents(d.agents))
      .catch(e => setErr(e.message))
      .finally(() => setLoading(false));
  }, [adminKey]);

  useEffect(load, [load]);

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Agencies</h2>
          <p className="text-xs text-gray-500 mt-0.5">
            Create the login yourself and hand it over — no email-verification step needed.
            An agency's trips only show up publicly once it's verified.
          </p>
        </div>
        <button
          onClick={() => setCreating(v => !v)}
          className="px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-700"
        >
          {creating ? "Cancel" : "+ New agency"}
        </button>
      </div>

      {creating && (
        <NewAgentForm
          adminKey={adminKey}
          onCreated={() => { setCreating(false); load(); }}
        />
      )}

      {err && <p className="text-sm text-red-600 mb-4">{err}</p>}
      {loading && <p className="text-sm text-gray-400">Loading…</p>}

      {!loading && agents.length === 0 && !creating && (
        <div className="text-center py-16 text-gray-400">
          <div className="text-4xl mb-3">🧳</div>
          <p className="text-sm">No agencies yet. Create the first one above.</p>
        </div>
      )}

      <div className="space-y-2">
        {agents.map(a => (
          <div key={a.id} className="bg-white border border-gray-200 rounded-xl overflow-hidden">
            <button
              onClick={() => setOpen(open === a.id ? null : a.id)}
              className="w-full flex items-center gap-4 p-4 text-left hover:bg-gray-50 transition"
            >
              <div className="flex-1 min-w-0">
                <div className="font-medium text-gray-900 truncate">{a.agency_name}</div>
                <div className="text-xs text-gray-500 mt-0.5 truncate">
                  {a.email || "no login yet"} · {a.phone}
                </div>
              </div>
              <span className={`shrink-0 text-[11px] font-medium px-2 py-1 rounded-full border ${STATUS_STYLE[a.verification_status]}`}>
                {a.verification_status}
              </span>
              {a.subscription_status !== "exempt" && (
                <span className={`shrink-0 text-[11px] font-medium px-2 py-1 rounded-full border ${SUBSCRIPTION_STATUS_STYLE[a.subscription_status]}`}>
                  {a.subscription_status.replace("_", " ")}
                </span>
              )}
              <span className="text-gray-400 text-xs">{open === a.id ? "▲" : "▼"}</span>
            </button>

            {open === a.id && (
              <AgentDetail agent={a} adminKey={adminKey} onChange={load} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function NewAgentForm({ adminKey, onCreated }: { adminKey: string; onCreated: () => void }) {
  const [form, setForm] = useState({ agencyName: "", email: "", phone: "", password: "", tagline: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr]   = useState("");
  const [credentials, setCredentials] = useState<{ email: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const set = (k: keyof typeof form, v: string) => setForm(f => ({ ...f, [k]: v }));

  function genPassword() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    let out = "";
    for (let i = 0; i < 12; i++) out += chars[Math.floor(Math.random() * chars.length)];
    set("password", out);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const res = await apiFetch<{ ok: boolean; credentials: { email: string; password: string } }>(
        "/admin/agents", adminKey,
        { method: "POST", body: JSON.stringify(form) },
      );
      setCredentials(res.credentials);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not create that agency.");
    } finally { setBusy(false); }
  }

  if (credentials) {
    const text = `Email: ${credentials.email}\nPassword: ${credentials.password}\nSign in at: /pro/login`;
    return (
      <div className="bg-green-50 border border-green-200 rounded-xl p-5 mb-6">
        <div className="font-medium text-green-900 mb-1">Account created — this password is shown once</div>
        <p className="text-xs text-green-800 mb-3">Copy this now and send it to the agency. It can't be retrieved again after you leave this page.</p>
        <pre className="bg-white border border-green-200 rounded-lg p-3 text-xs text-gray-900 whitespace-pre-wrap mb-3">{text}</pre>
        <div className="flex gap-2">
          <button
            onClick={() => { navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
            className="px-3 py-1.5 bg-gray-900 text-white rounded text-xs font-medium hover:bg-gray-700"
          >
            {copied ? "Copied ✓" : "Copy"}
          </button>
          <button onClick={onCreated} className="px-3 py-1.5 border border-gray-300 rounded text-xs text-gray-600 hover:border-gray-500">
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="bg-white border border-gray-200 rounded-xl p-5 mb-6 space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <input required value={form.agencyName} onChange={e => set("agencyName", e.target.value)}
          placeholder="Agency name" className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600/30" />
        <input required type="tel" value={form.phone} onChange={e => set("phone", e.target.value)}
          placeholder="Phone (+234...)" className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600/30" />
        <input required type="email" value={form.email} onChange={e => set("email", e.target.value)}
          placeholder="Login email" className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600/30" />
        <div className="flex gap-2">
          <input required minLength={8} value={form.password} onChange={e => set("password", e.target.value)}
            placeholder="Password (8+ chars)" className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600/30" />
          <button type="button" onClick={genPassword} className="px-3 py-2 border border-gray-200 rounded-lg text-xs text-gray-600 hover:border-gray-400 whitespace-nowrap">
            Generate
          </button>
        </div>
        <input value={form.tagline} onChange={e => set("tagline", e.target.value)}
          placeholder="Tagline (optional)" className="sm:col-span-2 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600/30" />
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
      <button type="submit" disabled={busy} className="px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-700 disabled:opacity-40">
        {busy ? "Creating…" : "Create agency"}
      </button>
    </form>
  );
}

function AgentDetail({ agent, adminKey, onChange }: { agent: Agent; adminKey: string; onChange: () => void }) {
  const [nin, setNin]           = useState(agent.nin || "");
  const [instagram, setInstagram] = useState(() => {
    try { return JSON.parse(agent.social_links || "{}").instagram || ""; } catch { return ""; }
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr]   = useState("");
  const [note, setNote] = useState("");

  async function setStatus(status: Agent["verification_status"]) {
    setBusy(true); setErr("");
    try {
      await apiFetch(`/admin/agents/${agent.id}/verification`, adminKey, {
        method: "PUT",
        body: JSON.stringify({ status, nin, socialLinks: instagram ? { instagram } : undefined }),
      });
      onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not update verification.");
    } finally { setBusy(false); }
  }

  async function setSubscriptionStatus(status: Agent["subscription_status"]) {
    setBusy(true); setErr("");
    try {
      await apiFetch(`/admin/agents/${agent.id}/subscription`, adminKey, {
        method: "PUT",
        body: JSON.stringify({ status }),
      });
      onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not update billing status.");
    } finally { setBusy(false); }
  }

  async function uploadDoc(kind: "id" | "business", file: File | undefined) {
    if (!file) return;
    setBusy(true); setErr(""); setNote("");
    try {
      const blob = await shrinkImage(file);
      const res = await fetch(`${API}/admin/agents/${agent.id}/documents/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "image/jpeg", "X-Admin-Key": adminKey },
        body: blob,
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `Upload failed (${res.status})`);
      setNote(`${kind === "id" ? "ID photo" : "Business document"} uploaded.`);
      onChange();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed.");
    } finally { setBusy(false); }
  }

  return (
    <div className="border-t border-gray-100 p-4 space-y-4 bg-gray-50/60">
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>NIN</label>
          <input value={nin} onChange={e => setNin(e.target.value)} placeholder="11-digit NIN"
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600/30" />
        </div>
        <div>
          <label className={labelCls}>Instagram URL</label>
          <input value={instagram} onChange={e => setInstagram(e.target.value)} placeholder="https://instagram.com/..."
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-600/30" />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>ID or passport photo</label>
          <div className="flex items-center gap-2">
            <label className="px-3 py-1.5 bg-gray-800 text-white rounded text-xs font-medium cursor-pointer hover:bg-gray-700">
              {agent.id_document_image_id ? "Replace" : "Upload"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                onChange={e => { uploadDoc("id", e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {agent.id_document_image_id && <span className="text-xs text-green-700">✓ on file</span>}
          </div>
        </div>
        <div>
          <label className={labelCls}>Business registration doc</label>
          <div className="flex items-center gap-2">
            <label className="px-3 py-1.5 bg-gray-800 text-white rounded text-xs font-medium cursor-pointer hover:bg-gray-700">
              {agent.business_doc_image_id ? "Replace" : "Upload"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                onChange={e => { uploadDoc("business", e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            {agent.business_doc_image_id && <span className="text-xs text-green-700">✓ on file</span>}
          </div>
        </div>
      </div>

      {note && <p className="text-xs text-green-700">{note}</p>}
      {err && <p className="text-xs text-red-600">{err}</p>}

      {agent.verification_status !== "verified" && (
        <div className="rounded-lg bg-green-50 border border-green-200 p-3 flex flex-wrap items-center gap-3">
          <p className="text-xs text-green-900 flex-1 min-w-[200px]">
            You can verify this organiser yourself, with or without their NIN, ID or CAC on file. Verified organisers' listed trips show in Explore.
            {!agent.nin && !agent.id_document_image_id && !agent.business_doc_image_id ? " Nothing has been uploaded yet." : ""}
          </p>
          <button type="button" onClick={() => setStatus("verified")} disabled={busy}
            className="rounded-lg bg-green-700 text-white text-xs font-medium px-4 py-2 disabled:opacity-50">Verify now</button>
        </div>
      )}
      <div className="flex items-center gap-2 pt-2 border-t border-gray-200">
        <span className="text-xs text-gray-500 mr-1">Verification:</span>
        {(["pending", "verified", "rejected"] as const).map(s => (
          <button
            key={s}
            onClick={() => setStatus(s)}
            disabled={busy}
            className={`text-xs font-medium px-3 py-1.5 rounded-full border transition disabled:opacity-40 ${
              agent.verification_status === s ? STATUS_STYLE[s] : "border-gray-200 text-gray-500 hover:border-gray-400"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Billing — every agency lands on 'exempt' by default (nobody already
          onboarded gets surprise-billed); this is the grandfather-clause
          lever to flip one to 'active' when it's time to actually charge
          them, or manually reset a 'suspended' one. */}
      <div className="flex items-center gap-2 pt-2 border-t border-gray-200">
        <span className="text-xs text-gray-500 mr-1">Billing:</span>
        {(["exempt", "active", "past_due", "suspended"] as const).map(s => (
          <button
            key={s}
            onClick={() => setSubscriptionStatus(s)}
            disabled={busy}
            className={`text-xs font-medium px-3 py-1.5 rounded-full border transition disabled:opacity-40 ${
              agent.subscription_status === s ? SUBSCRIPTION_STATUS_STYLE[s] : "border-gray-200 text-gray-500 hover:border-gray-400"
            }`}
          >
            {s.replace("_", " ")}
          </button>
        ))}
        {agent.subscription_next_charge_at && (
          <span className="text-[11px] text-gray-400 ml-1">
            next charge {new Date(agent.subscription_next_charge_at * 1000).toLocaleDateString()}
          </span>
        )}
      </div>
    </div>
  );
}

// ── Attractions section ────────────────────────────────────────────────────────

type AttractionRow = {
  id: number;
  state: string;
  name: string;
  fee_min: number;
  fee_max: number;
  fee_note: string | null;
  imageUrl?: string | null;
  address?: string | null;
  phone?: string | null;
};

type StateCount = { state: string; total: number; unpriced: number };

/** Human-readable price summary for a row, matching what the AI planner sees. */
function feeSummary(a: Pick<AttractionRow, "fee_min" | "fee_max">) {
  if (a.fee_max <= 0 && a.fee_min <= 0) return "No price set";
  if (a.fee_min === a.fee_max) return `₦${a.fee_min.toLocaleString()}`;
  return `₦${a.fee_min.toLocaleString()}–₦${a.fee_max.toLocaleString()}`;
}

function AttractionsSection({ adminKey }: { adminKey: string }) {
  const [states,   setStates]   = useState<StateCount[]>([]);
  const [active,   setActive]   = useState("Lagos");
  const [rows,     setRows]     = useState<AttractionRow[]>([]);
  const [loading,  setLoading]  = useState(false);
  const [err,      setErr]      = useState("");
  const [dirty,    setDirty]    = useState<Set<number>>(new Set());
  const [savingId, setSavingId] = useState<number | null>(null);
  const [search,   setSearch]   = useState("");
  const [draft,    setDraft]    = useState({ name: "", fee_min: 0, fee_max: 0, fee_note: "" });
  const [addBusy,  setAddBusy]  = useState(false);

  const loadStates = useCallback(() => {
    apiFetch<{ states: StateCount[] }>("/admin/attractions/states", adminKey)
      .then(d => setStates(d.states))
      .catch(e => setErr(e.message));
  }, [adminKey]);

  useEffect(() => { loadStates(); }, [loadStates]);

  useEffect(() => {
    setLoading(true);
    setErr("");
    setDirty(new Set());
    apiFetch<{ attractions: AttractionRow[] }>(
      `/admin/attractions?state=${encodeURIComponent(active)}`, adminKey
    )
      .then(d => setRows(d.attractions))
      .catch(e => setErr(e.message))
      .finally(() => setLoading(false));
  }, [active, adminKey]);

  function edit(id: number, patch: Partial<AttractionRow>) {
    setRows(prev => prev.map(r => r.id === id ? { ...r, ...patch } : r));
    setDirty(prev => new Set(prev).add(id));
  }

  async function saveRow(row: AttractionRow) {
    setSavingId(row.id);
    try {
      const { attraction } = await apiFetch<{ ok: boolean; attraction: AttractionRow }>(
        `/admin/attractions/${row.id}`, adminKey,
        {
          method: "PUT",
          body: JSON.stringify({
            name:     row.name,
            fee_min:  row.fee_min,
            fee_max:  row.fee_max,
            fee_note: row.fee_note || null,
          }),
        }
      );
      setRows(prev => prev.map(r => r.id === row.id ? attraction : r));
      setDirty(prev => { const n = new Set(prev); n.delete(row.id); return n; });
      loadStates();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Save failed.");
    } finally {
      setSavingId(null);
    }
  }

  async function addRow(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.name.trim()) return;
    setAddBusy(true);
    try {
      const { attraction } = await apiFetch<{ ok: boolean; attraction: AttractionRow }>(
        "/admin/attractions", adminKey,
        {
          method: "POST",
          body: JSON.stringify({
            state:    active,
            name:     draft.name.trim(),
            fee_min:  draft.fee_min,
            fee_max:  draft.fee_max,
            fee_note: draft.fee_note || null,
          }),
        }
      );
      setRows(prev => [...prev, attraction].sort((a, b) => a.name.localeCompare(b.name)));
      setDraft({ name: "", fee_min: 0, fee_max: 0, fee_note: "" });
      loadStates();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Could not add attraction.");
    } finally {
      setAddBusy(false);
    }
  }

  async function removeRow(row: AttractionRow) {
    if (!confirm(`Delete "${row.name}" from ${row.state}? The AI planner will stop suggesting it.`)) return;
    try {
      await apiFetch(`/admin/attractions/${row.id}`, adminKey, { method: "DELETE" });
      setRows(prev => prev.filter(r => r.id !== row.id));
      loadStates();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Delete failed.");
    }
  }

  const activeCount = states.find(s => s.state === active);
  const visible = rows.filter(r =>
    !search || r.name.toLowerCase().includes(search.toLowerCase())
  );
  const cell = "border border-gray-200 rounded px-2 py-1.5 text-sm text-gray-900 bg-white focus:outline-none focus:ring-1 focus:ring-green-500/40";

  return (
    <div className="mx-auto max-w-6xl px-6 py-8">
      <div className="mb-6">
        <h2 className="font-semibold text-gray-900">Attraction prices</h2>
        <p className="text-sm text-gray-500 mt-1">
          These are the only venues the AI planner is allowed to suggest, and the prices it quotes.
          Research the real gate fee and correct it here — every plan for that state gets more accurate.
        </p>
      </div>

      {err && <p className="text-sm text-red-500 mb-4">{err}</p>}

      <div className="grid lg:grid-cols-[220px,1fr] gap-6 items-start">
        {/* State picker */}
        <aside className="border border-gray-200 rounded-xl bg-white overflow-hidden">
          <div className="px-3 py-2 border-b border-gray-100 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
            States · {states.length}
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            {states.map(s => (
              <button
                key={s.state}
                onClick={() => { setActive(s.state); setSearch(""); }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-left transition ${
                  active === s.state ? "bg-[#2F4A33] text-[#F7F1E7]" : "hover:bg-gray-50 text-gray-700"
                }`}
              >
                <span className="truncate">{s.state}</span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {s.unpriced > 0 && (
                    <span
                      title={`${s.unpriced} with no price set`}
                      className={`text-[10px] px-1.5 rounded-full font-medium ${
                        active === s.state ? "bg-[#F7F1E7]/20 text-[#F7F1E7]" : "bg-amber-100 text-amber-700"
                      }`}
                    >
                      {s.unpriced}
                    </span>
                  )}
                  <span className={`text-[10px] ${active === s.state ? "text-[#F7F1E7]/60" : "text-gray-400"}`}>
                    {s.total}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </aside>

        {/* Rows */}
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
            <div>
              <h3 className="font-semibold text-gray-900">{active}</h3>
              {activeCount && (
                <p className="text-xs text-gray-500">
                  {activeCount.total} attraction{activeCount.total === 1 ? "" : "s"}
                  {activeCount.unpriced > 0 && (
                    <span className="text-amber-600"> · {activeCount.unpriced} still need a price</span>
                  )}
                </p>
              )}
            </div>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={`Search ${active}…`}
              className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm text-gray-900 w-56 focus:outline-none focus:ring-2 focus:ring-green-600/30"
            />
          </div>

          {loading && <p className="text-sm text-gray-500">Loading…</p>}

          {!loading && (
            <div className="border border-gray-200 rounded-xl bg-white overflow-hidden">
              {/* Header */}
              <div className="hidden md:grid grid-cols-[40px,1fr,110px,110px,1fr,120px] gap-2 px-3 py-2 bg-gray-50 border-b border-gray-200 text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                <span></span>
                <span>Name</span>
                <span>Fee min (₦)</span>
                <span>Fee max (₦)</span>
                <span>Fee note</span>
                <span className="text-right">Actions</span>
              </div>

              {visible.map(row => {
                const isDirty = dirty.has(row.id);
                const unpriced = row.fee_min === 0 && row.fee_max === 0;
                return (
                  <div
                    key={row.id}
                    title={[row.address, row.phone].filter(Boolean).join(' · ') || undefined}
                    className={`grid md:grid-cols-[40px,1fr,110px,110px,1fr,120px] gap-2 px-3 py-2 border-b border-gray-100 last:border-0 items-center ${
                      isDirty ? "bg-amber-50/60" : unpriced ? "bg-amber-50/25" : ""
                    }`}
                  >
                    {row.imageUrl ? (
                      <img src={`${API}${row.imageUrl}`} alt="" className="w-9 h-9 rounded object-cover" onError={e => { (e.target as HTMLImageElement).style.visibility = "hidden"; }} />
                    ) : (
                      <span className="w-9 h-9 rounded bg-gray-100" />
                    )}
                    <input
                      value={row.name}
                      onChange={e => edit(row.id, { name: e.target.value })}
                      className={cell}
                    />
                    <input
                      type="number"
                      min={0}
                      value={row.fee_min}
                      onChange={e => edit(row.id, { fee_min: Number(e.target.value) })}
                      className={`${cell} tabular-nums`}
                    />
                    <input
                      type="number"
                      min={0}
                      value={row.fee_max}
                      onChange={e => edit(row.id, { fee_max: Number(e.target.value) })}
                      className={`${cell} tabular-nums`}
                    />
                    <input
                      value={row.fee_note || ""}
                      onChange={e => edit(row.id, { fee_note: e.target.value })}
                      placeholder={feeSummary(row)}
                      className={cell}
                    />
                    <div className="flex items-center justify-end gap-2">
                      {isDirty && (
                        <button
                          onClick={() => saveRow(row)}
                          disabled={savingId === row.id}
                          className="text-xs font-medium px-2.5 py-1 rounded bg-[#2F4A33] text-[#F7F1E7] hover:opacity-90 disabled:opacity-50 transition"
                        >
                          {savingId === row.id ? "Saving…" : "Save"}
                        </button>
                      )}
                      <button
                        onClick={() => removeRow(row)}
                        className="text-xs text-gray-300 hover:text-red-500 transition px-1"
                        aria-label={`Delete ${row.name}`}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}

              {visible.length === 0 && (
                <p className="px-3 py-8 text-center text-sm text-gray-400">
                  {search ? `Nothing in ${active} matching "${search}".` : `No attractions for ${active} yet.`}
                </p>
              )}

              {/* Add row */}
              <form
                onSubmit={addRow}
                className="grid md:grid-cols-[40px,1fr,110px,110px,1fr,120px] gap-2 px-3 py-3 bg-gray-50 border-t border-gray-200 items-center"
              >
                <span className="hidden md:block w-9 h-9" />
                <input
                  value={draft.name}
                  onChange={e => setDraft(d => ({ ...d, name: e.target.value }))}
                  placeholder={`New attraction in ${active}`}
                  className={cell}
                />
                <input
                  type="number"
                  min={0}
                  value={draft.fee_min}
                  onChange={e => setDraft(d => ({ ...d, fee_min: Number(e.target.value) }))}
                  className={`${cell} tabular-nums`}
                />
                <input
                  type="number"
                  min={0}
                  value={draft.fee_max}
                  onChange={e => setDraft(d => ({ ...d, fee_max: Number(e.target.value) }))}
                  className={`${cell} tabular-nums`}
                />
                <input
                  value={draft.fee_note}
                  onChange={e => setDraft(d => ({ ...d, fee_note: e.target.value }))}
                  placeholder="e.g. ₦1,000 weekdays, ₦2,000 weekends"
                  className={cell}
                />
                <button
                  type="submit"
                  disabled={addBusy || !draft.name.trim()}
                  className="text-xs font-medium px-3 py-1.5 rounded bg-gray-800 text-white hover:bg-gray-700 disabled:opacity-40 transition"
                >
                  {addBusy ? "Adding…" : "+ Add"}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function Admin() {
  const [adminKey, setAdminKey] = useState(() => localStorage.getItem("karije_admin_key") || "");
  const [signedIn, setSignedIn] = useState(false);
  const [tab, setTab] = useState<Tab>("experiences");
  const [keyInput, setKeyInput] = useState("");
  const [loginErr, setLoginErr] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);

  useEffect(() => {
    document.title = "Admin · Karije";
    if (localStorage.getItem("karije_admin_key")) setSignedIn(true);
  }, []);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginBusy(true);
    setLoginErr("");
    try {
      await apiFetch("/admin/auth/verify", keyInput, {
        method: "POST",
        body: JSON.stringify({ key: keyInput }),
      });
      localStorage.setItem("karije_admin_key", keyInput);
      setAdminKey(keyInput);
      setSignedIn(true);
    } catch {
      setLoginErr("Invalid admin key.");
    } finally {
      setLoginBusy(false);
    }
  }

  function logout() {
    localStorage.removeItem("karije_admin_key");
    setAdminKey("");
    setSignedIn(false);
  }

  if (!signedIn) {
    return (
      <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            <KarijeLogo className="text-ink" />
            <p className="text-sm text-gray-500 mt-2">Admin panel</p>
          </div>
          <form onSubmit={handleLogin} className="bg-white border border-gray-200 rounded-xl p-8 space-y-4 shadow-sm">
            <h1 className="text-xl font-semibold text-gray-900">Sign in</h1>
            <input
              type="password"
              value={keyInput}
              onChange={e => setKeyInput(e.target.value)}
              placeholder="Admin key"
              required
              autoFocus
              className="w-full border border-gray-200 rounded-lg px-4 py-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-green-600/30"
            />
            {loginErr && <p className="text-xs text-red-500">{loginErr}</p>}
            <button
              type="submit"
              disabled={loginBusy || !keyInput}
              className="w-full bg-[#2F4A33] text-[#F7F1E7] py-3 rounded-lg text-sm font-medium hover:opacity-90 transition disabled:opacity-50"
            >
              {loginBusy ? "Checking…" : "Enter"}
            </button>
          </form>
        </div>
      </main>
    );
  }

  const TABS: { id: Tab; label: string; hint: string }[] = [
    { id: "experiences", label: "Trips",       hint: "Curated trips on /start/explore" },
    { id: "planned",     label: "Planned trips", hint: "Trips people planned from your listings: monthly payments, organiser view" },
    { id: "accounts",    label: "Accounts",    hint: "Everyone signed up: account type, trips, payments, upgrade to organiser" },
    { id: "nightlife",   label: "Nightlife",   hint: "Venues on Explore's Nightlife section" },
    { id: "events",      label: "Events",      hint: "Events on Explore's What's on section" },
    { id: "revenue",     label: "Revenue",     hint: "Subscriptions, AI plan packs" },
    { id: "money",       label: "Money",       hint: "Collected, owed, and paid out" },
    { id: "attractions", label: "Attractions", hint: "Prices the planner quotes" },
    { id: "agents",      label: "Agencies",    hint: "Create logins, verify KYC documents" },
    { id: "received",    label: "Payments",    hint: "Every payment as it lands" },
    { id: "bookings",    label: "Bookings",    hint: "Friend trips asking Karije to book them" },
    { id: "risk",        label: "Risk",        hint: "Flags to review under the AML risk policy" },
    { id: "community",   label: "Community",   hint: "Reports from the city feed, wall and chats" },
  ];

  return (
    <main className="min-h-screen bg-gray-50">
      <header className="sticky top-0 z-10 bg-white border-b border-gray-200">
        <div className="px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <KarijeLogo className="text-ink" />
            <span className="text-xs font-mono bg-gray-100 text-gray-500 px-2 py-0.5 rounded">admin</span>
          </div>
          <button onClick={logout} className="text-xs text-gray-400 hover:text-gray-700">Sign out</button>
        </div>
        <nav className="px-6 flex gap-1 -mb-px">
          {TABS.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              title={t.hint}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition ${
                tab === t.id
                  ? "border-[#2F4A33] text-[#2F4A33]"
                  : "border-transparent text-gray-500 hover:text-gray-800"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      {tab === "experiences" && <ExperiencesSection adminKey={adminKey} />}
      {tab === "planned"     && <PlannedTripsSection adminKey={adminKey} />}
      {tab === "accounts"    && <AccountsSection adminKey={adminKey} />}
      {tab === "nightlife"   && <NightlifeSection   adminKey={adminKey} />}
      {tab === "events"      && <EventsSection      adminKey={adminKey} />}
      {tab === "revenue"     && <RevenueSection     adminKey={adminKey} />}
      {tab === "risk"        && <RiskSection adminKey={adminKey} />}
      {tab === "community"   && <CommunitySection adminKey={adminKey} />}
      {tab === "bookings"    && <BookingsSection adminKey={adminKey} />}
      {tab === "received"    && <ReceivedSection adminKey={adminKey} />}
      {tab === "money"       && <MoneySection       adminKey={adminKey} />}
      {tab === "attractions" && <AttractionsSection adminKey={adminKey} />}
      {tab === "agents"      && <AgentsSection      adminKey={adminKey} />}
    </main>
  );
}


function ExperienceForm({
  initial,
  onSave,
  onCancel,
  busy,
  error,
  adminKey,
}: {
  initial: Experience;
  onSave: (exp: Experience) => void;
  onCancel: () => void;
  busy: boolean;
  error: string;
  adminKey: string;
}) {
  const [form, setForm] = useState<Experience>(initial);

  const set = <K extends keyof Experience>(key: K, val: Experience[K]) =>
    setForm(f => ({ ...f, [key]: val }));

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSave(form);
  }

  return (
    <div className="pb-24">
      <div className="sticky top-[97px] z-[9] bg-gray-50/95 backdrop-blur border-b border-gray-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={onCancel} className="text-sm text-gray-500 hover:text-gray-800">← Back</button>
          <span className="text-sm font-semibold text-gray-900">
            {initial.name ? `Edit: ${initial.name}` : "New experience"}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {error && <span className="text-xs text-red-500">{error}</span>}
          <button
            onClick={handleSubmit}
            disabled={busy}
            className="bg-[#2F4A33] text-[#F7F1E7] px-5 py-2 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 transition"
          >
            {busy ? "Saving…" : "Save experience"}
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-3xl px-6 pt-8 space-y-6">

        {/* ── Basic info ── */}
        <div className={section}>
          <h2 className="font-semibold text-gray-900">Basic info</h2>

          <div>
            <label className={labelCls}>ID <span className="text-gray-400 normal-case font-normal">(slug, no spaces)</span></label>
            <input value={form.id} onChange={e => set("id", e.target.value)} className={inp} placeholder="beach-camp" />
          </div>
          <div>
            <label className={labelCls}>Name</label>
            <input value={form.name} onChange={e => set("name", e.target.value)} className={inp} placeholder="Beach Camping" required />
          </div>
          <div>
            <label className={labelCls}>Tagline <span className="text-gray-400 normal-case font-normal">(1 short sentence)</span></label>
            <input value={form.tagline} onChange={e => set("tagline", e.target.value)} className={inp} placeholder="Tents, bonfires, and open water" />
          </div>
          <div>
            <label className={labelCls}>Description</label>
            <textarea rows={4} value={form.description} onChange={e => set("description", e.target.value)} className={inp} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>State</label>
              <select value={form.state} onChange={e => set("state", e.target.value)} className={inp}>
                {ALL_STATES.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Category</label>
              <select value={form.category} onChange={e => set("category", e.target.value as Experience['category'])} className={inp}>
                {CATEGORIES.map(c => <option key={c} value={c}>{CAT_EMOJI[c]} {c}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Location <span className="text-gray-400 normal-case font-normal">(display address)</span></label>
            <input value={form.location} onChange={e => set("location", e.target.value)} className={inp} placeholder="Tarkwa Bay, Lagos Harbour" />
          </div>
        </div>

        {/* ── Trip or event ── */}
        <div className={section}>
          <h2 className="font-semibold text-gray-900">Trip or event?</h2>
          <div className="flex gap-2">
            {(["trip", "event"] as const).map(k => (
              <button key={k} type="button" onClick={() => set("kind", k)}
                className={`rounded-lg border px-4 py-2 text-sm font-medium ${(form.kind ?? "trip") === k ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300 text-gray-700"}`}>
                {k === "trip" ? "Trip" : "Event"}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-gray-500">Changes the wording on the site: "Plan this {(form.kind ?? "trip")}" on Explore, and "Join this {(form.kind ?? "trip")}" on the page a group shares.</p>
        </div>

        <div className={section}>
          <h2 className="font-semibold text-gray-900">Monthly payments</h2>
          <label className="flex items-center gap-2 text-sm text-gray-900 cursor-pointer">
            <input type="checkbox" checked={!form.monthlyOff} onChange={e => set("monthlyOff", !e.target.checked)} className="h-4 w-4" />
            Allow people to pay monthly
          </label>
          <p className="text-[11px] text-gray-500">Applies to trips planned from this listing from now on. To change a trip already shared, use Planned trips.</p>
        </div>

        {/* ── Pricing & logistics ── */}
        <div className={section}>
          <h2 className="font-semibold text-gray-900">Pricing & group</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Price per person per day (₦)</label>
              <input type="number" min={0} value={form.pricePerPersonPerDay} onChange={e => set("pricePerPersonPerDay", Number(e.target.value))} className={inp} disabled={!!form.genderPricing} />
              {form.genderPricing && <p className="text-[11px] text-gray-400 mt-1">Not used: the men's and women's prices below apply.</p>}
            </div>
            <div className="col-span-2 rounded-xl border border-gray-200 p-3">
              <label className="flex items-center gap-2 text-sm font-medium text-gray-900 cursor-pointer">
                <input type="checkbox" checked={!!form.genderPricing} onChange={e => set("genderPricing", e.target.checked)} className="h-4 w-4" />
                Different prices for men and women
              </label>
              {form.genderPricing && (
                <div className="grid grid-cols-2 gap-4 mt-3">
                  <div>
                    <label className={labelCls}>Men, per person per day (₦)</label>
                    <input type="number" min={0} value={form.priceMale ?? ""} onChange={e => set("priceMale", e.target.value === "" ? null : Number(e.target.value))} className={inp} placeholder="e.g. 40000" />
                  </div>
                  <div>
                    <label className={labelCls}>Women, per person per day (₦)</label>
                    <input type="number" min={0} value={form.priceFemale ?? ""} onChange={e => set("priceFemale", e.target.value === "" ? null : Number(e.target.value))} className={inp} placeholder="e.g. 30000" />
                  </div>
                  <p className="col-span-2 text-[11px] text-gray-500">Travellers pick male or female when they join, and pay that price. The site shows both.</p>
                </div>
              )}
            </div>
            <div>
              <label className={labelCls}>Max days (hard cap)</label>
              <input type="number" min={1} max={30} value={form.maxDays} onChange={e => set("maxDays", Number(e.target.value))} className={inp} />
            </div>
            <div>
              <label className={labelCls}>Min group size</label>
              <input type="number" min={1} value={form.groupMin} onChange={e => set("groupMin", Number(e.target.value))} className={inp} />
            </div>
            <div>
              <label className={labelCls}>Max group size</label>
              <input type="number" min={1} value={form.groupMax} onChange={e => set("groupMax", Number(e.target.value))} className={inp} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Notes <span className="text-gray-400 normal-case font-normal">(optional tip / caveat)</span></label>
            <input value={form.notes || ""} onChange={e => set("notes", e.target.value || null)} className={inp} placeholder="Arrive early, book the 7:30am slot…" />
          </div>
        </div>

        {/* ── Media ── */}
        <div className={section}>
          <h2 className="font-semibold text-gray-900">Media</h2>
          <PhotoField
            value={form.imageId}
            onChange={v => set("imageId", v)}
            adminKey={adminKey}
          />
          <div>
            <label className={labelCls}>Colour fallback <span className="text-gray-400 normal-case font-normal">(shown if image fails)</span></label>
            <div className="flex items-center gap-3">
              <input type="color" value={form.colorFallback} onChange={e => set("colorFallback", e.target.value)} className="h-10 w-14 border border-gray-200 rounded cursor-pointer" />
              <input value={form.colorFallback} onChange={e => set("colorFallback", e.target.value)} className={`${inp} w-32`} />
            </div>
          </div>
        </div>

        {/* ── Content ── */}
        <div className={section}>
          <h2 className="font-semibold text-gray-900">Content</h2>
          <ListEditor label="What's included" items={form.included} onChange={v => set("included", v)} placeholder="Return speedboat ride from CMS Marina" />
          <ListEditor label="Highlights (3 bullet points)" items={form.highlights} onChange={v => set("highlights", v)} placeholder="Island access by speedboat only…" />
        </div>

        {/* ── Schedule ── */}
        <div className={section}>
          <h2 className="font-semibold text-gray-900">What happens each day</h2>
          <p className="text-xs text-gray-400">
            Day 1 is the plan everyone gets. If a later day runs differently, give it its own
            plan — otherwise it repeats Day 1. Change the trip length above to add or remove days.
          </p>
          <DayPlanEditor
            maxDays={form.maxDays}
            schedule={form.schedule}
            overrides={form.scheduleOverrides || {}}
            onScheduleChange={v => set("schedule", v)}
            onOverridesChange={v => set("scheduleOverrides", v)}
          />
        </div>

        {/* ── Settings ── */}
        <div className={section}>
          <h2 className="font-semibold text-gray-900">Settings</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Position on the page</label>
              <p className="text-sm text-gray-500 pt-2">
                Use the ↑ ↓ arrows on the trip cards to change what shows first.
              </p>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.published}
                  onChange={e => set("published", e.target.checked)}
                  className="w-4 h-4 accent-green-700"
                />
                <span className="text-sm font-medium text-gray-700">Published</span>
              </label>
            </div>
          </div>
        </div>

        {/* Bottom save */}
        <div className="flex justify-end gap-3 pb-8">
          <button onClick={onCancel} className="px-5 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50">
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={busy}
            className="bg-[#2F4A33] text-[#F7F1E7] px-6 py-2.5 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 transition"
          >
            {busy ? "Saving…" : "Save experience"}
          </button>
        </div>
      </div>
    </div>
  );
}

function NightlifeForm({
  initial,
  onSave,
  onCancel,
  busy,
  error,
  adminKey,
}: {
  initial: NightlifeVenue;
  onSave: (v: NightlifeVenue) => void;
  onCancel: () => void;
  busy: boolean;
  error: string;
  adminKey: string;
}) {
  const [form, setForm] = useState<NightlifeVenue>(initial);

  const set = <K extends keyof NightlifeVenue>(key: K, val: NightlifeVenue[K]) =>
    setForm(f => ({ ...f, [key]: val }));

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSave(form);
  }

  return (
    <div className="pb-24">
      <div className="sticky top-[97px] z-[9] bg-gray-50/95 backdrop-blur border-b border-gray-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={onCancel} className="text-sm text-gray-500 hover:text-gray-800">← Back</button>
          <span className="text-sm font-semibold text-gray-900">
            {initial.name ? `Edit: ${initial.name}` : "New venue"}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {error && <span className="text-xs text-red-500">{error}</span>}
          <button
            onClick={handleSubmit}
            disabled={busy}
            className="bg-[#2F4A33] text-[#F7F1E7] px-5 py-2 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 transition"
          >
            {busy ? "Saving…" : "Save venue"}
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-3xl px-6 pt-8 space-y-6">
        <div className={section}>
          <h2 className="font-semibold text-gray-900">Basic info</h2>
          <div>
            <label className={labelCls}>Name</label>
            <input value={form.name} onChange={e => set("name", e.target.value)} className={inp} placeholder="Quilox" required />
          </div>
          <div>
            <label className={labelCls}>Tagline <span className="text-gray-400 normal-case font-normal">(1 short sentence)</span></label>
            <input value={form.tagline} onChange={e => set("tagline", e.target.value)} className={inp} placeholder="Lagos's biggest club night, every Friday" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>State</label>
              <select value={form.state} onChange={e => set("state", e.target.value)} className={inp}>
                {ALL_STATES.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Vibe</label>
              <select value={form.vibe} onChange={e => set("vibe", e.target.value)} className={inp}>
                {NIGHTLIFE_VIBES.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Location <span className="text-gray-400 normal-case font-normal">(display address)</span></label>
            <input value={form.location} onChange={e => set("location", e.target.value)} className={inp} placeholder="Victoria Island, Lagos" />
          </div>
        </div>

        <div className={section}>
          <h2 className="font-semibold text-gray-900">Entry fee</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Fee min (₦)</label>
              <input type="number" min={0} value={form.feeMin} onChange={e => set("feeMin", Number(e.target.value))} className={inp} />
            </div>
            <div>
              <label className={labelCls}>Fee max (₦)</label>
              <input type="number" min={0} value={form.feeMax} onChange={e => set("feeMax", Number(e.target.value))} className={inp} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Fee note <span className="text-gray-400 normal-case font-normal">(optional, overrides the range shown)</span></label>
            <input value={form.feeNote || ""} onChange={e => set("feeNote", e.target.value || null)} className={inp} placeholder="Free before 10pm, ₦5,000 after" />
          </div>
          <div className="rounded-xl border border-gray-200 p-3">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-900 cursor-pointer">
              <input type="checkbox" checked={!!form.genderPricing} onChange={e => set("genderPricing", e.target.checked)} className="h-4 w-4" />
              Different prices for men and women
            </label>
            {form.genderPricing && (
              <div className="grid grid-cols-2 gap-4 mt-3">
                <div>
                  <label className={labelCls}>Men (₦)</label>
                  <input type="number" min={0} value={form.priceMale ?? ""} onChange={e => set("priceMale", e.target.value === "" ? null : Number(e.target.value))} className={inp} placeholder="e.g. 10000" />
                </div>
                <div>
                  <label className={labelCls}>Women (₦)</label>
                  <input type="number" min={0} value={form.priceFemale ?? ""} onChange={e => set("priceFemale", e.target.value === "" ? null : Number(e.target.value))} className={inp} placeholder="e.g. 5000" />
                </div>
                <p className="col-span-2 text-[11px] text-gray-500">Shown on the site instead of the fee range.</p>
              </div>
            )}
          </div>
        </div>

        <div className={section}>
          <h2 className="font-semibold text-gray-900">Weekly program</h2>
          <p className="text-xs text-gray-400">
            What's on which night — Karaoke every Wednesday, Party Night every Friday, that kind of thing.
            Shown to anyone who opens this venue's details.
          </p>
          <WeeklyProgramEditor items={form.weeklyProgram} onChange={v => set("weeklyProgram", v)} />
        </div>

        <div className={section}>
          <h2 className="font-semibold text-gray-900">Media</h2>
          <PhotoField value={form.imageId} onChange={v => set("imageId", v)} adminKey={adminKey} />
          <div>
            <label className={labelCls}>Colour fallback <span className="text-gray-400 normal-case font-normal">(shown if image fails)</span></label>
            <div className="flex items-center gap-3">
              <input type="color" value={form.colorFallback} onChange={e => set("colorFallback", e.target.value)} className="h-10 w-14 border border-gray-200 rounded cursor-pointer" />
              <input value={form.colorFallback} onChange={e => set("colorFallback", e.target.value)} className={`${inp} w-32`} />
            </div>
          </div>
        </div>

        <div className={section}>
          <h2 className="font-semibold text-gray-900">Settings</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Position on the page</label>
              <p className="text-sm text-gray-500 pt-2">Use the ↑ ↓ arrows on the venue cards to change what shows first.</p>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={form.published} onChange={e => set("published", e.target.checked)} className="w-4 h-4 accent-green-700" />
                <span className="text-sm font-medium text-gray-700">Published</span>
              </label>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 pb-8">
          <button onClick={onCancel} className="px-5 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50">Cancel</button>
          <button
            onClick={handleSubmit}
            disabled={busy}
            className="bg-[#2F4A33] text-[#F7F1E7] px-6 py-2.5 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 transition"
          >
            {busy ? "Saving…" : "Save venue"}
          </button>
        </div>
      </div>
    </div>
  );
}

function EventForm({
  initial,
  onSave,
  onCancel,
  busy,
  error,
  adminKey,
}: {
  initial: EventItem;
  onSave: (e: EventItem) => void;
  onCancel: () => void;
  busy: boolean;
  error: string;
  adminKey: string;
}) {
  const [form, setForm] = useState<EventItem>(initial);

  const set = <K extends keyof EventItem>(key: K, val: EventItem[K]) =>
    setForm(f => ({ ...f, [key]: val }));

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSave(form);
  }

  return (
    <div className="pb-24">
      <div className="sticky top-[97px] z-[9] bg-gray-50/95 backdrop-blur border-b border-gray-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={onCancel} className="text-sm text-gray-500 hover:text-gray-800">← Back</button>
          <span className="text-sm font-semibold text-gray-900">
            {initial.name ? `Edit: ${initial.name}` : "New event"}
          </span>
        </div>
        <div className="flex items-center gap-3">
          {error && <span className="text-xs text-red-500">{error}</span>}
          <button
            onClick={handleSubmit}
            disabled={busy}
            className="bg-[#2F4A33] text-[#F7F1E7] px-5 py-2 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 transition"
          >
            {busy ? "Saving…" : "Save event"}
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-3xl px-6 pt-8 space-y-6">
        <div className={section}>
          <h2 className="font-semibold text-gray-900">Basic info</h2>
          <div>
            <label className={labelCls}>Name</label>
            <input value={form.name} onChange={e => set("name", e.target.value)} className={inp} placeholder="Lagos Jazz Festival" required />
          </div>
          <div>
            <label className={labelCls}>Tagline <span className="text-gray-400 normal-case font-normal">(1 short sentence)</span></label>
            <input value={form.tagline} onChange={e => set("tagline", e.target.value)} className={inp} placeholder="A weekend of live jazz on the waterfront" />
          </div>
          <div>
            <label className={labelCls}>Description</label>
            <textarea rows={4} value={form.description} onChange={e => set("description", e.target.value)} className={inp} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>State</label>
              <select value={form.state} onChange={e => set("state", e.target.value)} className={inp}>
                {ALL_STATES.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>Category</label>
              <select value={form.category} onChange={e => set("category", e.target.value)} className={inp}>
                {EVENT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={labelCls}>Location <span className="text-gray-400 normal-case font-normal">(venue / address)</span></label>
            <input value={form.location} onChange={e => set("location", e.target.value)} className={inp} placeholder="Landmark Beach, Victoria Island" />
          </div>
          <div>
            <label className={labelCls}>Date</label>
            <input
              type="date"
              value={form.eventDate ? form.eventDate.slice(0, 10) : ""}
              onChange={e => set("eventDate", e.target.value || null)}
              className={inp}
            />
          </div>
        </div>

        <div className={section}>
          <h2 className="font-semibold text-gray-900">Tickets</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Price min (₦)</label>
              <input type="number" min={0} value={form.priceMin} onChange={e => set("priceMin", Number(e.target.value))} className={inp} />
            </div>
            <div>
              <label className={labelCls}>Price max (₦)</label>
              <input type="number" min={0} value={form.priceMax} onChange={e => set("priceMax", Number(e.target.value))} className={inp} />
            </div>
          </div>
          <div>
            <label className={labelCls}>Price note <span className="text-gray-400 normal-case font-normal">(optional, overrides the range shown)</span></label>
            <input value={form.priceNote || ""} onChange={e => set("priceNote", e.target.value || null)} className={inp} placeholder="Free entry, or ₦10,000 VIP" />
          </div>
          <div className="rounded-xl border border-gray-200 p-3">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-900 cursor-pointer">
              <input type="checkbox" checked={!!form.genderPricing} onChange={e => set("genderPricing", e.target.checked)} className="h-4 w-4" />
              Different prices for men and women
            </label>
            {form.genderPricing && (
              <div className="grid grid-cols-2 gap-4 mt-3">
                <div>
                  <label className={labelCls}>Men (₦)</label>
                  <input type="number" min={0} value={form.priceMale ?? ""} onChange={e => set("priceMale", e.target.value === "" ? null : Number(e.target.value))} className={inp} placeholder="e.g. 10000" />
                </div>
                <div>
                  <label className={labelCls}>Women (₦)</label>
                  <input type="number" min={0} value={form.priceFemale ?? ""} onChange={e => set("priceFemale", e.target.value === "" ? null : Number(e.target.value))} className={inp} placeholder="e.g. 5000" />
                </div>
                <p className="col-span-2 text-[11px] text-gray-500">Shown on the site instead of the price range.</p>
              </div>
            )}
          </div>
          <div>
            <label className={labelCls}>Ticket link <span className="text-gray-400 normal-case font-normal">(optional)</span></label>
            <input value={form.ticketUrl || ""} onChange={e => set("ticketUrl", e.target.value || null)} className={inp} placeholder="https://…" />
          </div>
        </div>

        <div className={section}>
          <h2 className="font-semibold text-gray-900">Media</h2>
          <PhotoField value={form.imageId} onChange={v => set("imageId", v)} adminKey={adminKey} />
          <div>
            <label className={labelCls}>Colour fallback <span className="text-gray-400 normal-case font-normal">(shown if image fails)</span></label>
            <div className="flex items-center gap-3">
              <input type="color" value={form.colorFallback} onChange={e => set("colorFallback", e.target.value)} className="h-10 w-14 border border-gray-200 rounded cursor-pointer" />
              <input value={form.colorFallback} onChange={e => set("colorFallback", e.target.value)} className={`${inp} w-32`} />
            </div>
          </div>
        </div>

        <div className={section}>
          <h2 className="font-semibold text-gray-900">Settings</h2>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Position on the page</label>
              <p className="text-sm text-gray-500 pt-2">Use the ↑ ↓ arrows on the event cards to change what shows first.</p>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={form.published} onChange={e => set("published", e.target.checked)} className="w-4 h-4 accent-green-700" />
                <span className="text-sm font-medium text-gray-700">Published</span>
              </label>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 pb-8">
          <button onClick={onCancel} className="px-5 py-2.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50">Cancel</button>
          <button
            onClick={handleSubmit}
            disabled={busy}
            className="bg-[#2F4A33] text-[#F7F1E7] px-6 py-2.5 rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50 transition"
          >
            {busy ? "Saving…" : "Save event"}
          </button>
        </div>
      </div>
    </div>
  );
}
