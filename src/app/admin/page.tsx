"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";

type Tenant = { id: string; name: string; businessType: string; status: string; createdAt: string | null; createdBy: string };
type AuditLog = { id: string; action: string; actorUid: string; tenantId?: string; reason?: string; createdAt: string | null };

export default function AdminPage() {
  const [userUid, setUserUid] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);
  const [mfaReady, setMfaReady] = useState(false);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, async user => {
      setUserUid(user?.uid ?? "");
      if (!user) { setIsAdmin(false); setMfaReady(false); setLoading(false); return; }
      const token = await user.getIdTokenResult(true);
      setIsAdmin(token.claims.platformAdmin === true);
      const firebaseClaim = token.claims.firebase as { sign_in_second_factor?: string | null } | undefined;
      setMfaReady(Boolean(firebaseClaim?.sign_in_second_factor));
      setLoading(false);
    });
  }, []);

  const loadData = useCallback(async () => {
    if (!functions || !isAdmin || !mfaReady) return;
    setLoading(true); setMessage("");
    try {
      const list = httpsCallable<{ pageSize: number; status: string }, { tenants: Tenant[] }>(functions, "superAdminListTenants");
      const audit = httpsCallable<{ pageSize: number }, { logs: AuditLog[] }>(functions, "superAdminListAuditLogs");
      const [tenantResult, auditResult] = await Promise.all([list({ pageSize: 100, status: filter }), audit({ pageSize: 30 })]);
      setTenants(tenantResult.data.tenants);
      setLogs(auditResult.data.logs);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load platform data.");
    } finally { setLoading(false); }
  }, [filter, isAdmin, mfaReady]);

  // Loading state is intentionally managed by this effect-triggered async request.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadData(); }, [loadData]);

  async function changeStatus(tenant: Tenant) {
    if (!functions) return;
    const nextStatus = tenant.status === "suspended" ? "active" : "suspended";
    const reason = window.prompt(`Reason for changing ${tenant.name} to ${nextStatus} (minimum 10 characters):`);
    if (reason === null) return;
    setBusyId(tenant.id); setMessage("");
    try {
      const action = httpsCallable<{ tenantId: string; status: string; reason: string }, { status: string }>(functions, "superAdminSetTenantStatus");
      await action({ tenantId: tenant.id, status: nextStatus, reason });
      await loadData();
      setMessage(`${tenant.name} status changed to ${nextStatus}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Status update failed.");
    } finally { setBusyId(""); }
  }

  if (!firebaseConfigured) return <main className="main"><h1>Super Admin</h1><p className="muted">Connect Firebase before opening platform administration.</p><Link href="/settings">Settings →</Link></main>;

  return <main className="main">
    <div className="eyebrow">Platform governance</div>
    <div className="topbar"><div><h1>Super Admin</h1><p className="muted">Tenant oversight and platform audit trail.</p></div><Link href="/">← Platform overview</Link></div>
    {loading && <div className="notice" role="status">Loading platform administration…</div>}
    {!loading && !userUid && <div className="notice">Sign in with the designated platform administrator account.</div>}
    {!loading && userUid && !isAdmin && <div className="notice">This account does not have the platformAdmin claim. Ordinary tenant owners cannot access platform governance.</div>}
    {!loading && isAdmin && !mfaReady && <div className="notice">Multi-factor authentication is required. Sign out and sign in using an enrolled second factor.</div>}
    {message && <div className="notice" role="status">{message}</div>}
    {isAdmin && mfaReady && <>
      <section className="grid" style={{gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))"}}>
        <div className="panel"><div className="metric-label">Tenants loaded</div><div className="metric">{tenants.length}</div></div>
        <div className="panel"><div className="metric-label">Active</div><div className="metric">{tenants.filter(t=>t.status==="active").length}</div></div>
        <div className="panel"><div className="metric-label">Suspended</div><div className="metric">{tenants.filter(t=>t.status==="suspended").length}</div></div>
        <div className="panel"><div className="metric-label">Recent audit events</div><div className="metric">{logs.length}</div></div>
      </section>
      <div className="section-head"><h2>Tenant management</h2><select value={filter} onChange={e=>setFilter(e.target.value)} aria-label="Tenant status filter"><option value="all">All tenants</option><option value="active">Active</option><option value="suspended">Suspended</option></select></div>
      <section className="panel" style={{overflowX:"auto"}}>
        <table style={{width:"100%",borderCollapse:"collapse",textAlign:"left"}}>
          <thead><tr><th>Name</th><th>Business</th><th>Status</th><th>Created</th><th>Action</th></tr></thead>
          <tbody>{tenants.map(tenant=><tr key={tenant.id}>
            <td><strong>{tenant.name}</strong><div className="muted">{tenant.id}</div></td>
            <td>{tenant.businessType.replaceAll("-"," ")}</td>
            <td>{tenant.status}</td>
            <td>{tenant.createdAt ? new Date(tenant.createdAt).toLocaleDateString() : "—"}</td>
            <td><button type="button" disabled={busyId===tenant.id} onClick={()=>void changeStatus(tenant)}>{busyId===tenant.id?"Saving…":tenant.status==="suspended"?"Reactivate":"Suspend"}</button></td>
          </tr>)}</tbody>
        </table>
        {!tenants.length && <p className="muted">No tenants match this filter.</p>}
      </section>
      <div className="section-head"><h2>Platform audit log</h2></div>
      <section className="panel">{logs.map(log=><div key={log.id} style={{padding:"10px 0",borderBottom:"1px solid var(--border, #ddd)"}}><strong>{log.action}</strong><div className="muted">{log.tenantId ?? "Platform"} · {log.actorUid} · {log.createdAt ? new Date(log.createdAt).toLocaleString() : "—"}</div>{log.reason && <p>{log.reason}</p>}</div>)}{!logs.length&&<p className="muted">No platform audit events yet.</p>}</section>
      <button type="button" onClick={()=>void loadData()} disabled={loading}>Refresh platform data</button>
    </>}
    <p className="footer"><Link href="/">← Back to overview</Link></p>
  </main>;
}
