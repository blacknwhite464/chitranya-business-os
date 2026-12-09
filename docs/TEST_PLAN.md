# Test plan and release gate

Production deployment is blocked until applicable checks pass and results are recorded.

## Build
- [ ] Clean install succeeds.
- [ ] npm run lint passes.
- [ ] npm run typecheck passes.
- [ ] npm test passes.
- [ ] npm run build passes.

## Identity and tenancy
- [ ] Unauthenticated users cannot access tenant data.
- [ ] Tenant A cannot read or write Tenant B data.
- [ ] Disabled memberships are denied.
- [ ] Staff, accountant, manager and owner permissions are verified.
- [ ] Super Admin requires server-verified privilege and MFA.
- [ ] Privileged changes are audited.

## Operations and safety
- [ ] Each vertical's required fields and workflows are tested.
- [ ] Booking, order, inventory and billing transitions are tested.
- [ ] Duplicate submissions are idempotent.
- [ ] Nepal timezone, currency and date formats are tested.
- [ ] Notifications require consent and follow provider policies.
- [ ] Payments, refunds and advertising cannot execute without approval.
- [ ] Sensitive records have dedicated access controls and audit trails.
- [ ] Backup, restore, export, retention and deletion are tested.

## Release
- [ ] Firebase Emulator integration tests pass.
- [ ] Security rules independently reviewed.
- [ ] Mobile and desktop usability checked.
- [ ] Load, error and recovery tests pass.
- [ ] Production secrets configured outside Git.
- [ ] Owner approval received before deployment.
