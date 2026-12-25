import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const seedPassword = process.env.SEED_PASSWORD || (process.env.NODE_ENV === "production" ? "" : "stockroom123");
if (seedPassword.length < 12) {
  throw new Error("Set SEED_PASSWORD to at least 12 characters before seeding production accounts.");
}
const passwordHash = await bcrypt.hash(seedPassword, 12);
const admin = await prisma.user.upsert({
  where: { email: "admin@stockroom.dev" },
  update: {},
  create: {
    name: "Alex Morgan",
    email: "admin@stockroom.dev",
    passwordHash,
    role: "ADMIN",
  },
});
const vendor = await prisma.user.upsert({
  where: { email: "vendor@stockroom.dev" },
  update: {},
  create: {
    name: "Jordan Lee",
    email: "vendor@stockroom.dev",
    passwordHash,
    role: "VENDOR",
  },
});
const category = await prisma.category.upsert({
  where: { name_ownerId: { name: "Coffee & Tea", ownerId: vendor.id } },
  update: {},
  create: { name: "Coffee & Tea", ownerId: vendor.id },
});
const products = [
  {
    name: "House Blend Coffee",
    sku: "COF-001",
    price: 18.5,
    cost: 8.2,
    stock: 42,
    lowStockAt: 10,
  },
  {
    name: "Ceramic Pour-over Set",
    sku: "KIT-014",
    price: 32,
    cost: 14,
    stock: 8,
    lowStockAt: 10,
  },
  {
    name: "Earl Grey Tea Tin",
    sku: "TEA-008",
    price: 14.75,
    cost: 6.3,
    stock: 24,
    lowStockAt: 8,
  },
  {
    name: "Cold Brew Bottle",
    sku: "ACC-021",
    price: 26,
    cost: 11,
    stock: 0,
    lowStockAt: 5,
  },
  {
    name: "Single-origin Ethiopia",
    sku: "COF-019",
    price: 22,
    cost: 10,
    stock: 16,
    lowStockAt: 8,
  },
];
for (const product of products)
  await prisma.product.upsert({
    where: { sku: product.sku },
    update: {},
    create: { ...product, ownerId: vendor.id, categoryId: category.id },
  });
console.log(
  `Seeded admin ${admin.email}, vendor ${vendor.email} (password: stockroom123)`,
);
await prisma.$disconnect();
