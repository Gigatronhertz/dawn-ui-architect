/**
 * The organiser's public profile, from their side: the link name, a short
 * bio, Instagram, and the gallery of photos from trips they've run. What
 * they set here is what travellers see at /o/:handle.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ExternalLink, ImagePlus, Trash2 } from "lucide-react";
import { ApiError, imageUrl, organisersApi, type GalleryPhoto, type MyOrganiserProfile } from "@/lib/api";
import { Panel, Pill, Spinner } from "@/components/pro/kit";

const MAX_BYTES = 4 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const BIO_MAX = 600;

export default function ProfileEditor({ getToken }: { getToken: () => string | null }) {
  const [p, setP] = useState<MyOrganiserProfile | null>(null);
  const [loadError, setLoadError] = useState("");
  const [handle, setHandle] = useState("");
  const [bio, setBio] = useState("");
  const [insta, setInsta] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [handleError, setHandleError] = useState("");
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [galleryMsg, setGalleryMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const take = useCallback((next: MyOrganiserProfile, fields = false) => {
    setP(next);
    if (fields) { setHandle(next.handle); setBio(next.bio); setInsta(next.instagram); }
  }, []);

  // Loaded once: the token getter is a new function on every auth render.
  const tokenRef = useRef(getToken);
  tokenRef.current = getToken;
  useEffect(() => {
    const t = tokenRef.current();
    if (!t) return;
    organisersApi.mine(t).then((r) => take(r.profile, true)).catch((e) => setLoadError(e instanceof Error ? e.message : "Could not load your profile."));
  }, [take]);

  if (loadError) return <Panel><p className="px-5 py-6 text-sm">{loadError}</p></Panel>;
  if (!p) return <Panel><p className="px-5 py-6 text-sm text-muted-foreground inline-flex items-center gap-2"><Spinner /> Loading your profile…</p></Panel>;

  const dirty = handle !== p.handle || bio !== p.bio || insta !== p.instagram;
  const profileHref = `/o/${p.handle}`;

  async function save() {
    const t = getToken(); if (!t) return;
    setSaving(true); setSaveMsg(null); setHandleError("");
    try {
      const r = await organisersApi.save({ handle: handle.trim().toLowerCase(), bio, instagram: insta }, t);
      take(r.profile, true);
      setSaveMsg({ ok: true, text: "Saved. Your public page is up to date." });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Could not save.";
      if (e instanceof ApiError && (e.code === "BAD_HANDLE" || e.code === "HANDLE_TAKEN")) setHandleError(msg);
      else setSaveMsg({ ok: false, text: msg });
    } finally { setSaving(false); }
  }

  async function upload(files: FileList | null) {
    const t = getToken(); if (!t || !files || !p) return;
    const room = p.galleryMax - p.gallery.length;
    const all = Array.from(files);
    const skipped: string[] = [];
    const ok = all.filter((f) => {
      if (!TYPES.includes(f.type)) { skipped.push(`${f.name} isn't a JPEG, PNG or WebP`); return false; }
      if (f.size > MAX_BYTES) { skipped.push(`${f.name} is over 4MB`); return false; }
      return true;
    }).slice(0, Math.max(0, room));
    if (all.length - skipped.length > ok.length) skipped.push(`your gallery holds ${p.galleryMax} photos`);
    setGalleryMsg("");
    setUploading({ done: 0, total: ok.length });
    for (let i = 0; i < ok.length; i++) {
      try { await organisersApi.upload(ok[i], t); }
      catch (e) { skipped.push(`${ok[i].name}: ${e instanceof Error ? e.message : "failed"}`); }
      setUploading({ done: i + 1, total: ok.length });
    }
    try { const r = await organisersApi.mine(t); take(r.profile); } catch { /* the list refreshes next time */ }
    setUploading(null);
    if (fileInput.current) fileInput.current.value = "";
    if (skipped.length) setGalleryMsg(`Not added: ${skipped.join("; ")}.`);
  }

  async function act(id: string, run: (t: string) => Promise<{ profile: MyOrganiserProfile }>) {
    const t = getToken(); if (!t) return;
    setBusy(id); setGalleryMsg("");
    try { take((await run(t)).profile); }
    catch (e) { setGalleryMsg(e instanceof Error ? e.message : "That didn't save."); }
    finally { setBusy(null); }
  }

  return (
    <div className="flex flex-col gap-6 sm:gap-8">
      {/* ── The page itself ── */}
      <div>
        <div className="kp-settings-row">
          <div>
            <h2 className="kp-h2">Your public page</h2>
            <p className="kp-help">Travellers find you on the organisers page and land here: your trips on sale, your photos, your reviews.</p>
            <p className="mt-3 flex flex-wrap items-center gap-2">
              {p.public ? <Pill tone="good">Public</Pill> : <Pill tone="warn">Not public yet</Pill>}
              {!p.public && <span className="text-[13px] text-muted-foreground">It goes live once Karije verifies you.</span>}
            </p>
            <a href={profileHref} target="_blank" rel="noreferrer" className="kp-link inline-flex items-center gap-1.5 mt-4">
              View your page <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>
          <div className="kp-well space-y-5">
            <div>
              <label htmlFor="pf-handle" className="kp-label">Link name</label>
              <div className="flex items-stretch rounded-[10px] overflow-hidden">
                <span className="hidden sm:flex items-center px-3 bg-secondary text-[14px] text-muted-foreground whitespace-nowrap">{location.host}/o/</span>
                <input
                  id="pf-handle" className="kp-input sm:!rounded-l-none" value={handle} maxLength={40} autoComplete="off" spellCheck={false}
                  aria-invalid={!!handleError} aria-describedby="pf-handle-help"
                  onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                />
              </div>
              <p id="pf-handle-help" className={`kp-help ${handleError ? "!text-[#831c1e] font-semibold" : ""}`}>
                {handleError || "3 to 40 lowercase letters, numbers or hyphens. Changing it breaks links you've already shared."}
              </p>
            </div>
            <div>
              <label htmlFor="pf-bio" className="kp-label">About you</label>
              <textarea id="pf-bio" className="kp-input" rows={5} value={bio} maxLength={BIO_MAX} onChange={(e) => setBio(e.target.value)}
                placeholder="Who you are, the trips you run, and what a weekend with you is like." aria-describedby="pf-bio-count" />
              <p id="pf-bio-count" className="kp-help tabular-nums">{bio.length} / {BIO_MAX}</p>
            </div>
            <div>
              <label htmlFor="pf-ig" className="kp-label">Instagram</label>
              <input id="pf-ig" className="kp-input" value={insta} onChange={(e) => setInsta(e.target.value)} placeholder="@yourpage" autoComplete="off" spellCheck={false} />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="kp-btn-ink" onClick={save} disabled={saving || !dirty}>
                {saving && <Spinner />} Save
              </button>
              {saveMsg && <p role="status" className={`text-sm ${saveMsg.ok ? "text-muted-foreground" : "text-[#831c1e] font-semibold"}`}>{saveMsg.text}</p>}
            </div>
          </div>
        </div>
      </div>

      {/* ── Gallery ── */}
      <Panel
        title="Photos from your trips"
        id="h-gallery"
        action={
          <>
            <span className="text-[13px] text-muted-foreground tabular-nums">{p.gallery.length} of {p.galleryMax}</span>
            <input ref={fileInput} type="file" accept={TYPES.join(",")} multiple className="sr-only" id="pf-files" onChange={(e) => upload(e.target.files)} disabled={!!uploading || p.gallery.length >= p.galleryMax} />
            <label htmlFor="pf-files" className={`kp-btn kp-btn-sm cursor-pointer ${uploading || p.gallery.length >= p.galleryMax ? "opacity-50 pointer-events-none" : ""}`}>
              <ImagePlus className="w-4 h-4" aria-hidden="true" /> Add photos
            </label>
          </>
        }
      >
        <div className="px-4 sm:px-5 pb-5">
          <p className="kp-help !mt-0 mb-4">The first photos show first on your page. Caption them and say which trip they're from: it's what makes people book the next one. JPEG, PNG or WebP, up to 4MB each.</p>
          {uploading && (
            <p role="status" className="mb-4 text-sm inline-flex items-center gap-2"><Spinner /> Uploading {Math.min(uploading.done + 1, uploading.total)} of {uploading.total}…</p>
          )}
          {galleryMsg && <p role="alert" className="mb-4 rounded-xl bg-[#ffedea] text-[#831c1e] px-4 py-3 text-sm">{galleryMsg}</p>}
          {p.gallery.length === 0 ? (
            <label htmlFor="pf-files" className="grid place-items-center text-center gap-2 rounded-xl bg-secondary/60 px-6 py-12 cursor-pointer hover:bg-secondary transition-colors">
              <ImagePlus className="w-7 h-7" aria-hidden="true" />
              <span className="font-bold">Add photos from trips you've run</span>
              <span className="text-[13px] text-muted-foreground">Choose several at once.</span>
            </label>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {p.gallery.map((g, i) => (
                <PhotoItem
                  key={g.id} g={g} first={i === 0} last={i === p.gallery.length - 1} busy={busy === g.id} trips={p.trips}
                  onSave={(patch) => act(g.id, (t) => organisersApi.update(g.id, patch, t))}
                  onMove={(d) => act(g.id, (t) => organisersApi.move(g.id, d, t))}
                  onDelete={() => { if (confirm("Remove this photo from your page?")) act(g.id, (t) => organisersApi.remove(g.id, t)); }}
                />
              ))}
            </ul>
          )}
        </div>
      </Panel>
    </div>
  );
}

