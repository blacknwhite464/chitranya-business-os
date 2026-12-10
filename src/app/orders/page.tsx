"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";

type WorkOrder = {
  id: string; kind: string; customerName: string; phone: string; title: string;
  description?: string; priority: string; status: string; estimatedAmount?: number;
};
type WorkOrderList = { orders: WorkOrder[] };

const KIND_LABEL: Record<string,string> = {
  order: "Customer order", job_card: "Repair job card",
  service_ticket: "Service ticket", reservation: "Reservation / booking"
};

export default function OrdersPage() {
  const [tenantId,setTenantId] = useState("");
  const [orders,setOrders] = useState<WorkOrder[]>([]);
  const [kind,setKind] = useState("order");
  const [customerName,setCustomerName] = useState("");
  const [phone,setPhone] = useState("");
  const [title,setTitle] = useState("");
  const [description,setDescription] = useState("");
  const [priority,setPriority] = useState("normal");
  const [dueAt,setDueAt] = useState("");
  const [estimatedAmount,setEstimatedAmount] = useState("");
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");

  useEffect(()=>{const frame=window.requestAnimationFrame(()=>setTenantId(new URLSearchParams(window.location.search).get("tenantId")??""));return()=>window.cancelAnimationFrame(frame)},[]);

  async function load() {
    if(!functions||!auth?.currentUser?.emailVerified||!tenantId.trim()){setMessage("Verified sign-in and workspace ID are required.");return;}
    setBusy(true);setMessage("");
    try {const result=await httpsCallable<{tenantId:string},WorkOrderList>(functions,"listWorkOrders")({tenantId:tenantId.trim()});setOrders(result.data.orders);setMessage(`${result.data.orders.length} orders and job cards loaded.`);}
    catch(error){setMessage(error instanceof Error?error.message:"Could not load orders.");}
    finally{setBusy(false);}
  }

  async function create(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!functions||!tenantId.trim())return;
    setBusy(true);setMessage("");
    try {
      await httpsCallable(functions,"createWorkOrder")({
        tenantId:tenantId.trim(),idempotencyKey:crypto.randomUUID().replaceAll("-",""),
        kind,customerName,phone,title,description,priority,
        ...(dueAt?{dueAt:new Date(dueAt).toISOString()}:{}),
        ...(estimatedAmount.trim()?{estimatedAmount:Number(estimatedAmount)}:{})
      });
      setCustomerName("");setPhone("");setTitle("");setDescription("");setDueAt("");setEstimatedAmount("");
      setMessage("Order / job card created.");
      await load();
    } catch(error){setMessage(error instanceof Error?error.message:"Could not create order.");}
    finally{setBusy(false);}
  }

  async function update(orderId:string,action:"start"|"hold"|"resume"|"complete"|"cancel"|"reopen") {
    if(!functions||!tenantId.trim())return;
    setBusy(true);setMessage("");
    try {await httpsCallable(functions,"updateWorkOrder")({tenantId:tenantId.trim(),orderId,action});setMessage("Work status updated.");await load();}
    catch(error){setMessage(error instanceof Error?error.message:"Could not update work status.");}
    finally{setBusy(false);}
  }

  if(!firebaseConfigured)return <main className="main workspace-page"><h1>Orders & Job Cards</h1><p className="muted">Connect Firebase before managing business orders.</p><Link href="/workspace">Workspace setup →</Link></main>;

  return <main className="main workspace-page">
    <div className="topbar"><div><div className="eyebrow">Operations · Orders and service work</div><h1>Orders & Job Cards</h1><p className="muted">Track customer orders, repair jobs and service tickets with an auditable status history.</p></div><Link href="/">← Dashboard</Link></div>
    <section className="panel stack"><label>Workspace ID<input value={tenantId} onChange={event=>setTenantId(event.target.value)} placeholder="Paste workspace ID"/></label><button className="button" disabled={busy||!tenantId.trim()} onClick={()=>void load()}>{busy?"Loading…":"Load orders"}</button></section>
    {message&&<div className="notice" role="status">{message}</div>}
    <section className="panel">
      <h2>Create order / job card</h2>
      <form className="stack" onSubmit={create}>
        <div className="form-grid"><label>Work type<select value={kind} onChange={event=>setKind(event.target.value)}>{Object.entries(KIND_LABEL).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><label>Priority<select value={priority} onChange={event=>setPriority(event.target.value)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></div>
        <div className="form-grid"><label>Customer name<input required minLength={2} maxLength={100} value={customerName} onChange={event=>setCustomerName(event.target.value)}/></label><label>Phone<input required minLength={5} maxLength={30} value={phone} onChange={event=>setPhone(event.target.value)}/></label></div>
        <label>Order / job title<input required minLength={2} maxLength={120} value={title} onChange={event=>setTitle(event.target.value)} placeholder="e.g. Repair washing machine"/></label>
        <label>Description / scope<textarea maxLength={1000} value={description} onChange={event=>setDescription(event.target.value)} placeholder="Details, items, symptoms or service scope"/></label>
        <div className="form-grid"><label>Due date (optional)<input type="datetime-local" value={dueAt} onChange={event=>setDueAt(event.target.value)}/></label><label>Estimated amount (NPR)<input type="number" min="0" max="100000000" step="0.01" value={estimatedAmount} onChange={event=>setEstimatedAmount(event.target.value)} /></label></div>
        <button className="button" disabled={busy}>{busy?"Saving…":"Create work record"}</button>
      </form>
    </section>
    <section className="panel">
      <h2>Recent work ({orders.length})</h2>
      {orders.map(order=><article className="type-card" key={order.id} style={{marginTop:10}}>
        <div className="topbar" style={{marginBottom:8}}><div><strong>{order.title}</strong><div className="muted">{KIND_LABEL[order.kind]??order.kind} · {order.customerName} · {order.phone}</div></div><span className="pill">{order.status.replaceAll("_"," ")}</span></div>
        {order.description&&<p className="muted">{order.description}</p>}
        <div className="muted">Priority: {order.priority}{typeof order.estimatedAmount==="number"?" · Estimate: NPR "+order.estimatedAmount.toLocaleString("en-NP"):""}</div>
        <div className="booking-actions">
          {order.status==="open"&&<button className="button" disabled={busy} onClick={()=>void update(order.id,"start")}>Start</button>}
          {order.status==="in_progress"&&<><button className="secondary-button" disabled={busy} onClick={()=>void update(order.id,"hold")}>Put on hold</button><button className="button" disabled={busy} onClick={()=>void update(order.id,"complete")}>Complete</button></>}
          {order.status==="on_hold"&&<><button className="button" disabled={busy} onClick={()=>void update(order.id,"resume")}>Resume</button><button className="secondary-button" disabled={busy} onClick={()=>void update(order.id,"complete")}>Complete</button></>}
          {["open","in_progress","on_hold"].includes(order.status)&&<button className="text-button" disabled={busy} onClick={()=>void update(order.id,"cancel")}>Cancel</button>}
          {["completed","cancelled"].includes(order.status)&&<button className="secondary-button" disabled={busy} onClick={()=>void update(order.id,"reopen")}>Reopen</button>}
        </div>
      </article>)}
      {!orders.length&&<p className="muted">No orders or job cards loaded yet.</p>}
    </section>
  </main>;
}
