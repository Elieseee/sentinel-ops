import { hashPassword, signJwt, verifyPassword } from "../../security/auth.js";
import { HttpError, readJsonBody, requirePrincipal, sendJson, type RouteDef } from "../context.js";

export const authRoutes: RouteDef[] = [
  {
    method: "POST",
    pattern: "/api/auth/register",
    auth: false,
    handler: async (ctx) => {
      const body = await readJsonBody(ctx.req);
      const email = typeof body.email === "string" ? body.email.trim() : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const cred = typeof body.password === "string" ? body.password : "";
      if (!email.includes("@") || !name || cred.length < 6) {
        throw new HttpError(400, "Valid email, name, and 6+ char password required.");
      }
      if (ctx.deps.db.users.findByEmail(email)) {
        throw new HttpError(409, "Email is already registered.");
      }
      const user = ctx.deps.db.users.create(email, name, hashPassword(cred), "owner");
      const token = signJwt(
        { sub: user.id, email: user.email, name: user.name, role: user.role },
        ctx.deps.config.jwtSecret,
      );
      ctx.deps.db.audit.record(user.id, user.email, "auth.register", "user", user.id);
      sendJson(ctx, 201, { user, token });
    },
  },
  {
    method: "POST",
    pattern: "/api/auth/login",
    auth: false,
    handler: async (ctx) => {
      const body = await readJsonBody(ctx.req);
      const email = typeof body.email === "string" ? body.email : "";
      const cred = typeof body.password === "string" ? body.password : "";
      const user = ctx.deps.db.users.findByEmail(email);
      if (!user || !verifyPassword(cred, user.passwordHash)) {
        throw new HttpError(401, "Invalid email or password.");
      }
      const token = signJwt(
        { sub: user.id, email: user.email, name: user.name, role: user.role },
        ctx.deps.config.jwtSecret,
      );
      ctx.deps.db.audit.record(user.id, user.email, "auth.login", "user", user.id);
      sendJson(ctx, 200, {
        user: { id: user.id, email: user.email, name: user.name, role: user.role, createdAt: user.createdAt },
        token,
      });
    },
  },
  {
    method: "POST",
    pattern: "/api/auth/logout",
    auth: true,
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      if (principal.tokenJti) {
        ctx.deps.db.users.revokeToken(principal.tokenJti, Math.floor(Date.now() / 1000) + 86400);
      }
      ctx.deps.db.audit.record(principal.userId, principal.email, "auth.logout", "session", null);
      sendJson(ctx, 200, { ok: true });
    },
  },
  {
    method: "GET",
    pattern: "/api/auth/me",
    auth: true,
    handler: (ctx) => {
      const principal = requirePrincipal(ctx);
      const user = ctx.deps.db.users.findById(principal.userId);
      if (!user) throw new HttpError(404, "User not found.");
      sendJson(ctx, 200, { user, scopes: [...principal.scopes] });
    },
  },
];
