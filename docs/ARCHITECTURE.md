# Architecture

Every business is a tenant. Tenant membership must be verified server-side; a browser-supplied tenant ID is only a selector, never proof of access. Every query and mutation must enforce membership and role checks.

## Domains
- Identity: users, tenant membership, roles, MFA and sessions.
- Tenant configuration: business type, modules, custom fields and branding.
- Operations: customers, catalogue, bookings, orders, inventory, billing and staff.
- Growth: consent-aware communications, campaigns and analytics.
- Automation: triggers, conditions, actions, schedules, approvals and execution logs.
- Governance: platform administration, subscriptions, audit events and support access.

## Sensitive data
Healthcare, pharmacy and education need dedicated classification, least-privilege access, audit trails, retention controls, encryption strategy, consent flows and Nepal-law review. Do not store clinical notes in generic CRM records.

## Automation safety
External actions must be idempotent, rate-limited, logged and permission-checked. Payments, paid marketing, irreversible actions and customer confirmations require approval. AI outputs are suggestions, not authority.

## Tenant module enforcement
Module availability is derived from the business template and the owner's enabled-module selection. Callable functions enforce module entitlements on the server; hiding a navigation link is not treated as access control. Tenant-owned financial, inventory, staff, booking and work-order mutations are performed by trusted Functions and recorded in audit logs.

## Staff operations and work tracking
Weekly staff shifts and leave requests are tenant-scoped. Only owners/managers can configure shifts or approve leave; staff can submit their own requests. Leave approval and booking assignment/rescheduling check for overlapping active bookings or approved leave. Orders, repair job cards and service tickets use explicit status transitions and server-side audit events.
