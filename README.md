# CHITRANYA BUSINESS OS

Nepal-first multi-tenant business operations platform. The repository is in development and test mode; it is not a production service.

## Included foundation
- 15 business vertical templates and shared module definitions.
- Firebase email/password account creation and sign-in UI with email verification.
- Workspace operations screen for tenant-scoped product/service catalogue and general customer contacts (healthcare, pharmacy and school contacts are blocked pending privacy controls).
- Basic POS for supported non-sensitive business types, with transactional stock deduction, payment status and retry-safe sale creation.
- Supplier directory and purchase receiving workflow with transactional stock increments, immutable purchase records, stock movement entries and audit logs.
- Tenant-scoped CRM contacts with lead source/stage and explicit marketing-consent capture (no messaging connected).
- Orders, repair job cards, service tickets and reservations with audited status transitions.
- Staff weekly shifts, leave requests and owner/manager approval; booking assignment and leave approval check for schedule conflicts.
- Server-side module entitlements: disabling a tenant module blocks its callable workflows, not just its navigation link.
- Booking requests with server validation, retry-safe IDs, pending status and staff confirmation required.
- Direct client writes to server-owned sales, purchases, suppliers, stock movements, staff shifts, leave requests, work orders and audit collections are blocked by Firestore rules.
- Trusted callable functions for tenant creation, membership invitation and listing the signed-in user's workspaces.
- Tenant-scoped Firestore rules with owner/manager/staff roles and membership records protected from client writes.
- Emulator-based security tests for unauthenticated access, tenant isolation, disabled users and role permissions.
- GitHub Actions quality pipeline for lint, typecheck, unit tests, Firestore rules tests, Functions compilation and Next.js build.

## Local development
Use Node.js 22 LTS.

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open http://localhost:3000.

## Firebase setup for local testing
1. Create a dedicated Firebase project; do not reuse a production project.
2. Enable Email/Password under Firebase Authentication.
3. Create a Cloud Firestore database.
4. Copy the Firebase **web app config** into local `.env.local` values from `.env.example`.
5. Install and build Functions:

```powershell
npm --prefix functions install
npm --prefix functions run build
```

6. Start local Firebase emulators in a separate terminal (Auth, Firestore and Functions):

```powershell
$env:NEXT_PUBLIC_USE_FIREBASE_EMULATORS="true"
npx firebase emulators:start --only auth,firestore,functions
```

7. Test Firestore rules locally:

```powershell
npx firebase emulators:exec --only firestore "npm run test:rules"
```

8. Run the application with `NEXT_PUBLIC_USE_FIREBASE_EMULATORS=true` and use `/workspace` to create a test account and test business workspace. The callable functions must be running in the Functions emulator for tenant onboarding to work locally.

## Quality checks
```powershell
npm run lint
npm run typecheck
npm test
npx firebase emulators:exec --only firestore "npm run test:rules"
npm --prefix functions run build
npm run build
```

## Important safety limits
- Do not enter real customer, patient, student, financial or other sensitive records during testing.
- POS and stock receiving are early test-release workflows only; VAT invoices, accounting ledger, returns, discounts, purchase reconciliation, stock valuation and payment integrations are not implemented.
- The Super Admin console, subscription billing, payment gateway integration, full accounting/VAT, marketing automation, notifications and dedicated vertical workflows are not yet production implementations.
- Before production, enable Firebase App Check, add server-side admin authentication/MFA, test Functions in the emulator, review the Firestore rules, and complete privacy/compliance review.
- Never commit `.env.local`, service-account JSON, private keys or API tokens.
- No deployment is authorized until all release gates pass and the owner approves it.

See `docs/ARCHITECTURE.md`, `docs/TEST_PLAN.md` and `docs/ROADMAP.md`.


## Staff calendar
The early test workflow includes a tenant-scoped staff calendar for booking windows, active team member assignment, and server-side prevention of overlapping bookings for the same staff member. Weekly shift templates and leave approval are included in the test workflow. Time tracking, payroll, holiday calendars, working-hour enforcement and production-grade availability rules are not yet included. Expense reports use the recorded expense date rather than the expense creation timestamp.

## Tenant module configuration
Workspace owners can load their workspace configuration and enable or disable supported modules. Server-side validation limits each workspace to the module set allowed by its business template and writes an audit event. Vertical workflow names are a catalogue of planned capabilities; not every vertical workflow has a dedicated production-ready screen yet.

## Orders and work tracking
The `/orders` workspace supports customer orders, repair job cards, service tickets and reservations with server-validated state transitions. It is a shared operational foundation, not a complete restaurant POS, repair diagnostics, hotel reservation or rental-fleet system.

## Staff management
The `/staff` workspace supports one recurring shift per staff member per weekday, leave requests up to 31 days, manager approval and conflict checks against active bookings. Direct client writes are denied; all changes go through authenticated callable functions and audit logs.

## Module access enforcement
Callable functions check the workspace's enabled modules server-side. The module catalogue does not grant access by itself, and vertical-specific capabilities remain gated until their dedicated workflows and privacy controls are implemented.


## Super Admin bootstrap (owner-operated)

The Super Admin console is protected by a Firebase custom claim (`platformAdmin: true`) and requires a sign-in session that completed Firebase multi-factor authentication. Do not grant this claim to tenant users.

1. Enable and require MFA for the designated administrator in Firebase Authentication.
2. On a trusted administrator workstation, authenticate Google Cloud Application Default Credentials against the correct Firebase project (for example, `gcloud auth application-default login`) and select the intended project.
3. From the `functions` directory, run `npm run admin:grant -- <firebase-auth-uid>`.
4. The script preserves existing custom claims and revokes refresh tokens. The administrator must sign in again and complete MFA.
5. Deploy Functions and Hosting only after emulator and staging tests pass and the project owner explicitly approves deployment.

The Super Admin callable endpoints verify both the custom claim and the MFA second-factor claim on every request. Tenant suspension/reactivation requires a reason and writes a platform audit event. Never add a public callable endpoint that grants administrator claims.

**Current limitation:** this is the first tenant-governance slice, not a completed subscription/billing or full platform operations console. Firebase project configuration, MFA enrollment policy, App Check enforcement, emulator integration tests and staging verification are still required before production use.
