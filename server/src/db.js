import service from "./service.mjs";

export const { db } = service.load();
export const prisma = db.client;
export const orm = prisma.orm;
