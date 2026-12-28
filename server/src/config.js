import service from "./service.mjs";

const input = service.input();

export const jwtSecret = input.jwtSecret.expose();
export const jwtExpiresIn = input.jwtExpiresIn ?? "8h";
export const clientOrigins = (input.clientOrigin ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
