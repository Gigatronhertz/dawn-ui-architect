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
      <div className="mx-auto max-w-xl px-5 pt-10">
        {err && <p className="kj-card p-6">{err}</p>}
        {!b && !err && <p className="text-muted-foreground">Checking your payment…</p>}
        {b?.status === "confirmed" && (
          <div className="kj-card p-6">
            <CheckCircle2 className="w-10 h-10 text-signal" aria-hidden="true" />
            <h1 className="font-display text-3xl mt-3">You're booked</h1>
            <p className="mt-2"><b>{b.item}</b> on {when}, for {b.quantity} {b.quantity === 1 ? "person" : "people"}. {money(b.total)} paid.</p>
            <p className="mt-5 text-sm text-muted-foreground">Confirmation code</p>
            <p className="font-display text-4xl tracking-wide">{b.code}</p>
            <p className="text-sm text-muted-foreground mt-4">We've emailed this to you. Show the code on the day.</p>
            <div className="flex flex-wrap gap-2 mt-6">
              <Link to="/wallet" className="kj-btn text-sm">See all my bookings</Link>
              <Link to="/start/explore" className="kj-btn-outline text-sm">Explore Lagos</Link>
            </div>
          </div>
        )}
        {b?.status === "pending" && (
          <div className="kj-card p-6">
            <h1 className="font-display text-2xl">We haven't seen your payment yet</h1>
            <p className="mt-2 text-muted-foreground">{tries < 6 ? "Checking again in a moment…" : "If you paid, it can take a few minutes. Refresh this page shortly, or check your email."}</p>
          </div>
        )}
        {b?.status === "failed" && (
          <div className="kj-card p-6">
            <h1 className="font-display text-2xl">This booking didn't go through</h1>
            <p className="mt-2 text-muted-foreground">You haven't been charged. Try booking again.</p>
          </div>
        )}
      </div>
    </main>
  );
}
