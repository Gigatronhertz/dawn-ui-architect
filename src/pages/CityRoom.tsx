import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Send } from "lucide-react";
import { Avatar, Name, SafetyMenu } from "@/components/city/bits";
import { ProfileSetup, useCommunityMe } from "@/components/city/forms";
import { ApiError } from "@/lib/api";
import { community, type ChatMessage, type RoomDetail } from "@/lib/community";

const POLL_MS = 3000;
const time = (t: number) => new Date(t * 1000).toLocaleTimeString("en-NG", { timeZone: "Africa/Lagos", hour: "numeric", minute: "2-digit" });

/**
 * /city/rooms/:id — a chat: a plan's room, an area room, or a direct message.
 * New messages arrive every few seconds while the chat is open.
 */
export default function CityRoom() {
  const { id = "" } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { me, loaded, refresh } = useCommunityMe();
  const [room, setRoom] = useState<RoomDetail | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [err, setErr] = useState("");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [setup, setSetup] = useState(false);
  const last = useRef(0);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async (fresh = false) => {
    try {
      const r = await community.room(id, fresh ? undefined : last.current || undefined);
      setRoom(r.room);
      if (fresh) setMsgs(r.messages);
      else if (r.messages.length) setMsgs((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))]);
      last.current = Math.max(last.current, r.last);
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
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length]);
  useEffect(() => { if (room) document.title = `${room.name} · Karije City`; }, [room]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try {
      const r = await community.send(id, body);
      setText("");
      setMsgs((m) => (m.some((x) => x.id === r.message.id) ? m : [...m, r.message]));
      last.current = Math.max(last.current, r.message.id);
      if (room?.kind === "area" && !room.joined) setRoom({ ...room, joined: true });
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't send."); }
    finally { setSending(false); }
  }
  async function accept(ok: boolean) {
    await community.acceptDm(id, ok).catch(() => {});
    if (ok) load(true); else navigate("/city?tab=rooms");
  }

  const canType = room && !(room.request === "received") && !(room.request === "sent" && msgs.some((m) => m.mine));

  return (
    <main className="kj-dark fixed inset-0 z-[55] bg-ink text-foreground flex flex-col">
      <header className="flex items-center gap-3 px-4 py-3 border-b border-white/10">
        <button type="button" onClick={() => navigate("/city?tab=rooms")} aria-label="Back" className="w-9 h-9 grid place-items-center"><ArrowLeft className="w-5 h-5" /></button>
        {room?.with ? <Avatar person={room.with} size={36} /> : <span className="w-9 h-9 rounded-full bg-secondary grid place-items-center text-[10px] font-bold">{room?.kind === "plan" ? "PLAN" : "AREA"}</span>}
        <div className="min-w-0 flex-1">
          <div className="font-semibold truncate">{room?.with ? <Name person={room.with} /> : room?.name || "Chat"}</div>
          <div className="text-xs text-muted-foreground truncate">
            {room?.kind === "plan" ? <Link to={`/city/plans/${room.postId}`} className="underline">see the plan</Link>
              : room?.kind === "area" ? "Open to everyone in the area — be kind" : room?.with?.handle ? `@${room.with.handle}` : ""}
          </div>
        </div>
        {room?.with && <SafetyMenu kind="user" id={room.with.id} person={room.with} onBlocked={() => navigate("/city?tab=rooms")} />}
        {room?.kind === "area" && room.joined && (
          <button type="button" onClick={() => community.joinRoom(id, true).then(() => navigate("/city?tab=rooms"))} className="text-xs text-muted-foreground">Leave</button>
        )}
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {room?.request === "received" && (
          <div className="rounded-2xl bg-card p-4 space-y-3 text-sm">
            <p><strong>{room.with?.name}</strong> wants to chat. They can't send more until you accept.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => accept(true)} className="kj-btn flex-1 !py-2">Accept</button>
              <button type="button" onClick={() => accept(false)} className="kj-btn-outline flex-1">Delete</button>
            </div>
            <p className="text-xs text-muted-foreground">Don't like it? Use ··· above to report or block.</p>
          </div>
        )}
        {msgs.length === 0 && room && room.request !== "received" && <p className="text-center text-sm text-muted-foreground pt-10">No messages yet. Say hi.</p>}
        {msgs.map((m, i) => {
          const showName = !m.mine && room?.kind !== "dm" && msgs[i - 1]?.from?.id !== m.from?.id;
          return (
            <div key={m.id} className={`flex gap-2 ${m.mine ? "justify-end" : "justify-start"}`}>
              {!m.mine && room?.kind !== "dm" && <span className="w-8 shrink-0">{showName && <Avatar person={m.from} size={32} />}</span>}
              <div className={`group max-w-[78%] ${m.mine ? "items-end" : "items-start"} flex flex-col`}>
                {showName && <Name person={m.from} className="text-xs text-white/60 mb-0.5" />}
                <div className={`rounded-2xl px-3.5 py-2 whitespace-pre-wrap break-words ${m.mine ? "bg-signal text-ink rounded-br-md" : "bg-card rounded-bl-md"}`}>{m.body}</div>
                <div className="flex items-center gap-1 text-[10px] text-white/40 mt-0.5">
                  {time(m.at)}
                  {!m.mine && <SafetyMenu kind="message" id={String(m.id)} person={m.from} onBlocked={() => load(true)} />}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>

      {err && <p className="px-4 pb-1 text-sm text-destructive">{err}</p>}
      {room?.request === "sent" && msgs.some((m) => m.mine) && (
        <p className="px-4 pb-2 text-sm text-muted-foreground text-center">Message request sent — you can chat once they accept.</p>
      )}
      {canType && (
        <form onSubmit={send} className="flex items-end gap-2 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-white/10">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={1000} placeholder="Message"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(e); } }}
            className="flex-1 resize-none rounded-2xl bg-card px-4 py-3 text-sm outline-none max-h-32" />
          <button type="submit" disabled={sending || !text.trim()} aria-label="Send" className="w-11 h-11 rounded-full bg-signal text-ink grid place-items-center disabled:opacity-50"><Send className="w-5 h-5" /></button>
        </form>
      )}
      <ProfileSetup open={setup} onClose={() => { setSetup(false); if (!me?.ready) navigate("/city?tab=rooms"); }} onReady={() => { refresh(); }} me={me} />
    </main>
  );
}
