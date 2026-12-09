"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";

type Staff = { uid: string; role: string; email: string; displayName: string };
type Booking = { id: string; customerName?: string; phone?: string; service?: string; startsAt?: { seconds?: number } | string; durationMinutes?: number; status?: string; assignedStaffUid?: string };
type CalendarData = { bookings: Booking[]; staff: Staff[] };

function asDate(value: Booking["startsAt"]) {
  return typeof value === "string" ? new Date(value) : new Date((value?.seconds ?? 0) * 1000);
}
function dateInput(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  return parts;
}
function startOfNepalDay(value: string) { return new Date(value + "T00:00:00+05:45"); }

export default function CalendarPage() {
  const [tenantId, setTenantId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<CalendarData>({ bookings: [], staff: [] });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => { setTenantId(new URLSearchParams(window.location.search).get("tenantId") ?? ""); setFrom(dateInput(new Date())); setTo(dateInput(new Date(Date.now() + 7 * 86400000))); });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function loadCalendar() {
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) { setMessage("Verified sign-in and workspace ID are required."); return; }
    setBusy(true); setMessage("");
    try {
      const call = httpsCallable<{tenantId:string;from:string;to:string},CalendarData>(functions, "listStaffCalendar");
      const result = await call({ tenantId: tenantId.trim(), from: startOfNepalDay(from).toISOString(), to: new Date(startOfNepalDay(to).getTime() + 86400000).toISOString() });
      setData(result.data); setMessage("Team calendar updated.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not load calendar."); }
    finally { setBusy(false); }
  }

  async function assign(bookingId: string, staffUid: string) {
    if (!functions || !tenantId.trim()) return;
    setBusy(true); setMessage("");
    try {
      await httpsCallable(functions, "updateBooking")({ tenantId: tenantId.trim(), bookingId, action: "assign_staff", staffUid });
      setMessage("Staff assignment saved.");
      await loadCalendar();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not assign staff."); }
    finally { setBusy(false); }
  }

  const rows = useMemo(() => data.bookings.map(booking => {
    const assigned = data.staff.find(person => person.uid === booking.assignedStaffUid);
    return { booking, date: asDate(booking.startsAt), staff: assigned };
  }).sort((a,b) => a.date.getTime()-b.date.getTime()), [data]);

  if (!firebaseConfigured) return <main className="main workspace-page"><h1>Team Calendar</h1><p className="muted">Connect the Firebase test project before using the calendar.</p><Link href="/workspace">Workspace setup →</Link></main>;

  return <main className="main workspace-page">
    <div className="topbar"><div><div className="eyebrow">Team scheduling · Asia/Kathmandu</div><h1>Staff Calendar</h1><p className="muted">View bookings and assign active team members. Overlapping assignments are blocked.</p></div><Link href="/">← Dashboard</Link></div>
    <section className="panel">
      <h2>Calendar range</h2>
      <label>Workspace ID<input value={tenantId} onChange={e=>setTenantId(e.target.value)} placeholder="Paste workspace ID" /></label>
      <div className="form-grid">
        <label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)} /></label>
        <label>To (inclusive)<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)} /></label>
      </div>
      <button className="button" disabled={busy || !tenantId.trim() || !from || !to || to < from} onClick={loadCalendar}>{busy ? "Loading…" : "Load calendar"}</button>
    </section>
    {message && <div className="notice">{message}</div>}
    <section className="panel"><h2>Team members ({data.staff.length})</h2><div className="staff-grid">{data.staff.map(person=><article className="type-card" key={person.uid}><strong>{person.displayName}</strong><span>{person.email || person.uid}</span><small>{person.role}</small></article>)}</div></section>
    <section className="panel"><h2>Bookings ({rows.length})</h2>
      {rows.map(({booking,date,staff})=><article className="type-card calendar-booking" key={booking.id}>
        <div><strong>{booking.customerName || "Customer"} · {booking.service || "Service"}</strong><span>{date.toLocaleString("en-NP",{timeZone:"Asia/Kathmandu",dateStyle:"medium",timeStyle:"short"})} · {booking.durationMinutes ?? 60} min</span><small>Status: {booking.status || "requested"} · {staff ? "Assigned: "+staff.displayName : "Unassigned"}</small></div>
        {["requested","confirmed"].includes(booking.status || "requested") && <label>Assign staff<select disabled={busy} value={booking.assignedStaffUid || ""} onChange={e=>e.target.value && void assign(booking.id,e.target.value)}><option value="">Select team member</option>{data.staff.map(person=><option key={person.uid} value={person.uid}>{person.displayName} ({person.role})</option>)}</select></label>}
      </article>)}
      {!rows.length && <p className="muted">No bookings in this date range. Load the calendar to refresh.</p>}
    </section>
  </main>;
}
