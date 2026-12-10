"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";

type Staff = { uid: string; role: string; active: boolean };
type Shift = { id: string; staffUid: string; dayOfWeek: number; startTime: string; endTime: string; active: boolean };
type LeaveRequest = { id: string; staffUid: string; startDate: string; endDate: string; reason: string; status: string };
type StaffData = { currentRole: string; staff: Staff[]; shifts: Shift[] };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function StaffPage() {
  const [tenantId, setTenantId] = useState("");
  const [data, setData] = useState<StaffData>({ currentRole: "", staff: [], shifts: [] });
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [staffUid, setStaffUid] = useState("");
  const [dayOfWeek, setDayOfWeek] = useState("1");
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [leaveStart, setLeaveStart] = useState("");
  const [leaveEnd, setLeaveEnd] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setTenantId(new URLSearchParams(window.location.search).get("tenantId") ?? "");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function load() {
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) {
      setMessage("Verified sign-in and workspace ID are required.");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const [scheduleResult, leaveResult] = await Promise.all([
        httpsCallable<{tenantId:string}, StaffData>(functions, "listStaffSchedules")({ tenantId: tenantId.trim() }),
        httpsCallable<{tenantId:string}, {requests:LeaveRequest[]}>(functions, "listStaffLeaveRequests")({ tenantId: tenantId.trim() })
      ]);
      setData(scheduleResult.data);
      setRequests(leaveResult.data.requests);
      setStaffUid(current => current || scheduleResult.data.staff[0]?.uid || "");
      setMessage("Staff schedules and leave requests loaded.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load staff data.");
    } finally { setBusy(false); }
  }

  async function saveShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!functions || !tenantId.trim() || !staffUid) return;
    setBusy(true); setMessage("");
    try {
      await httpsCallable(functions, "saveStaffShift")({
        tenantId: tenantId.trim(), staffUid, dayOfWeek: Number(dayOfWeek), startTime, endTime, active: true
      });
      setMessage("Weekly shift saved.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save shift."); }
    finally { setBusy(false); }
  }

  async function submitLeave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!functions || !tenantId.trim()) return;
    setBusy(true); setMessage("");
    try {
      await httpsCallable(functions, "createStaffLeaveRequest")({
        tenantId: tenantId.trim(), idempotencyKey: crypto.randomUUID().replaceAll("-", ""),
        startDate: leaveStart, endDate: leaveEnd, reason
      });
      setReason("");
      setMessage("Leave request submitted for manager approval.");
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not submit leave request."); }
    finally { setBusy(false); }
  }

  async function review(requestId: string, decision: "approved" | "rejected") {
    if (!functions || !tenantId.trim()) return;
    setBusy(true); setMessage("");
    try {
      await httpsCallable(functions, "reviewStaffLeaveRequest")({ tenantId: tenantId.trim(), requestId, decision });
      setMessage(`Leave request ${decision}.`);
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not review leave."); }
    finally { setBusy(false); }
  }

  const canManage = ["owner", "manager"].includes(data.currentRole);
  const canRequest = ["owner", "manager", "staff"].includes(data.currentRole);
  const selectedShift = data.shifts.find(item => item.staffUid === staffUid && item.dayOfWeek === Number(dayOfWeek));

  if (!firebaseConfigured) return <main className="main workspace-page"><h1>Staff & Leave</h1><p className="muted">Connect the Firebase test project before managing staff.</p><Link href="/workspace">Workspace setup →</Link></main>;

  return <main className="main workspace-page">
    <div className="topbar"><div><div className="eyebrow">People operations · Nepal time</div><h1>Staff & Leave Management</h1><p className="muted">Manage weekly shifts, submit leave requests and approve time off without overlapping active bookings.</p></div><Link href="/">← Dashboard</Link></div>
    <section className="panel stack">
      <label>Workspace ID<input value={tenantId} onChange={event=>setTenantId(event.target.value)} placeholder="Paste workspace ID" /></label>
      <button className="button" disabled={busy || !tenantId.trim()} onClick={()=>void load()}>{busy ? "Loading…" : "Load staff & leave"}</button>
    </section>
    {message && <div className="notice" role="status">{message}</div>}
    {data.currentRole && <>
      <section className="panel">
        <h2>Team members ({data.staff.length})</h2>
        <div className="staff-grid">{data.staff.map(person=><article className="type-card" key={person.uid}><strong>{person.uid === auth?.currentUser?.uid ? "You" : person.uid.slice(0,12)+"…"}</strong><span>{person.role} · Active</span></article>)}</div>
      </section>
      {canManage && <section className="panel">
        <h2>Weekly shift schedule</h2>
        <p className="muted">Set one regular shift per team member per weekday. Overnight shifts should be split across two days.</p>
        <form className="stack" onSubmit={saveShift}>
          <label>Team member<select required value={staffUid} onChange={event=>setStaffUid(event.target.value)}>{data.staff.map(person=><option key={person.uid} value={person.uid}>{person.uid.slice(0,12)}… ({person.role})</option>)}</select></label>
          <label>Weekday<select value={dayOfWeek} onChange={event=>setDayOfWeek(event.target.value)}>{DAYS.map((day,index)=><option key={day} value={index}>{day}</option>)}</select></label>
          <div className="form-grid"><label>Start time<input type="time" required value={startTime} onChange={event=>setStartTime(event.target.value)} /></label><label>End time<input type="time" required value={endTime} onChange={event=>setEndTime(event.target.value)} /></label></div>
          {selectedShift && <p className="muted">Existing shift: {selectedShift.startTime}–{selectedShift.endTime} ({selectedShift.active ? "active" : "inactive"}). Saving replaces it.</p>}
          <button className="button" disabled={busy || !staffUid || endTime <= startTime}>{busy ? "Saving…" : "Save weekly shift"}</button>
        </form>
        <div className="table-wrap" style={{marginTop:16}}><table><thead><tr><th>Staff UID</th><th>Day</th><th>Hours</th><th>Status</th></tr></thead><tbody>{data.shifts.map(shift=><tr key={shift.id}><td>{shift.staffUid.slice(0,12)}…</td><td>{DAYS[shift.dayOfWeek]}</td><td>{shift.startTime}–{shift.endTime}</td><td>{shift.active ? "Active" : "Inactive"}</td></tr>)}{!data.shifts.length && <tr><td colSpan={4}>No weekly shifts configured.</td></tr>}</tbody></table></div>
      </section>}
      {canRequest && <section className="panel">
        <h2>Request leave</h2>
        <form className="stack" onSubmit={submitLeave}>
          <div className="form-grid"><label>From<input type="date" required value={leaveStart} onChange={event=>setLeaveStart(event.target.value)} /></label><label>To (inclusive)<input type="date" required min={leaveStart} value={leaveEnd} onChange={event=>setLeaveEnd(event.target.value)} /></label></div>
          <label>Reason<textarea required minLength={2} maxLength={300} value={reason} onChange={event=>setReason(event.target.value)} placeholder="Brief reason for leave" /></label>
          <button className="button" disabled={busy || !leaveStart || !leaveEnd || leaveEnd < leaveStart}>{busy ? "Submitting…" : "Submit leave request"}</button>
        </form>
      </section>}
      <section className="panel">
        <h2>Leave requests ({requests.length})</h2>
        {requests.map(item=><article className="type-card calendar-booking" key={item.id}>
          <div><strong>{item.staffUid === auth?.currentUser?.uid ? "Your leave" : item.staffUid.slice(0,12)+"…"} · {item.startDate} to {item.endDate}</strong><span>{item.reason}</span><small>Status: {item.status}</small></div>
          {canManage && item.status === "pending" && <div className="booking-actions"><button className="button" disabled={busy} onClick={()=>void review(item.id,"approved")}>Approve</button><button className="secondary-button" disabled={busy} onClick={()=>void review(item.id,"rejected")}>Reject</button></div>}
        </article>)}
        {!requests.length && <p className="muted">No leave requests found.</p>}
      </section>
    </>}
  </main>;
}
