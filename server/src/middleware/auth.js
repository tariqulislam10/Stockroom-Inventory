import jwt from "jsonwebtoken";
import { orm } from "../db.js";
import { jwtSecret } from "../config.js";

export async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header) return res.status(401).json({ error: "Sign in to continue." });
    const match = /^Bearer ([^\s]+)$/i.exec(header);
    if (!match)
      return res
        .status(401)
        .json({ error: "Use a valid Bearer access token." });
    const claims = jwt.verify(match[1], jwtSecret, {
      algorithms: ["HS256"],
      issuer: "stockroom-api",
      audience: "stockroom-client",
    });
    if (typeof claims.sub !== "string" || !claims.sub)
      return res.status(401).json({ error: "Your session is invalid or expired." });
    const user = await orm.public.User.first({ id: claims.sub });
    if (!user?.active)
      return res.status(401).json({ error: "Your account is unavailable." });
    req.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
    next();
  } catch {
    res.status(401).json({ error: "Your session is invalid or expired." });
  }
}

export function allow(...roles) {
  return (req, res, next) =>
    req.user && roles.includes(req.user.role)
      ? next()
      : res
          .status(403)
          .json({ error: "You do not have permission to do that." });
}
