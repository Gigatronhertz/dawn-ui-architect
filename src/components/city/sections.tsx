import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bookmark, BookmarkCheck, Hand, Share2 } from "lucide-react";
import { Avatar, Name, SafetyMenu, Sheet } from "@/components/city/bits";
import {
  ago, art, community, pic, when,
  type AreaRoom, type FeedItem, type Notification, type RoomSummary, type WallStatus,
} from "@/lib/community";

/**
 * The community lists, shared by Explore (plans and people), the Chats page
 * and My Plans (notifications). Colours come from the page's theme tokens, so
 * they read right on the light list and on dark screens.
 */

const fmtNGN = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

export function PlansFeed({ city, area, reload, me, needProfile, onNewPlan }: {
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
    if (!signedIn) { navigate(`/login?next=${encodeURIComponent("/start/explore?tab=plans&view=list")}`); return; }
    setSaved(!saved);
    await community.save(item.kind, item.id, saved).catch(() => setSaved(saved));
  }
  function share() {
    const url = `${window.location.origin}${href}`;
    if (navigator.share) navigator.share({ title: item.title, url }).catch(() => {});
    else navigator.clipboard?.writeText(url);
  }
  const image = item.kind === "plan" ? null : art(item.image, 900, 700);
  const dateLabel = item.kind !== "plan" && item.date
    ? new Date(`${item.date.slice(0, 10)}T12:00:00`).toLocaleDateString("en-NG", { weekday: "short", day: "numeric", month: "short" }) : null;
  const tools = (dark: boolean) => (
    <>
      <button type="button" onClick={toggleSave} aria-label={saved ? "Saved" : "Save"} className={`w-9 h-9 grid place-items-center rounded-full ${dark ? "hover:bg-white/10" : "hover:bg-secondary"}`}>
        {saved ? <BookmarkCheck className="w-5 h-5 text-signal" /> : <Bookmark className="w-5 h-5" />}
      </button>
      <button type="button" onClick={share} aria-label="Share" className={`w-9 h-9 grid place-items-center rounded-full ${dark ? "hover:bg-white/10" : "hover:bg-secondary"}`}><Share2 className="w-5 h-5" /></button>
    </>
  );

  // Plans are ink cards everywhere on Karije: the host, the plan, who's going, one action.
  if (item.kind === "plan") {
    return (
      <article className="kj-dark rounded-2xl bg-ink text-white p-5 space-y-3">
        {item.image && (
          <Link to={`/city/plans/${item.id}`} className="block -mx-5 -mt-5 mb-4" tabIndex={-1} aria-hidden="true">
            <img src={pic(item.image) || ""} alt="" loading="lazy" className="w-full h-44 object-cover rounded-t-2xl"
              onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "none"; }} />
          </Link>
        )}
        <header className="flex items-center gap-3">
          <Avatar person={item.host} size={40} />
          <div className="min-w-0 flex-1">
            <Name person={item.host} className="font-semibold" />
            <div className="text-sm text-white/75">is hosting · posted {ago(item.createdAt)} ago</div>
          </div>
          {tools(true)}
          <SafetyMenu kind="post" id={item.id} person={item.host} onBlocked={onChange} />
        </header>
        <Link to={href} className="block">
          <h3 className="text-2xl font-display leading-tight">{item.title}</h3>
          <p className="text-[15px] text-white/80 mt-1">{[when(item.startsAt), item.venue || item.area].filter(Boolean).join(" · ")}</p>
          {item.body && <p className="text-[15px] mt-2 line-clamp-3 text-white/90">{item.body}</p>}
        </Link>
        <footer className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[15px] text-white/80">
            {item.going > 0 ? `${item.going} going · ` : ""}{item.spotsLeft > 0 ? `${item.spotsLeft} spot${item.spotsLeft === 1 ? "" : "s"} left` : "Full"}{item.cost ? ` · ${fmtNGN(item.cost)} each` : ""}
          </span>
          {item.myStatus === "host" ? <Link to={href} className="font-semibold text-signal">Your plan →</Link>
            : item.myStatus === "approved" ? <Link to={`/city/rooms/${encodeURIComponent(item.roomId)}`} className="font-semibold text-signal">You're in · chat →</Link>
            : item.myStatus === "pending" ? <span className="text-white/75">Asked ✓</span>
            : item.spotsLeft > 0 && (
              <button type="button" onClick={() => needProfile(() => navigate(href))} className="inline-flex items-center gap-2 rounded-full bg-signal text-ink font-semibold px-4 py-2">
                <Hand className="w-4 h-4" /> Ask to join
              </button>
            )}
        </footer>
      </article>
    );
  }

  // Events and trips lead with their picture, like trip cards elsewhere.
  return (
    <article className="rounded-2xl bg-card overflow-hidden">
      <Link to={href} className="block relative bg-ink">
        {image && <img src={image} alt="" className="w-full aspect-[16/10] object-cover" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />}
        {!image && <div className="w-full aspect-[16/10]" />}
        {dateLabel && <span className="absolute left-3 top-3 rounded-xl bg-signal text-ink text-sm font-semibold px-3 py-1.5">{dateLabel}</span>}
      </Link>
      <div className="p-4 space-y-2">
        <div className="flex items-start gap-2">
          <Link to={href} className="min-w-0 flex-1">
            <h3 className="text-xl font-display leading-tight">{item.title}</h3>
            <p className="text-[15px] text-muted-foreground mt-1">
              {[item.kind === "trip" ? item.agency : null, item.venue, item.kind === "trip" && item.perPerson ? `${fmtNGN(item.perPerson)} per person` : null].filter(Boolean).join(" · ")}
            </p>
          </Link>
          {tools(false)}
        </div>
        <footer className="flex items-center justify-between gap-3">
          <span className="text-[15px] text-muted-foreground">
            {item.kind === "event" ? `${item.priceMin ? `From ${fmtNGN(item.priceMin)}` : "Free entry"}${item.plans ? ` · ${item.plans} plan${item.plans === 1 ? "" : "s"} going` : ""}` : "Pay in full or monthly"}
          </span>
          <Link to={href} className="font-semibold underline underline-offset-4 decoration-2 decoration-signal">{item.kind === "event" ? "Make a plan" : "See the trip"}</Link>
        </footer>
      </div>
    </article>
  );
}

