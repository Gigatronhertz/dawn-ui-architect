import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { api, imageUrl } from "@/lib/api";
import { KarijeLogo } from "@/components/Nav";
import { BankAccountForm } from "@/components/BankAccountForm";
import ProShell from "@/components/ProShell";
import { Pill } from "@/components/pro/kit";
import { feeSentence, fmtNGN, useFeePercent } from "@/lib/organiser";


// ── Colour swatches ───────────────────────────────────────────────────────────
const COLORS = [
  { name: "Ink",     value: "#161412" },
  { name: "Emerald", value: "#10b981" },
  { name: "Rose",    value: "#f43f5e" },
  { name: "Amber",   value: "#f59e0b" },
  { name: "Sky",     value: "#0ea5e9" },
  { name: "Orange",  value: "#f97316" },
];

// ── Main page ─────────────────────────────────────────────────────────────────
const ProSetup = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading, getIdToken } = useAuth();

  const [form, setForm] = useState({
    agencyName: "",
    tagline: "",
    phone: "",
    waNumber: "",
    color: "#161412",
  });
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState("");
  // Held until the profile is saved. On first onboarding there is no agency
  // yet, and the upload route needs one — so the file waits for the save.
  const [logoFile, setLogoFile]       = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);

  // ── Verification (KYC) — only meaningful once the agency record exists,
  // so it only shows once getProMe below actually finds one.
  const [hasAgent, setHasAgent] = useState(false);
  // Until the profile lookup answers, don't guess which layout to show.
  const [meLoaded, setMeLoaded] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<"pending" | "verified" | "rejected">("pending");
  const [nin, setNin]           = useState("");
  const [instagram, setInstagram] = useState("");
  const [hasIdDoc, setHasIdDoc]         = useState(false);
  const [hasBusinessDoc, setHasBusinessDoc] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyErr, setVerifyErr]   = useState("");
  const [verifyNote, setVerifyNote] = useState("");

  // ── Payout account — where Karije sends collected money once a trip fills.
  const [bankCode, setBankCode]       = useState("");
  const [accountNo, setAccountNo]     = useState("");
  const [accountName, setAccountName] = useState("");
  const [payoutBusy, setPayoutBusy]   = useState(false);
  // With Paystack set up, the account is checked with the bank.
  const [bankLookup, setBankLookup]   = useState(false);
  useEffect(() => {
    api.getPaymentsConfig().then((c) => setBankLookup(!!c.bankLookup)).catch(() => {});
  }, []);
  const [payoutErr, setPayoutErr]     = useState("");
  const [payoutNote, setPayoutNote]   = useState("");

  // How Karije is paid: a share of each payout, no subscription.
  const feePercent = useFeePercent();

  useEffect(() => {
    // Load any existing agency profile for this user
    if (!user) return;
    const token = getIdToken();
    if (!token) { setMeLoaded(true); return; }
    api.getProMe(token)
      .then(({ agent }) => {
        setForm({
          agencyName: agent.agencyName  || agent.agency_name || "",
          tagline:    agent.tagline                          || "",
          phone:      agent.phone                           || "",
          waNumber:   agent.waNumber    || agent.wa_number  || "",
          color:      agent.color                           || "#161412",
        });
        if (agent.logo_image_id) {
          setLogoPreview(imageUrl(`/api/trip-image/${agent.logo_image_id}`));
        }
        setHasAgent(true);
        setVerificationStatus(agent.verification_status || "pending");
        setNin(agent.nin || "");
        setHasIdDoc(!!agent.id_document_image_id);
        setHasBusinessDoc(!!agent.business_doc_image_id);
        try { setInstagram(JSON.parse(agent.social_links || "{}").instagram || ""); } catch { /* no links saved yet */ }
        setBankCode(agent.payout_bank_code || "");
        setAccountNo(agent.payout_account_no || "");
        setAccountName(agent.payout_account_name || "");
      })
      .catch(() => { /* first time — no profile yet */ })
      .finally(() => setMeLoaded(true));
  }, [user, getIdToken, searchParams]);

  const initials = form.agencyName
    .trim().split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";

  const set = (key: string, val: string) => setForm((f) => ({ ...f, [key]: val }));

  async function saveVerificationInfo() {
    const token = getIdToken();
    if (!token) return;
    setVerifyBusy(true); setVerifyErr(""); setVerifyNote("");
    try {
      await api.updateVerification({ nin: nin.trim(), socialLinks: instagram.trim() ? { instagram: instagram.trim() } : undefined }, token);
      setVerifyNote("Saved.");
    } catch (e) {
      setVerifyErr(e instanceof Error ? e.message : "Could not save that.");
    } finally { setVerifyBusy(false); }
  }

  async function uploadVerificationDoc(kind: "id" | "business", file: File | undefined) {
    if (!file) return;
    const token = getIdToken();
    if (!token) return;
    setVerifyBusy(true); setVerifyErr(""); setVerifyNote("");
    try {
      await api.uploadVerificationDocument(kind, file, token);
      if (kind === "id") setHasIdDoc(true); else setHasBusinessDoc(true);
      if (verificationStatus === "rejected") setVerificationStatus("pending");
      setVerifyNote(`${kind === "id" ? "ID photo" : "Business document"} uploaded.`);
    } catch (e) {
      setVerifyErr(e instanceof Error ? e.message : "Upload failed.");
    } finally { setVerifyBusy(false); }
  }

  async function savePayoutAccount() {
    const token = getIdToken();
    if (!token) return;
    if (!accountNo.trim() || !accountName.trim()) {
      setPayoutErr("Account number and account name are required.");
      return;
    }
    setPayoutBusy(true); setPayoutErr(""); setPayoutNote("");
    try {
      await api.updatePayout({ bankCode: bankCode.trim(), accountNo: accountNo.trim(), accountName: accountName.trim() }, token);
      setPayoutNote("Saved — this is where new trips will send your money.");
    } catch (e) {
      setPayoutErr(e instanceof Error ? e.message : "Could not save that.");
    } finally { setPayoutBusy(false); }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.phone.trim() || !form.agencyName.trim()) return;
    const token = getIdToken();
    if (!token) { setError("Not signed in."); return; }

    setStatus("loading");
    setError("");
    try {
      await api.setupPro(
        {
          agencyName:  form.agencyName.trim(),
          tagline:     form.tagline.trim(),
          phone:       form.phone.trim().replace(/\s+/g, ""),
          waNumber:    form.waNumber.trim().replace(/\s+/g, "") || undefined,
          color:       form.color,
        },
        token,
      );
      // The agency has to exist before it can own a logo, so this follows the
      // profile save rather than racing it.
      if (logoFile) {
        try {
          await api.uploadAgencyLogo(logoFile, token);
        } catch (uploadErr) {
          // The profile saved; only the logo failed. Say so plainly instead of
          // making them redo the whole form.
          setStatus("error");
          setError(
            uploadErr instanceof Error
              ? `Your agency was saved, but the logo did not upload: ${uploadErr.message}`
              : "Your agency was saved, but the logo did not upload."
          );
          return;
        }
      }
      navigate(hasAgent ? "/pro/dashboard?tab=settings" : "/pro/dashboard");
    } catch (err: unknown) {
      setStatus("error");
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
  };

  // ── Loading ────────────────────────────────────────────────────────────────
  if (loading || (user && !meLoaded)) {
    return (
      <main className="min-h-screen bg-background grid place-items-center">
        <div className="w-8 h-8 rounded-full border-2 border-signal border-t-transparent animate-spin" />
      </main>
    );
  }

  // ── Not signed in — send to the dedicated login page ─────────────────────
  if (!user) return <Navigate to="/pro/login" replace />;

  // ── The form ───────────────────────────────────────────────────────────────
  const example = 250000;
  const exampleFee = Math.round(example * feePercent / 100);
  const fileBtn = "kp-btn-ghost kp-btn-sm cursor-pointer";

  const body = (
    <form onSubmit={submit}>
      <div className="kp-settings-row">
        <div>
          <h2 className="kp-h2">Your organisation</h2>
          <p className="kp-help">The name travellers see on every trip link, flyer and receipt.</p>
        </div>
        <div className="kp-well grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="org-name" className="kp-label">Name</label>
            <input id="org-name" required value={form.agencyName} onChange={(e) => set("agencyName", e.target.value)} placeholder="Lagos Weekenders Club" className="kp-input" />
          </div>
          <div>
            <label htmlFor="org-tagline" className="kp-label">Tagline <span className="font-normal text-muted-foreground">(optional)</span></label>
            <input id="org-tagline" value={form.tagline} onChange={(e) => set("tagline", e.target.value)} placeholder="Small-group weekends out of Lagos" maxLength={80} className="kp-input" />
          </div>
          <div>
            <label htmlFor="org-phone" className="kp-label">Your phone number</label>
            <input id="org-phone" required type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="0803 123 4567" className="kp-input" />
            <p className="kp-help">How Karije reaches you. Not used to sign in: you sign in with {user.email}.</p>
          </div>
          <div>
            <label htmlFor="org-wa" className="kp-label">WhatsApp for travellers <span className="font-normal text-muted-foreground">(optional)</span></label>
            <input id="org-wa" type="tel" value={form.waNumber} onChange={(e) => set("waNumber", e.target.value)} placeholder="Same as your phone" className="kp-input" />
            <p className="kp-help">The number travellers message about a trip.</p>
          </div>
        </div>
      </div>

      <div className="kp-settings-row">
        <div>
          <h2 className="kp-h2">Logo and colour</h2>
          <p className="kp-help">Shown on your dashboard, on every trip you build, and on the page travellers open. JPEG, PNG or WebP, up to 2MB.</p>
        </div>
        <div className="kp-well space-y-5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-16 h-16 rounded-xl grid place-items-center overflow-hidden shrink-0 bg-white border border-border" style={logoPreview ? undefined : { backgroundColor: form.color }}>
              {logoPreview ? <img src={logoPreview} alt="" className="w-full h-full object-contain" /> : <span className="text-white font-display text-lg">{initials}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <label className={fileBtn}>
                {logoPreview ? "Choose a different file" : "Choose a logo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    if (file.size > 2 * 1024 * 1024) { setError("That logo is over 2MB. Pick a smaller file."); return; }
                    setError("");
                    setLogoFile(file);
                    setLogoPreview(URL.createObjectURL(file));
                  }}
                />
              </label>
              {logoPreview && (
                <button
                  type="button"
                  onClick={async () => {
                    setLogoFile(null);
                    setLogoPreview(null);
                    const token = getIdToken();
                    // Only meaningful if one was already saved; harmless otherwise.
                    if (token) { try { await api.removeAgencyLogo(token); } catch { /* nothing saved yet */ } }
                  }}
                  className="kp-btn-ghost kp-btn-sm"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
          <fieldset>
            <legend className="kp-label">Colour, when there's no logo</legend>
            <div className="flex flex-wrap gap-2.5">
              {COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => set("color", c.value)}
                  title={c.name}
                  aria-label={c.name}
                  aria-pressed={form.color === c.value}
                  className={`w-9 h-9 rounded-full transition-transform ${form.color === c.value ? "ring-2 ring-offset-2 ring-foreground" : "hover:scale-105"}`}
                  style={{ backgroundColor: c.value }}
                />
              ))}
            </div>
          </fieldset>
        </div>
      </div>

      {/* Verification (KYC) — only once the agency record exists. */}
      {hasAgent && (
        <div className="kp-settings-row">
          <div>
            <h2 className="kp-h2 flex items-center gap-2.5">
              Verification
              <Pill tone={verificationStatus === "verified" ? "good" : verificationStatus === "rejected" ? "bad" : "warn"}>
                {verificationStatus === "verified" ? "Verified" : verificationStatus === "rejected" ? "Not approved" : "Pending"}
              </Pill>
            </h2>
            <p className="kp-help">Your trips show in Karije's public listings once you're verified. A person reviews these, so it isn't instant. Share links work in the meantime.</p>
          </div>
          <div className="kp-well space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="kyc-nin" className="kp-label">NIN</label>
                <input id="kyc-nin" value={nin} onChange={(e) => setNin(e.target.value)} placeholder="11-digit National Identification Number" maxLength={11} inputMode="numeric" className="kp-input" />
              </div>
              <div>
                <label htmlFor="kyc-ig" className="kp-label">Instagram <span className="font-normal text-muted-foreground">(optional)</span></label>
                <input id="kyc-ig" value={instagram} onChange={(e) => setInstagram(e.target.value)} placeholder="https://instagram.com/yourpage" className="kp-input" />
              </div>
            </div>
            <button type="button" onClick={saveVerificationInfo} disabled={verifyBusy} className="kp-btn-ink kp-btn-sm">Save NIN and Instagram</button>

            <ul className="kp-rows border-t border-border pt-1">
              {([
                ["id", "ID or passport photo", hasIdDoc],
                ["business", "Business registration (CAC), if you have one", hasBusinessDoc],
              ] as const).map(([kind, label, onFile]) => (
                <li key={kind} className="flex items-center justify-between gap-3 py-3">
                  <span className="text-sm">
                    <span className="font-bold block">{label}</span>
                    <span className={`text-[13px] ${onFile ? "text-[#247b50]" : "text-muted-foreground"}`}>{onFile ? "On file" : "Not uploaded"}</span>
                  </span>
                  <label className={fileBtn}>
                    {onFile ? "Replace" : "Upload"}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { uploadVerificationDoc(kind, e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                </li>
              ))}
            </ul>
            {verifyNote && <p role="status" className="text-[13px] text-[#247b50]">{verifyNote}</p>}
            {verifyErr && <p role="alert" className="text-[13px] text-destructive">{verifyErr}</p>}
          </div>
        </div>
      )}

      {/* Payout account — where collected money is actually sent. */}
      {hasAgent && (
        <div className="kp-settings-row">
          <div>
            <h2 className="kp-h2">Payout account</h2>
            <p className="kp-help">
              Karije pays your share of each trip here.{bankLookup ? " We check the account with your bank, so the name is the one on the account." : " New trips use whatever is saved here at the time."}
            </p>
          </div>
          <div className="kp-well">
            {bankLookup ? (
              <BankAccountForm
                initial={bankCode && accountNo ? { bankCode, accountNumber: accountNo, accountName } : null}
                onSave={async ({ bankCode: code, bankName, accountNumber }) => {
                  const token = getIdToken();
                  if (!token) throw new Error("Please sign in again.");
                  const { agent } = await api.updatePayout({ bankCode: code, bankName, accountNo: accountNumber }, token);
                  const a = agent as unknown as { payout_bank_code?: string; payout_account_no?: string; payout_account_name?: string };
                  setBankCode(a.payout_bank_code || code);
                  setAccountNo(a.payout_account_no || accountNumber);
                  setAccountName(a.payout_account_name || "");
                }}
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="po-bank" className="kp-label">Bank</label>
                  <input id="po-bank" value={bankCode} onChange={(e) => setBankCode(e.target.value)} placeholder="GTBank, Access, Kuda…" className="kp-input" />
                </div>
                <div>
                  <label htmlFor="po-no" className="kp-label">Account number</label>
                  <input id="po-no" value={accountNo} onChange={(e) => setAccountNo(e.target.value)} placeholder="10 digits" inputMode="numeric" className="kp-input" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="po-name" className="kp-label">Account name</label>
                  <input id="po-name" value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Exactly as it reads on the account" className="kp-input" />
                </div>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={savePayoutAccount} disabled={payoutBusy} className="kp-btn-ink kp-btn-sm">{payoutBusy ? "Saving…" : "Save payout account"}</button>
                  {payoutNote && <p role="status" className="text-[13px] text-[#247b50]">{payoutNote}</p>}
                  {payoutErr && <p role="alert" className="text-[13px] text-destructive">{payoutErr}</p>}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* How Karije is paid — no plans, no card. */}
      <div className="kp-settings-row">
        <div>
          <h2 className="kp-h2">How Karije is paid</h2>
          <p className="kp-help">{feeSentence(feePercent)}</p>
        </div>
        <div className="kp-well">
          <p className="text-[15px]">A trip that collects <b className="tabular-nums">{fmtNGN(example)}</b>:</p>
          <dl className="mt-3 grid gap-1.5 text-sm max-w-sm">
            <div className="flex justify-between"><dt className="text-muted-foreground">Travellers pay you, through Karije</dt><dd className="tabular-nums">{fmtNGN(example)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted-foreground">Karije keeps {feePercent}%</dt><dd className="tabular-nums">−{fmtNGN(exampleFee)}</dd></div>
            <div className="flex justify-between border-t border-border pt-1.5 font-bold"><dt>Karije pays you</dt><dd className="tabular-nums">{fmtNGN(example - exampleFee)}</dd></div>
          </dl>
          <p className="kp-help mt-3">Nothing to pay before a trip collects money. No card on file.</p>
        </div>
      </div>

      <div className="border-t border-border pt-6 pb-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <button type="submit" disabled={status === "loading" || !form.phone.trim() || !form.agencyName.trim()} className="kp-btn !h-12 !px-6 !text-[15px]">
          {status === "loading" ? "Saving…" : hasAgent ? "Save changes" : "Start selling trips"}
        </button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </form>
  );

  if (hasAgent) {
    return (
      <ProShell active="settings" title="Profile and verification" subtitle="How you show up to travellers, and where Karije pays you.">
        {body}
      </ProShell>
    );
  }

  // First time: no sidebar yet, just the form on the sheet.
  return (
    <main className="kp-app !block">
      <header className="max-w-5xl mx-auto px-4 sm:px-7 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <KarijeLogo size="sm" className="text-foreground" />
          <span className="text-[13px] font-semibold text-muted-foreground">for organisers</span>
        </div>
        <span className="hidden sm:block text-[13px] text-muted-foreground truncate max-w-[240px]">{user.email}</span>
      </header>
      <div className="max-w-5xl mx-auto sm:px-4 pb-10">
        <div className="bg-card sm:border sm:border-border sm:rounded-2xl px-4 sm:px-8 py-7 sm:py-9">
          <h1 className="kp-h1">Set up your organisation</h1>
          <p className="mt-1.5 text-[15px] text-muted-foreground max-w-[60ch]">
            Two minutes. Then build a trip, share one link, and let Karije collect and hold the money. Already set up? <Link to="/pro/dashboard" className="kp-link">Go to your dashboard</Link>
          </p>
          <div className="mt-6">{body}</div>
        </div>
      </div>
    </main>
  );
};

export default ProSetup;
