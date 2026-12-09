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
  const ref = db.doc(`tenants/${tenantId}/members/${uid}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.active !== true) {
    throw new HttpsError("permission-denied", "You are not an active member of this business.");
  }
  return snap.data()?.role as string;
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
  const tenant = await db.doc(`tenants/${parsed.data.tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  const businessType = tenant.get("businessType");
  if (parsed.data.collection === "customerContacts" && ["clinic", "pharmacy", "school"].includes(businessType)) {
    throw new HttpsError("failed-precondition", "Contact records for healthcare, pharmacy and education require additional privacy controls and are not enabled in this release.");
  }
  const snapshot = await db.collection("tenants").doc(parsed.data.tenantId).collection(parsed.data.collection).orderBy("updatedAt", "desc").limit(100).get();
  return { records: snapshot.docs.map((item) => ({ id: item.id, ...item.data() })) };
});

export const saveTenantRecord = onCall({ region, enforceAppCheck: false }, async (request) => {
  const uid = requireUid(request);
  const parsed = RecordInput.safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid record details.");
  const { tenantId, collection, recordId } = parsed.data;
  const role = await requireTenantRole(tenantId, uid);
  if (!["owner", "manager", "staff"].includes(role)) throw new HttpsError("permission-denied", "Your role cannot create or edit business records.");
  const tenant = await db.doc(`tenants/${tenantId}`).get();
  if (!tenant.exists) throw new HttpsError("not-found", "Business workspace not found.");
  if (collection === "customerContacts" && ["clinic", "pharmacy", "school"].includes(tenant.get("businessType"))) {
    throw new HttpsError("failed-precondition", "Contact records for healthcare, pharmacy and education require additional privacy controls and are not enabled in this release.");
  }
  const validated = validateBusinessRecord(collection, parsed.data.data);
  if (!validated.success) throw new HttpsError("invalid-argument", "One or more fields are invalid.");
  const ref = recordId
    ? db.doc(`tenants/${tenantId}/${collection}/${recordId}`)
    : db.collection("tenants").doc(tenantId).collection(collection).doc();
  const auditRef = db.collection("tenants").doc(tenantId).collection("auditLogs").doc();
  await db.runTransaction(async (tx) => {
    tx.set(ref, { ...validated.data, createdBy: uid, updatedBy: uid, updatedAt: FieldValue.serverTimestamp(), ...(recordId ? {} : { createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
    tx.create(auditRef, { action: recordId ? `${collection}.updated` : `${collection}.created`, actorUid: uid, targetId: ref.id, createdAt: FieldValue.serverTimestamp() });
  });
  return { id: ref.id, ok: true };
});
