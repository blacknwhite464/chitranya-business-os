import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { z } from "zod";

initializeApp();
const db = getFirestore();
const region = "asia-south1";

const BusinessType = z.enum([
  "school", "restaurant", "hotel", "hardware", "clinic", "pharmacy",
  "gym", "travel", "consultancy", "vehicle-rental", "laundry",
  "repair-workshop", "electronics-repair", "real-estate", "custom"
]);

const CreateTenantInput = z.object({
  name: z.string().trim().min(2).max(100),
  businessType: BusinessType
});

const InviteInput = z.object({
  tenantId: z.string().min(10).max(128),
  email: z.string().trim().email().max(160),
  role: z.enum(["manager", "staff", "accountant", "viewer"])
});

function requireUid(request: { auth?: { uid: string; token?: { email_verified?: boolean } } | null }) {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Please sign in first.");
  if (request.auth.token?.email_verified !== true) {
    throw new HttpsError("failed-precondition", "Verify your email address before using business workspaces.");
  }
  return request.auth.uid;
}

async function requireTenantRole(tenantId: string, uid: string) {
  const tenantRef = db.doc(`tenants/${tenantId}`);
  const memberRef = tenantRef.collection("members").doc(uid);
  const [tenant, member] = await Promise.all([tenantRef.get(), memberRef.get()]);
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (tenant.get("status") !== "active") {
    throw new HttpsError("permission-denied", "This business workspace is suspended. Contact platform support.");
  }
  if (!member.exists || member.data()?.active !== true) {
    throw new HttpsError("permission-denied", "You are not an active member of this business.");
  }
  return member.data()?.role as string;
}

export const createTenant = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = CreateTenantInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Business name or type is invalid.");

  const tenantRef = db.collection("tenants").doc();
  const memberRef = tenantRef.collection("members").doc(uid);
  const auditRef = tenantRef.collection("auditLogs").doc();

  await db.runTransaction(async (tx) => {
    tx.create(tenantRef, {
      name: parsed.data.name,
      businessType: parsed.data.businessType,
      status: "active",
      currency: "NPR",
      timezone: "Asia/Kathmandu",
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(memberRef, {
      userId: uid,
      role: "owner",
      active: true,
      createdAt: FieldValue.serverTimestamp()
    });
    tx.create(db.doc(`users/${uid}/tenants/${tenantRef.id}`), { tenantId: tenantRef.id, name: parsed.data.name, businessType: parsed.data.businessType, role: "owner", createdAt: FieldValue.serverTimestamp() });
    tx.create(auditRef, {
      action: "tenant.created",
      actorUid: uid,
      targetId: tenantRef.id,
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return { tenantId: tenantRef.id, name: parsed.data.name, businessType: parsed.data.businessType };
});

export const inviteTenantMember = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = InviteInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invitation details are invalid.");

  const { tenantId, email, role } = parsed.data;
  const callerRole = await requireTenantRole(tenantId, uid);
  if (callerRole !== "owner" && callerRole !== "manager") {
    throw new HttpsError("permission-denied", "Only owners and managers can add staff.");
  }
  if (role === "manager" && callerRole !== "owner") {
    throw new HttpsError("permission-denied", "Only the owner can assign manager access.");
  }

  const targetUser = await (await import("firebase-admin/auth")).getAuth().getUserByEmail(email).catch(() => null);
  if (!targetUser) throw new HttpsError("not-found", "No account exists for this email yet. Ask the person to create and verify their account first.");
  if (!targetUser.emailVerified) throw new HttpsError("failed-precondition", "The team member must verify their account email before being added.");
  const userId = targetUser.uid;
  const tenantSnapshot = await db.doc(`tenants/${tenantId}`).get();
  if (!tenantSnapshot.exists) throw new HttpsError("not-found", "Business workspace not found.");
  const tenantData = tenantSnapshot.data()!;
  const memberRef = db.doc(`tenants/${tenantId}/members/${userId}`);
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(memberRef);
    if (existing.exists) throw new HttpsError("already-exists", "This user is already a member.");
    tx.create(memberRef, {
      userId,
      role,
      active: true,
      invitedBy: uid,
      createdAt: FieldValue.serverTimestamp()
    });
    tx.create(db.doc(`users/${userId}/tenants/${tenantId}`), { tenantId, name: tenantData.name, businessType: tenantData.businessType, role, createdAt: FieldValue.serverTimestamp() });
    tx.create(auditRef, {
      action: "member.invited",
      actorUid: uid,
      targetId: userId,
      role,
      createdAt: FieldValue.serverTimestamp()
    });
  });
  return { ok: true };
});

