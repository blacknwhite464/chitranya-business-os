"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";
import type { ModuleKey } from "@/lib/business-types";

type Config = { tenantId:string; name:string; businessType:string; role:string; availableModules:ModuleKey[]; enabledModules:ModuleKey[] };
const MODULE_LINKS: Record<ModuleKey,{label:string;description:string;href:string}> = {
  customers:{label:"Customers & Catalogue",description:"Customer records, products, services and pricing.",href:"/operations"},
  catalogue:{label:"Products & Services",description:"Manage your business catalogue.",href:"/operations"},
  bookings:{label:"Bookings & Calendar",description:"Appointments, reservations and team assignments.",href:"/calendar"},
  orders:{label:"Orders & Job Cards",description:"Track customer orders, repair jobs and service tickets.",href:"/orders"},
  inventory:{label:"Inventory & Suppliers",description:"Stock, suppliers, purchases and adjustments.",href:"/inventory"},
  billing:{label:"POS & Billing",description:"Create sales and record payment status.",href:"/pos"},
  staff:{label:"Staff & Leave",description:"Team roles, shifts and leave requests.",href:"/staff"},
  crm:{label:"CRM & Bookings",description:"Leads, customer consent and booking requests.",href:"/crm-bookings"},
  reports:{label:"Business Reports",description:"Recorded sales, purchases, expenses and stock summaries.",href:"/reports"},
  automation:{label:"Automation Centre",description:"Approval-gated automation workspace.",href:"/automation"}
};

export default function BusinessHomePage() {
  const [tenantId,setTenantId]=useState("");
  const [config,setConfig]=useState<Config|null>(null);
  const [message,setMessage]=useState("");
  const [loading,setLoading]=useState(true);

  useEffect(()=>{
    const frame=window.requestAnimationFrame(()=>setTenantId(new URLSearchParams(window.location.search).get("tenantId")??""));
    return()=>window.cancelAnimationFrame(frame);
  },[]);

  useEffect(()=>{
    if(!tenantId||!auth||!functions)return;
    const activeAuth = auth;
    const activeFunctions = functions;
    return onAuthStateChanged(activeAuth,async user=>{
      if(!user){setMessage("Sign in with the account that belongs to this workspace.");setLoading(false);return;}
      if(!user.emailVerified){setMessage("Verify your email before opening a business workspace.");setLoading(false);return;}
      setLoading(true);setMessage("");
      try{
        const result=await httpsCallable<{tenantId:string},Config>(activeFunctions,"getTenantConfiguration")({tenantId});
        setConfig(result.data);
      }catch(error){setMessage(error instanceof Error?error.message:"Could not load this workspace.");}
      finally{setLoading(false);}
    });
  },[tenantId]);

  if(!firebaseConfigured)return <main className="main workspace-page"><h1>Business workspace</h1><p className="muted">Connect Firebase to open your business workspace.</p><Link href="/settings">Open settings →</Link></main>;

  return <main className="main workspace-page">
    <div className="topbar"><div><div className="eyebrow">CHITRANYA BUSINESS OS · Workspace</div><h1>{config?.name??"Open business workspace"}</h1><p className="muted">Your business modules, operations and team tools in one place.</p></div><Link href="/workspace">Switch business →</Link></div>
    {!tenantId&&<section className="panel stack"><p className="muted">No workspace ID was provided. Open a business from your workspace list.</p><Link href="/workspace">Go to my businesses →</Link></section>}
    {(loading||message)&&<div className="notice" role="status">{loading?"Loading workspace…":message}</div>}
    {config&&<>
      <section className="grid" style={{gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))"}}>
        <div className="panel"><div className="metric-label">Business type</div><strong>{config.businessType.replaceAll("-"," ")}</strong></div>
        <div className="panel"><div className="metric-label">Your role</div><strong>{config.role}</strong></div>
        <div className="panel"><div className="metric-label">Enabled modules</div><strong>{config.enabledModules.length} / {config.availableModules.length}</strong></div>
      </section>
      <div className="section-head"><div><h2>Business modules</h2><div className="muted">Only enabled modules are shown here. Access is also checked by the server.</div></div></div>
      <section className="types">{config.enabledModules.map(key=>{
        const item=MODULE_LINKS[key];
        return <Link className="type-card" key={key} href={item.href+"?tenantId="+encodeURIComponent(tenantId)}><strong>{item.label}</strong><span>{item.description}</span></Link>;
      })}</section>
      {!config.enabledModules.length&&<div className="notice">No modules are currently enabled. A workspace owner can configure modules in Module Builder.</div>}
      <div className="section-head"><div><h2>Workspace configuration</h2><div className="muted">Owner-only module changes are audited.</div></div></div>
      <section className="types">
        <Link className="type-card" href={"/modules?tenantId="+encodeURIComponent(tenantId)}><strong>Module Builder</strong><span>Enable or disable available modules for this business.</span></Link>
        <Link className="type-card" href={"/settings?tenantId="+encodeURIComponent(tenantId)}><strong>Business settings</strong><span>Environment and workspace configuration status.</span></Link>
      </section>
    </>}
    <p className="footer"><Link href="/">← Platform overview</Link></p>
  </main>;
}
