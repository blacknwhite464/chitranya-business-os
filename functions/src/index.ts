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
  userId: z.string().min(1).max(128),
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

  const { tenantId, userId, role } = parsed.data;
  const callerRole = await requireTenantRole(tenantId, uid);
  if (callerRole !== "owner" && callerRole !== "manager") {
    throw new HttpsError("permission-denied", "Only owners and managers can add staff.");
  }
  if (role === "manager" && callerRole !== "owner") {
    throw new HttpsError("permission-denied", "Only the owner can assign manager access.");
  }

  const targetUser = await (await import("firebase-admin/auth")).getAuth().getUser(userId).catch(() => null);
  if (!targetUser) throw new HttpsError("not-found", "The invited user account was not found.");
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
