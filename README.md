# CHITRANYA BUSINESS OS

Multi-tenant business operations platform for Nepal-first deployment and extensible business verticals.

## Development status
This repository is in development and testing. It is not a production service. Do not enter real customer, patient, student, payment or other sensitive records.

## Scope
- Separate business workspaces with tenant-scoped access.
- Templates for schools, restaurants, hotels, hardware shops, clinics, pharmacies, gyms, travel, consultancies, vehicle rentals, laundry, repair workshops, electronics repair, real estate and custom businesses.
- Shared modules: CRM, products/services, bookings, orders, inventory, billing, staff, reports and automation.
- Approval gates for payments, ad spend, order confirmation and external messaging.

## Local development
Node.js 20.9+ (Node 22 LTS recommended).

    npm install
    Copy-Item .env.example .env.local
    npm run dev

Open http://localhost:3000.

## Checks
    npm run lint
    npm run typecheck
    npm test
    npm run build

## Firebase
Create a dedicated Firebase project, enable required Auth providers, create Firestore, configure .env.local, and test rules in the Firebase Emulator before use. Never commit .env.local, service-account JSON, private keys or API tokens.

See docs/ARCHITECTURE.md, docs/TEST_PLAN.md and docs/ROADMAP.md. Production deployment is intentionally held until tests pass and the owner approves release.
