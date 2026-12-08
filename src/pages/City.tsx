import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Bell, Bookmark, BookmarkCheck, ChevronDown, Hand, Map as MapIcon, MessageCircle, Newspaper, Plus, Share2, Sparkles, Users } from "lucide-react";
import { Nav } from "@/components/Nav";
import { CityMap } from "@/components/city/CityMap";
import { Avatar, Name, SafetyMenu, Sheet } from "@/components/city/bits";
import { NewPlanSheet, ProfileSetup, StatusSheet, useCommunityMe } from "@/components/city/forms";
import {
  ago, art, community, rememberCity, savedCity, when,
  type AreaRoom, type CityInfo, type FeedItem, type MapPin, type Notification, type Plan, type RoomSummary, type WallStatus,
} from "@/lib/community";

type Tab = "map" | "feed" | "wall" | "rooms";
const TABS: { id: Tab; label: string; icon: typeof MapIcon }[] = [
  { id: "map", label: "Map", icon: MapIcon },
  { id: "feed", label: "Feed", icon: Newspaper },
  { id: "wall", label: "Wall", icon: Users },
  { id: "rooms", label: "Chats", icon: MessageCircle },
];

const fmtNGN = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

/**
 * /city — Karije's social side for a city: a 3D map of what's on, a feed of
 * events and open plans, the "who's free" wall, and chats.
 */
