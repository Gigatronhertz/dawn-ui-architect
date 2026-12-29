import { genderPriceText } from "@/lib/experienceTypes";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bookmark, BookmarkCheck, Hand, Share2 } from "lucide-react";
import { Avatar, Name, SafetyMenu, Sheet } from "@/components/city/bits";
import { Img, PostMedia } from "@/components/city/photos";
import {
  ago, art, community, pic, when,
  type AreaRoom, type FeedItem, type Person, type Notification, type RoomSummary, type WallStatus,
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
    if (!signedIn) { navigate(`/login?next=${encodeURIComponent("/connect?tab=plans")}`); return; }
    setSaved(!saved);
    await community.save(item.kind, item.id, saved).catch(() => setSaved(saved));
  }
  function share() {
    const url = `${window.location.origin}${href}`;
    if (navigator.share) navigator.share({ title: item.title, url }).catch(() => {});
    else navigator.clipboard?.writeText(url);
  }
  const image = item.kind === "plan" ? null : art(item.image, 1200, 900);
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

  // Every card is a post: who, the picture (or the plan set large), a row of actions, then the caption.
  const head = item.kind === "plan"
    ? { who: <Name person={item.host} className="font-semibold" />, avatar: <span className="rounded-full p-[2px] bg-signal"><span className="block rounded-full p-[2px] bg-card"><Avatar person={item.host} size={34} /></span></span>,
        sub: [item.area || item.venue, `${ago(item.createdAt)} ago`].filter(Boolean).join(" · ") }
    : { who: <span className="font-semibold">{item.kind === "trip" ? item.agency : item.venue || "Event"}</span>,
        avatar: <span className="w-[42px] h-[42px] rounded-full bg-ink text-signal grid place-items-center font-display text-lg">{(item.kind === "trip" ? item.agency : item.title)[0]}</span>,
        sub: item.kind === "trip" ? "Trip" : "Event" };
  const action = item.kind === "plan"
    ? item.myStatus === "host" ? <Link to={href} className="kj-post-btn is-dark">Your plan</Link>
      : item.myStatus === "approved" ? <Link to={`/city/rooms/${encodeURIComponent(item.roomId)}`} className="kj-post-btn is-dark">Open the chat</Link>
      : item.myStatus === "pending" ? <span className="kj-post-btn is-quiet">Asked to join</span>
      : item.spotsLeft > 0 ? <button type="button" onClick={() => needProfile(() => navigate(href))} className="kj-post-btn"><Hand className="w-4 h-4" /> Ask to join</button>
      : <span className="kj-post-btn is-quiet">Full</span>
    : <Link to={href} className="kj-post-btn">{item.kind === "event" ? "Make a plan" : "See the trip"}</Link>;
  const pic1 = item.kind === "plan" ? pic(item.image) : image;
  return (
    <article className="rounded-3xl bg-card overflow-hidden">
      <header className="flex items-center gap-3 px-3 py-2.5">
        {head.avatar}
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate">{head.who}</div>
          <div className="text-xs text-muted-foreground truncate">{head.sub}</div>
        </div>
        {item.kind === "plan" && <SafetyMenu light kind="post" id={item.id} person={item.host} onBlocked={onChange} />}
      </header>
      <PostMedia label={item.title} onOpen={() => navigate(href)} onDouble={() => { if (!saved) toggleSave(); }}>
        {pic1 ? (
          <span className={`block w-full bg-secondary ${item.kind === "plan" ? "aspect-[4/5]" : "aspect-[4/3]"}`}>
            <Img src={pic1} alt="" loading="lazy" className="w-full h-full object-cover" />
          </span>
        ) : (
          <span className="flex items-end w-full aspect-[4/3] bg-signal text-ink p-5 font-display text-[28px] leading-[1.08]">{item.title}</span>
        )}
        {dateLabel && <span className="absolute left-3 top-3 rounded-full bg-ink text-white text-sm font-semibold px-3 py-1.5">{dateLabel}</span>}
      </PostMedia>
      <div className="flex items-center gap-1 px-3 pt-3">
        {action}
        <span className="ml-auto flex items-center">{tools(false)}</span>
      </div>
      <div className="px-4 pt-2 pb-4 space-y-1 text-[15px]">
        {item.kind === "plan" && (
          <p className="font-semibold">{item.going > 0 ? `${item.going} going · ` : ""}{item.spotsLeft > 0 ? `${item.spotsLeft} spot${item.spotsLeft === 1 ? "" : "s"} left` : "Full"}{item.cost ? ` · about ${fmtNGN(item.cost)} each` : ""}</p>
        )}
        <Link to={href} className="block">
          {(pic1 || item.kind !== "plan") && <span className="font-semibold">{item.title} </span>}
          {item.kind === "plan" && item.body && <span className="line-clamp-2">{item.body}</span>}
        </Link>
        <p className="text-sm text-muted-foreground">
          {item.kind === "plan" ? [when(item.startsAt), item.venue].filter(Boolean).join(" · ")
            : item.kind === "event" ? `${genderPriceText(item) ?? (item.priceMin ? `From ${fmtNGN(item.priceMin)}` : "Free entry")}${item.plans ? ` · ${item.plans} plan${item.plans === 1 ? "" : "s"} going` : ""}`
            : `${item.perPerson ? `${fmtNGN(item.perPerson)} per person · ` : ""}pay in full or monthly`}
        </p>
      </div>
    </article>
  );
}

