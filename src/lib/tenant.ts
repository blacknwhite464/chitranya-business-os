import { z } from "zod";
export const TenantRoleSchema = z.enum(["owner","manager","staff","accountant","viewer"]);
export type TenantRole = z.infer<typeof TenantRoleSchema>;
export const TenantMembershipSchema = z.object({tenantId:z.string().min(1),userId:z.string().min(1),role:TenantRoleSchema,active:z.boolean()});
export type TenantMembership = z.infer<typeof TenantMembershipSchema>;
/** Resolve tenant IDs from verified server-side membership, never client input alone. */
export function canManageBusiness(role: TenantRole) { return role === "owner" || role === "manager"; }
export function canManageBilling(role: TenantRole) { return role === "owner" || role === "accountant"; }
