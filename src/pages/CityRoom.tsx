import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Camera, Send, Smile } from "lucide-react";
import { Avatar, Name, SafetyMenu } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { Face, seedFace } from "@/components/city/Face";
import { STICKERS, Sticker } from "@/components/city/Person";
import { FaceMaker } from "@/components/city/FaceMaker";
import { Img, Lightbox, shrinkPhoto } from "@/components/city/photos";
import { ApiError } from "@/lib/api";
import { community, pic, type ChatMessage, type Person, type RoomDetail } from "@/lib/community";

const POLL_MS = 3000;
const TZ = "Africa/Lagos";
const time = (t: number) => new Date(t * 1000).toLocaleTimeString("en-NG", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const dayKey = (t: number) => new Date(t * 1000).toLocaleDateString("en-CA", { timeZone: TZ });
function dayLabel(t: number) {
  const k = dayKey(t), now = Date.now() / 1000;
  if (k === dayKey(now)) return "Today";
  if (k === dayKey(now - 86400)) return "Yesterday";
  return new Date(t * 1000).toLocaleDateString("en-NG", { timeZone: TZ, weekday: "long", day: "numeric", month: "short" });
}
/** Everyone gets their own colour in a group chat; yours is always yellow. */
function hueOf(p: Person | null) {
  const s = p?.id || p?.name || "?";
  return [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 11);
}
const NAME_COLOURS = ["#5EC8FF", "#FF7A45", "#7CE38B", "#FF5C8A", "#4FD1C5", "#FFB86B", "#A3B8FF"];
const colourOf = (m: ChatMessage) => (m.mine ? "hsl(var(--signal))" : NAME_COLOURS[hueOf(m.from) % NAME_COLOURS.length]);

/**
 * /city/rooms/:id — a chat: a plan's room, an area room, or a direct message.
 * Laid out the way people read a group chat on a phone: each person's run
 * of messages sits under their name in their colour, with a bar down the
 * side. Messages can be words, a photo, or a sticker made from your face.
 */
export default function CityRoom() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { me, loaded, refresh } = useCommunityMe();
  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [seenUpTo, setSeenUpTo] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [setup, setSetup] = useState(false);
  const [tray, setTray] = useState(false);
  const [making, setMaking] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const last = useRef(0);
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async (fresh = false) => {
    try {
      const r = await community.room(id, fresh ? undefined : last.current || undefined);
      setRoom(r.room);
      if (fresh) setMsgs(r.messages);
      else if (r.messages.length) setMsgs((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))]);
      last.current = Math.max(last.current, r.last);
      setSeenUpTo(r.seenUpTo ?? null);
      setErr("");
    } catch (e) {
      if (e instanceof ApiError && e.code === "PROFILE") setSetup(true);
      setErr(e instanceof Error ? e.message : "Couldn't load the chat.");
    }
  }, [id]);

  useEffect(() => {
    if (!loaded) return;
    if (!me?.ready) { setSetup(true); return; }
    last.current = 0;
    load(true);
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load, loaded, me?.ready]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length, tray]);
  useEffect(() => { if (room) document.title = `${room.name} · Karije`; }, [room]);

  function added(m: ChatMessage) {
    setMsgs((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
    last.current = Math.max(last.current, m.id);
    if (room?.kind === "area" && !room.joined) setRoom({ ...room, joined: true });
  }
  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try { const r = await community.send(id, body); setText(""); added(r.message); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send."); }
    finally { setSending(false); }
  }
  async function sticker(s: string) {
    setTray(false);
    try { added((await community.sendSticker(id, s)).message); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send that sticker."); }
  }
  async function photo(f: File | undefined) {
    if (!f) return;
    setUploading(true); setErr("");
    try {
      const up = await community.uploadPlanPhoto(await shrinkPhoto(f));
      added((await community.sendPhoto(id, up.id, text.trim() || undefined)).message);
      setText("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send that photo."); }
    finally { setUploading(false); if (file.current) file.current.value = ""; }
  }
  async function accept(ok: boolean) {
    await community.acceptDm(id, ok).catch(() => {});
    if (ok) load(true); else navigate("/connect");
  }

  const photos = useMemo(() => msgs.filter((m) => m.kind === "photo" && m.image).map((m) => pic(m.image)!), [msgs]);
  const myLast = [...msgs].reverse().find((m) => m.mine);
  const accepted = room?.kind !== "dm" || !room.request;
  const canType = room && !(room.request === "received") && !(room.request === "sent" && msgs.some((m) => m.mine));
  const myFace = me?.face || null;

  return (
    <main className="kj-dark fixed inset-0 z-[55] bg-ink text-foreground flex flex-col">
      <header className="flex items-center gap-3 px-3 pt-[max(0.6rem,env(safe-area-inset-top))] pb-2.5">
        <button type="button" onClick={() => navigate(id.startsWith("trip:") ? `/plan/${id.slice(5)}` : "/connect")} aria-label="Back" className="w-10 h-10 rounded-full grid place-items-center hover:bg-white/10"><ArrowLeft className="w-5 h-5" /></button>
        {room?.with ? (
          room.with.handle ? <Link to={`/u/${room.with.handle}`} aria-label={`${room.with.name}'s profile`}><Avatar person={room.with} size={42} /></Link> : <Avatar person={room.with} size={42} />
        ) : (
          <span className="w-[42px] h-[42px] rounded-full bg-signal text-ink grid place-items-center font-display text-xl">{(room?.name || "C").trim()[0].toUpperCase()}</span>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-xl leading-tight truncate">{room?.with ? <Name person={room.with} /> : room?.name || "Chat"}</h1>
          <div className="text-[13px] text-white/60 truncate">
            {room?.kind === "plan" ? <Link to={`/city/plans/${room.postId}`} className="underline underline-offset-2">Open the plan</Link>
              : room?.kind === "trip" ? <Link to={`/plan/${room.tripId}`} className="underline underline-offset-2">Open the trip</Link>
              : room?.kind === "area" ? "Open to everyone nearby. Be kind." : room?.with?.handle ? `@${room.with.handle}` : ""}
          </div>
        </div>
        {room?.with && <SafetyMenu kind="user" id={room.with.id} person={room.with} onBlocked={() => navigate("/connect")} />}
        {room?.kind === "area" && room.joined && (
          <button type="button" onClick={() => community.joinRoom(id, true).then(() => navigate("/connect"))} className="text-sm text-white/60 px-2">Leave</button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 pb-4" aria-live="polite">
        {room?.request === "received" && (
          <div className="rounded-3xl bg-card p-5 my-4 space-y-3 text-sm text-center">
            {room.with && <div className="flex justify-center"><Avatar person={room.with} size={72} /></div>}
            <p><strong>{room.with?.name}</strong> wants to chat. They can't send more until you accept.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => accept(true)} className="kj-btn flex-1 !py-2.5">Accept</button>
              <button type="button" onClick={() => accept(false)} className="kj-btn-outline flex-1">Delete</button>
            </div>
            <p className="text-xs text-white/50">Don't like it? Use ··· above to report or block.</p>
          </div>
        )}
        {msgs.length === 0 && room && room.request !== "received" && (
          <div className="pt-16 flex flex-col items-center gap-3 text-center">
            {myFace ? <Sticker face={myFace} id="here" height={170} /> : <Face face={seedFace(me?.id || "x")} size={96} />}
            <p className="text-white/70">No messages yet. Say hi.</p>
          </div>
        )}

        {msgs.map((m, i) => {
          const prev = msgs[i - 1];
          const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
          const newRun = newDay || !prev || prev.mine !== m.mine || prev.from?.id !== m.from?.id || m.at - prev.at > 15 * 60;
          const c = colourOf(m);
          return (
            <Fragment key={m.id}>
              {newDay && <div className="text-center text-xs font-bold text-white/50 pt-5 pb-1">{dayLabel(m.at)}</div>}
              {newRun && (
                <div className="flex items-center gap-2 pt-3 pb-1">
                  {room?.kind !== "dm" && !m.mine && <Avatar person={m.from} size={22} />}
                  <span className="text-[13px] font-extrabold" style={{ color: c }}>{m.mine ? "Me" : m.from?.name || "Someone"}</span>
                  <span className="text-xs text-white/40">{time(m.at)}</span>
                </div>
              )}
              <div className="group flex items-start gap-2 pl-3 py-0.5" style={{ borderLeft: `2.5px solid ${c}` }}>
                <div className="min-w-0 flex-1">
                  {m.kind === "sticker" && m.sticker ? (
                    <Sticker face={m.from?.face || seedFace(m.from?.id || "x")} id={m.sticker} height={190} />
                  ) : m.kind === "photo" && m.image ? (
                    <div className="space-y-1">
                      <button type="button" onClick={() => setViewing(photos.indexOf(pic(m.image)!))} className="block rounded-2xl overflow-hidden bg-white/10 max-w-[min(78vw,320px)]" aria-label="Open photo">
                        <Img src={pic(m.image)!} alt={m.body === "Photo" ? "Photo" : m.body} className="block w-full max-h-[420px] object-cover" />
                      </button>
                      {m.body && m.body !== "Photo" && <p className="text-[16px] leading-snug whitespace-pre-wrap break-words">{m.body}</p>}
                    </div>
                  ) : (
                    <p className="text-[16px] leading-snug whitespace-pre-wrap break-words">{m.body}</p>
                  )}
                </div>
                {!m.mine && <span className="opacity-50 group-hover:opacity-100 focus-within:opacity-100"><SafetyMenu kind="message" id={String(m.id)} person={m.from} onBlocked={() => load(true)} /></span>}
              </div>
              {room?.kind === "dm" && myLast && m.id === myLast.id && (
                <div className="text-right text-xs font-bold text-white/50 pt-1">{seenUpTo != null && seenUpTo >= m.id ? "Seen" : "Delivered"}</div>
              )}
            </Fragment>
          );
        })}
        {uploading && <div className="pl-3 py-2 text-sm text-white/60" style={{ borderLeft: "2.5px solid hsl(var(--signal))" }}>Sending photo…</div>}
        <div ref={end} />
      </div>

      {err && <p className="px-4 pb-1 text-sm text-destructive">{err}</p>}
      {room?.request === "sent" && msgs.some((m) => m.mine) && (
        <p className="px-4 pb-2 text-sm text-white/60 text-center">Message request sent. You can chat once they accept.</p>
      )}

      {tray && canType && (
        <div className="bg-card rounded-t-3xl px-3 pt-3 pb-2 max-h-[45vh] overflow-y-auto" aria-label="Stickers">
          {myFace ? (
            <div className="grid grid-cols-4 gap-1">
              {STICKERS.map((s) => (
                <button key={s.id} type="button" onClick={() => sticker(s.id)} className="rounded-2xl p-1 grid place-items-center hover:bg-white/10 active:scale-95 transition-transform" aria-label={`Send sticker: ${s.text}`}>
                  <Sticker face={myFace} id={s.id} height={110} />
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-4 p-2">
              <Face face={seedFace(me?.id || "x")} size={64} expression="happy" />
              <div className="flex-1 space-y-2">
                <p className="text-sm">Stickers are made from your own Karije look. Make it once and they're ready.</p>
                <button type="button" onClick={() => setMaking(true)} className="kj-btn !py-2">Make your look</button>
              </div>
            </div>
          )}
        </div>
      )}

      {canType && (
        <form onSubmit={send} className="flex items-end gap-2 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => file.current?.click()} disabled={!accepted || uploading} aria-label="Send a photo"
            className="w-11 h-11 shrink-0 rounded-full bg-secondary grid place-items-center disabled:opacity-40"><Camera className="w-5 h-5" /></button>
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => photo(e.target.files?.[0])} />
          <div className="flex-1 flex items-end rounded-[22px] bg-secondary pl-4 pr-1">
            <textarea value={text} onChange={(e) => setText(e.target.value)} onFocus={() => setTray(false)} rows={1} maxLength={1000} placeholder="Send a chat" aria-label="Message"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              className="flex-1 resize-none bg-transparent py-3 text-[16px] outline-none max-h-32" />
            <button type="button" onClick={() => setTray((t) => !t)} disabled={!accepted} aria-label="Stickers" aria-pressed={tray}
              className={`w-9 h-9 my-1 rounded-full grid place-items-center disabled:opacity-40 ${tray ? "bg-signal text-ink" : "text-white/70"}`}><Smile className="w-5 h-5" /></button>
          </div>
          {text.trim() && (
            <button type="submit" disabled={sending} aria-label="Send" className="w-11 h-11 shrink-0 rounded-full bg-signal text-ink grid place-items-center disabled:opacity-50"><Send className="w-5 h-5" /></button>
          )}
        </form>
      )}

      {viewing !== null && viewing >= 0 && <Lightbox photos={photos} start={viewing} onClose={() => setViewing(null)} />}
      <FaceMaker open={making} onClose={() => setMaking(false)} start={myFace} seed={me?.id || "you"} onSaved={() => { refresh(); setTray(true); }} />
      <ProfileSetup open={setup} onClose={() => { setSetup(false); if (!me?.ready) navigate("/connect"); }} onReady={() => { refresh(); }} me={me} />
    </main>
  );
}
