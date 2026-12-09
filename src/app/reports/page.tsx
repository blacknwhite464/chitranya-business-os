"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";

type Report = {
  currency: string;
  totals: { sales: number; purchases: number; expenses: number; cashMovement: number };
  counts: { sales: number; purchases: number; expenses: number; products: number; stockUnits: number };
  daily: Array<{ date: string; sales: number; purchases: number; expenses: number }>;
  note: string;
};

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu" }).format(new Date());
const money = (value: number) => "NPR " + value.toLocaleString("en-NP", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function ReportsPage() {
  const [tenantId, setTenantId] = useState("");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [report, setReport] = useState<Report | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("other");
  const [amount, setAmount] = useState("");
  const [expenseDate, setExpenseDate] = useState(today());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setTenantId(new URLSearchParams(window.location.search).get("tenantId") ?? ""));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function loadReport() {
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) {
      setMessage("Verified sign-in and workspace ID are required."); return;
    }
    setBusy(true); setMessage("");
    try {
      const getReport = httpsCallable<{tenantId:string;from:string;to:string},Report>(functions, "getBusinessReport");
      const start = new Date(from + "T00:00:00+05:45").toISOString();
      const endDate = new Date(new Date(to + "T00:00:00+05:45").getTime() + 86400000);
      const end = endDate.toISOString();
      const result = await getReport({ tenantId: tenantId.trim(), from: start, to: end });
      setReport(result.data); setMessage("Report loaded.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not load report."); }
    finally { setBusy(false); }
  }

  async function saveExpense(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!functions || !tenantId.trim() || !auth?.currentUser?.emailVerified) { setMessage("Verified sign-in and workspace ID are required."); return; }
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { setMessage("Enter a valid expense amount."); return; }
    setBusy(true); setMessage("");
    try {
      const create = httpsCallable(functions, "createExpense");
      await create({
        tenantId: tenantId.trim(), idempotencyKey: crypto.randomUUID(),
        title, category, amount: value,
        expenseDate: new Date(expenseDate + "T12:00:00+05:45").toISOString(), note
      });
      setTitle(""); setAmount(""); setNote("");
      setMessage("Expense recorded. Refresh the report to include it.");
      await loadReport();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Could not save expense."); }
    finally { setBusy(false); }
  }

  if (!firebaseConfigured) return <main className="main workspace-page"><h1>Business Reports</h1><p className="muted">Connect the Firebase test project before using reports.</p><Link href="/workspace">Workspace setup →</Link></main>;

  return <main className="main workspace-page">
    <div className="topbar"><div><div className="eyebrow">Tenant-scoped · NPR · Asia/Kathmandu</div><h1>Business Reports</h1><p className="muted">Sales, purchases, operating expenses and stock overview.</p></div><Link href="/">← Dashboard</Link></div>
    <section className="panel">
      <h2>Workspace and date range</h2>
      <label>Workspace ID<input value={tenantId} onChange={e=>setTenantId(e.target.value)} placeholder="Paste workspace ID" /></label>
      <div className="form-grid">
        <label>From<input type="date" value={from} onChange={e=>setFrom(e.target.value)} /></label>
        <label>To (inclusive)<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)} /></label>
      </div>
      <button className="button" disabled={busy || !tenantId.trim() || !from || !to || to < from} onClick={loadReport}>{busy ? "Loading…" : "Load report"}</button>
    </section>
    <section className="panel">
      <h2>Record an operating expense</h2>
      <form onSubmit={saveExpense} className="form-grid">
        <label>Expense title<input required minLength={2} maxLength={120} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Shop rent" /></label>
        <label>Category<select value={category} onChange={e=>setCategory(e.target.value)}><option value="rent">Rent</option><option value="salary">Salary</option><option value="utilities">Utilities</option><option value="transport">Transport</option><option value="marketing">Marketing</option><option value="maintenance">Maintenance</option><option value="office">Office</option><option value="other">Other</option></select></label>
        <label>Amount (NPR)<input required type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} /></label>
        <label>Expense date<input required type="date" value={expenseDate} onChange={e=>setExpenseDate(e.target.value)} /></label>
        <label className="full">Note<input maxLength={500} value={note} onChange={e=>setNote(e.target.value)} placeholder="Optional details" /></label>
        <button className="button" disabled={busy || !tenantId.trim()}>Save expense</button>
      </form>
      <p className="muted">Only owner, manager or accountant roles can record expenses. Expense records are server-managed and audited.</p>
    </section>
    {message && <div className="notice">{message}</div>}
    {report && <>
      <section className="grid">
        <div className="panel"><div className="metric-label">Sales recorded</div><div className="metric">{money(report.totals.sales)}</div><p className="muted">{report.counts.sales} sales</p></div>
        <div className="panel"><div className="metric-label">Purchases received</div><div className="metric">{money(report.totals.purchases)}</div><p className="muted">{report.counts.purchases} purchases</p></div>
        <div className="panel"><div className="metric-label">Operating expenses</div><div className="metric">{money(report.totals.expenses)}</div><p className="muted">{report.counts.expenses} expenses</p></div>
        <div className="panel"><div className="metric-label">Stock on hand</div><div className="metric">{report.counts.stockUnits.toLocaleString("en-NP")}</div><p className="muted">{report.counts.products} catalogue items</p></div>
      </section>
      <section className="panel"><h2>Sales less purchases and expenses</h2><div className="metric">{money(report.totals.cashMovement)}</div><p className="muted">This is a basic recorded cash-movement indicator, not accounting profit.</p></section>
      <section className="panel"><h2>Daily breakdown</h2><div className="table-wrap"><table><thead><tr><th>Date</th><th>Sales</th><th>Purchases</th><th>Expenses</th></tr></thead><tbody>{report.daily.map(row=><tr key={row.date}><td>{row.date}</td><td>{money(row.sales)}</td><td>{money(row.purchases)}</td><td>{money(row.expenses)}</td></tr>)}</tbody></table></div></section>
      <div className="notice">{report.note}</div>
    </>}
  </main>;
}
