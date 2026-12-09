"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, functions, firebaseConfigured } from "@/lib/firebase";

type Contact = { id: string; name?: string; phone?: string; email?: string; source?: string; stage?: string; marketingConsent?: boolean; note?: string };
type Booking = { id: string; customerName?: string; phone?: string; service?: string; startsAt?: { seconds?: number } | string; durationMinutes?: number; status?: string };

export default function CrmBookingsPage() {
  const [tenantId, setTenantId] = useState("");
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [source, setSource] = useState("other");
  const [stage, setStage] = useState("lead");
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [note, setNote] = useState("");
  const [bookingName, setBookingName] = useState("");
  const [bookingPhone, setBookingPhone] = useState("");
  const [service, setService] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [duration, setDuration] = useState("60");
  const [bookingNote, setBookingNote] = useState("");
  const [rescheduleTimes, setRescheduleTimes] = useState<Record<string,string>>({});\n  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setTenantId(new URLSearchParams(window.location.search).get("tenantId") ?? ""));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function loadData() {
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) {
      setMessage("Sign in with a verified email and enter a workspace ID.");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const [crm, calendar] = await Promise.all([
        httpsCallable<{tenantId:string}, {contacts:Contact[]}>(functions, "listCrmContacts")({tenantId:tenantId.trim()}),
        httpsCallable<{tenantId:string}, {bookings:Booking[]}>(functions, "listBookings")({tenantId:tenantId.trim()})
      ]);
      setContacts(crm.data.contacts);
      setBookings(calendar.data.bookings);
      setMessage("CRM and booking records loaded.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load records.");
    } finally { setBusy(false); }
  }

  async function saveContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) { setMessage("Sign in with a verified email and enter a workspace ID."); return; }
    setBusy(true); setMessage("");
    try {
      await httpsCallable(functions, "createCrmContact")({tenantId:tenantId.trim(),name,phone,email,source,stage,marketingConsent,note});
      setName(""); setPhone(""); setEmail(""); setNote(""); setMarketingConsent(false);
      setMessage("CRM contact saved.");
      await loadData();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save CRM contact."); }
    finally { setBusy(false); }
  }

  async function saveBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) { setMessage("Sign in with a verified email and enter a workspace ID."); return; }
    const start = new Date(startsAt);
    if (!startsAt || !Number.isFinite(start.getTime())) { setMessage("Choose a valid booking date and time."); return; }
    setBusy(true); setMessage("");
    try {
      const key = crypto.randomUUID();
      const result = await httpsCallable<{tenantId:string;idempotencyKey:string;customerName:string;phone:string;service:string;startsAt:string;durationMinutes:number;note:string}, {status:string}>(functions, "createBooking")({
        tenantId:tenantId.trim(),idempotencyKey:key,customerName:bookingName,phone:bookingPhone,service,startsAt:start.toISOString(),durationMinutes:Number(duration),note:bookingNote
      });
      setBookingName(""); setBookingPhone(""); setService(""); setStartsAt(""); setBookingNote("");
      setMessage(`Booking request saved as ${result.data.status}. It is not confirmed until staff approves it.`);
      await loadData();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not create booking."); }
    finally { setBusy(false); }
  }

  async function updateBooking(bookingId: string, action: "confirm" | "reject" | "cancel" | "reschedule") {
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) { setMessage("Sign in with a verified email and enter a workspace ID."); return; }
    const selectedTime = rescheduleTimes[bookingId];
    if (action === "reschedule" && (!selectedTime || new Date(selectedTime).getTime() <= Date.now())) { setMessage("Choose a future date and time before rescheduling."); return; }
    setBusy(true); setMessage("");
    try {
      await httpsCallable(functions, "updateBooking")({
        tenantId: tenantId.trim(), bookingId, action,
        ...(action === "reschedule" ? { startsAt: new Date(selectedTime).toISOString() } : {})
      });
      setMessage(`Booking ${action} successful.`);
      await loadData();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not update booking."); }
    finally { setBusy(false); }
  }

  if (!firebaseConfigured) return <main className="main"><h1>CRM & Bookings</h1><p className="muted">Connect a Firebase project before using business records.</p><Link href="/settings">Open settings</Link></main>;

  return <main className="main workspace-page" style={{maxWidth:1000}}>
    <div className="eyebrow">Customer relationships · Scheduling · Test release</div>
    <h1>CRM & Bookings</h1>
    <p className="muted">Capture leads, record consent and request appointments inside one business workspace.</p>
    <section className="panel stack">
      <label>Workspace ID<input value={tenantId} onChange={event=>setTenantId(event.target.value)} placeholder="Paste workspace ID from My businesses"/></label>
      <button className="secondary-button" type="button" disabled={busy} onClick={()=>void loadData()}>{busy?"Please wait…":"Load CRM & bookings"}</button>
    </section>
    {message && <div className="notice" role="status">{message}</div>}
    <div className="grid" style={{gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",marginTop:16}}>
      <section className="panel">
        <h2>Add CRM contact / lead</h2>
        <form className="stack" onSubmit={saveContact}>
          <label>Customer name<input required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
          <label>Phone<input required minLength={5} maxLength={30} value={phone} onChange={e=>setPhone(e.target.value)}/></label>
          <label>Email (optional)<input type="email" maxLength={160} value={email} onChange={e=>setEmail(e.target.value)}/></label>
          <label>Lead source<select value={source} onChange={e=>setSource(e.target.value)}><option value="walk_in">Walk-in</option><option value="phone">Phone</option><option value="website">Website</option><option value="referral">Referral</option><option value="social">Social media</option><option value="other">Other</option></select></label>
          <label>Stage<select value={stage} onChange={e=>setStage(e.target.value)}><option value="lead">Lead</option><option value="contacted">Contacted</option><option value="qualified">Qualified</option><option value="customer">Customer</option><option value="lost">Lost</option></select></label>
          <label>General note<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
          <label style={{display:"flex",alignItems:"center",gap:8}}><input type="checkbox" checked={marketingConsent} onChange={e=>setMarketingConsent(e.target.checked)}/> Customer has explicitly agreed to marketing messages</label>
          <button className="primary-button" disabled={busy}>Save contact</button>
        </form>
      </section>
      <section className="panel">
        <h2>Request a booking</h2>
        <form className="stack" onSubmit={saveBooking}>
          <label>Customer name<input required minLength={2} maxLength={100} value={bookingName} onChange={e=>setBookingName(e.target.value)}/></label>
          <label>Phone<input required minLength={5} maxLength={30} value={bookingPhone} onChange={e=>setBookingPhone(e.target.value)}/></label>
          <label>Service / purpose<input required minLength={2} maxLength={120} value={service} onChange={e=>setService(e.target.value)}/></label>
          <label>Start date & time<input required type="datetime-local" value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></label>
          <label>Duration<select value={duration} onChange={e=>setDuration(e.target.value)}><option value="30">30 minutes</option><option value="60">1 hour</option><option value="90">90 minutes</option><option value="120">2 hours</option><option value="240">4 hours</option></select></label>
          <label>General note<textarea maxLength={500} value={bookingNote} onChange={e=>setBookingNote(e.target.value)}/></label>
          <button className="primary-button" disabled={busy}>Create booking request</button>
          <p className="muted">Requests remain pending. No customer notification or automatic confirmation is sent.</p>
        </form>
      </section>
    </div>
    <div className="grid" style={{gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",marginTop:16}}>
      <section className="panel"><h2>CRM contacts ({contacts.length})</h2>{contacts.map(c=><article className="type-card" key={c.id} style={{marginTop:9}}><strong>{c.name}</strong><span>{c.phone} · {c.stage} · {c.source}</span><small>Marketing consent: {c.marketingConsent?"Yes":"No"} · {c.email||"No email"}</small></article>)}{!contacts.length&&<p className="muted">No contacts loaded.</p>}</section>
      <section className="panel"><h2>Booking requests ({bookings.length})</h2>{bookings.map(b=>{const d=typeof b.startsAt==="string"?new Date(b.startsAt):new Date((b.startsAt?.seconds??0)*1000);return <article className="type-card" key={b.id} style={{marginTop:9}}><strong>{b.customerName} · {b.service}</strong><span>{b.phone} · {Number.isFinite(d.getTime())?d.toLocaleString():"Date pending"}</span><small>{b.durationMinutes} min · {b.status}</small><div className="booking-actions">{b.status==="requested"&&<><button className="primary-button" disabled={busy} onClick={()=>void updateBooking(b.id,"confirm")}>Confirm</button><button className="secondary-button" disabled={busy} onClick={()=>void updateBooking(b.id,"reject")}>Reject</button></>}{b.status==="confirmed"&&<><label>New date & time<input type="datetime-local" value={rescheduleTimes[b.id]??""} onChange={e=>setRescheduleTimes(old=>({...old,[b.id]:e.target.value}))}/></label><button className="secondary-button" disabled={busy} onClick={()=>void updateBooking(b.id,"reschedule")}>Reschedule</button><button className="secondary-button" disabled={busy} onClick={()=>void updateBooking(b.id,"cancel")}>Cancel booking</button></>}{b.status==="requested"&&<button className="secondary-button" disabled={busy} onClick={()=>void updateBooking(b.id,"cancel")}>Cancel request</button>}</div></article>;})}{!bookings.length&&<p className="muted">No bookings loaded.</p>}</section>
    </div>
    <div className="notice">Privacy limit: clinic, pharmacy and school workspaces are blocked from these generic workflows until dedicated privacy, consent and record controls are completed. Marketing consent is recorded only; messaging is not connected.</div>
    <p className="footer"><Link href="/workspace">← My workspaces</Link> · <Link href="/">Overview</Link></p>
  </main>;
}
