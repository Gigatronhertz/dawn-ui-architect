/**
 * A traveller's ticket, shown at the door: whose it is, what it's for, and on
 * a trip priced for men and women, whether it's a male or a female ticket.
 * The QR code holds this page's address so the door can open it to check.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import qrcode from "qrcode-generator";
import { api, type Ticket } from "@/lib/api";
import { KarijeWordmark } from "@/components/Nav";

export default function TicketPage() {
  const { code = "" } = useParams();
  const [t, setT] = useState<Ticket | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api.getTicket(code).then(d => setT(d.ticket)).catch(e => setErr(e instanceof Error ? e.message : "Ticket not found."));
  }, [code]);
  useEffect(() => { document.title = t ? `Ticket · ${t.itemName}` : "Ticket · Karije"; }, [t]);

  const qr = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(`${window.location.origin}/ticket/${code}`);
    q.make();
    return q.createDataURL(6, 8);
  }, [code]);

  const when = t?.date && /^\d{4}-\d{2}-\d{2}$/.test(t.date)
    ? new Date(`${t.date}T12:00:00`).toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : null;

  return (
    <main className="min-h-screen bg-ink text-paper grid place-items-center px-4 pt-10 pb-32">
      <div className="w-full max-w-sm">
        <Link to="/" aria-label="Karije home" className="block w-fit mx-auto mb-6"><KarijeWordmark className="h-12 w-auto text-signal" /></Link>
        {err && <p className="rounded-[18px] bg-paper text-ink p-5 text-center" role="alert">{err}</p>}
        {!t && !err && <p className="text-center text-paper/70">Loading…</p>}
        {t && (
          <div className="rounded-[28px] bg-paper text-ink overflow-hidden">
            <div className="p-6 text-center">
              <div className="text-xs font-bold tracking-[0.14em] text-ink/60">{t.kind === "event" ? "EVENT" : "TRIP"} TICKET</div>
              <h1 className="font-display text-2xl leading-tight mt-1">{t.itemName}</h1>
              <p className="text-sm mt-1">{[when, t.location].filter(Boolean).join(" · ")}</p>
            </div>
            {t.gender && (
              <div className={`text-center py-4 ${t.gender === "male" ? "bg-[#2f6f5e] text-paper" : "bg-[#e0522b] text-ink"}`}>
                <div className="text-xs font-bold tracking-[0.14em] opacity-80">TICKET TYPE</div>
                <div className="font-display text-5xl leading-none mt-1">{t.gender === "male" ? "MALE" : "FEMALE"}</div>
              </div>
            )}
            <div className="p-6 text-center border-t-2 border-dashed border-ink/25">
              <img src={qr} alt={`QR code for ticket ${t.code}`} className="mx-auto w-44 h-44 [image-rendering:pixelated]" />
              <div className="mt-3 text-xs font-bold tracking-[0.14em] text-ink/60">TICKET CODE</div>
              <div className="font-display text-2xl tracking-wider tabular-nums">{t.code}</div>
              {t.name && <div className="mt-1 font-bold">{t.name}</div>}
              <div className={`mt-4 inline-block rounded-full px-4 py-1.5 text-sm font-bold ${t.paid ? "bg-google-green/15 text-google-green" : "bg-destructive/15 text-destructive"}`}>
                {t.paid ? "Paid in full" : t.refunded ? "Refunded: not valid" : t.cancelled ? "Cancelled: not valid" : "Not paid"}
              </div>
              {t.gender && <p className="mt-4 text-xs text-ink/70">This {t.gender} ticket admits a {t.gender === "male" ? "man" : "woman"} only.</p>}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