const ModuleKey = z.enum(["customers", "catalogue", "bookings", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"]);
const MODULES_BY_BUSINESS: Record<string, string[]> = {
  school: ["staff"],
  restaurant: ["customers", "catalogue", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"],
  hotel: ["customers", "catalogue", "bookings", "inventory", "billing", "staff", "crm", "reports", "automation"],
  hardware: ["customers", "catalogue", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"],
  clinic: ["staff"],
  pharmacy: ["staff"],
  gym: ["customers", "catalogue", "bookings", "billing", "staff", "crm", "reports", "automation"],
  travel: ["customers", "catalogue", "bookings", "orders", "billing", "staff", "crm", "reports", "automation"],
  consultancy: ["customers", "catalogue", "bookings", "billing", "staff", "crm", "reports", "automation"],
  "vehicle-rental": ["customers", "catalogue", "bookings", "inventory", "billing", "staff", "crm", "reports", "automation"],
  laundry: ["customers", "catalogue", "orders", "bookings", "billing", "staff", "crm", "reports", "automation"],
  "repair-workshop": ["customers", "catalogue", "orders", "inventory", "bookings", "billing", "staff", "crm", "reports", "automation"],
  "electronics-repair": ["customers", "catalogue", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"],
  "real-estate": ["customers", "catalogue", "bookings", "billing", "staff", "crm", "reports", "automation"],
  custom: ["customers", "catalogue", "bookings", "orders", "inventory", "billing", "staff", "crm", "reports", "automation"]
};

async function requireEnabledModule(tenantId: string, module: string) {
  const tenant = await db.doc(`tenants/${tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  const businessType = String(tenant.get("businessType") ?? "custom");
  const available = MODULES_BY_BUSINESS[businessType] ?? MODULES_BY_BUSINESS.custom;
  const enabled = (tenant.get("enabledModules") as string[] | undefined) ?? available;
  if (!available.includes(module) || !enabled.includes(module)) {
    throw new HttpsError("failed-precondition", `The ${module} module is not enabled for this workspace.`);
  }
}

export const getTenantConfiguration = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Workspace ID is invalid.");
  const role = await requireTenantRole(parsed.data.tenantId, uid);
  const ref = db.doc(`tenants/${parsed.data.tenantId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Workspace not found.");
  const businessType = String(snap.get("businessType") ?? "custom");
  const availableModules = MODULES_BY_BUSINESS[businessType] ?? MODULES_BY_BUSINESS.custom;
  const savedModules = (snap.get("enabledModules") as string[] | undefined) ?? availableModules;
  const enabledModules = savedModules.filter(module => availableModules.includes(module));
  return { tenantId: snap.id, name: String(snap.get("name") ?? ""), businessType, role, availableModules, enabledModules };
});

export const updateTenantModules = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({
    tenantId: z.string().min(10).max(128),
    modules: z.array(ModuleKey).max(10)
  }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Module selection is invalid.");
  const role = await requireTenantRole(parsed.data.tenantId, uid);
  if (role !== "owner") throw new HttpsError("permission-denied", "Only the workspace owner can change enabled modules.");
  const ref = db.doc(`tenants/${parsed.data.tenantId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError("not-found", "Workspace not found.");
  const businessType = String(snap.get("businessType") ?? "custom");
  const available = MODULES_BY_BUSINESS[businessType] ?? MODULES_BY_BUSINESS.custom;
  const unique = [...new Set(parsed.data.modules)];
  if (unique.some(module => !available.includes(module))) throw new HttpsError("invalid-argument", "This module is not available for the selected business template.");
  const auditRef = ref.collection("auditLogs").doc();
  await db.runTransaction(async tx => {
    tx.update(ref, { enabledModules: unique, modulesUpdatedAt: FieldValue.serverTimestamp(), modulesUpdatedBy: uid });
    tx.create(auditRef, { action: "tenant.modules.updated", actorUid: uid, enabledModules: unique, createdAt: FieldValue.serverTimestamp() });
  });
  return { enabledModules: unique };
});

export const listMyTenants = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const snapshot = await db.collection("users").doc(uid).collection("tenants").get();
  return {
    tenants: snapshot.docs.map((item) => ({ id: item.id, name: item.get("name"), businessType: item.get("businessType"), role: item.get("role") }))
  };
});


const RecordCollection = z.enum(["customerContacts", "catalogueItems"]);
const RecordInput = z.object({
  tenantId: z.string().min(10).max(128),
  collection: RecordCollection,
  recordId: z.string().min(1).max(128).optional(),
  data: z.record(z.string(), z.unknown())
});

function validateBusinessRecord(collection: z.infer<typeof RecordCollection>, input: Record<string, unknown>) {
  if (collection === "customerContacts") {
    return z.object({
      name: z.string().trim().min(2).max(100),
      phone: z.string().trim().max(30).optional().default(""),
      email: z.string().trim().email().max(160).optional().or(z.literal("")),
      note: z.string().trim().max(500).optional().default("")
    }).safeParse(input);
  }
  return z.object({
    name: z.string().trim().min(2).max(120),
    sku: z.string().trim().max(60).optional().default(""),
    description: z.string().trim().max(500).optional().default(""),
    price: z.number().finite().min(0).max(100000000).default(0),
    stock: z.number().int().min(0).max(100000000).default(0)
  }).safeParse(input);
}

export const listTenantRecords = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128), collection: RecordCollection }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid business records request.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, parsed.data.collection === "catalogueItems" ? "catalogue" : "customers");
  const tenant = await db.doc(`tenants/${parsed.data.tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  const businessType = tenant.get("businessType");
  if (parsed.data.collection === "customerContacts" && ["clinic", "pharmacy", "school"].includes(businessType)) {
    throw new HttpsError("failed-precondition", "Contact records for healthcare, pharmacy and education require additional privacy controls and are not enabled in this release.");
  }
  if (parsed.data.collection === "catalogueItems" && ["clinic", "pharmacy", "school"].includes(businessType)) {
    throw new HttpsError("failed-precondition", "Inventory catalogue for healthcare, pharmacy and education is disabled until batch, expiry and privacy workflows are ready.");
  }
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection(parsed.data.collection).orderBy("updatedAt", "desc").limit(100).get();
  return { records: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) };
});


const SaleInput = z.object({
  tenantId: z.string().min(10).max(128),
  // A client-generated UUID prevents accidental duplicate sales on retries.
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  paymentMethod: z.enum(["cash", "bank_transfer", "card", "credit"]).default("cash"),
  items: z.array(z.object({
    productId: z.string().min(1).max(128),
    quantity: z.number().int().min(1).max(100000)
  })).min(1).max(50)
});

export const createSale = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = SaleInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Sale details are invalid.");
  const { tenantId, paymentMethod } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "billing");
  if (!["owner", "manager", "staff"].includes(role)) {
    throw new HttpsError("permission-denied", "Your role cannot create sales.");
  }

  const tenantRef = db.doc(`tenants/${tenantId}`);
  const tenant = await tenantRef.get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  const businessType = tenant.get("businessType");
  if (["clinic", "pharmacy", "school"].includes(businessType)) {
    throw new HttpsError("failed-precondition", "POS sales for healthcare, pharmacy and education are disabled until dedicated compliance workflows are ready.");
  }

  const quantities = new Map<string, number>();
  for (const item of parsed.data.items) {
    quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + item.quantity);
  }
  const saleRef = tenantRef.collection("sales").doc(parsed.data.idempotencyKey);
  const auditRef = tenantRef.collection("auditLogs").doc();
  const productRefs = [...quantities.keys()].map(id => tenantRef.collection("catalogueItems").doc(id));

  const result = await db.runTransaction(async (tx) => {
    const previousSale = await tx.get(saleRef);
    if (previousSale.exists) {
      const previous = previousSale.data()!;
      return { saleId: saleRef.id, total: Number(previous.total ?? 0), itemCount: Array.isArray(previous.items) ? previous.items.length : 0, replayed: true };
    }
    const productSnapshots = [];
    for (const ref of productRefs) productSnapshots.push(await tx.get(ref));
    const saleItems: Array<{productId:string;name:string;sku:string;quantity:number;unitPrice:number;lineTotal:number}> = [];
    let total = 0;
    for (let index = 0; index < productSnapshots.length; index++) {
      const snap = productSnapshots[index];
      if (!snap.exists) throw new HttpsError("not-found", "A selected product was not found.");
      const product = snap.data()!;
      const quantity = quantities.get(snap.id)!;
      const stock = Number(product.stock ?? 0);
      const unitPrice = Number(product.price ?? 0);
      if (!Number.isSafeInteger(stock) || stock < quantity) {
        throw new HttpsError("failed-precondition", `Insufficient stock for ${String(product.name ?? "selected product")}.`);
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new HttpsError("failed-precondition", "A product has an invalid selling price.");
      }
      const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
      total += lineTotal;
      saleItems.push({ productId: snap.id, name: String(product.name ?? ""), sku: String(product.sku ?? ""), quantity, unitPrice, lineTotal });
    }
    total = Math.round(total * 100) / 100;
    for (let index = 0; index < productSnapshots.length; index++) {
      const snap = productSnapshots[index];
      const quantity = quantities.get(snap.id)!;
      tx.update(productRefs[index], { stock: Number(snap.get("stock") ?? 0) - quantity, updatedAt: FieldValue.serverTimestamp() });
      const movementRef = tenantRef.collection("stockMovements").doc(`${saleRef.id}_${snap.id}`);
      tx.create(movementRef, { productId: snap.id, productName: String(snap.get("name") ?? ""), type: "sale", quantity: -quantity, referenceId: saleRef.id, actorUid: uid, createdAt: FieldValue.serverTimestamp() });
    }
    tx.create(saleRef, {
      items: saleItems,
      subtotal: total,
      total,
      currency: "NPR",
      paymentMethod,
      paymentStatus: paymentMethod === "credit" ? "unpaid" : "paid",
      status: "completed",
      createdBy: uid,
      createdAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, { action: "sale.created", actorUid: uid, targetId: saleRef.id, amount: total, createdAt: FieldValue.serverTimestamp() });
    return { saleId: saleRef.id, total, itemCount: saleItems.length, replayed: false };
  });
  return result;
});

export const listTenantSales = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid sales request.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "billing");
  const tenant = await db.doc(`tenants/${parsed.data.tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (["clinic", "pharmacy", "school"].includes(tenant.get("businessType"))) {
    throw new HttpsError("failed-precondition", "Sales records are disabled for this business type in this release.");
  }
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection("sales").orderBy("createdAt", "desc").limit(50).get();
  return { sales: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) };
});

export const saveTenantRecord = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = RecordInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid record details.");
  const { tenantId, collection, recordId } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, collection === "catalogueItems" ? "catalogue" : "customers");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot create or edit business records.");
  const tenant = await db.doc(`tenants/${tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (collection === "customerContacts" && ["clinic", "pharmacy", "school"].includes(tenant.get("businessType"))) {
    throw new HttpsError("failed-precondition", "Contact records for healthcare, pharmacy and education require additional privacy controls and are not enabled in this release.");
  }
  if (collection === "catalogueItems" && ["clinic", "pharmacy", "school"].includes(tenant.get("businessType"))) {
    throw new HttpsError("failed-precondition", "Inventory catalogue for healthcare, pharmacy and education is disabled until batch, expiry and privacy workflows are ready.");
  }
  const validated = validateBusinessRecord(collection, parsed.data.data);
  if (!validated.success) throw new HttpsError("invalid-argument", "One or more fields are invalid.");
  const ref = recordId
    ? db.doc(`tenants/${tenantId}/${collection}/${recordId}`)
    : db.collection("tenants").doc(tenantId).collection(collection).doc();
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  await db.runTransaction(async (tx) => {
    const existing = recordId ? await tx.get(ref) : null;
    if (recordId && !existing?.exists) throw new HttpsError("not-found", "Record to update was not found.");
    const recordData: Record<string, unknown> = { ...validated.data };
    if (collection === "catalogueItems") {
      // Stock is controlled by opening-balance, purchase, sale and adjustment ledger entries.
      recordData.stock = existing?.exists ? Number(existing.get("stock") ?? 0) : Number(recordData.stock ?? 0);
    }
    tx.set(ref, { ...recordData, createdBy: existing?.get("createdBy") ?? uid, updatedBy: uid, updatedAt: FieldValue.serverTimestamp(), ...(existing?.exists ? {} : { createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
    if (collection === "catalogueItems" && !existing?.exists && Number(recordData.stock) > 0) {
      const movementRef = db.collection("tenants").doc(tenantId).collection("stockMovements").doc(`opening_${ref.id}`);
      tx.create(movementRef, { productId: ref.id, productName: String(recordData.name), type: "opening_balance", quantity: Number(recordData.stock), reason: "Initial catalogue stock", referenceId: ref.id, actorUid: uid, createdAt: FieldValue.serverTimestamp() });
    }
    tx.create(auditRef, { action: recordId ? `${collection}.updated` : `${collection}.created`, actorUid: uid, targetId: ref.id, createdAt: FieldValue.serverTimestamp() });
  });
  return { id: ref.id, ok: true };
});


const SupplierInput = z.object({
  tenantId: z.string().min(10).max(128),
  supplierId: z.string().min(1).max(128).optional(),
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional().default(""),
  email: z.string().trim().email().max(160).optional().or(z.literal("")),
  address: z.string().trim().max(240).optional().default(""),
  note: z.string().trim().max(500).optional().default("")
});

export const listTenantSuppliers = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid supplier request.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "inventory");
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection("suppliers").orderBy("updatedAt", "desc").limit(100).get();
  return { suppliers: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) };
});

export const saveTenantSupplier = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = SupplierInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Supplier details are invalid.");
  const { tenantId, supplierId, ...data } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "inventory");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot manage suppliers.");
  const tenant = await db.doc(`tenants/${tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  const ref = supplierId
    ? db.doc(`tenants/${tenantId}/suppliers/${supplierId}`)
    : db.collection("tenants").doc(tenantId).collection("suppliers").doc();
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  await db.runTransaction(async tx => {
    tx.set(ref, { ...data, createdBy: uid, updatedBy: uid, updatedAt: FieldValue.serverTimestamp(), ...(supplierId ? {} : { createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
    tx.create(auditRef, { action: supplierId ? "supplier.updated" : "supplier.created", actorUid: uid, targetId: ref.id, createdAt: FieldValue.serverTimestamp() });
  });
  return { id: ref.id, ok: true };
});

const PurchaseInput = z.object({
  tenantId: z.string().min(10).max(128),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  supplierId: z.string().min(1).max(128).optional(),
  supplierName: z.string().trim().min(2).max(120),
  invoiceNumber: z.string().trim().max(80).optional().default(""),
  note: z.string().trim().max(500).optional().default(""),
  items: z.array(z.object({
    productId: z.string().min(1).max(128),
    quantity: z.number().int().min(1).max(100000),
    unitCost: z.number().finite().min(0).max(100000000)
  })).min(1).max(50)
});

export const receivePurchase = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = PurchaseInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Purchase details are invalid.");
  const { tenantId, supplierId, supplierName, invoiceNumber, note } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "inventory");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot receive stock purchases.");
  const tenantRef = db.doc(`tenants/${tenantId}`);
  const tenant = await tenantRef.get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (["clinic", "pharmacy", "school"].includes(tenant.get("businessType"))) {
    throw new HttpsError("failed-precondition", "Purchases for healthcare, pharmacy and education require dedicated batch, expiry and privacy workflows and are disabled in this release.");
  }
  const quantities = new Map<string, { quantity: number; unitCost: number }>();
  for (const item of parsed.data.items) {
    const existing = quantities.get(item.productId);
    if (existing) {      if (existing.unitCost !== item.unitCost) throw new HttpsError("invalid-argument", "Use one unit cost per product line in a purchase.");
      existing.quantity += item.quantity;
    } else quantities.set(item.productId, { quantity: item.quantity, unitCost: item.unitCost });
  }
  const purchaseRef = tenantRef.collection("purchases").doc(parsed.data.idempotencyKey);
  const supplierRef = supplierId ? tenantRef.collection("suppliers").doc(supplierId) : null;
  const productRefs = [...quantities.keys()].map(id => tenantRef.collection("catalogueItems").doc(id));
  const auditRef = tenantRef.collection("auditLogs").doc();
  return await db.runTransaction(async tx => {
    const previous = await tx.get(purchaseRef);
    if (previous.exists) {
      const data = previous.data()!;
      return { purchaseId: purchaseRef.id, total: Number(data.total ?? 0), replayed: true };
    }
    const supplierSnap = supplierRef ? await tx.get(supplierRef) : null;
    if (supplierRef && !supplierSnap?.exists) throw new HttpsError("not-found", "Selected supplier was not found.");
    const productSnaps = [];
    for (const ref of productRefs) productSnaps.push(await tx.get(ref));
    const lines: Array<{productId:string;name:string;sku:string;quantity:number;unitCost:number;lineTotal:number}> = [];
    let total = 0;
    for (let i = 0; i < productSnaps.length; i++) {
      const snap = productSnaps[i];
      if (!snap.exists) throw new HttpsError("not-found", "A selected product was not found.");
      const item = quantities.get(snap.id)!;
      const currentStock = Number(snap.get("stock") ?? 0);
      if (!Number.isSafeInteger(currentStock) || currentStock < 0 || currentStock + item.quantity > 100000000) throw new HttpsError("failed-precondition", "Product stock is invalid or exceeds the allowed limit.");
      const lineTotal = Math.round(item.quantity * item.unitCost * 100) / 100;
      total += lineTotal;
      lines.push({ productId: snap.id, name: String(snap.get("name") ?? ""), sku: String(snap.get("sku") ?? ""), quantity: item.quantity, unitCost: item.unitCost, lineTotal });
    }
    total = Math.round(total * 100) / 100;
    for (let i = 0; i < productSnaps.length; i++) {
      const snap = productSnaps[i];
      const item = quantities.get(snap.id)!;
      tx.update(productRefs[i], { stock: Number(snap.get("stock") ?? 0) + item.quantity, updatedAt: FieldValue.serverTimestamp() });
      const movementRef = tenantRef.collection("stockMovements").doc(`${purchaseRef.id}_${snap.id}`);
      tx.create(movementRef, { productId: snap.id, productName: String(snap.get("name") ?? ""), type: "purchase", quantity: item.quantity, referenceId: purchaseRef.id, actorUid: uid, createdAt: FieldValue.serverTimestamp() });
    }
    const recordedSupplierName = supplierSnap?.get("name") ? String(supplierSnap.get("name")) : supplierName;
    tx.create(purchaseRef, {
      supplierId: supplierId ?? null, supplierName: recordedSupplierName, invoiceNumber, note, items: lines,
      total, currency: "NPR", status: "received", createdBy: uid,
      createdAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, { action: "purchase.received", actorUid: uid, targetId: purchaseRef.id, amount: total, createdAt: FieldValue.serverTimestamp() });
    return { purchaseId: purchaseRef.id, total, replayed: false };
  });
});

export const listTenantPurchases = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid purchase request.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "inventory");
  const tenant = await db.doc(`tenants/${parsed.data.tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (["clinic", "pharmacy", "school"].includes(tenant.get("businessType"))) {
    throw new HttpsError("failed-precondition", "Purchase records are disabled for this business type in this release.");
  }
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection("purchases").orderBy("createdAt", "desc").limit(50).get();
  return { purchases: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) };
});


