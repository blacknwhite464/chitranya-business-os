import { getAuth } from "firebase-admin/auth";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { z } from "zod";

const db = getFirestore();
const region = "asia-south1";

type AdminAuth = {
  auth?: {
    uid: string;
    token?: {
      platformAdmin?: boolean;
      firebase?: { sign_in_second_factor?: string | null };
    };
  } | null;
};

function requirePlatformAdmin(request: AdminAuth): string {
  const auth = request.auth;
  if (!auth?.uid) throw new HttpsError("unauthenticated", "Sign in first.");
  if (auth.token?.platformAdmin !== true) {
    throw new HttpsError("permission-denied", "Platform administrator access is required.");
  }
  if (!auth.token.firebase?.sign_in_second_factor) {
    throw new HttpsError("failed-precondition", "Sign in with multi-factor authentication before using Super Admin.");
  }
  return auth.uid;
}

export const superAdminListTenants = onCall({ region, enforceAppCheck: false }, async (request) => {
  const actorUid = requirePlatformAdmin(request);
  const parsed = z.object({
    pageSize: z.number().int().min(1).max(100).default(30),
    cursor: z.string().min(1).max(128).optional(),
    status: z.enum(["active", "suspended", "all"]).default("all")
  }).safeParse(request.data ?? {});
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid tenant list filters.");
  let query = db.collection("tenants").orderBy("createdAt", "desc").limit(parsed.data.pageSize);
  if (parsed.data.cursor) {
    const cursor = await db.doc(`tenants/${parsed.data.cursor}`).get();
    if (!cursor.exists) throw new HttpsError("invalid-argument", "Pagination cursor was not found.");
    query = query.startAfter(cursor);
  }
  if (parsed.data.status !== "all") query = query.where("status", "==", parsed.data.status);
  const snapshot = await query.get();
  const tenants = snapshot.docs.map(doc => ({
    id: doc.id,
    name: String(doc.get("name") ?? ""),
    businessType: String(doc.get("businessType") ?? "custom"),
    status: String(doc.get("status") ?? "active"),
    createdAt: doc.get("createdAt")?.toDate?.().toISOString() ?? null,
    createdBy: String(doc.get("createdBy") ?? "")
  }));
  await db.collection("platformAuditLogs").add({
    action: "platform.tenants.listed", actorUid, resultCount: tenants.length,
    createdAt: FieldValue.serverTimestamp()
  });
  return { tenants, nextCursor: snapshot.docs.length === parsed.data.pageSize ? snapshot.docs[snapshot.docs.length - 1].id : null };
});

export const superAdminSetTenantStatus = onCall({ region, enforceAppCheck: false }, async (request) => {
  const actorUid = requirePlatformAdmin(request);
  const parsed = z.object({
    tenantId: z.string().min(10).max(128),
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().min(10).max(500)
  }).safeParse(request.data);
  if (!parsed.success) throw new HttpsError("invalid-argument", "Tenant status update requires a valid ID, status and reason.");
  const tenantRef = db.doc(`tenants/${parsed.data.tenantId}`);
  const auditRef = db.collection("platformAuditLogs").doc();
  await db.runTransaction(async tx => {
    const tenant = await tx.get(tenantRef);
    if (!tenant.exists) throw new HttpsError("not-found", "Tenant not found.");
    const previousStatus = String(tenant.get("status") ?? "active");
    tx.update(tenantRef, { status: parsed.data.status, statusUpdatedAt: FieldValue.serverTimestamp(), statusUpdatedBy: actorUid });
    tx.create(auditRef, {
      action: "platform.tenant.status_changed", actorUid, tenantId: tenantRef.id,
      previousStatus, nextStatus: parsed.data.status, reason: parsed.data.reason,
      createdAt: FieldValue.serverTimestamp()
    });
  });
  return { tenantId: tenantRef.id, status: parsed.data.status };
});

export const superAdminListAuditLogs = onCall({ region, enforceAppCheck: false }, async (request) => {
  requirePlatformAdmin(request);
  const parsed = z.object({ pageSize: z.number().int().min(1).max(100).default(50) }).safeParse(request.data ?? {});
  if (!parsed.success) throw new HttpsError("invalid-argument", "Invalid audit page size.");
  const snapshot = await db.collection("platformAuditLogs").orderBy("createdAt", "desc").limit(parsed.data.pageSize).get();
  return { logs: snapshot.docs.map(doc => ({ id: doc.id, ...doc.data(), createdAt: doc.get("createdAt")?.toDate?.().toISOString() ?? null })) };
});

/** Admin SDK bootstrap utility uses this helper in scripts; never expose claim grants to ordinary clients. */
export async function setPlatformAdminClaim(uid: string): Promise<void> {
  const user = await getAuth().getUser(uid);
  await getAuth().setCustomUserClaims(uid, { ...user.customClaims, platformAdmin: true });
}
