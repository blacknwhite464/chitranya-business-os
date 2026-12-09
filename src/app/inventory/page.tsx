"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";

type Product = { id:string; name:string; sku?:string; price?:number; stock?:number };
type Supplier = { id:string; name:string; phone?:string; email?:string; address?:string };
type Purchase = { id:string; supplierName:string; invoiceNumber?:string; total?:number; createdAt?:unknown; items?:Array<{name:string;quantity:number;unitCost:number}> };
type Line = { productId:string; name:string; quantity:number; unitCost:number; stock:number };
type Movement = { id:string; productName?:string; type:string; quantity:number; reason?:string };

export default function InventoryPage() {
  const [tenantId,setTenantId]=useState("");
  const [products,setProducts]=useState<Product[]>([]);
  const [suppliers,setSuppliers]=useState<Supplier[]>([]);
  const [purchases,setPurchases]=useState<Purchase[]>([]);
  const [movements,setMovements]=useState<Movement[]>([]);
  const [adjustProductId,setAdjustProductId]=useState("");
  const [adjustDirection,setAdjustDirection]=useState<"increase"|"decrease">("increase");
  const [adjustQuantity,setAdjustQuantity]=useState("1");
  const [adjustReason,setAdjustReason]=useState("");
  const [adjustAttempt,setAdjustAttempt]=useState<{signature:string;key:string}|null>(null);
  const [supplierId,setSupplierId]=useState("");
  const [supplierName,setSupplierName]=useState("");
  const [invoiceNumber,setInvoiceNumber]=useState("");
  const [note,setNote]=useState("");
  const [newSupplier,setNewSupplier]=useState({name:"",phone:"",email:"",address:""});
  const [selectedId,setSelectedId]=useState("");
  const [quantity,setQuantity]=useState("1");
  const [unitCost,setUnitCost]=useState("0");
  const [lines,setLines]=useState<Line[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [receiveAttempt,setReceiveAttempt]=useState<{signature:string;key:string}|null>(null);

  useEffect(()=>{const frame=window.requestAnimationFrame(()=>setTenantId(new URLSearchParams(window.location.search).get("tenantId")??""));return()=>window.cancelAnimationFrame(frame)},[]);
  const selected=products.find(p=>p.id===selectedId);
  const total=useMemo(()=>Math.round(lines.reduce((sum,line)=>sum+line.quantity*line.unitCost,0)*100)/100,[lines]);

  async function loadData(){
    if(!functions||!auth?.currentUser?.emailVerified||!tenantId.trim()){setMessage("Verified sign-in and workspace ID are required.");return;}
    setBusy(true);setMessage("");
    try{
      const listProducts=httpsCallable<{tenantId:string;collection:"catalogueItems"},{records:Product[]}>(functions,"listTenantRecords");
      const listSuppliers=httpsCallable<{tenantId:string},{suppliers:Supplier[]}>(functions,"listTenantSuppliers");
      const listPurchases=httpsCallable<{tenantId:string},{purchases:Purchase[]}>(functions,"listTenantPurchases");
      const listMovements=httpsCallable<{tenantId:string},{movements:Movement[]}>(functions,"listStockMovements");
      const [p,s,b,m]=await Promise.all([listProducts({tenantId:tenantId.trim(),collection:"catalogueItems"}),listSuppliers({tenantId:tenantId.trim()}),listPurchases({tenantId:tenantId.trim()}),listMovements({tenantId:tenantId.trim()})]);
      setProducts(p.data.records);setSuppliers(s.data.suppliers);setPurchases(b.data.purchases);setMovements(m.data.movements);
      setSelectedId(current=>current&&p.data.records.some(item=>item.id===current)?current:p.data.records[0]?.id??"");
      setMessage("Inventory, suppliers and purchase history loaded.");
    }catch(error){setMessage(error instanceof Error?error.message:"Unable to load inventory.");}
    finally{setBusy(false);}
  }

  async function saveSupplier(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!functions||!tenantId.trim())return;
    setBusy(true);setMessage("");
    try{
      const save=httpsCallable(functions,"saveTenantSupplier");
      await save({tenantId:tenantId.trim(),...newSupplier});
      setNewSupplier({name:"",phone:"",email:"",address:""});
      setMessage("Supplier saved.");await loadData();
    }catch(error){setMessage(error instanceof Error?error.message:"Unable to save supplier.");}
    finally{setBusy(false);}
  }

  function addLine(){
    if(!selected)return;
    const qty=Number(quantity),cost=Number(unitCost);
    if(!Number.isSafeInteger(qty)||qty<1||!Number.isFinite(cost)||cost<0){setMessage("Enter a positive whole quantity and a valid unit cost.");return;}
    const existing=lines.find(line=>line.productId===selected.id);
    if(existing&&existing.unitCost!==cost){setMessage("Same product must use one unit cost per purchase. Edit the existing line instead.");return;}
    setLines(current=>{const found=current.find(line=>line.productId===selected.id);if(found)return current.map(line=>line.productId===selected.id?{...line,quantity:line.quantity+qty}:line);return [...current,{productId:selected.id,name:selected.name,quantity:qty,unitCost:cost,stock:Number(selected.stock??0)}]});
    setMessage("");
  }

  async function adjustStock(){
    if(!functions||!auth?.currentUser?.emailVerified||!tenantId.trim()||!adjustProductId||adjustReason.trim().length<3){setMessage("Choose a product and enter a reason of at least 3 characters.");return;}
    const qty=Number(adjustQuantity);if(!Number.isSafeInteger(qty)||qty<1){setMessage("Adjustment quantity must be a positive whole number.");return;}
    setBusy(true);setMessage("");
    try{
      const adjust=httpsCallable<{tenantId:string;idempotencyKey:string;productId:string;direction:"increase"|"decrease";quantity:number;reason:string},{movementId:string;replayed:boolean}>(functions,"adjustStock");
      const signature=JSON.stringify({tenantId:tenantId.trim(),productId:adjustProductId,direction:adjustDirection,quantity:qty,reason:adjustReason.trim()});
      const key=adjustAttempt?.signature===signature?adjustAttempt.key:crypto.randomUUID();setAdjustAttempt({signature,key});
      await adjust({tenantId:tenantId.trim(),idempotencyKey:key,productId:adjustProductId,direction:adjustDirection,quantity:qty,reason:adjustReason.trim()});
      setAdjustAttempt(null);setAdjustReason("");setMessage("Stock adjustment saved with audit record.");await loadData();
    }catch(error){setMessage(error instanceof Error?error.message:"Stock adjustment failed.");}
    finally{setBusy(false);}
  }

  async function receiveStock(){
    if(!functions||!auth?.currentUser?.emailVerified||!tenantId.trim()||lines.length===0||supplierName.trim().length<2){setMessage("Choose a supplier and add at least one product.");return;}
    setBusy(true);setMessage("");
    try{
      const receive=httpsCallable<{tenantId:string;idempotencyKey:string;supplierId?:string;supplierName:string;invoiceNumber:string;note:string;items:Array<{productId:string;quantity:number;unitCost:number}>},{purchaseId:string;total:number;replayed:boolean}>(functions,"receivePurchase");
      const items=lines.map(({productId,quantity,unitCost})=>({productId,quantity,unitCost}));
      const signature=JSON.stringify({tenantId:tenantId.trim(),supplierId,supplierName,invoiceNumber,note,items});
      const key=receiveAttempt?.signature===signature?receiveAttempt.key:crypto.randomUUID();
      setReceiveAttempt({signature,key});
      const result=await receive({tenantId:tenantId.trim(),idempotencyKey:key,supplierId:supplierId||undefined,supplierName,invoiceNumber,note,items});
      setLines([]);setInvoiceNumber("");setNote("");setReceiveAttempt(null);
      setMessage(`Stock received · NPR ${result.data.total.toLocaleString("en-NP",{minimumFractionDigits:2})} · Ref ${result.data.purchaseId}`);
      await loadData();
    }catch(error){setMessage(error instanceof Error?error.message:"Purchase could not be received.");}
    finally{setBusy(false);}
  }

  if(!firebaseConfigured)return <main className="main workspace-page"><h1>Inventory & purchasing</h1><p className="muted">Connect Firebase before using inventory.</p><Link href="/settings">Open settings</Link></main>;

  return <main className="main workspace-page">
    <div className="eyebrow">Inventory · Purchasing · Test release</div><h1>Inventory & suppliers</h1>
    <p className="muted">Receive supplier purchases into stock with a server-side transaction, purchase record, stock movement and audit log.</p>
    <section className="panel stack"><label>Workspace ID<input value={tenantId} onChange={e=>setTenantId(e.target.value)} placeholder="Paste workspace ID"/></label><button className="secondary-button" disabled={busy} onClick={()=>void loadData()}>{busy?"Please wait…":"Load inventory and suppliers"}</button></section>
    {message&&<div className="notice" role="status">{message}</div>}
    <section className="grid" style={{marginTop:16}}><div className="panel"><div className="metric-label">Catalogue items</div><div className="metric">{products.length}</div></div><div className="panel"><div className="metric-label">Suppliers</div><div className="metric">{suppliers.length}</div></div><div className="panel"><div className="metric-label">Purchase records</div><div className="metric">{purchases.length}</div></div><div className="panel"><div className="metric-label">Stock units</div><div className="metric">{products.reduce((sum,p)=>sum+Number(p.stock??0),0).toLocaleString("en-NP")}</div></div></section>
    <section className="panel stack" style={{marginTop:16}}><h2>Supplier directory</h2><form className="stack" onSubmit={saveSupplier}>
      <label>Supplier name<input required minLength={2} maxLength={120} value={newSupplier.name} onChange={e=>setNewSupplier(v=>({...v,name:e.target.value}))}/></label>
      <div className="grid"><label>Phone<input value={newSupplier.phone} maxLength={30} onChange={e=>setNewSupplier(v=>({...v,phone:e.target.value}))}/></label><label>Email<input type="email" value={newSupplier.email} maxLength={160} onChange={e=>setNewSupplier(v=>({...v,email:e.target.value}))}/></label></div>
      <label>Address<input value={newSupplier.address} maxLength={240} onChange={e=>setNewSupplier(v=>({...v,address:e.target.value}))}/></label>
      <button className="secondary-button" disabled={busy}>Save supplier</button>
    </form>
    <div className="workspace-list">{suppliers.map(s=><article className="type-card" key={s.id}><strong>{s.name}</strong><span>{s.phone||"No phone"} · {s.email||"No email"} · {s.address||"No address"}</span></article>)}{suppliers.length===0&&<p className="muted">No suppliers loaded.</p>}</div></section>
    <section className="panel stack" style={{marginTop:16}}><h2>Receive a supplier purchase</h2>
      <label>Supplier<select value={supplierId} onChange={e=>{setSupplierId(e.target.value);setSupplierName(suppliers.find(s=>s.id===e.target.value)?.name??"")}}><option value="">Enter supplier name manually</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      {!supplierId&&<label>Supplier name<input required minLength={2} maxLength={120} value={supplierName} onChange={e=>setSupplierName(e.target.value)}/></label>}
      <label>Supplier invoice / bill number<input maxLength={80} value={invoiceNumber} onChange={e=>setInvoiceNumber(e.target.value)}/></label>
      <div className="grid"><label>Product<select value={selectedId} onChange={e=>setSelectedId(e.target.value)}><option value="">Select product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · stock {p.stock??0}</option>)}</select></label><label>Quantity<input type="number" min="1" step="1" value={quantity} onChange={e=>setQuantity(e.target.value)}/></label></div>
      <label>Purchase unit cost (NPR)<input type="number" min="0" step="0.01" value={unitCost} onChange={e=>setUnitCost(e.target.value)}/></label>
      <button className="secondary-button" type="button" disabled={!selected||busy} onClick={addLine}>Add purchase line</button>
      {lines.map(line=><div className="pos-line" key={line.productId}><div><strong>{line.name}</strong><small>{line.quantity} × NPR {line.unitCost.toLocaleString("en-NP")}</small></div><strong>NPR {(line.quantity*line.unitCost).toLocaleString("en-NP",{minimumFractionDigits:2})}</strong><button className="text-button" type="button" onClick={()=>setLines(current=>current.filter(x=>x.productId!==line.productId))}>Remove</button></div>)}
      <label>Notes<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
      <div className="pos-total"><span>Purchase total</span><strong>NPR {total.toLocaleString("en-NP",{minimumFractionDigits:2})}</strong></div>
      <button className="primary-button" disabled={busy||lines.length===0||supplierName.trim().length<2} onClick={()=>void receiveStock()}>{busy?"Processing…":"Receive stock & save purchase"}</button>
    </section>
    <section className="panel stack" style={{marginTop:16}}><h2>Stock adjustment</h2><p className="muted">Only workspace owners and managers can adjust stock. Every adjustment requires a reason and creates an immutable movement and audit entry.</p>
      <label>Product<select value={adjustProductId} onChange={e=>setAdjustProductId(e.target.value)}><option value="">Select product</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · current stock {p.stock??0}</option>)}</select></label>
      <div className="grid"><label>Adjustment<select value={adjustDirection} onChange={e=>setAdjustDirection(e.target.value as typeof adjustDirection)}><option value="increase">Increase stock</option><option value="decrease">Decrease stock</option></select></label><label>Quantity<input type="number" min="1" step="1" value={adjustQuantity} onChange={e=>setAdjustQuantity(e.target.value)}/></label></div>
      <label>Reason<input required minLength={3} maxLength={240} value={adjustReason} onChange={e=>setAdjustReason(e.target.value)} placeholder="e.g. physical stock count correction"/></label>
      <button type="button" className="secondary-button" disabled={busy||!adjustProductId||adjustReason.trim().length<3} onClick={()=>void adjustStock()}>Save stock adjustment</button>
    </section>
    <section className="workspace-list"><h2>Recent stock movements</h2>{movements.map(m=><article className="type-card" key={m.id}><strong>{m.productName||"Product"} · {m.quantity>0?"+":""}{m.quantity}</strong><span>{m.type.replaceAll("_"," ")} · {m.reason||"Recorded movement"}</span><small>{m.id}</small></article>)}{movements.length===0&&<p className="muted">No stock movements loaded.</p>}</section>
    <section className="workspace-list"><h2>Recent purchases</h2>{purchases.map(p=><article className="type-card" key={p.id}><strong>{p.supplierName} · NPR {Number(p.total??0).toLocaleString("en-NP",{minimumFractionDigits:2})}</strong><span>{p.invoiceNumber||"No supplier invoice"} · {(p.items??[]).length} product line(s)</span><small>{p.id}</small></article>)}{purchases.length===0&&<p className="muted">No purchases loaded.</p>}</section>
    <div className="notice">Important: this is a basic stock-receiving workflow, not a full accounting or VAT purchase ledger. Clinic, pharmacy and school purchases are blocked until batch/expiry and privacy controls are ready. Test with non-sensitive inventory only.</div>
    <p className="footer"><Link href="/operations">← Operations</Link> · <Link href="/pos">Point of Sale</Link> · <Link href="/workspace">My workspaces</Link></p>
  </main>;
}
