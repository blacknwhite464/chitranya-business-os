"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, sendEmailVerification, signOut } from "firebase/auth";
import type { User } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { BUSINESS_TYPES } from "@/lib/business-types";
import type { BusinessType } from "@/lib/business-types";
import { app, auth, functions, firebaseConfigured } from "@/lib/firebase";

type TenantRow = { id: string; name: string; businessType: string; role: string };
type ListResponse = { tenants: TenantRow[] };

export default function WorkspacePage() {
  const [user, setUser] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [businessType, setBusinessType] = useState<BusinessType>("hardware");
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [message, setMessage] = useState("");

  const loadTenants = useCallback(async () => {
    if (!functions || !auth?.currentUser) return;
    const list = httpsCallable<void, ListResponse>(functions, "listMyTenants");
    const result = await list();
    setTenants(result.data.tenants);
  }, []);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, (current) => {
      setUser(current);
      if (current) {
        loadTenants().catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not load workspaces."));
      } else {
        setTenants([]);
      }
    });
  }, [loadTenants]);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const firebaseAuth = auth;
    if (!firebaseAuth) return;
    setBusy(true); setMessage("");
    try {
      if (mode === "register") {
        const credential = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
        await sendEmailVerification(credential.user);
        await signOut(firebaseAuth);
        setMessage("Account created. Check your email and verify it before signing in.");
      } else {
        const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
        await credential.user.reload();
        if (!credential.user.emailVerified) {
          await sendEmailVerification(credential.user);
          await signOut(firebaseAuth);
          setMessage("Please verify your email. A new verification link has been sent.");
        }
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication failed.");
    } finally { setBusy(false); }
  }

  async function createBusiness(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!app) return;
    setBusy(true); setMessage("");
    try {
      if (!functions) throw new Error("Firebase Functions is not configured.");
      const create = httpsCallable<{name:string;businessType:BusinessType}, {tenantId:string;name:string;businessType:string}>(functions, "createTenant");
      await create({ name: businessName.trim(), businessType });
      setMessage("Business workspace created successfully.");
      setBusinessName("");
      await loadTenants();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not create business workspace.");
    } finally { setBusy(false); }
  }

  if (!firebaseConfigured || !auth || !app) return <main className="main"><div className="eyebrow">Workspace access</div><h1>Connect Firebase first</h1><p className="muted">Add the Firebase client values from your own Firebase project to .env.local. Authentication is disabled until configuration is present.</p><Link href="/settings">Open settings</Link></main>;

  return <main className="main workspace-page">
    <div className="eyebrow">CHITRANYA BUSINESS OS</div>
    <h1>{user ? "Your business workspaces" : "Sign in to your workspace"}</h1>
    <p className="muted">Create a separate workspace for each business. Nepal timezone and NPR currency are applied by default.</p>
    {message && <div className="notice" role="status">{message}</div>}
    {!user ? <section className="panel auth-panel">
      <div className="auth-tabs"><button type="button" className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Sign in</button><button type="button" className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>Create account</button></div>
      <form onSubmit={submitAuth} className="stack">
        <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={8} required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <button className="primary-button" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
      </form>
    </section> : <>
      <div className="account-row"><span className="muted">Signed in as {user.email}</span><button className="secondary-button" onClick={() => { if (auth) void signOut(auth); }}>Sign out</button></div>
      <section className="panel">
        <h2>Create a business workspace</h2>
        <form onSubmit={createBusiness} className="stack">
          <label>Business name<input required minLength={2} maxLength={100} value={businessName} onChange={(event) => setBusinessName(event.target.value)} placeholder="e.g. Chitranya Hardware" /></label>
          <label>Business type<select value={businessType} onChange={(event) => setBusinessType(event.target.value as BusinessType)}>{BUSINESS_TYPES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <button className="primary-button" disabled={busy}>{busy ? "Creating…" : "Create workspace"}</button>
        </form>
      </section>
      <section className="workspace-list"><h2>My businesses</h2>{tenants.length ? tenants.map((tenant) => <article className="type-card" key={tenant.id}><strong>{tenant.name}</strong><span>{tenant.businessType} · {tenant.role}</span><small>Workspace ID: {tenant.id}</small><span><Link href={"/operations?tenantId="+encodeURIComponent(tenant.id)}>Open business records →</Link></span></article>) : <p className="muted">No business workspaces yet. Create your first workspace above.</p>}</section>
    </>}
    <p className="footer"><Link href="/">← Back to overview</Link></p>
  </main>;
}
