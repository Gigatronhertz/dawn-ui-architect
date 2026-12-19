/**
 * A printable flyer for an agency trip: its photo, name, dates, price and a
 * QR code to the trip's page. Print, or save as PDF to send around.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import qrcode from "qrcode-generator";
import { useAuth } from "@/contexts/AuthContext";
import { api, imageUrl, type AgencyTripDetail } from "@/lib/api";
import { HERO_PHOTO } from "@/lib/photos";

const fmtNGN = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

export default function ProFlyer() {
  const { tripId = "" } = useParams();
  const { user, loading, getIdToken } = useAuth();
  const [d, setD] = useState<AgencyTripDetail | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const t = getIdToken();
    if (!t) return;
    api.getAgencyTrip(tripId, t).then(setD).catch((e) => setErr(e instanceof Error ? e.message : "Trip not found."));
  }, [tripId, getIdToken]);

  const link = `${window.location.origin}/plan/${tripId}`;
  const qr = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(link);
    q.make();
    return q.createDataURL(8, 8);
  }, [link]);
  useEffect(() => { if (d) document.title = `${d.trip.title || d.trip.city} flyer · Karije`; }, [d]);

  if (loading) return null;
  if (!user) return <Navigate to={`/pro/login?next=/pro/trips/${tripId}/flyer`} replace />;
  if (err) return <main className="p-10">{err}</main>;
  if (!d) return <main className="p-10 text-muted-foreground">Loading…</main>;

  const t = d.trip;
  const photo = imageUrl(t.coverUrl) || HERO_PHOTO;
  const when = t.selectedDate ? new Date(`${t.selectedDate}T12:00:00`).toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : null;

  return (
    <main className="min-h-screen bg-secondary print:bg-white py-8 print:py-0">
      <div className="mx-auto max-w-[210mm] mb-4 px-4 flex flex-wrap gap-2 print:hidden">
        <button type="button" onClick={() => window.print()} className="kj-btn text-sm">Print or save as PDF</button>
        <Link to={`/pro/trips/${tripId}`} className="kj-btn-outline text-sm">Back to the trip</Link>
      </div>
      <article className="mx-auto bg-white text-[#141210] w-full max-w-[210mm] min-h-[297mm] flex flex-col shadow-card print:shadow-none">
        <img src={photo} alt="" className="w-full h-[120mm] object-cover" />
        <div className="flex-1 p-[14mm] flex flex-col">
          <p className="text-lg font-semibold" style={{ color: d.agency.color || "#141210" }}>{d.agency.name}</p>
          <h1 className="font-display text-[44px] leading-[1.02] mt-2">{t.title || `${t.city} trip`}</h1>
          <p className="text-xl mt-3">{t.city} · {t.days} {t.days === 1 ? "day" : "days"}{when ? ` · ${when}` : ""}</p>
          {t.summary && <p className="text-lg mt-4 max-w-[150mm]">{t.summary}</p>}
          {t.included?.length > 0 && (
            <ul className="mt-5 grid grid-cols-2 gap-x-6 gap-y-1 text-base">
              {t.included.slice(0, 8).map((x, i) => <li key={i}>✓ {x}</li>)}
            </ul>
          )}
          <div className="mt-auto pt-8 flex items-end justify-between gap-6">
            <div>
              <p className="text-base">Per person</p>
              <p className="font-display text-[56px] leading-none">{fmtNGN(t.perPerson)}</p>
              {t.installmentsEnabled && <p className="text-base mt-2">Pay in full or monthly</p>}
              <p className="text-sm mt-4 break-all">{link}</p>
            </div>
            <div className="text-center shrink-0">
              <img src={qr} alt={`QR code for ${link}`} className="w-[44mm] h-[44mm]" style={{ imageRendering: "pixelated" }} />
              <p className="text-sm mt-1">Scan to join</p>
            </div>
          </div>
        </div>
      </article>
    </main>
  );
}