function PhotoItem({ g, first, last, busy, trips, onSave, onMove, onDelete }: {
  g: GalleryPhoto; first: boolean; last: boolean; busy: boolean;
  trips: MyOrganiserProfile["trips"];
  onSave: (patch: { caption?: string; tripId?: string | null; takenOn?: string | null }) => void;
  onMove: (d: "up" | "down") => void;
  onDelete: () => void;
}) {
  const [caption, setCaption] = useState(g.caption);
  useEffect(() => setCaption(g.caption), [g.caption]);
  const src = imageUrl(g.url);
  return (
    <li className="rounded-xl bg-secondary/40 overflow-hidden flex flex-col">
      <div className="relative aspect-[4/3] bg-secondary">
        {src && <img src={src} alt={g.caption || "Gallery photo"} loading="lazy" className="w-full h-full object-cover" />}
        {busy && <span className="absolute inset-0 grid place-items-center bg-white/60"><Spinner /></span>}
      </div>
      <div className="p-3 space-y-2">
        <label className="sr-only" htmlFor={`cap-${g.id}`}>Caption</label>
        <input
          id={`cap-${g.id}`} className="kp-input !h-[38px] !text-[14px]" placeholder="Caption, e.g. Top of Idanre at sunrise" maxLength={140}
          value={caption} onChange={(e) => setCaption(e.target.value)}
          onBlur={() => { if (caption !== g.caption) onSave({ caption }); }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        />
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <label className="sr-only" htmlFor={`trip-${g.id}`}>Which trip</label>
          <select id={`trip-${g.id}`} className="kp-input !h-[38px] !text-[14px]" value={g.tripId || ""} onChange={(e) => onSave({ tripId: e.target.value || null })}>
            <option value="">Not linked to a trip</option>
            {trips.map((t) => <option key={t.id} value={t.id}>{t.title}{t.date ? ` (${t.date})` : ""}</option>)}
          </select>
          <label className="sr-only" htmlFor={`date-${g.id}`}>Taken on</label>
          <input id={`date-${g.id}`} type="date" className="kp-input !h-[38px] !text-[14px] !w-[150px]" value={g.takenOn || ""} onChange={(e) => onSave({ takenOn: e.target.value || null })} />
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex gap-1.5">
            <button type="button" className="kp-btn-ghost kp-btn-sm !px-2.5" onClick={() => onMove("up")} disabled={first || busy} aria-label="Move earlier"><ArrowUp className="w-4 h-4" /></button>
            <button type="button" className="kp-btn-ghost kp-btn-sm !px-2.5" onClick={() => onMove("down")} disabled={last || busy} aria-label="Move later"><ArrowDown className="w-4 h-4" /></button>
          </div>
          <button type="button" className="kp-btn-ghost kp-btn-sm" onClick={onDelete} disabled={busy}><Trash2 className="w-4 h-4" aria-hidden="true" /> Remove</button>
        </div>
      </div>
    </li>
  );
}
