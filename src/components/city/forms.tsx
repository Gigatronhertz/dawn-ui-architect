import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Camera } from "lucide-react";
import { session } from "@/lib/api";
import { community, type CityInfo, type MyProfile } from "@/lib/community";
import { Avatar, Sheet, WhenInput } from "@/components/city/bits";

/** The signed-in person's community profile, and a way to refresh it. */
export function useCommunityMe() {
  const [me, setMe] = useState<MyProfile | null>(null);
  const [unread, setUnread] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    if (!session.get()) { setMe(null); setLoaded(true); return; }
    try { const r = await community.me(); setMe(r.profile); setUnread(r.unreadNotifications); }
    catch { setMe(null); }
    finally { setLoaded(true); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return { me, unread, loaded, refresh, signedIn: !!session.get() };
}

export const COMMUNITY_RULES = [
  "Be kind. No harassment, hate or threats.",
  "Meet in public places, and tell a friend where you're going.",
  "Never send money to someone you met here. Pay for Karije trips only on Karije.",
  "No sexual content, and nothing for under-18s.",
  "Report anything that feels off — we act on reports.",
];

/** Sign in, then pick a handle, confirm 18+ and accept the rules. */
export function ProfileSetup({ open, onClose, onReady, me }: { open: boolean; onClose: () => void; onReady: () => void; me: MyProfile | null }) {
  const navigate = useNavigate();
  const [name, setName] = useState(me?.name || "");
  const [handle, setHandle] = useState(me?.handle || "");
  const [bio, setBio] = useState(me?.bio || "");
  const [adult, setAdult] = useState(!!me?.adultConfirmed);
  const [rules, setRules] = useState(false);
  const [photo, setPhoto] = useState(me?.photo || null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (me) { setName(me.name || ""); setHandle(me.handle || ""); setBio(me.bio || ""); setAdult(!!me.adultConfirmed); setPhoto(me.photo); } }, [me]);

  if (!session.get()) {
    return (
      <Sheet open={open} onClose={onClose} title="Join the city">
        <p className="text-sm text-muted-foreground mb-4">Sign in to post plans, ask to join, set a status and chat. It takes a minute — we email you a link.</p>
        <button type="button" className="kj-btn w-full" onClick={() => navigate(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)}>Continue with email</button>
      </Sheet>
    );
  }
  async function upload(f: File | undefined) {
    if (!f) return;
    setErr("");
    try { const r = await community.uploadPhoto(f); setPhoto(r.photo); } catch (e) { setErr(e instanceof Error ? e.message : "Upload failed."); }
  }
  async function hide() {
    await community.clearStatus().catch(() => {});
    await community.updateMe({ public: false }).catch(() => {});
    onReady();
    onClose();
  }
  async function save() {
    setBusy(true); setErr("");
    try {
      await community.updateMe({ name: name.trim(), handle: handle.trim(), bio: bio.trim(), confirmAdult: adult || undefined, acceptRules: rules, public: true });
      onReady();
      onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that."); }
    finally { setBusy(false); }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Your city profile">
      <div className="space-y-3">
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => file.current?.click()} className="relative" aria-label="Add a photo">
            <Avatar person={{ name: name || handle || "?", photo }} size={64} />
            <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-signal text-ink grid place-items-center"><Camera className="w-3.5 h-3.5" /></span>
          </button>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
          <p className="text-xs text-muted-foreground">People see your first name, handle and photo. Never your email, phone or exact location.</p>
        </div>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="First name" maxLength={60} className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        <div className="flex items-center rounded-xl bg-secondary px-4">
          <span className="text-muted-foreground text-sm">@</span>
          <input value={handle} onChange={(e) => setHandle(e.target.value.replace(/[^a-zA-Z0-9_.]/g, "").toLowerCase())} placeholder="handle" maxLength={24}
            className="flex-1 bg-transparent py-3 pl-1 text-sm outline-none" />
        </div>
        <input value={bio} onChange={(e) => setBio(e.target.value)} placeholder="A line about you (optional)" maxLength={160} className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        <div className="rounded-xl bg-secondary p-4 text-sm space-y-1.5">
          <div className="font-semibold">Community rules</div>
          <ul className="list-disc pl-5 text-muted-foreground space-y-1">{COMMUNITY_RULES.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} className="mt-1" /> I'm 18 or over.</label>
        <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} className="mt-1" />
          <span>I'll follow the rules above and the <Link to="/terms" className="underline">Terms</Link>.</span></label>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button type="button" disabled={busy || !handle || !adult || !rules} onClick={save} className="kj-btn w-full">{busy ? "Saving…" : "Save and continue"}</button>
        {me?.public && (
          <button type="button" onClick={hide} className="w-full text-sm text-muted-foreground py-2">
            Hide my profile and take my status down
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** "Looking for people": a plan others can ask to join. */
export function NewPlanSheet({ open, onClose, city, cities, onCreated, eventId, defaultTitle }: {
  open: boolean; onClose: () => void; city: string; cities: CityInfo[]; onCreated: (id: string) => void; eventId?: string | null; defaultTitle?: string;
}) {
  const [title, setTitle] = useState(defaultTitle || "");
  const [body, setBody] = useState("");
  const [area, setArea] = useState("");
  const [venue, setVenue] = useState("");
  const [startsAt, setStartsAt] = useState<number | null>(null);
  const [spots, setSpots] = useState(3);
  const [cost, setCost] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (open && defaultTitle) setTitle(defaultTitle); }, [open, defaultTitle]);
  const areas = cities.find((c) => c.city === city)?.areas || [];
  async function submit() {
    if (!startsAt) { setErr("Pick a date and time."); return; }
    setBusy(true); setErr("");
    try {
      const r = await community.createPlan({ title, body, city, area: area || null, venue, startsAt, spots, cost: Number(cost) || 0, eventId: eventId || null });
      onCreated(r.post.id);
      onClose();
      setTitle(""); setBody(""); setVenue(""); setCost("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't post that."); }
    finally { setBusy(false); }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Post a plan">
      <div className="space-y-3">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={90} placeholder='What is it? e.g. "Karaoke at Insomnia"'
          className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={600} rows={3} placeholder="Details — who you're looking for, what to bring, dress code…"
          className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        <input value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={120} placeholder="Where (venue or address — a public place)"
          className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        <select value={area} onChange={(e) => setArea(e.target.value)} className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" aria-label="Area">
          <option value="">Area in {city} (optional)</option>
          {areas.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
        </select>
        <WhenInput value={startsAt} onChange={setStartsAt} />
        <div className="grid grid-cols-2 gap-2">
          <label className="rounded-xl bg-secondary px-4 py-2 text-xs text-muted-foreground">Spots
            <input type="number" min={1} max={50} value={spots} onChange={(e) => setSpots(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              className="block w-full bg-transparent text-sm text-foreground outline-none" />
          </label>
          <label className="rounded-xl bg-secondary px-4 py-2 text-xs text-muted-foreground">Cost each (₦, optional)
            <input type="number" min={0} value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0"
              className="block w-full bg-transparent text-sm text-foreground outline-none" />
          </label>
        </div>
        <p className="text-xs text-muted-foreground">People ask to join and you choose who comes. Only people you approve see the plan chat.</p>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button type="button" disabled={busy || title.trim().length < 4} onClick={submit} className="kj-btn w-full">{busy ? "Posting…" : "Post plan"}</button>
      </div>
    </Sheet>
  );
}

const STATUS_IDEAS = ["free now", "up for anything", "need a +1 for a gig", "looking for brunch people", "who's going out tonight?"];

/** A line on the wall for 24 hours. */
export function StatusSheet({ open, onClose, city, cities, current, onSaved }: {
  open: boolean; onClose: () => void; city: string; cities: CityInfo[];
  current: { text: string; area: string | null } | null; onSaved: () => void;
}) {
  const [text, setText] = useState(current?.text || "");
  const [area, setArea] = useState(current?.area || "");
  const [err, setErr] = useState("");
  useEffect(() => { if (open) { setText(current?.text || ""); setArea(current?.area || ""); } }, [open, current]);
  const areas = cities.find((c) => c.city === city)?.areas || [];
  async function save() {
    setErr("");
    try { await community.setStatus(text, city, area || null); onSaved(); onClose(); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that."); }
  }
  async function clear() { await community.clearStatus().catch(() => {}); onSaved(); onClose(); }
  return (
    <Sheet open={open} onClose={onClose} title="Set your status">
      <div className="space-y-3">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} placeholder="What are you up for?"
          className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        <div className="flex flex-wrap gap-2">
          {STATUS_IDEAS.map((s) => <button key={s} type="button" onClick={() => setText(s)} className="kj-chip">{s}</button>)}
        </div>
        <select value={area} onChange={(e) => setArea(e.target.value)} className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" aria-label="Area">
          <option value="">Anywhere in {city}</option>
          {areas.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
        </select>
        <p className="text-xs text-muted-foreground">Shows on the {city} wall for 24 hours, with your area — never your exact location. Messages from people you don't know arrive as requests you can ignore.</p>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button type="button" disabled={text.trim().length < 2} onClick={save} className="kj-btn w-full">Put me on the wall</button>
        {current && <button type="button" onClick={clear} className="kj-btn-outline w-full">Take my status down</button>}
      </div>
    </Sheet>
  );
}
