import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc } from "firebase/firestore";

const projectId = "chitranya-business-os-rules-test";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") }
  });
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "tenants/alpha/members/owner-1"), { role: "owner", active: true });
    await setDoc(doc(db, "tenants/alpha/members/manager-1"), { role: "manager", active: true });
    await setDoc(doc(db, "tenants/alpha/members/staff-1"), { role: "staff", active: true });
    await setDoc(doc(db, "tenants/alpha/members/inactive-1"), { role: "owner", active: false });
    await setDoc(doc(db, "tenants/beta/members/other-1"), { role: "owner", active: true });
    await setDoc(doc(db, "tenants/alpha/customers/customer-1"), { name: "Test customer" });
    await setDoc(doc(db, "tenants/alpha/staffShifts/seed-shift"), { staffUid: "staff-1", dayOfWeek: 1 });
    await setDoc(doc(db, "tenants/alpha/staffLeave/seed-leave"), { staffUid: "staff-1", status: "pending" });
    await setDoc(doc(db, "tenants/beta/customers/customer-2"), { name: "Other tenant" });
  });
});

after(async () => { await env?.cleanup(); });

test("unauthenticated users cannot read tenant records", async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, "tenants/alpha/customers/customer-1")));
});

test("tenant members cannot access another tenant", async () => {
  const db = env.authenticatedContext("staff-1").firestore();
  await assertFails(getDoc(doc(db, "tenants/beta/customers/customer-2")));
});

test("active staff can read tenant data but cannot write", async () => {
  const db = env.authenticatedContext("staff-1").firestore();
  await assertSucceeds(getDoc(doc(db, "tenants/alpha/customers/customer-1")));
  await assertFails(setDoc(doc(db, "tenants/alpha/customers/new"), { name: "Blocked" }));
});

test("owner and manager can manage tenant records", async () => {
  for (const uid of ["owner-1", "manager-1"]) {
    const db = env.authenticatedContext(uid).firestore();
    await assertSucceeds(setDoc(doc(db, "tenants/alpha/customers/new-" + uid), { name: "Allowed" }));
  }
});

test("membership documents cannot be changed by clients", async () => {
  const db = env.authenticatedContext("owner-1").firestore();
  await assertFails(updateDoc(doc(db, "tenants/alpha/members/staff-1"), { role: "owner" }));
  await assertFails(setDoc(doc(db, "tenants/alpha/members/new-user"), { role: "staff", active: true }));
});

test("server-owned sales, stock movements and audit logs cannot be written directly", async () => {
  const db = env.authenticatedContext("owner-1").firestore();
  await assertFails(setDoc(doc(db, "tenants/alpha/sales/fake-sale"), { total: 100 }));
  await assertFails(setDoc(doc(db, "tenants/alpha/stockMovements/fake-movement"), { quantity: -1 }));
  await assertFails(setDoc(doc(db, "tenants/alpha/auditLogs/fake-log"), { action: "forged" }));
  await assertFails(setDoc(doc(db, "tenants/alpha/purchases/fake-purchase"), { total: 500 }));
  await assertFails(setDoc(doc(db, "tenants/alpha/suppliers/fake-supplier"), { name: "Forged Supplier" }));
  await assertFails(setDoc(doc(db, "tenants/alpha/expenses/fake-expense"), { amount: 100 }));
  await assertFails(setDoc(doc(db, "tenants/alpha/staffShifts/fake-shift"), { staffUid: "staff-1" }));
  await assertFails(setDoc(doc(db, "tenants/alpha/staffLeave/fake-leave"), { staffUid: "staff-1", status: "approved" }));
  await assertFails(setDoc(doc(db, "tenants/alpha/workOrders/fake-order"), { status: "completed" }));
  for (const collection of ["sales", "stockMovements", "auditLogs", "purchases", "suppliers", "crmContacts", "bookings", "expenses", "staffShifts", "staffLeave", "workOrders"]) {
    await assertFails(setDoc(doc(db, `tenants/alpha/${collection}/fake-parent/entries/fake-child`), { forged: true }));
  }
});

test("disabled memberships are denied", async () => {
  const db = env.authenticatedContext("inactive-1").firestore();
  await assertFails(getDoc(doc(db, "tenants/alpha/customers/customer-1")));
});
