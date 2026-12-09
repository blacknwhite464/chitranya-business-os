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
