import { ALL_API_KEY_SCOPES, type ApiKeyScope, type UserRole } from "@sentinel-ops/shared";

export interface AuthPrincipal {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  scopes: ReadonlySet<ApiKeyScope>;
  authType: "jwt" | "api_key";
  tokenJti?: string;
}

export const ROLE_SCOPES: Record<UserRole, readonly ApiKeyScope[]> = {
  owner: ALL_API_KEY_SCOPES,
  admin: ALL_API_KEY_SCOPES,
  responder: [
    "monitors:read",
    "incidents:read",
    "incidents:write",
    "webhooks:read",
    "audit:read",
  ],
  viewer: ["monitors:read", "incidents:read", "webhooks:read"],
};

export function hasScope(principal: AuthPrincipal, required: ApiKeyScope): boolean {
  return principal.scopes.has(required);
}

export function scopesForRole(role: UserRole): Set<ApiKeyScope> {
  return new Set(ROLE_SCOPES[role] ?? ROLE_SCOPES.viewer);
}