const StockAdjustmentInput = z.object({
  tenantId: z.string().min(10).max(128),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  productId: z.string().min(1).max(128),
  direction: z.enum(["increase", "decrease"]),
  quantity: z.number().int().min(1).max(100000),
  reason: z.string().trim().min(3).max(240)
});

export const adjustStock = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = StockAdjustmentInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Stock adjustment details are invalid.");
  const { tenantId, idempotencyKey, productId, direction, quantity, reason } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "inventory");
  if (!["owner", "manager"].includes(role)) throw new HttpsError("permission-denied", "Only owners and managers can adjust stock.");
  const tenantRef = db.doc(`tenants/${tenantId}`);
  const tenant = await tenantRef.get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (["clinic", "pharmacy", "school"].includes(tenant.get("businessType"))) throw new HttpsError("failed-precondition", "Stock adjustments for this business type require dedicated compliance workflows.");
  const productRef = tenantRef.collection("catalogueItems").doc(productId);
  const movementRef = tenantRef.collection("stockMovements").doc(`adjust_${idempotencyKey}`);
  const auditRef = tenantRef.collection("auditLogs").doc();
  return await db.runTransaction(async tx => {
    const previous = await tx.get(movementRef);
    if (previous.exists) return { movementId: movementRef.id, replayed: true };
    const product = await tx.get(productRef);
    if (!product.exists) throw new HttpsError("not-found", "Product not found.");
    const current = Number(product.get("stock") ?? 0);
    const next = direction === "increase" ? current + quantity : current - quantity;
    if (!Number.isSafeInteger(current) || current < 0 || !Number.isSafeInteger(next) || next < 0 || next > 100000000) {
      throw new HttpsError("failed-precondition", "Stock adjustment would create an invalid or negative stock balance.");
    }
    tx.update(productRef, { stock: next, updatedAt: FieldValue.serverTimestamp() });
    tx.create(movementRef, { productId, productName: String(product.get("name") ?? ""), type: direction === "increase" ? "adjustment_in" : "adjustment_out", quantity: direction === "increase" ? quantity : -quantity, reason, actorUid: uid, createdAt: FieldValue.serverTimestamp() });
    tx.create(auditRef, { action: "stock.adjusted", actorUid: uid, targetId: productId, reason, quantity: direction === "increase" ? quantity : -quantity, createdAt: FieldValue.serverTimestamp() });
    return { movementId: movementRef.id, replayed: false };
  });
});

