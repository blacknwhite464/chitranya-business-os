"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, functions, firebaseConfigured } from "@/lib/firebase";

type Collection = "customerContacts" | "catalogueItems";
type BusinessRecord = { id: string; name?: string; phone?: string; email?: string; note?: string; sku?: string; description?: string; price?: number; stock?: number };
type ListResult = { records: BusinessRecord[] };

export default function OperationsPage() {
  const [tenantId, setTenantId] = useState("");
  const [collection, setCollection] = useState<Collection>("catalogueItems");
  const [records, setRecords] = useState<BusinessRecord[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [sku, setSku] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("0");
  const [stock, setStock] = useState("0");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"manager" | "staff" | "accountant" | "viewer">("staff");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const params = new URLSearchParams(window.location.search);
      setTenantId(params.get("tenantId") ?? "");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function loadRecords() {
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) {
      setMessage("Sign in with a verified email and enter a valid workspace ID.");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const list = httpsCallable<{tenantId:string;collection:Collection}, ListResult>(functions, "listTenantRecords");
      const result = await list({ tenantId: tenantId.trim(), collection });
      setRecords(result.data.records);
      setMessage(`${result.data.records.length} records loaded.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load records.");
    } finally { setBusy(false); }
  }

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) {
      setMessage("Sign in with a verified email and enter a valid workspace ID.");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const invite = httpsCallable<{tenantId:string;email:string;role:"manager"|"staff"|"accountant"|"viewer"}, {ok:boolean}>(functions, "inviteTenantMember");
      await invite({ tenantId: tenantId.trim(), email: inviteEmail.trim(), role: inviteRole });
      setInviteEmail("");
      setMessage("Team member added. They can now open this workspace after signing in.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not add team member.");
    } finally { setBusy(false); }
  }

  async function saveRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) {
      setMessage("Sign in with a verified email and enter a valid workspace ID.");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const save = httpsCallable(functions, "saveTenantRecord");
      const data = collection === "customerContacts"
        ? { name, phone, email, note }
        : { name, sku, description, price: Number(price), stock: Number(stock) };
      await save({ tenantId: tenantId.trim(), collection, data });
      setName(""); setPhone(""); setEmail(""); setNote(""); setSku(""); setDescription(""); setPrice("0"); setStock("0");
      setMessage("Record saved.");
      await loadRecords();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save record.");
    } finally { setBusy(false); }
  }

  if (!firebaseConfigured) return <main className="main"><h1>Operations workspace</h1><p className="muted">Connect your Firebase project before using live business records.</p><Link href="/settings">Open settings</Link></main>;

  return <main className="main workspace-page">
    <div className="eyebrow">Core business operations · Test release</div>
    <h1>Business records</h1>
    <p className="muted">Manage basic catalogue items and customer contacts inside a verified tenant workspace.</p>
    <section className="panel stack">
      <label>Workspace ID<input value={tenantId} onChange={event => setTenantId(event.target.value)} placeholder="Paste the workspace ID from My businesses" /></label>
      <label>Record type<select value={collection} onChange={event => { setCollection(event.target.value as Collection); setRecords([]); }}><option value="catalogueItems">Products & services catalogue</option><option value="customerContacts">Customer contacts</option></select></label>
      <button className="secondary-button" type="button" disabled={busy} onClick={() => void loadRecords()}>{busy ? "Please wait…" : "Load records"}</button>
    </section>
    {message && <div className="notice" role="status">{message}</div>}
    <section className="panel" style={{marginTop:16}}>
      <h2>Add a team member</h2>
      <p className="muted">The person must already have a verified CHITRANYA BUSINESS OS account. Access is checked by the server.</p>
      <form className="stack" onSubmit={inviteMember}>
        <label>Account email<input required type="email" maxLength={160} value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} placeholder="staff@example.com" /></label>
        <label>Workspace role<select value={inviteRole} onChange={event => setInviteRole(event.target.value as typeof inviteRole)}><option value="staff">Staff — create and edit records</option><option value="accountant">Accountant — view access (billing tools pending)</option><option value="viewer">Viewer — read-only</option><option value="manager">Manager — manage staff and records (owner only)</option></select></label>
        <button className="secondary-button" type="submit" disabled={busy}>{busy ? "Please wait…" : "Add team member"}</button>
      </form>
    </section>
    <section className="panel" style={{marginTop:16}}>
      <h2>Add {collection === "catalogueItems" ? "product or service" : "customer contact"}</h2>
      <form className="stack" onSubmit={saveRecord}>
        <label>{collection === "catalogueItems" ? "Product / service name" : "Customer name"}<input required minLength={2} maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
        {collection === "catalogueItems" ? <>
          <label>SKU / Code<input maxLength={60} value={sku} onChange={event => setSku(event.target.value)} /></label>
          <label>Description<textarea maxLength={500} value={description} onChange={event => setDescription(event.target.value)} /></label>
          <div className="grid"><label>Price (NPR)<input type="number" min="0" step="0.01" value={price} onChange={event => setPrice(event.target.value)} /></label><label>Opening stock<input type="number" min="0" step="1" value={stock} onChange={event => setStock(event.target.value)} /></label></div>
        </> : <>
          <label>Phone<input maxLength={30} value={phone} onChange={event => setPhone(event.target.value)} /></label>
          <label>Email<input type="email" maxLength={160} value={email} onChange={event => setEmail(event.target.value)} /></label>
          <label>General note (do not enter medical, student or other sensitive details)<textarea maxLength={500} value={note} onChange={event => setNote(event.target.value)} /></label>
        </>}
        <button className="primary-button" disabled={busy}>{busy ? "Saving…" : "Save record"}</button>
      </form>
    </section>
    <section className="workspace-list"><h2>Records ({records.length})</h2>{records.map(record => <article className="type-card" key={record.id}><strong>{record.name}</strong><span>{collection === "catalogueItems" ? `NPR ${record.price ?? 0} · Stock ${record.stock ?? 0} · ${record.sku || "No SKU"}` : `${record.phone || "No phone"} · ${record.email || "No email"}`}</span><small>{record.id}</small></article>)}{records.length === 0 && <p className="muted">No records loaded. Enter a workspace ID and select Load records.</p>}</section>
    <div className="notice">Privacy restriction: customer contact records are disabled for clinic, pharmacy and school workspaces until dedicated privacy controls are implemented. This is not a clinical, pharmacy, accounting or inventory valuation system.</div>
    <p className="footer"><Link href="/workspace">← My workspaces</Link> · <Link href="/">Overview</Link></p>
  </main>;
}
