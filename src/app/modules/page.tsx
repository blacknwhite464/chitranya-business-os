"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";
import { BUSINESS_TYPES, type ModuleKey } from "@/lib/business-types";

type Config = { tenantId: string; name: string; businessType: string; availableModules: ModuleKey[]; enabledModules: ModuleKey[] };
const MODULE_INFO: Record<ModuleKey, [string,string]> = {
  customers: ["Customer records", "Customer profiles and contact directory."],
  catalogue: ["Products & Services", "Items, service catalogue and pricing."],
  bookings: ["Bookings & Appointments", "Reservations, appointments and schedule requests."],
  orders: ["Orders & Job Cards", "Order status, service tickets and work tracking."],
  inventory: ["Inventory & Suppliers", "Stock movements, suppliers and purchasing."],
  billing: ["POS & Billing", "Sales, invoices and payment records."],
  staff: ["Staff & Permissions", "Workspace membership and role-based access."],
  crm: ["Customer CRM", "Leads, consent and customer follow-up records."],
  reports: ["Business Reports", "Sales, purchases, expenses and stock summaries."],
  automation: ["Automation Rules", "Approval-gated workflow automation."]
};

export default function ModulesPage() {
  const [tenantId,setTenantId] = useState("");
  const [config,setConfig] = useState<Config|null>(null);
  const [selected,setSelected] = useState<ModuleKey[]>([]);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  useEffect(()=>{const frame=window.requestAnimationFrame(()=>setTenantId(new URLSearchParams(window.location.search).get("tenantId")??""));return()=>window.cancelAnimationFrame(frame)},[]);
  async function load() {
    if(!functions||!auth?.currentUser?.emailVerified||!tenantId.trim()){setMessage("Verified sign-in and workspace ID are required.");return;}
    setBusy(true);setMessage("");
    try {const result=await httpsCallable<{tenantId:string},Config>(functions,"getTenantConfiguration")({tenantId:tenantId.trim()});setConfig(result.data);setSelected(result.data.enabledModules);setMessage("Workspace module settings loaded.");}
    catch(error){setMessage(error instanceof Error?error.message:"Could not load module settings.");}
    finally{setBusy(false);}
  }
  async function save() {
    if(!functions||!config)return;
    setBusy(true);setMessage("");
    try {const result=await httpsCallable<{tenantId:string;modules:ModuleKey[]},{enabledModules:ModuleKey[]}>(functions,"updateTenantModules")({tenantId:config.tenantId,modules:selected});setSelected(result.data.enabledModules);setMessage("Module settings saved.");}
    catch(error){setMessage(error instanceof Error?error.message:"Could not save module settings.");}
    finally{setBusy(false);}
  }
  const template=useMemo(()=>config?BUSINESS_TYPES.find(x=>x.id===config.businessType):undefined,[config]);
  if(!firebaseConfigured)return <main className="main"><h1>Module builder</h1><p className="muted">Connect Firebase before configuring workspace modules.</p><Link href="/workspace">Workspace setup →</Link></main>;
  return <main className="main workspace-page">
    <div className="topbar"><div><div className="eyebrow">Composable platform · Tenant controlled</div><h1>Module Builder</h1><p className="muted">Enable the modules that your business workspace needs.</p></div><Link href="/">← Dashboard</Link></div>
    <section className="panel"><h2>Load workspace</h2><label>Workspace ID<input value={tenantId} onChange={e=>setTenantId(e.target.value)} placeholder="Paste workspace ID"/></label><button className="button" disabled={busy||!tenantId.trim()} onClick={load}>{busy?"Loading…":"Load modules"}</button></section>
    {message&&<div className="notice">{message}</div>}
    {config&&<>
      <section className="panel"><div className="eyebrow">Workspace template</div><h2>{config.name}</h2><p className="muted">{template?.description??config.businessType}</p><div className="pill">{config.businessType}</div></section>
      <section className="panel"><h2>Enabled modules</h2><p className="muted">Only modules allowed for this business template can be enabled. Saving changes requires workspace owner permission.</p><div className="module-settings">{config.availableModules.map(key=>{const [name,description]=MODULE_INFO[key];return <label className="module-setting" key={key}><input type="checkbox" checked={selected.includes(key)} disabled={busy} onChange={e=>setSelected(old=>e.target.checked?[...old,key]:old.filter(x=>x!==key))}/><span><strong>{name}</strong><small>{description}</small></span></label>})}</div><button className="button" disabled={busy} onClick={save}>{busy?"Saving…":"Save module settings"}</button></section>
      <section className="panel"><h2>Vertical workflows</h2><p className="muted">Workflow templates available for this business type. Dedicated operational screens are delivered progressively; this catalogue does not imply every workflow is production-enabled.</p><div className="types">{template?.workflows.map(workflow=><article className="type-card" key={workflow}><strong>{workflow.replaceAll("-"," ")}</strong><span>Template available · integration status varies</span></article>)}</div></section>
    </>}
  </main>;
}
