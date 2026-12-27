/**
 * Where Paystack sends someone after paying for a Book now booking. The
 * server checks the payment with Paystack itself before confirming.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import { Nav } from "@/components/Nav";
import { booking, money, type Booking } from "@/lib/together";

export default function BookingStatus() {
  const { reference = "" } = useParams();
  const [b, setB] = useState<Booking | null>(null);
  const [err, setErr] = useState("");
  const [tries, setTries] = useState(0);

  useEffect(() => { document.title = "Your booking · Karije"; }, []);
  useEffect(() => {
    booking.get(reference).then(setB).catch((e) => setErr(e instanceof Error ? e.message : "Booking not found."));
  }, [reference, tries]);
  // Payment can take a few seconds to clear: check again a few times.
  useEffect(() => {
    if (b?.status !== "pending" || tries >= 6) return;
    const id = window.setTimeout(() => setTries((n) => n + 1), 4000);
    return () => window.clearTimeout(id);
  }, [b, tries]);

  const when = b?.date ? new Date(`${b.date}T12:00:00`).toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";

  return (
    <main className="min-h-screen bg-background pb-24">
      <Nav />
      <div className="mx-auto max-w-xl px-4 tv-page-head">
        {err && (
          <div className="tv-panel p-6">
            <h1 className="font-display text-2xl">We couldn't find that booking</h1>
            <p className="mt-2">{err}</p>
            <Link to="/wallet" className="kj-btn text-sm mt-5">See my bookings</Link>
          </div>
        )}
        {!b && !err && (
          <div className="tv-panel p-6 flex items-center gap-3" role="status">
            <span aria-hidden="true" className="w-6 h-6 rounded-full border-2 border-signal border-t-transparent animate-spin" />
            <p className="font-display text-lg">Checking your payment…</p>
          </div>
        )}
        {b?.status === "confirmed" && (
          <div className="tv-panel overflow-hidden">
            <div className="kj-dark bg-ink text-white p-6 lg:p-8">
              <CheckCircle2 className="w-9 h-9 text-signal" aria-hidden="true" />
              <h1 className="font-display text-[40px] leading-none mt-4">You're booked</h1>
              <p className="mt-3 text-white/90 text-[17px]"><b className="text-white">{b.item}</b> on {when}, for {b.quantity} {b.quantity === 1 ? "person" : "people"}. {money(b.total)} paid.</p>
            </div>
            <div className="p-6 lg:p-8">
              <p className="text-sm text-muted-foreground">Confirmation code</p>
              <p className="mt-1 inline-block rounded-[14px] bg-signal text-ink px-4 py-2 font-display text-[40px] leading-none tracking-wide tabular-nums">{b.code}</p>
              <dl className="mt-6 grid grid-cols-3 gap-4 text-sm">
                <div><dt className="text-muted-foreground">Date</dt><dd className="font-bold mt-0.5">{when.split(",").slice(1).join(",").trim() || when}</dd></div>
                <div><dt className="text-muted-foreground">People</dt><dd className="font-bold mt-0.5 tabular-nums">{b.quantity}</dd></div>
                <div><dt className="text-muted-foreground">Paid</dt><dd className="font-bold mt-0.5 tabular-nums">{money(b.total)}</dd></div>
              </dl>
              <p className="text-[15px] mt-6">We've emailed this to you. Show the code on the day.</p>
              <div className="flex flex-wrap gap-2 mt-6">
                <Link to="/wallet" className="kj-btn text-sm">See all my bookings</Link>
                <Link to="/start/explore" className="kj-btn-outline text-sm">Explore Lagos</Link>
              </div>
            </div>
          </div>
        )}
        {b?.status === "pending" && (
          <div className="tv-panel p-6">
            <h1 className="font-display text-2xl">We haven't seen your payment yet</h1>
            <p className="mt-2 text-muted-foreground">{tries < 6 ? "Checking again in a moment…" : "If you paid, it can take a few minutes. Refresh this page shortly, or check your email."}</p>
          </div>
        )}
        {b?.status === "failed" && (
          <div className="tv-panel p-6">
            <h1 className="font-display text-2xl">This booking didn't go through</h1>
            <p className="mt-2 text-muted-foreground">You haven't been charged. Try booking again.</p>
            <Link to="/start/explore" className="kj-btn text-sm mt-5">Find it again</Link>
          </div>
        )}
      </div>
    </main>
  );
}
