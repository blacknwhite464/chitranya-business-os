import { applicationDefault, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const uid = process.argv[2]?.trim();
if (!uid || !/^[A-Za-z0-9_-]{20,128}$/.test(uid)) {
  console.error("Usage: npm run admin:grant -- <firebase-auth-uid>");
  process.exit(1);
}

initializeApp({ credential: applicationDefault() });
const auth = getAuth();
const user = await auth.getUser(uid);
await auth.setCustomUserClaims(uid, { ...user.customClaims, platformAdmin: true });
await auth.revokeRefreshTokens(uid);
console.log(`Granted platformAdmin claim to ${uid}. User must sign in again and complete MFA.`);