export function PeopleWall({ city, area, reload, meReady, needProfile, onSetStatus, onMine }: {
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
          className="rounded-3xl bg-ink text-white p-4 min-h-[170px] text-left flex flex-col justify-between">
          <span className="text-signal font-semibold">you</span>
          <span className="text-lg font-semibold leading-snug">{mine ? mine.text : meReady ? "set your status" : "join to go on the wall"}</span>
        </button>
        {list?.map((s) => (
          <button type="button" key={s.person.id} onClick={() => setOpen(s)}
            className="rounded-3xl bg-card p-4 min-h-[170px] text-left flex flex-col justify-between gap-3">
            <span className="flex items-center gap-2 min-w-0"><Avatar person={s.person} size={36} /><Name person={s.person} className="text-foreground/80" /></span>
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

export function ChatsList({ city, me, needProfile, onSetup }: { city: string; me: { ready: boolean } | null; needProfile: (go: () => void) => void; onSetup: () => void }) {
  const navigate = useNavigate();
  const [mine, setMine] = useState<RoomSummary[] | null>(null);
  const [areaRooms, setAreaRooms] = useState<AreaRoom[]>([]);
  const [showAll, setShowAll] = useState(false);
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
          <h2 className="font-display text-2xl mb-3">Message requests</h2>
          <ul className="space-y-2">{requests.map((r) => <RoomRow key={r.id} r={r} />)}</ul>
        </section>
      )}
      <section>
        <h2 className="font-display text-2xl mb-3">Your chats</h2>
        {mine?.filter((r) => r.request !== "received").length === 0 && <p className="text-sm text-muted-foreground">Join a plan or an area room below and it shows up here.</p>}
        <ul className="space-y-2">{mine?.filter((r) => r.request !== "received").map((r) => <RoomRow key={r.id} r={r} />)}</ul>
      </section>
      <section>
        <h2 className="font-display text-2xl mb-3">Rooms in {city}</h2>
        <ul className="grid grid-cols-2 gap-2">
          {[...areaRooms].sort((a, b) => Number(!a.joined) - Number(!b.joined) || b.recentMessages - a.recentMessages)
            .filter((a, i) => showAll || i < 4 || a.joined || a.recentMessages > 0)
            .map((a) => (
            <li key={a.id}>
              <button type="button" onClick={() => needProfile(() => navigate(`/city/rooms/${encodeURIComponent(a.id)}`))}
                className="w-full text-left rounded-2xl bg-card p-3">
                <div className="font-semibold truncate">{a.area || `All of ${city}`}</div>
                <div className="text-xs text-muted-foreground">{a.recentMessages ? `${a.recentMessages} today` : "quiet"}{a.joined ? " · joined" : ""}</div>
              </button>
            </li>
          ))}
        </ul>
        {!showAll && areaRooms.length > 4 && (
          <button type="button" onClick={() => setShowAll(true)} className="mt-3 text-sm font-semibold underline underline-offset-4">
            All {areaRooms.length} areas in {city}
          </button>
        )}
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

export function NotificationsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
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
            <Link to={n.link || "/start/explore"} onClick={onClose} className={`block rounded-xl px-4 py-3 ${n.read ? "bg-secondary/50" : "bg-secondary"}`}>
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