export default function City() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "map") as Tab;
  const setTab = (t: Tab) => setParams((p) => { p.set("tab", t); return p; }, { replace: true });

  const [cities, setCities] = useState<CityInfo[]>([]);
  const [city, setCity] = useState(savedCity());
  const [area, setArea] = useState<string>("");
  const { me, unread, refresh } = useCommunityMe();
  const [online, setOnline] = useState<number | null>(null);

  const [setupOpen, setSetupOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [myStatus, setMyStatus] = useState<{ text: string; area: string | null } | null>(null);
  const [reload, setReload] = useState(0);
  const bump = () => setReload((n) => n + 1);

  useEffect(() => { document.title = `${city} · Karije City`; }, [city]);
  useEffect(() => { community.areas().then((r) => setCities(r.cities)).catch(() => {}); }, []);
  useEffect(() => { rememberCity(city); setArea(""); community.online(city).then((r) => setOnline(r.online)).catch(() => {}); }, [city]);
  const info = cities.find((c) => c.city === city);

  /** Do something that needs a community profile, or open setup first. */
  const needProfile = useCallback((go: () => void) => { if (me?.ready) go(); else setSetupOpen(true); }, [me]);

  return (
    <main className="kj-dark min-h-screen bg-ink text-foreground">
      <Nav />
      <div aria-hidden="true" className="h-[70px]" />

      {/* Top bar: city, area, people around, notifications, you */}
      <div className={`${tab === "map" ? "fixed top-[70px] inset-x-0 z-20" : "sticky top-[70px] z-20 bg-ink/95 backdrop-blur"} px-4 md:px-8 py-3`}>
        <div className="mx-auto max-w-5xl flex items-center gap-2">
          <label className="relative flex items-center rounded-full bg-card/95 ring-1 ring-white/10 pl-4 pr-3 py-2">
            <span className="font-display text-xl mr-1">{city.toLowerCase()}</span>
            <ChevronDown className="w-4 h-4 opacity-70" />
            <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City" className="absolute inset-0 opacity-0 cursor-pointer">
              {(cities.length ? cities.map((c) => c.city) : ["Lagos", "Abuja", "Port Harcourt"]).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          {(tab === "feed" || tab === "wall") && info && (
            <select value={area} onChange={(e) => setArea(e.target.value)} aria-label="Area"
              className="rounded-full bg-card/95 ring-1 ring-white/10 px-3 py-2 text-sm outline-none max-w-[42vw]">
              <option value="">all areas</option>
              {info.areas.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
            </select>
          )}
          {online !== null && <span className="hidden sm:inline-flex rounded-full bg-card/95 ring-1 ring-white/10 px-3 py-2 text-sm">{online} around</span>}
          <div className="ml-auto flex items-center gap-2">
            {me && (
              <button type="button" onClick={() => setBellOpen(true)} aria-label="Notifications" className="relative w-11 h-11 rounded-full bg-card/95 ring-1 ring-white/10 grid place-items-center">
                <Bell className="w-5 h-5" />
                {unread > 0 && <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-signal" />}
              </button>
            )}
            <button type="button" onClick={() => setSetupOpen(true)} aria-label="Your city profile" className="rounded-full">
              {me?.ready ? <Avatar person={me} size={44} ring /> : <span className="inline-flex rounded-full bg-signal text-ink px-4 py-2.5 text-sm font-semibold">Join</span>}
            </button>
          </div>
        </div>
      </div>

      {/* The tab's content */}
      {tab === "map" && <MapTab city={city} reload={reload} onPeople={(a) => { setArea(a || ""); setTab("wall"); }} />}
      {tab === "feed" && <FeedTab city={city} area={area} reload={reload} me={me} needProfile={needProfile} onNewPlan={() => needProfile(() => setPlanOpen(true))} />}
      {tab === "wall" && <WallTab city={city} area={area} reload={reload} meReady={!!me?.ready} needProfile={needProfile}
        onSetStatus={() => needProfile(() => setStatusOpen(true))} onMine={setMyStatus} />}
      {tab === "rooms" && <RoomsTab city={city} me={me} needProfile={needProfile} onSetup={() => setSetupOpen(true)} />}

      {/* Tabs + the plus button */}
      <div className="fixed inset-x-0 z-30 bottom-[max(6rem,calc(env(safe-area-inset-bottom)+6rem))] md:bottom-6 px-4 pointer-events-none">
        <div className="mx-auto max-w-md flex items-center gap-3 pointer-events-auto">
          <nav aria-label="City" className="flex-1 grid grid-cols-4 rounded-[1.4rem] bg-card/95 ring-1 ring-white/10 backdrop-blur p-1.5 shadow-lg">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}
                className={`flex flex-col items-center gap-0.5 rounded-2xl py-1.5 text-[11px] font-medium ${tab === id ? "bg-white/10 text-white" : "text-white/55"}`}>
                <Icon className="w-5 h-5" /> {label}
              </button>
            ))}
          </nav>
          <button type="button" onClick={() => setPlusOpen(true)} aria-label="New"
            className="w-14 h-14 rounded-full bg-signal text-ink grid place-items-center shadow-lg active:scale-95 transition-transform">
            <Plus className="w-7 h-7" strokeWidth={2.5} />
          </button>
        </div>
      </div>

      <Sheet open={plusOpen} onClose={() => setPlusOpen(false)} title="What's the plan?">
        <div className="space-y-2">
          <button type="button" className="w-full text-left rounded-xl bg-secondary px-4 py-3" onClick={() => { setPlusOpen(false); needProfile(() => setPlanOpen(true)); }}>
            <div className="font-semibold">Post a plan</div><div className="text-sm text-muted-foreground">"Karaoke at Insomnia, Friday — looking for 3"</div>
          </button>
          <button type="button" className="w-full text-left rounded-xl bg-secondary px-4 py-3" onClick={() => { setPlusOpen(false); needProfile(() => setStatusOpen(true)); }}>
            <div className="font-semibold">Set your status</div><div className="text-sm text-muted-foreground">"free now", "need a +1 for a gig" — for 24 hours</div>
          </button>
          <button type="button" className="w-full text-left rounded-xl bg-secondary px-4 py-3" onClick={() => navigate("/start")}>
            <div className="font-semibold flex items-center gap-2"><Sparkles className="w-4 h-4 text-signal" /> Plan a trip with AI</div>
            <div className="text-sm text-muted-foreground">A full itinerary your friends can pay into</div>
          </button>
        </div>
      </Sheet>

      <ProfileSetup open={setupOpen} onClose={() => setSetupOpen(false)} onReady={() => { refresh(); bump(); }} me={me} />
      <NewPlanSheet open={planOpen} onClose={() => setPlanOpen(false)} city={city} cities={cities} onCreated={(id) => navigate(`/city/plans/${id}`)} />
      <StatusSheet open={statusOpen} onClose={() => setStatusOpen(false)} city={city} cities={cities} current={myStatus} onSaved={() => { setTab("wall"); bump(); }} />
      <Notifications open={bellOpen} onClose={() => { setBellOpen(false); refresh(); }} />
    </main>
  );
}

// ── Map ──────────────────────────────────────────────────────────────────────

