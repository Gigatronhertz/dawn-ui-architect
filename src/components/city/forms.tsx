import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Camera, Smile, X } from "lucide-react";
import { FaceMaker } from "@/components/city/FaceMaker";
import { shrinkPhoto } from "@/components/city/photos";
import { session } from "@/lib/api";
import { community, pic, type CityInfo, type MyProfile, type Plan } from "@/lib/community";
import { LocationPicker, type PickedPlace } from "@/components/city/LocationPicker";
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
  const [face, setFace] = useState(me?.face || null);
  const [making, setMaking] = useState(false);
  // A new face is saved straight away; tell the page when this sheet closes,
  // so a refresh doesn't wipe what's being typed here.
  const faceChanged = useRef(false);
  const close = () => { if (faceChanged.current) { faceChanged.current = false; onReady(); } onClose(); };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (me) { setName(me.name || ""); setHandle(me.handle || ""); setBio(me.bio || ""); setAdult(!!me.adultConfirmed); setPhoto(me.photo); setFace(me.face || null); } }, [me]);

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
    <Sheet open={open} onClose={close} title="Your city profile">
      <div className="space-y-3">
        <div className="flex items-center gap-4">
          <button type="button" onClick={() => setMaking(true)} className="relative" aria-label={face ? "Change your look" : "Make your look"}>
            <Avatar person={{ name: name || handle || "?", photo, face }} size={72} />
            <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-signal text-ink grid place-items-center"><Smile className="w-4 h-4" /></span>
          </button>
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => setMaking(true)} className="kj-chip !bg-signal !text-ink !border-signal font-bold">{face ? "Change your look" : "Make your look"}</button>
              <button type="button" onClick={() => file.current?.click()} className="kj-chip"><Camera className="w-3.5 h-3.5" /> Photo</button>
            </div>
            <p className="text-xs text-muted-foreground">People see your first name, handle and your look or photo. Never your email, phone or exact location.</p>
          </div>
          <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </div>
        <FaceMaker open={making} onClose={() => setMaking(false)} start={face} seed={me?.id || name || "you"} onSaved={(f) => { setFace(f); faceChanged.current = true; }} />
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


const MAX_PHOTOS = 6;

