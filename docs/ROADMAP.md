# Delivery roadmap

1. Foundation: app shell, business catalogue, module definitions, tenant and role contracts.
2. Identity and tenant provisioning: verified login, membership, onboarding and server-side authorisation.
3. Core operations: tenant-scoped CRM contact capture, pending booking requests, catalogue, POS, inventory, supplier receiving, expense entry, basic sales/purchase/expense reports, orders/job cards/service tickets and work-status transitions are implemented as early test-release workflows. Booking approval, rejection, cancellation and rescheduling are now implemented as staff-managed workflows; staff calendar with active staff assignment and overlap prevention is implemented; staff weekly shift scheduling, leave requests and manager approval are now implemented with server-side booking-overlap checks; full availability rules, time tracking, payroll, order itemization/fulfilment and dedicated vertical workflow engines remain outstanding. Subscription billing and advanced staff administration also remain outstanding. Tenant owners can now enable and disable modules allowed by their business template.
4. Vertical workflows: school, restaurant, hotel, hardware, clinic, pharmacy, gym, travel, consultancy, rentals, laundry, repair, real estate and custom types.
5. Automation: event queue, schedules, retry/idempotency, approvals and audit log.
6. Growth: consent-aware marketing, analytics and retention.
7. Commercial layer: plans, subscriptions, invoices and payment integration.
8. QA: emulator, security, integration, accessibility, performance and recovery testing.
9. Release: staging validation, owner acceptance and controlled production deployment.

A screen existing does not mean its workflow is production-ready.