function MapTab({ city, reload, onPeople }: { city: string; reload: number; onPeople: (area: string | null) => void }) {
  const [pins, setPins] = useState<MapPin[]>([]);
  const [center, setCenter] = useState<[number, number]>([6.5244, 3.3792]);
  const [sel, setSel] = useState<MapPin | null>(null);
  useEffect(() => {
    community.map(city).then((r) => { setPins(r.pins); setCenter(r.center); }).catch(() => setPins([]));
  }, [city, reload]);
  const link = sel?.kind === "plan" ? `/city/plans/${sel.id}` : sel?.kind === "event" ? `/events/${sel.id}` : sel?.kind === "nightlife" ? "/start/explore?tab=nightlife" : null;
  return (
    <div className="fixed inset-x-0 bottom-0 top-[70px]">
      <CityMap center={center} pins={pins} onSelect={setSel} />
      {sel && (
        <div className="absolute inset-x-4 bottom-44 md:bottom-28 z-10 mx-auto max-w-md rounded-2xl bg-card/95 ring-1 ring-white/10 backdrop-blur p-4 flex items-center gap-3">
          {(sel.kind === "event" || sel.kind === "nightlife") && art(sel.image, 120, 120) && (
            <img src={art(sel.image, 120, 120)!} alt="" className="w-14 h-14 rounded-xl object-cover bg-signal"
              onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-[11px] uppercase tracking-wider text-signal font-semibold">{sel.kind === "people" ? "On the wall" : sel.kind}</div>
            <div className="font-semibold truncate">{sel.title}</div>
            <div className="text-sm text-muted-foreground truncate">{sel.kind === "plan" && sel.at ? `${when(sel.at)} · ${sel.sub}` : sel.sub}</div>
          </div>
          {sel.kind === "people"
            ? <button type="button" className="kj-btn !py-2 !px-4 text-sm" onClick={() => onPeople(sel.area || null)}>See who</button>
            : link && <Link to={link} className="kj-btn !py-2 !px-4 text-sm">Open</Link>}
          <button type="button" onClick={() => setSel(null)} aria-label="Close" className="text-muted-foreground px-1">✕</button>
        </div>
      )}
      {pins.length === 0 && (
        <div className="absolute inset-x-4 bottom-44 md:bottom-28 z-10 mx-auto max-w-sm rounded-2xl bg-card/95 p-4 text-sm text-center">Nothing on the map in {city} yet — post the first plan with the + button.</div>
      )}
    </div>
  );
}

// ── Feed ─────────────────────────────────────────────────────────────────────

function FeedTab({ city, area, reload, me, needProfile, onNewPlan }: {
  city: string; area: string; reload: number; me: { ready: boolean } | null; needProfile: (go: () => void) => void; onNewPlan: () => void;
}) {
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    community.feed(city, area || null).then((r) => setItems(r.items)).catch((e) => setErr(e.message));
  }, [city, area]);
  useEffect(() => { setItems(null); load(); }, [load, reload]);
  return (
    <div className="mx-auto max-w-xl px-4 pb-48 pt-2 space-y-4">
      {err && <p className="text-sm text-destructive">{err}</p>}
      {items === null && <div className="py-16 grid place-items-center"><div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" /></div>}
      {items?.length === 0 && (
        <div className="rounded-2xl bg-card p-6 text-center space-y-3">
          <p className="font-display text-2xl">Quiet in {area || city} right now</p>
          <p className="text-sm text-muted-foreground">Start something — post a plan and people nearby can ask to join.</p>
          <button type="button" className="kj-btn" onClick={onNewPlan}>Post a plan</button>
        </div>
      )}
      {items?.map((it) => <FeedCard key={`${it.kind}:${it.id}`} item={it} signedIn={!!me} needProfile={needProfile} onChange={load} />)}
    </div>
  );
}

function FeedCard({ item, signedIn, needProfile, onChange }: { item: FeedItem; signedIn: boolean; needProfile: (go: () => void) => void; onChange: () => void }) {
  const navigate = useNavigate();
  const [saved, setSaved] = useState(!!item.saved);
  const href = item.kind === "plan" ? `/city/plans/${item.id}` : item.kind === "event" ? `/events/${item.id}` : `/plan/${item.id}`;
  async function toggleSave() {
    if (!signedIn) { navigate(`/login?next=${encodeURIComponent("/city?tab=feed")}`); return; }
    setSaved(!saved);
    await community.save(item.kind, item.id, saved).catch(() => setSaved(saved));
  }
  function share() {
    const url = `${window.location.origin}${href}`;
    if (navigator.share) navigator.share({ title: item.title, url }).catch(() => {});
    else navigator.clipboard?.writeText(url);
  }
  const image = item.kind === "plan" ? null : art(item.image, 900, 700);
  return (
    <article className="border-b border-white/10 pb-5">
      <header className="flex items-center gap-3 py-2">
        {item.kind === "plan" ? <Avatar person={item.host} size={44} /> : (
          <span className="w-11 h-11 rounded-full bg-signal text-ink grid place-items-center font-bold text-xs">{item.kind === "event" ? "EVT" : "TRIP"}</span>
        )}
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{item.kind === "plan" ? <Name person={item.host} /> : item.kind === "trip" ? item.agency : "Event"}</div>
          <div className="text-sm text-muted-foreground">
            {item.kind === "plan" ? `${ago(item.createdAt)} · plan to join` : item.kind === "event" ? `${item.plans} plan${item.plans === 1 ? "" : "s"} to join` : `${item.days} day${item.days === 1 ? "" : "s"}`}
          </div>
        </div>
        <button type="button" onClick={toggleSave} aria-label={saved ? "Saved" : "Save"} className="w-9 h-9 grid place-items-center text-white/80">
          {saved ? <BookmarkCheck className="w-5 h-5 text-signal" /> : <Bookmark className="w-5 h-5" />}
        </button>
        <button type="button" onClick={share} aria-label="Share" className="w-9 h-9 grid place-items-center text-white/80"><Share2 className="w-5 h-5" /></button>
        {item.kind === "plan" && <SafetyMenu kind="post" id={item.id} person={item.host} onBlocked={onChange} />}
      </header>
      <Link to={href} className="block rounded-2xl overflow-hidden bg-card">
        {image && <img src={image} alt="" className="w-full aspect-[4/3] object-cover" loading="lazy" />}
        <div className="p-4">
          <h3 className="text-xl font-semibold leading-snug">{item.title}</h3>
          <p className="text-sm text-muted-foreground mt-1">
            {item.kind === "plan" ? [when(item.startsAt), item.venue || item.area].filter(Boolean).join(" · ")
              : [item.date && new Date(`${item.date.slice(0, 10)}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }), item.venue,
                 item.kind === "trip" && item.perPerson ? `${fmtNGN(item.perPerson)} per person` : null,
                 item.kind === "event" && item.ticketUrl ? "tickets online" : null].filter(Boolean).join(" · ")}
          </p>
          {item.kind === "plan" && item.body && <p className="text-sm mt-2 line-clamp-3">{item.body}</p>}
        </div>
      </Link>
      <footer className="flex items-center justify-between pt-3 text-sm">
        {item.kind === "plan" ? (
          <>
            <span className="text-muted-foreground">{item.spotsLeft > 0 ? `${item.spotsLeft} spot${item.spotsLeft === 1 ? "" : "s"} left` : "full"}{item.cost ? ` · ${fmtNGN(item.cost)} each` : ""}</span>
            {item.myStatus === "host" ? <Link to={href} className="font-semibold text-signal">your plan →</Link>
              : item.myStatus === "approved" ? <Link to={`/city/rooms/${encodeURIComponent(item.roomId)}`} className="font-semibold text-signal">you're in · chat →</Link>
              : item.myStatus === "pending" ? <span className="text-muted-foreground">asked ✓</span>
              : item.spotsLeft > 0 && (
                <button type="button" onClick={() => needProfile(() => navigate(href))} className="inline-flex items-center gap-2 font-semibold text-signal">
                  <Hand className="w-5 h-5" /> ask to join
                </button>
              )}
          </>
        ) : item.kind === "event" ? (
          <>
            <span className="text-muted-foreground">{item.priceMin ? `from ${fmtNGN(item.priceMin)}` : "free entry"}</span>
            <Link to={href} className="inline-flex items-center gap-2 font-semibold text-signal"><Hand className="w-5 h-5" /> make a plan</Link>
          </>
        ) : (
          <>
            <span className="text-muted-foreground">Pay in full or monthly</span>
            <Link to={href} className="font-semibold text-signal">see trip →</Link>
          </>
        )}
      </footer>
    </article>
  );
}

// ── Wall ─────────────────────────────────────────────────────────────────────

function WallTab({ city, area, reload, meReady, needProfile, onSetStatus, onMine }: {
  city: string; area: string; reload: number; meReady: boolean; needProfile: (go: () => void) => void;
  onSetStatus: () => void; onMine: (m: { text: string; area: string | null } | null) => void;
}) {
  const [list, setList] = useState<WallStatus[] | null>(null);
  const [mine, setMine] = useState<{ text: string; area: string | null } | null>(null);
  const [open, setOpen] = useState<WallStatus | null>(null);
  const load = useCallback(() => {
    community.wall(city, area || null).then((r) => { setList(r.statuses.filter((s) => !s.mine)); setMine(r.mine); onMine(r.mine); }).catch(() => setList([]));
  }, [city, area, onMine]);
  useEffect(() => { load(); }, [load, reload]);
  return (
    <div className="mx-auto max-w-3xl px-4 pb-48 pt-2">
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        <button type="button" onClick={onSetStatus}
          className="rounded-3xl bg-forest/80 bg-[#173a2b] p-4 min-h-[170px] text-left flex flex-col justify-between">
          <span className="text-signal font-semibold">you</span>
          <span className="text-lg font-semibold leading-snug">{mine ? mine.text : meReady ? "set your status" : "join to go on the wall"}</span>
        </button>
        {list?.map((s) => (
          <button type="button" key={s.person.id} onClick={() => setOpen(s)}
            className="rounded-3xl bg-card p-4 min-h-[170px] text-left flex flex-col justify-between gap-3">
            <span className="flex items-center gap-2 min-w-0"><Avatar person={s.person} size={36} /><Name person={s.person} className="text-white/80" /></span>
            <span className="text-lg leading-snug">{s.text}</span>
            <span className="text-xs text-muted-foreground">{s.area || city} · {ago(s.at)}</span>
          </button>
        ))}
      </div>
      {list?.length === 0 && <p className="text-center text-sm text-muted-foreground mt-8">No one's on the {area || city} wall yet. Be the first.</p>}
      <PersonSheet status={open} onClose={() => setOpen(null)} needProfile={needProfile} onBlocked={() => { setOpen(null); load(); }} />
    </div>
  );
}

function PersonSheet({ status, onClose, needProfile, onBlocked }: { status: WallStatus | null; onClose: () => void; needProfile: (go: () => void) => void; onBlocked: () => void }) {
  const navigate = useNavigate();
  const [msg, setMsg] = useState("");
  const [state, setState] = useState<"idle" | "sent" | "err">("idle");
  const [err, setErr] = useState("");
  useEffect(() => { setMsg(status ? `Hey ${status.person.name}! ` : ""); setState("idle"); setErr(""); }, [status]);
  if (!status) return null;
  async function send() {
    try { const r = await community.dm(status!.person.id, msg); setState("sent"); setTimeout(() => navigate(`/city/rooms/${encodeURIComponent(r.roomId)}`), 600); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send."); setState("err"); }
  }
  return (
    <Sheet open onClose={onClose} title={status.person.name}>
      <div className="space-y-3">
        <div className="flex items-center gap-3">
          <Avatar person={status.person} size={56} />
          <div className="min-w-0 flex-1">
            <Name person={status.person} className="font-semibold" />
            {status.person.handle && <Link to={`/u/${status.person.handle}`} className="block text-sm text-muted-foreground">@{status.person.handle}</Link>}
          </div>
          <SafetyMenu kind="status" id={status.person.id} person={status.person} onBlocked={onBlocked} />
        </div>
        <p className="text-lg">“{status.text}”</p>
        <textarea value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={500} rows={2} className="w-full rounded-xl bg-secondary px-4 py-3 text-sm outline-none" />
        {err && <p className="text-sm text-destructive">{err}</p>}
        <button type="button" disabled={state === "sent" || msg.trim().length < 2} onClick={() => needProfile(send)} className="kj-btn w-full">
          {state === "sent" ? "Request sent ✓" : "Send a message request"}
        </button>
        <p className="text-xs text-muted-foreground">They'll see your first message and can accept, ignore or block. Meet in public, and never send money.</p>
      </div>
    </Sheet>
  );
}

// ── Rooms ────────────────────────────────────────────────────────────────────

function RoomsTab({ city, me, needProfile, onSetup }: { city: string; me: { ready: boolean } | null; needProfile: (go: () => void) => void; onSetup: () => void }) {
  const navigate = useNavigate();
  const [mine, setMine] = useState<RoomSummary[] | null>(null);
  const [areaRooms, setAreaRooms] = useState<AreaRoom[]>([]);
  useEffect(() => {
    if (!me) { setMine([]); return; }
    community.rooms(city).then((r) => { setMine(r.mine); setAreaRooms(r.areas); }).catch(() => setMine([]));
  }, [city, me]);
  const requests = useMemo(() => (mine || []).filter((r) => r.request === "received"), [mine]);
  if (!me) {
    return (
      <div className="mx-auto max-w-md px-4 pt-10 text-center space-y-3">
        <p className="font-display text-2xl">Chat with your plans and your area</p>
        <p className="text-sm text-muted-foreground">Every plan has its own chat for the people going, and each area has an open room.</p>
        <button type="button" className="kj-btn" onClick={onSetup}>Join the city</button>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-xl px-4 pb-48 pt-2 space-y-6">
      {requests.length > 0 && (
        <section>
          <h2 className="text-sm uppercase tracking-wider text-signal font-semibold mb-2">Message requests</h2>
          <ul className="space-y-2">{requests.map((r) => <RoomRow key={r.id} r={r} />)}</ul>
        </section>
      )}
      <section>
        <h2 className="text-sm uppercase tracking-wider text-muted-foreground font-semibold mb-2">Your chats</h2>
        {mine?.filter((r) => r.request !== "received").length === 0 && <p className="text-sm text-muted-foreground">Join a plan or an area room below and it shows up here.</p>}
        <ul className="space-y-2">{mine?.filter((r) => r.request !== "received").map((r) => <RoomRow key={r.id} r={r} />)}</ul>
      </section>
      <section>
        <h2 className="text-sm uppercase tracking-wider text-muted-foreground font-semibold mb-2">Area rooms in {city}</h2>
        <ul className="grid grid-cols-2 gap-2">
          {areaRooms.map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => needProfile(() => navigate(`/city/rooms/${encodeURIComponent(a.id)}`))}
                className="w-full text-left rounded-2xl bg-card p-3">
                <div className="font-semibold truncate">{a.area || `All of ${city}`}</div>
                <div className="text-xs text-muted-foreground">{a.recentMessages ? `${a.recentMessages} today` : "quiet"}{a.joined ? " · joined" : ""}</div>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function RoomRow({ r }: { r: RoomSummary }) {
  return (
    <li>
      <Link to={`/city/rooms/${encodeURIComponent(r.id)}`} className="flex items-center gap-3 rounded-2xl bg-card p-3">
        {r.with ? <Avatar person={r.with} size={44} /> : (
          <span className="w-11 h-11 rounded-full bg-secondary grid place-items-center text-xs font-bold">{r.kind === "plan" ? "PLAN" : "AREA"}</span>
        )}
        <div className="min-w-0 flex-1">
          <div className="font-semibold truncate">{r.name}</div>
          <div className="text-sm text-muted-foreground truncate">{r.request === "received" ? "wants to chat" : r.request === "sent" ? "request sent" : r.lastMessage || "no messages yet"}</div>
        </div>
        {r.lastAt && <span className="text-xs text-muted-foreground">{ago(r.lastAt)}</span>}
        {r.unread && <span className="w-2.5 h-2.5 rounded-full bg-signal" aria-label="Unread" />}
      </Link>
    </li>
  );
}

// ── Notifications ────────────────────────────────────────────────────────────

function Notifications({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [list, setList] = useState<Notification[] | null>(null);
  useEffect(() => {
    if (!open) return;
    community.notifications().then((r) => { setList(r.notifications); community.readNotifications().catch(() => {}); }).catch(() => setList([]));
  }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title="Notifications">
      {list?.length === 0 && <p className="text-sm text-muted-foreground">Nothing yet.</p>}
      <ul className="space-y-2">
        {list?.map((n) => (
          <li key={n.id}>
            <Link to={n.link || "/city"} onClick={onClose} className={`block rounded-xl px-4 py-3 ${n.read ? "bg-secondary/50" : "bg-secondary"}`}>
              <div className="font-semibold text-sm">{n.title}</div>
              {n.body && <div className="text-sm text-muted-foreground line-clamp-2">{n.body}</div>}
              <div className="text-xs text-muted-foreground mt-1">{ago(n.at)}</div>
            </Link>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

export type { Plan };