/** Photos for a plan: uploaded as they're picked, sent with the plan as ids. */
function PlanPhotos({ photos, setPhotos }: { photos: { id: string; url: string }[]; setPhotos: (fn: (p: { id: string; url: string }[]) => { id: string; url: string }[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState("");
  async function add(files: FileList | null) {
    if (!files) return;
    setErr("");
    const room = MAX_PHOTOS - photos.length;
    const list = Array.from(files).slice(0, room);
    if (files.length > room) setErr(`Up to ${MAX_PHOTOS} photos.`);
    for (const f of list) {
      setBusy((n) => n + 1);
      try {
        const r = await community.uploadPlanPhoto(await shrinkPhoto(f));
        setPhotos((p) => [...p, r].slice(0, MAX_PHOTOS));
      } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't upload that photo."); }
      finally { setBusy((n) => n - 1); }
    }
    if (input.current) input.current.value = "";
  }
  return (
    <div className="space-y-2">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {photos.map((p, i) => (
          <div key={p.id} className="relative shrink-0 w-20 h-20 rounded-xl overflow-hidden bg-secondary">
            <img src={pic(p.url) || ""} alt={`Photo ${i + 1}`} className="w-full h-full object-cover" />
            <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((all) => all.filter((x) => x.id !== p.id))}
              className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white text-xs grid place-items-center"><X className="w-4 h-4" aria-hidden="true" /></button>
          </div>
        ))}
        {Array.from({ length: busy }).map((_, i) => <div key={`up${i}`} className="shrink-0 w-20 h-20 rounded-xl bg-secondary animate-pulse" aria-label="Uploading" />)}
        {photos.length + busy < MAX_PHOTOS && (
          <button type="button" onClick={() => input.current?.click()} className="shrink-0 w-20 h-20 rounded-xl bg-secondary grid place-items-center text-muted-foreground hover:text-foreground" aria-label="Add photos">
            <Camera className="w-5 h-5" />
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => add(e.target.files)} />
      <p className="text-xs text-muted-foreground">{err || `Photos of the place or the vibe. Up to ${MAX_PHOTOS}; the first is the cover.`}</p>
    </div>
  );
}

/** "Looking for people": a plan others can ask to join. */
export function NewPlanSheet({ open, onClose, city, cities, onCreated, eventId, defaultTitle }: {
  open: boolean; onClose: () => void; city: string; cities: CityInfo[]; onCreated: (id: string) => void; eventId?: string | null; defaultTitle?: string;
}) {
  const [title, setTitle] = useState(defaultTitle || "");
  const [body, setBody] = useState("");
  const [place, setPlace] = useState<PickedPlace | null>(null);
  const [venue, setVenue] = useState("");
  const [venueTouched, setVenueTouched] = useState(false);
  const [photos, setPhotos] = useState<{ id: string; url: string }[]>([]);
  const [startsAt, setStartsAt] = useState<number | null>(null);
  const [spots, setSpots] = useState(3);
  const [cost, setCost] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { if (open && defaultTitle) setTitle(defaultTitle); }, [open, defaultTitle]);
  const info = cities.find((c) => c.city === city);
  const center: [number, number] = info?.center || [6.5244, 3.3792];
  function pick(p: PickedPlace, from: "search" | "map") {
    setPlace(p);
    // A searched place names the plan; a dragged pin only until the host types a name.
    if (from === "search" || !venueTouched) { setVenue(p.label.startsWith("Near ") ? "" : p.label); if (from === "search") setVenueTouched(false); }
  }
  async function submit() {
    if (!startsAt) { setErr("Pick a date and time."); return; }
    if (!place && !venue.trim()) { setErr("Say where it is: search a place or move the pin."); return; }
    setBusy(true); setErr("");
    try {
      const where = venue.trim() || place?.address || place?.label || "";
      const r = await community.createPlan({
        title, body, city, area: place?.area || null, venue: where,
        lat: place?.lat ?? null, lng: place?.lng ?? null, photos: photos.map((p) => p.id),
        startsAt, spots, cost: Number(cost) || 0, eventId: eventId || null,
      });
      onCreated(r.post.id);
      onClose();
      setTitle(""); setBody(""); setVenue(""); setVenueTouched(false); setPlace(null); setPhotos([]); setCost("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't post that."); }
    finally { setBusy(false); }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Post a plan">
      <div className="space-y-4">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={90} placeholder='What is it? e.g. "Karaoke at Insomnia"' aria-label="What is it"
          className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />

        <section className="space-y-2">
          <h3 className="font-semibold">Where</h3>
          <LocationPicker city={city} center={center} value={place} onChange={pick} />
          <input value={venue} onChange={(e) => { setVenue(e.target.value); setVenueTouched(true); }} maxLength={120}
            placeholder="Place name, e.g. Insomnia, Victoria Island" aria-label="Place name"
            className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
          <p className="text-xs text-muted-foreground">Pick a public place, never your home.</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">When</h3>
          <WhenInput value={startsAt} onChange={setStartsAt} />
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">Photos</h3>
          <PlanPhotos photos={photos} setPhotos={setPhotos} />
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold">Details</h3>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={600} rows={3} placeholder="Who you're looking for, what to bring, dress code…" aria-label="Plan details"
            className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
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
        </section>

        <p className="text-xs text-muted-foreground">People ask to join and you choose who comes. Only people you approve see the plan chat.</p>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button type="button" disabled={busy || title.trim().length < 4} onClick={submit} className="kj-btn w-full">{busy ? "Posting…" : "Post plan"}</button>
      </div>
    </Sheet>
  );
}

/** The host changes where the plan is and its photos (and the basics). */
export function EditPlanSheet({ open, onClose, plan, cities, onSaved }: {
  open: boolean; onClose: () => void; plan: Plan; cities: CityInfo[]; onSaved: (p: Plan) => void;
}) {
  const start = (): PickedPlace | null => plan.lat != null && plan.lng != null
    ? { lat: plan.lat, lng: plan.lng, label: plan.venue || (plan.area ? `Near ${plan.area}` : plan.city), address: "", area: plan.area, exact: true } : null;
  const startPhotos = () => (plan.photos || []).map((url) => ({ id: url.split("/").pop() || url, url }));
  const [title, setTitle] = useState(plan.title);
  const [body, setBody] = useState(plan.body);
  const [place, setPlace] = useState<PickedPlace | null>(start);
  const [venue, setVenue] = useState(plan.venue || "");
  const [venueTouched, setVenueTouched] = useState(true);
  const [photos, setPhotos] = useState(startPhotos);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!open) return;
    setTitle(plan.title); setBody(plan.body); setPlace(start()); setVenue(plan.venue || ""); setVenueTouched(true); setPhotos(startPhotos()); setErr("");
    // Reset from the plan each time the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plan.id]);
  const center: [number, number] = cities.find((c) => c.city === plan.city)?.center || [6.5244, 3.3792];
  function pick(p: PickedPlace, from: "search" | "map") {
    setPlace(p);
    if (from === "search" || !venueTouched) { setVenue(p.label.startsWith("Near ") ? "" : p.label); if (from === "search") setVenueTouched(false); }
  }
  async function save() {
    setBusy(true); setErr("");
    try {
      const r = await community.updatePlan(plan.id, {
        title, body, venue: venue.trim() || place?.address || place?.label || "",
        ...(place ? { lat: place.lat, lng: place.lng } : {}),
        photos: photos.map((p) => p.id),
      });
      onSaved(r.post);
      onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that."); }
    finally { setBusy(false); }
  }
  if (!open) return null;
  return (
    <Sheet open={open} onClose={onClose} title="Edit plan">
      <div className="space-y-4">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={90} aria-label="What is it"
          className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        <section className="space-y-2">
          <h3 className="font-semibold">Where</h3>
          <LocationPicker city={plan.city} center={center} value={place} onChange={pick} />
          <input value={venue} onChange={(e) => { setVenue(e.target.value); setVenueTouched(true); }} maxLength={120}
            placeholder="Place name" aria-label="Place name" className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
          <p className="text-xs text-muted-foreground">If you move it, everyone going or asking gets told.</p>
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Photos</h3>
          <PlanPhotos photos={photos} setPhotos={setPhotos} />
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Details</h3>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={600} rows={3} aria-label="Plan details"
            className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        </section>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button type="button" disabled={busy || title.trim().length < 4} onClick={save} className="kj-btn w-full">{busy ? "Saving…" : "Save changes"}</button>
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