export const listStockMovements = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid stock movement request.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "inventory");
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection("stockMovements").orderBy("createdAt", "desc").limit(100).get();
  return { movements: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) };
});


const CrmContactInput = z.object({
  tenantId: z.string().min(10).max(128),
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(5).max(30),
  email: z.string().trim().email().max(160).optional().or(z.literal("")),
  source: z.enum(["walk_in", "phone", "website", "referral", "social", "other"]).default("other"),
  stage: z.enum(["lead", "contacted", "qualified", "customer", "lost"]).default("lead"),
  marketingConsent: z.boolean().default(false),
  note: z.string().trim().max(500).optional().default("")
});

const BookingInput = z.object({
  tenantId: z.string().min(10).max(128),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  customerName: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(5).max(30),
  service: z.string().trim().min(2).max(120),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: z.number().int().min(10).max(1440).default(60),
  note: z.string().trim().max(500).optional().default("")
});

async function requireGeneralWorkflowTenant(tenantId: string) {
  const tenant = await db.doc(`tenants/${tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (["clinic", "pharmacy", "school"].includes(String(tenant.get("businessType")))) {
    throw new HttpsError("failed-precondition", "CRM and bookings for healthcare, pharmacy and education need dedicated privacy and consent workflows and are not enabled in this test release.");
  }
  return tenant;
}

export const createCrmContact = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = CrmContactInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "CRM contact details are invalid.");
  const { tenantId, ...data } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "crm");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot create CRM contacts.");
  await requireGeneralWorkflowTenant(tenantId);
  const ref = db.collection("tenants").doc(tenantId).collection("crmContacts").doc();
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  await db.runTransaction(async tx => {
    tx.create(ref, { ...data, createdBy: uid, updatedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() });
    tx.create(auditRef, { action: "crm.contact.created", actorUid: uid, targetId: ref.id, createdAt: FieldValue.serverTimestamp() });
  });
  return { id: ref.id, ok: true };
});

export const listCrmContacts = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid CRM request.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "crm");
  await requireGeneralWorkflowTenant(parsed.data.tenantId);
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection("crmContacts").orderBy("createdAt", "desc").limit(100).get();
  return { contacts: snapshot.docs.map(item => ({ id: item.id, ...item.data() })) };
});

export const createBooking = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = BookingInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Booking details are invalid.");
  const { tenantId, idempotencyKey, startsAt, durationMinutes, ...data } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "bookings");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot create bookings.");
  await requireGeneralWorkflowTenant(tenantId);
  const start = new Date(startsAt);
  if (!Number.isFinite(start.getTime()) || start.getTime() < Date.now() - 5 * 60 * 1000) {
    throw new HttpsError("invalid-argument", "Booking start time must be in the future.");
  }
  const ref = db.collection("tenants").doc(tenantId).collection("bookings").doc(idempotencyKey);
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  return await db.runTransaction(async tx => {
    const previous = await tx.get(ref);
    if (previous.exists) return { id: ref.id, status: previous.get("status"), replayed: true };
    tx.create(ref, {
      ...data, startsAt: start, durationMinutes, status: "requested",
      confirmationRequired: true, createdBy: uid,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, { action: "booking.requested", actorUid: uid, targetId: ref.id, createdAt: FieldValue.serverTimestamp() });
    return { id: ref.id, status: "requested", replayed: false };
  });
});

export const listStaffCalendar = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({
    tenantId: z.string().min(10).max(128),
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true })
  }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Calendar date range is invalid.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "bookings");
  await requireGeneralWorkflowTenant(parsed.data.tenantId);
  const from = new Date(parsed.data.from), to = new Date(parsed.data.to);
  if (to <= from || to.getTime() - from.getTime() > 31 * 86400000) throw new HttpsError("invalid-argument", "Calendar range must be between 1 and 31 days.");
  const tenantRef = db.doc(`tenants/${parsed.data.tenantId}`);
  const [bookingSnap, memberSnap] = await Promise.all([
    tenantRef.collection("bookings").where("startsAt", ">=", from).where("startsAt", "<", to).orderBy("startsAt", "asc").limit(300).get(),
    tenantRef.collection("members").where("active", "==", true).get()
  ]);
  const authAdmin = (await import("firebase-admin/auth")).getAuth();
  const staff = await Promise.all(memberSnap.docs.map(async member => {
    const user = await authAdmin.getUser(member.id).catch(() => null);
    return { uid: member.id, role: String(member.get("role") ?? "staff"), email: user?.email ?? "", displayName: user?.displayName ?? user?.email ?? member.id };
  }));
  return {
    bookings: bookingSnap.docs.map(item => ({ id: item.id, ...item.data() })),
    staff: staff.filter(item => ["owner", "manager", "staff"].includes(item.role))
  };
});

export const listBookings = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid booking request.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "bookings");
  await requireGeneralWorkflowTenant(parsed.data.tenantId);
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection("bookings").orderBy("startsAt", "asc").limit(100).get();
  return { bookings: snapshot.docs.map(item => ({ id: item.id, ...item.data() })) };
});

const BookingUpdateInput = z.object({
  tenantId: z.string().min(10).max(128),
  bookingId: z.string().min(1).max(128),
  action: z.enum(["confirm", "reject", "cancel", "reschedule", "assign_staff"]),
  startsAt: z.string().datetime({ offset: true }).optional(),
  staffUid: z.string().min(1).max(128).optional()
});

export const updateBooking = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = BookingUpdateInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Booking update details are invalid.");
  const { tenantId, bookingId, action, startsAt, staffUid } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "bookings");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot update bookings.");
  await requireGeneralWorkflowTenant(tenantId);
  if (action === "assign_staff" && !staffUid) throw new HttpsError("invalid-argument", "Choose a staff member.");
  if (action === "reschedule" && (!startsAt || new Date(startsAt).getTime() <= Date.now())) {
    throw new HttpsError("invalid-argument", "Choose a future date and time to reschedule.");
  }
  const tenantRef = db.doc(`tenants/${tenantId}`);
  const bookingRef = tenantRef.collection("bookings").doc(bookingId);
  const auditRef = tenantRef.collection("auditLogs").doc();
  return await db.runTransaction(async tx => {
    const snap = await tx.get(bookingRef);
    if (!snap.exists) throw new HttpsError("not-found", "Booking was not found.");
    const current = String(snap.get("status") ?? "requested");
    if (action === "confirm" && current !== "requested") throw new HttpsError("failed-precondition", "Only requested bookings can be confirmed.");
    if (action === "reject" && current !== "requested") throw new HttpsError("failed-precondition", "Only requested bookings can be rejected.");
    if (action === "cancel" && !["requested", "confirmed"].includes(current)) throw new HttpsError("failed-precondition", "This booking cannot be cancelled in its current state.");
    if (action === "reschedule" && current !== "confirmed") throw new HttpsError("failed-precondition", "Only confirmed bookings can be rescheduled.");
    if (action === "assign_staff" && !["requested", "confirmed"].includes(current)) throw new HttpsError("failed-precondition", "Only active bookings can be assigned.");
    const nextStatus = action === "confirm" ? "confirmed" : action === "reject" ? "rejected" : action === "cancel" ? "cancelled" : current;
    const update: Record<string, unknown> = {
      status: nextStatus, updatedBy: uid, updatedAt: FieldValue.serverTimestamp()
    };
    if (action === "reschedule") update.startsAt = new Date(startsAt!);
    const targetStaffUid = action === "assign_staff" ? staffUid : String(snap.get("assignedStaffUid") ?? "");
    if (action === "assign_staff") {
      const staffRef = tenantRef.collection("members").doc(staffUid!);
      const staffSnap = await tx.get(staffRef);
      if (!staffSnap.exists || staffSnap.get("active") !== true || !["owner", "manager", "staff"].includes(String(staffSnap.get("role")))) throw new HttpsError("failed-precondition", "Selected staff member is not active in this workspace.");
      update.assignedStaffUid = staffUid;
    }
    if ((action === "assign_staff" || action === "reschedule") && targetStaffUid) {
      const nextStart = action === "reschedule" ? new Date(startsAt!) : (snap.get("startsAt")?.toDate?.() ?? new Date());
      const duration = Number(snap.get("durationMinutes") ?? 60);
      const nextEnd = new Date(nextStart.getTime() + duration * 60000);
      const conflictQuery = tenantRef.collection("bookings")
        .where("startsAt", ">=", new Date(nextStart.getTime() - 24 * 60 * 60000))
        .where("startsAt", "<", nextEnd)
        .limit(500);
      const conflicts = await tx.get(conflictQuery);
      const hasConflict = conflicts.docs.some(other => {
        if (other.id === bookingId || other.get("assignedStaffUid") !== targetStaffUid || !["requested", "confirmed"].includes(String(other.get("status")))) return false;
        const otherStart = other.get("startsAt")?.toDate?.();
        if (!otherStart) return false;
        const otherEnd = new Date(otherStart.getTime() + Number(other.get("durationMinutes") ?? 60) * 60000);
        return nextStart < otherEnd && otherStart < nextEnd;
      });
      if (hasConflict) throw new HttpsError("already-exists", "This staff member already has an overlapping booking.");
      const leaveRequests = await tx.get(tenantRef.collection("staffLeave").where("staffUid", "==", targetStaffUid).limit(200));
      const onApprovedLeave = leaveRequests.docs.some(item => {
        if (item.get("status") !== "approved") return false;
        const leaveStart = item.get("startAt")?.toDate?.();
        const leaveEnd = item.get("endExclusive")?.toDate?.();
        return Boolean(leaveStart && leaveEnd && leaveStart < nextEnd && nextStart < leaveEnd);
      });
      if (onApprovedLeave) throw new HttpsError("failed-precondition", "This staff member is on approved leave during the booking time.");
      const configuredShifts = await tx.get(tenantRef.collection("staffShifts").where("staffUid", "==", targetStaffUid).limit(7));
      if (!configuredShifts.empty) {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Kathmandu", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
        }).formatToParts(nextStart);
        const part = (type: string) => parts.find(item => item.type === type)?.value ?? "";
        const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(part("weekday"));
        const startClock = `${part("hour").padStart(2, "0")}:${part("minute").padStart(2, "0")}`;
        const startMinutes = Number(part("hour")) * 60 + Number(part("minute"));
        const endMinutes = startMinutes + duration;
        const shift = configuredShifts.docs.find(item => Number(item.get("dayOfWeek")) === weekday && item.get("active") === true);
        const shiftEndMinutes = shift ? Number(String(shift.get("endTime")).slice(0, 2)) * 60 + Number(String(shift.get("endTime")).slice(3, 5)) : -1;
        const shiftStart = shift ? String(shift.get("startTime")) : "";
        if (!shift || startClock < shiftStart || endMinutes > shiftEndMinutes) {
          throw new HttpsError("failed-precondition", "The booking must fit inside this staff member's active weekly shift.");
        }
      }
    }
    tx.update(bookingRef, update);
    tx.create(auditRef, {
      action: `booking.${action}`, actorUid: uid, targetId: bookingId,
      previousStatus: current, nextStatus,
      ...(action === "reschedule" ? { startsAt: new Date(startsAt!) } : {}),
      ...(action === "assign_staff" ? { assignedStaffUid: staffUid } : {}),
      createdAt: FieldValue.serverTimestamp()
    });
    return { id: bookingId, status: nextStatus, action };
  });
});




const StaffShiftInput = z.object({
  tenantId: z.string().min(10).max(128),
  staffUid: z.string().min(1).max(128),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^(?:[01]\\d|2[0-3]):[0-5]\\d$/),
  endTime: z.string().regex(/^(?:[01]\\d|2[0-3]):[0-5]\\d$/),
  active: z.boolean().default(true)
});

export const listStaffSchedules = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Workspace ID is invalid.");
  const currentRole = await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "staff");
  const tenantRef = db.doc(`tenants/${parsed.data.tenantId}`);
  const [members, shifts] = await Promise.all([
    tenantRef.collection("members").where("active", "==", true).get(),
    tenantRef.collection("staffShifts").get()
  ]);
  const staff = members.docs.filter(doc => ["owner", "manager", "staff"].includes(String(doc.get("role")))).map(doc => ({ uid: doc.id, role: String(doc.get("role")), active: true }));
  return {
    currentRole,
    staff,
    shifts: shifts.docs.map(doc => ({ id: doc.id, ...doc.data() }))
  };
});

export const saveStaffShift = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = StaffShiftInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Shift details are invalid.");
  const { tenantId, staffUid, dayOfWeek, startTime, endTime, active } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "staff");
  if (!["owner", "manager"].includes(role)) throw new HttpsError("permission-denied", "Only owners and managers can manage staff shifts.");
  if (endTime <= startTime) throw new HttpsError("invalid-argument", "Shift end time must be later than start time. Overnight shifts must be split across two days.");
  const tenantRef = db.doc(`tenants/${tenantId}`);
  const memberRef = tenantRef.collection("members").doc(staffUid);
  const shiftRef = tenantRef.collection("staffShifts").doc(`${staffUid}_${dayOfWeek}`);
  const auditRef = tenantRef.collection("auditLogs").doc();
  await db.runTransaction(async tx => {
    const member = await tx.get(memberRef);
    if (!member.exists || member.get("active") !== true || !["owner", "manager", "staff"].includes(String(member.get("role")))) {
      throw new HttpsError("failed-precondition", "Selected team member is not active.");
    }
    tx.set(shiftRef, {
      staffUid, dayOfWeek, startTime, endTime, active,
      updatedBy: uid, updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp()
    }, { merge: true });
    tx.create(auditRef, { action: "staff.shift.updated", actorUid: uid, targetId: shiftRef.id, staffUid, dayOfWeek, active, createdAt: FieldValue.serverTimestamp() });
  });
  return { id: shiftRef.id, saved: true };
});

const StaffLeaveInput = z.object({
  tenantId: z.string().min(10).max(128),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  startDate: z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/),
  endDate: z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/),
  reason: z.string().trim().min(2).max(300)
});

export const createStaffLeaveRequest = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = StaffLeaveInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Leave request details are invalid.");
  const { tenantId, idempotencyKey, startDate, endDate, reason } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "staff");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot request leave.");
  const start = new Date(`${startDate}T00:00:00+05:45`);
  const end = new Date(`${endDate}T00:00:00+05:45`);
  const today = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu" }).format(new Date()) + "T00:00:00+05:45");
  const days = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  const validDate = (value: string, date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu" }).format(date) === value;
  if (!validDate(startDate, start) || !validDate(endDate, end) || !Number.isFinite(days) || days < 1 || days > 31 || end < start) throw new HttpsError("invalid-argument", "Leave must cover 1 to 31 calendar days.");
  if (start < today) throw new HttpsError("invalid-argument", "Leave requests cannot start in the past.");
  const tenantRef = db.doc(`tenants/${tenantId}`);
  const ref = tenantRef.collection("staffLeave").doc(idempotencyKey);
  const auditRef = tenantRef.collection("auditLogs").doc();
  const status = await db.runTransaction(async tx => {
    const previous = await tx.get(ref);
    if (previous.exists) return String(previous.get("status") ?? "pending");
    tx.create(ref, {
      staffUid: uid, startDate, endDate, startAt: start, endExclusive: new Date(end.getTime() + 86400000),
      reason, status: "pending", requestedBy: uid,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, { action: "staff.leave.requested", actorUid: uid, targetId: ref.id, startDate, endDate, createdAt: FieldValue.serverTimestamp() });
    return "pending";
  });
  return { id: ref.id, status };
});

export const listStaffLeaveRequests = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Workspace ID is invalid.");
  const role = await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "staff");
  const ref = db.doc(`tenants/${parsed.data.tenantId}`).collection("staffLeave");
  const snapshot = await ref.orderBy("createdAt", "desc").limit(200).get();
  const visible = ["owner", "manager"].includes(role) ? snapshot.docs : snapshot.docs.filter(doc => doc.get("staffUid") === uid);
  return { requests: visible.map(doc => ({ id: doc.id, ...doc.data() })) };
});

export const reviewStaffLeaveRequest = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({
    tenantId: z.string().min(10).max(128),
    requestId: z.string().min(1).max(128),
    decision: z.enum(["approved", "rejected"])
  }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Leave review details are invalid.");
  const { tenantId, requestId, decision } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "staff");
  if (!["owner", "manager"].includes(role)) throw new HttpsError("permission-denied", "Only owners and managers can review leave.");
  const tenantRef = db.doc(`tenants/${tenantId}`);
  const leaveRef = tenantRef.collection("staffLeave").doc(requestId);
  const auditRef = tenantRef.collection("auditLogs").doc();
  return await db.runTransaction(async tx => {
    const leave = await tx.get(leaveRef);
    if (!leave.exists) throw new HttpsError("not-found", "Leave request was not found.");
    if (leave.get("status") !== "pending") throw new HttpsError("failed-precondition", "This leave request has already been reviewed.");
    if (decision === "approved") {
      const staffUid = String(leave.get("staffUid"));
      const conflicts = await tx.get(tenantRef.collection("bookings")
        .where("startsAt", ">=", new Date(leave.get("startAt").toDate().getTime() - 24 * 60 * 60000))
        .where("startsAt", "<", leave.get("endExclusive"))
        .limit(500));
      const leaveStart = leave.get("startAt").toDate();
      const leaveEnd = leave.get("endExclusive").toDate();
      const hasActiveBooking = conflicts.docs.some(doc => {
        if (doc.get("assignedStaffUid") !== staffUid || !["requested", "confirmed"].includes(String(doc.get("status")))) return false;
        const bookingStart = doc.get("startsAt")?.toDate?.();
        if (!bookingStart) return false;
        const bookingEnd = new Date(bookingStart.getTime() + Number(doc.get("durationMinutes") ?? 60) * 60000);
        return bookingStart < leaveEnd && leaveStart < bookingEnd;
      });
      if (hasActiveBooking) throw new HttpsError("failed-precondition", "This staff member has active bookings during the requested leave. Reassign or cancel those bookings first.");
    }
    tx.update(leaveRef, { status: decision, reviewedBy: uid, reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.create(auditRef, { action: `staff.leave.${decision}`, actorUid: uid, targetId: requestId, staffUid: leave.get("staffUid"), createdAt: FieldValue.serverTimestamp() });
    return { id: requestId, status: decision };
  });
});


const WorkOrderInput = z.object({
  tenantId: z.string().min(10).max(128),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  kind: z.enum(["order", "job_card", "service_ticket", "reservation"]),
  customerName: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(5).max(30),
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().default(""),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  dueAt: z.string().datetime({ offset: true }).optional(),
  estimatedAmount: z.number().finite().min(0).max(100000000).optional()
});

export const createWorkOrder = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = WorkOrderInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Order or job card details are invalid.");
  const { tenantId, idempotencyKey, dueAt, ...data } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "orders");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot create orders or job cards.");
  await requireGeneralWorkflowTenant(tenantId);
  const ref = db.doc(`tenants/${tenantId}/workOrders/${idempotencyKey}`);
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  const result = await db.runTransaction(async tx => {
    const previous = await tx.get(ref);
    if (previous.exists) return { id: ref.id, status: String(previous.get("status") ?? "open"), replayed: true };
    tx.create(ref, {
      ...data, ...(dueAt ? { dueAt: new Date(dueAt) } : {}),
      status: "open", createdBy: uid, updatedBy: uid,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, { action: "work-order.created", actorUid: uid, targetId: ref.id, kind: data.kind, createdAt: FieldValue.serverTimestamp() });
    return { id: ref.id, status: "open", replayed: false };
  });
  return result;
});

export const listWorkOrders = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({ tenantId: z.string().min(10).max(128) }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Workspace ID is invalid.");
  await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "orders");
  await requireGeneralWorkflowTenant(parsed.data.tenantId);
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection("workOrders").orderBy("createdAt", "desc").limit(100).get();
  return { orders: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) };
});

export const updateWorkOrder = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = z.object({
    tenantId: z.string().min(10).max(128),
    orderId: z.string().min(1).max(128),
    action: z.enum(["start", "hold", "resume", "complete", "cancel", "reopen"])
  }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Work order update is invalid.");
  const { tenantId, orderId, action } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "orders");
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot update orders.");
  await requireGeneralWorkflowTenant(tenantId);
  const ref = db.doc(`tenants/${tenantId}/workOrders/${orderId}`);
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  return await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "Order or job card was not found.");
    if (role === "staff" && snap.get("createdBy") !== uid && snap.get("assignedStaffUid") !== uid) {
      throw new HttpsError("permission-denied", "Staff can update only work orders they created or were assigned.");
    }
    const current = String(snap.get("status") ?? "open");
    const allowed: Record<string, string[]> = {
      start: ["open"], hold: ["in_progress"], resume: ["on_hold"],
      complete: ["in_progress", "on_hold"], cancel: ["open", "in_progress", "on_hold"],
      reopen: ["completed", "cancelled"]
    };
    if (!allowed[action].includes(current)) throw new HttpsError("failed-precondition", "This status transition is not allowed.");
    const nextStatus = action === "start" ? "in_progress" : action === "hold" ? "on_hold" : action === "resume" || action === "reopen" ? "in_progress" : action === "complete" ? "completed" : action === "cancel" ? "cancelled" : current;
    tx.update(ref, { status: nextStatus, updatedBy: uid, updatedAt: FieldValue.serverTimestamp() });
    tx.create(auditRef, { action: `work-order.${action}`, actorUid: uid, targetId: orderId, previousStatus: current, nextStatus, createdAt: FieldValue.serverTimestamp() });
    return { id: orderId, status: nextStatus };
  });
});

const ExpenseInput = z.object({
  tenantId: z.string().min(10).max(128),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
  title: z.string().trim().min(2).max(120),
  category: z.enum(["rent","salary","utilities","transport","marketing","maintenance","office","other"]),
  amount: z.number().finite().positive().max(100000000),
  expenseDate: z.string().datetime({ offset: true }),
  note: z.string().trim().max(500).optional().default("")
});

export const createExpense = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = ExpenseInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Expense details are invalid.");
  const { tenantId, idempotencyKey, expenseDate, ...data } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  await requireEnabledModule(tenantId, "reports");
  if (!["owner", "manager", "accountant"].includes(role)) {
    throw new HttpsError("permission-denied", "Only owners, managers or accountants can record expenses.");
  }
  const tenant = await db.doc(`tenants/${tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (["clinic", "pharmacy", "school"].includes(String(tenant.get("businessType")))) {
    throw new HttpsError("failed-precondition", "Expense records for this business type are not enabled until dedicated compliance workflows are ready.");
  }
  const ref = db.doc(`tenants/${tenantId}/expenses/${idempotencyKey}`);
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  return await db.runTransaction(async tx => {
    const previous = await tx.get(ref);
    if (previous.exists) return { id: ref.id, replayed: true };
    tx.create(ref, {
      ...data, expenseDate: new Date(expenseDate), createdBy: uid,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, { action: "expense.created", actorUid: uid, targetId: ref.id, amount: data.amount, createdAt: FieldValue.serverTimestamp() });
    return { id: ref.id, replayed: false };
  });
});

const ReportInput = z.object({
  tenantId: z.string().min(10).max(128),
  from: z.string().datetime({ offset: true }),
  to: z.string().datetime({ offset: true })
});

export const getBusinessReport = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = ReportInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Report date range is invalid.");
  const role = await requireTenantRole(parsed.data.tenantId, uid);
  await requireEnabledModule(parsed.data.tenantId, "reports");
  if (!["owner", "manager", "accountant", "viewer"].includes(role)) {
    throw new HttpsError("permission-denied", "Your role cannot view business reports.");
  }
  const tenantRef = db.doc(`tenants/${parsed.data.tenantId}`);
  const tenant = await tenantRef.get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (["clinic", "pharmacy", "school"].includes(String(tenant.get("businessType")))) {
    throw new HttpsError("failed-precondition", "Reports for this business type are disabled until dedicated compliance workflows are ready.");
  }
  const from = new Date(parsed.data.from);
  const to = new Date(parsed.data.to);
  const span = to.getTime() - from.getTime();
  if (!Number.isFinite(span) || span <= 0 || span > 93 * 24 * 60 * 60 * 1000) {
    throw new HttpsError("invalid-argument", "Choose a date range up to 93 days.");
  }
  const rangeQuery = (collection: string) => tenantRef.collection(collection)
    .where("createdAt", ">=", from).where("createdAt", "<", to).limit(1000);
  const [salesSnap, purchasesSnap, expensesSnap, productsSnap] = await Promise.all([
    rangeQuery("sales").get(), rangeQuery("purchases").get(),
    tenantRef.collection("expenses").where("expenseDate", ">=", from).where("expenseDate", "<", to).limit(1000).get(),
    tenantRef.collection("catalogueItems").limit(1000).get()
  ]);
  const sum = (snap: FirebaseFirestore.QuerySnapshot) => snap.docs.reduce((total, doc) => total + Number(doc.get("total") ?? doc.get("amount") ?? 0), 0);
  const salesTotal = Math.round(sum(salesSnap) * 100) / 100;
  const purchasesTotal = Math.round(sum(purchasesSnap) * 100) / 100;
  const expensesTotal = Math.round(sum(expensesSnap) * 100) / 100;
  const stockUnits = productsSnap.docs.reduce((total, doc) => total + Number(doc.get("stock") ?? 0), 0);
  const byDay = new Map<string, { sales: number; purchases: number; expenses: number }>();
  const addDaily = (snap: FirebaseFirestore.QuerySnapshot, field: "sales" | "purchases" | "expenses") => {
    for (const doc of snap.docs) {
      const stamp = doc.get("createdAt");
      const date = stamp?.toDate ? stamp.toDate() : new Date();
      const key = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu" }).format(date);
      const row = byDay.get(key) ?? { sales: 0, purchases: 0, expenses: 0 };
      row[field] += Number(doc.get("total") ?? doc.get("amount") ?? 0);
      byDay.set(key, row);
    }
  };
  addDaily(salesSnap, "sales"); addDaily(purchasesSnap, "purchases"); addDaily(expensesSnap, "expenses");
  return {
    currency: "NPR",
    from: parsed.data.from, to: parsed.data.to,
    totals: { sales: salesTotal, purchases: purchasesTotal, expenses: expensesTotal, cashMovement: Math.round((salesTotal - purchasesTotal - expensesTotal) * 100) / 100 },
    counts: { sales: salesSnap.size, purchases: purchasesSnap.size, expenses: expensesSnap.size, products: productsSnap.size, stockUnits },
    daily: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({ date, ...values })),
    note: "Cash movement is sales minus recorded purchases and expenses. It is not accounting profit or net profit; unpaid credit sales, inventory valuation, tax, returns, depreciation and other accruals are not included. Queries are capped at 1,000 records per collection."
  };
});

export { superAdminListTenants, superAdminSetTenantStatus, superAdminListAuditLogs } from "./super-admin.js";
