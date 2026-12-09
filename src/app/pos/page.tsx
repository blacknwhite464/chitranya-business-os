"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { auth, firebaseConfigured, functions } from "@/lib/firebase";

type Product = { id: string; name: string; sku?: string; price?: number; stock?: number };
type Sale = { id: string; total?: number; paymentMethod?: string; paymentStatus?: string; createdAt?: unknown; items?: Array<{name:string;quantity:number;lineTotal:number}> };
type CartItem = { productId: string; name: string; quantity: number; unitPrice: number; stock: number };

export default function PosPage() {
  const [tenantId, setTenantId] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [paymentMethod, setPaymentMethod] = useState<"cash"|"bank_transfer"|"card"|"credit">("cash");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [checkoutAttempt, setCheckoutAttempt] = useState<{signature:string;key:string}|null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setTenantId(new URLSearchParams(window.location.search).get("tenantId") ?? ""));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const total = useMemo(() => Math.round(cart.reduce((sum,item)=>sum+item.unitPrice*item.quantity,0)*100)/100, [cart]);
  const selected = products.find(product => product.id === selectedId);

  async function loadData() {
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim()) {
      setMessage("Sign in with a verified email and enter a valid workspace ID.");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const listProducts = httpsCallable<{tenantId:string;collection:"catalogueItems"},{records:Product[]}>(functions,"listTenantRecords");
      const listSales = httpsCallable<{tenantId:string},{sales:Sale[]}>(functions,"listTenantSales");
      const [productResult,salesResult] = await Promise.all([
        listProducts({tenantId:tenantId.trim(),collection:"catalogueItems"}),
        listSales({tenantId:tenantId.trim()})
      ]);
      setProducts(productResult.data.records);
      setSales(salesResult.data.sales);
      setSelectedId(current => current && productResult.data.records.some(p=>p.id===current) ? current : productResult.data.records[0]?.id ?? "");
      setMessage("Catalogue and recent sales loaded.");
    } catch(error) {
      setMessage(error instanceof Error ? error.message : "Could not load POS data.");
    } finally { setBusy(false); }
  }

  function addToCart() {
    if (!selected) return;
    const qty = Number(quantity);
    if (!Number.isSafeInteger(qty) || qty < 1) { setMessage("Quantity must be a positive whole number."); return; }
    const already = cart.find(item=>item.productId===selected.id)?.quantity ?? 0;
    if (already + qty > Number(selected.stock ?? 0)) { setMessage("Quantity exceeds available stock."); return; }
    setCart(current => {
      const found=current.find(item=>item.productId===selected.id);
      if(found) return current.map(item=>item.productId===selected.id ? {...item,quantity:item.quantity+qty}:item);
      return [...current,{productId:selected.id,name:selected.name,quantity:qty,unitPrice:Number(selected.price??0),stock:Number(selected.stock??0)}];
    });
    setMessage("");
  }

  async function completeSale() {
    if (!functions || !auth?.currentUser?.emailVerified || !tenantId.trim() || cart.length===0) {
      setMessage("Add items and sign in with a verified account before completing a sale.");
      return;
    }
    setBusy(true); setMessage("");
    try {
      const create = httpsCallable<{tenantId:string;idempotencyKey:string;paymentMethod:string;items:Array<{productId:string;quantity:number}>}, {saleId:string;total:number;replayed:boolean}>(functions,"createSale");
      const items=cart.map(item=>({productId:item.productId,quantity:item.quantity}));
      const signature=JSON.stringify({tenantId:tenantId.trim(),paymentMethod,items});
      const key=checkoutAttempt?.signature===signature ? checkoutAttempt.key : crypto.randomUUID();
      setCheckoutAttempt({signature,key});
      const result=await create({tenantId:tenantId.trim(),idempotencyKey:key,paymentMethod,items});
      setCart([]);
      setCheckoutAttempt(null);
      setMessage(`Sale completed: NPR ${result.data.total.toLocaleString("en-NP",{minimumFractionDigits:2})}. Stock was updated.`);
      await loadData();
    } catch(error) {
      setMessage(error instanceof Error ? error.message : "Sale could not be completed.");
    } finally { setBusy(false); }
  }

  if (!firebaseConfigured) return <main className="main workspace-page"><h1>Point of Sale</h1><p className="muted">Connect the Firebase test project before using POS.</p><Link href="/settings">Open settings</Link></main>;

  return <main className="main workspace-page">
    <div className="eyebrow">Sales counter · Test release</div>
    <h1>Point of Sale</h1>
    <p className="muted">Complete a cash, bank, card or credit sale. Stock deduction and sale creation happen together in one server transaction.</p>
    <section className="panel stack">
      <label>Workspace ID<input value={tenantId} onChange={event=>setTenantId(event.target.value)} placeholder="Paste workspace ID" /></label>
      <button className="secondary-button" type="button" disabled={busy} onClick={()=>void loadData()}>{busy?"Please wait…":"Load products and sales"}</button>
    </section>
    {message && <div className="notice" role="status">{message}</div>}
    <section className="panel stack" style={{marginTop:16}}>
      <h2>Add item to bill</h2>
      <label>Product<select value={selectedId} onChange={event=>setSelectedId(event.target.value)}><option value="">Select product</option>{products.map(product=><option key={product.id} value={product.id}>{product.name} · NPR {Number(product.price??0).toLocaleString("en-NP")} · Stock {product.stock??0}</option>)}</select></label>
      <label>Quantity<input type="number" min="1" step="1" value={quantity} onChange={event=>setQuantity(event.target.value)} /></label>
      <button type="button" className="secondary-button" disabled={!selected || busy} onClick={addToCart}>Add to bill</button>
    </section>
    <section className="panel" style={{marginTop:16}}>
      <h2>Current bill</h2>
      {cart.length===0 && <p className="muted">No items added yet.</p>}
      {cart.map(item=><div className="pos-line" key={item.productId}><div><strong>{item.name}</strong><small>{item.quantity} × NPR {item.unitPrice.toLocaleString("en-NP")}</small></div><strong>NPR {(item.quantity*item.unitPrice).toLocaleString("en-NP",{minimumFractionDigits:2})}</strong><button type="button" className="text-button" onClick={()=>setCart(current=>current.filter(row=>row.productId!==item.productId))}>Remove</button></div>)}
      <div className="pos-total"><span>Total</span><strong>NPR {total.toLocaleString("en-NP",{minimumFractionDigits:2})}</strong></div>
      <div className="stack" style={{marginTop:16}}>
        <label>Payment method<select value={paymentMethod} onChange={event=>setPaymentMethod(event.target.value as typeof paymentMethod)}><option value="cash">Cash — paid now</option><option value="bank_transfer">Bank transfer — paid now</option><option value="card">Card — paid now</option><option value="credit">Credit — unpaid</option></select></label>
        <button className="primary-button" type="button" disabled={busy || cart.length===0} onClick={()=>void completeSale()}>{busy?"Processing…":"Complete sale"}</button>
      </div>
    </section>
    <section className="workspace-list"><h2>Recent sales</h2>{sales.map(sale=><article className="type-card" key={sale.id}><strong>NPR {Number(sale.total??0).toLocaleString("en-NP",{minimumFractionDigits:2})} · {sale.paymentMethod??"payment"}</strong><span>{sale.paymentStatus==="unpaid"?"Unpaid credit":"Paid"} · {(sale.items??[]).length} product line(s)</span><small>{sale.id}</small></article>)}{sales.length===0 && <p className="muted">No sales loaded.</p>}</section>
    <div className="notice">Release limits: POS is not enabled for clinic, pharmacy or school workspaces. No tax invoice, VAT calculation, refunds, discounts, cash drawer or accounting ledger is implemented yet. Verify stock and payment independently during testing.</div>
    <p className="footer"><Link href="/operations">← Operations</Link> · <Link href="/workspace">My workspaces</Link> · <Link href="/">Overview</Link></p>
  </main>;
}