export function PeopleWall({ city, area, reload, meReady, me = null, needProfile, onSetStatus, onMine }: {
  city: string; area: string; reload: number; meReady: boolean; me?: Pick<Person, "name" | "photo"> | null; needProfile: (go: () => void) => void;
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
      {/* Notes over faces: what each person's up for, where, and how long ago. */}
      <ul className="grid grid-cols-3 md:grid-cols-4 gap-x-3 gap-y-6 pt-10">
        <li>
          <button type="button" onClick={onSetStatus} className="kj-note w-full">
            <span className="kj-note-text is-mine">{mine ? mine.text : meReady ? "What are you up for?" : "Join to go on the wall"}</span>
            <span className="relative">
              <span className={`block rounded-full p-[3px] ${mine ? "bg-signal" : "bg-secondary"}`}><span className="block rounded-full p-[2px] bg-background"><Avatar person={me} size={68} /></span></span>
              {!mine && <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-signal text-ink grid place-items-center font-bold ring-2 ring-background">+</span>}
            </span>
            <span className="text-sm font-semibold">You</span>
          </button>
        </li>
        {list?.map((s) => (
          <li key={s.person.id}>
            <button type="button" onClick={() => setOpen(s)} className="kj-note w-full">
              <span className="kj-note-text">{s.text}</span>
              <span className="block rounded-full p-[3px] bg-signal"><span className="block rounded-full p-[2px] bg-background"><Avatar person={s.person} size={68} /></span></span>
              <span className="text-sm font-semibold truncate max-w-full">{s.person.name.split(" ")[0]}</span>
              <span className="text-xs text-muted-foreground -mt-1 truncate max-w-full">{s.area || city} · {ago(s.at)}</span>
            </button>
          </li>
        ))}
      </ul>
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
          {state === "sent" ? "Request sent" : "Send a message request"}
        </button>
        <p className="text-xs text-muted-foreground">They'll see your first message and can accept, ignore or block. Meet in public, and never send money.</p>
      </div>
    </Sheet>
  );
}

export function ChatsList({ city, me, needProfile, onSetup }: { city: string; me: (Pick<Person, "name" | "photo"> & { ready: boolean }) | null; needProfile: (go: () => void) => void; onSetup: () => void }) {
  const navigate = useNavigate();
  const [mine, setMine] = useState<RoomSummary[] | null>(null);
  const [areaRooms, setAreaRooms] = useState<AreaRoom[]>([]);
  const [free, setFree] = useState<WallStatus[]>([]);
  const [myNote, setMyNote] = useState<{ text: string } | null>(null);
  const [open, setOpen] = useState<WallStatus | null>(null);
  const [q, setQ] = useState("");
  const [showRequests, setShowRequests] = useState(false);
  const load = useCallback(() => {
    community.wall(city).then((r) => { setFree(r.statuses.filter((x) => !x.mine)); setMyNote(r.mine); }).catch(() => setFree([]));
  }, [city]);
  useEffect(() => {
    load();
    if (!me) { setMine([]); return; }
    community.rooms(city).then((r) => { setMine(r.mine); setAreaRooms(r.areas); }).catch(() => setMine([]));
  }, [city, me, load]);
  const requests = useMemo(() => (mine || []).filter((r) => r.request === "received"), [mine]);
  // Trip chats first: the people you're actually travelling with.
  const chats = useMemo(() => (mine || [])
    .filter((r) => r.request !== "received" && (!q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => Number(b.kind === "trip") - Number(a.kind === "trip")), [mine, q]);
  const rooms = [...areaRooms].sort((a, b) => Number(!a.joined) - Number(!b.joined) || b.recentMessages - a.recentMessages);

  return (
    <div className="mx-auto max-w-xl pb-48">
      {/* Notes: who's free right now. Tap a face to send a request. */}
      <div className="flex gap-4 overflow-x-auto no-scrollbar px-4 pt-10 pb-2" aria-label={`Free now in ${city}`}>
        <Link to="/start/explore?compose=status" className="kj-note shrink-0 w-[76px]">
          <span className="kj-note-text is-mine">{myNote ? myNote.text : "Your note"}</span>
          <span className="relative">
            <Avatar person={me} size={64} />
            {!myNote && <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-signal text-ink grid place-items-center font-bold ring-2 ring-background">+</span>}
          </span>
          <span className="text-xs">You</span>
        </Link>
        {free.map((f) => (
          <button key={f.person.id} type="button" onClick={() => setOpen(f)} className="kj-note shrink-0 w-[76px]">
            <span className="kj-note-text">{f.text}</span>
            <span className="block rounded-full p-[2px] bg-signal"><span className="block rounded-full p-[2px] bg-background"><Avatar person={f.person} size={58} /></span></span>
            <span className="text-xs truncate max-w-full">{f.person.name.split(" ")[0]}</span>
          </button>
        ))}
      </div>

      {!me ? (
        <div className="px-4 pt-8 text-center space-y-3">
          <p className="font-display text-2xl">Chat with the people you're going with</p>
          <p className="text-sm text-muted-foreground">Every trip you book and every plan you join has its own chat, and each area has an open room.</p>
          <button type="button" className="kj-btn" onClick={onSetup}>Join Karije Connect</button>
        </div>
      ) : (
        <>
          <div className="px-4 pt-4">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your chats" aria-label="Search your chats"
              className="w-full rounded-full bg-secondary px-4 py-2.5 text-[15px] outline-none" />
          </div>

          <div className="flex items-baseline justify-between px-4 pt-5 pb-1">
            <h2 className="font-semibold text-lg">{showRequests ? "Message requests" : "Messages"}</h2>
            {(requests.length > 0 || showRequests) && (
              <button type="button" onClick={() => setShowRequests(!showRequests)} className="text-sm font-semibold text-foreground underline decoration-signal decoration-2 underline-offset-4">
                {showRequests ? "Back to messages" : `Requests (${requests.length})`}
              </button>
            )}
          </div>
          <ul>
            {(showRequests ? requests : chats).map((r) => <RoomRow key={r.id} r={r} />)}
          </ul>
          {!showRequests && chats.length === 0 && (
            <p className="px-4 py-6 text-[15px] text-muted-foreground">{q ? "No chats match that." : "Book a trip or join a plan, and its chat shows up here."}</p>
          )}

          <h2 className="font-semibold text-lg px-4 pt-6 pb-3">Rooms in {city}</h2>
          <div className="flex gap-4 overflow-x-auto no-scrollbar px-4" aria-label={`Area rooms in ${city}`}>
            {rooms.map((a) => (
              <button key={a.id} type="button" onClick={() => needProfile(() => navigate(`/city/rooms/${encodeURIComponent(a.id)}`))}
                className="kj-note shrink-0 w-[72px]">
                <span className={`relative w-16 h-16 rounded-full grid place-items-center font-display text-2xl ${a.joined ? "bg-signal text-ink" : "bg-ink text-white"}`}>
                  {(a.area || city)[0]}
                  {a.recentMessages > 0 && <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-signal text-ink text-xs font-bold grid place-items-center ring-2 ring-background">{a.recentMessages}</span>}
                </span>
                <span className="text-xs truncate max-w-full">{a.area || `All of ${city}`}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <PersonSheet status={open} onClose={() => setOpen(null)} needProfile={needProfile} onBlocked={() => { setOpen(null); load(); }} />
    </div>
  );
}

function RoomRow({ r }: { r: RoomSummary }) {
  const preview = r.request === "received" ? "Wants to chat" : r.request === "sent" ? "Request sent" : r.lastMessage || (r.kind === "trip" ? "Trip chat · say hi to your group" : "No messages yet");
  return (
    <li>
      <Link to={`/city/rooms/${encodeURIComponent(r.id)}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-secondary/60 active:bg-secondary transition-colors">
        {r.with ? <Avatar person={r.with} size={56} /> : (
          <span className={`w-14 h-14 rounded-full grid place-items-center font-display text-xl shrink-0 ${r.kind === "plan" || r.kind === "trip" ? "bg-signal text-ink" : "bg-ink text-white"}`}>
            {(r.area || r.name).trim()[0]?.toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className={`truncate ${r.unread ? "font-bold" : "font-medium"}`}>{r.name}</div>
          <div className={`text-sm truncate ${r.unread ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
            {preview}{r.lastAt ? ` · ${ago(r.lastAt)}` : ""}
          </div>
        </div>
        {r.unread && <span className="w-2.5 h-2.5 rounded-full bg-signal shrink-0" aria-label="Unread" />}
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

