import "dotenv/config";
import bcrypt from "bcryptjs";
import postgres, { BigNumber } from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import contractJson from "../src/prisma/contract.json" with { type: "json" };

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to your PostgreSQL connection string.");
const db = postgres({ contract: contractFromJson(contractJson), url: process.env.DATABASE_URL });
const seedPassword = process.env.SEED_PASSWORD || (process.env.NODE_ENV === "production" ? "" : "stockroom123");
if (seedPassword.length < 12) {
  throw new Error("Set SEED_PASSWORD to at least 12 characters before seeding production accounts.");
}
const passwordHash = await bcrypt.hash(seedPassword, 12);
const existingAdmin = await db.orm.public.User.where({ email: "admin@stockroom.dev" }).first();
const admin = existingAdmin ?? (await db.orm.public.User.create({
  name: "Alex Morgan",
  email: "admin@stockroom.dev",
  passwordHash,
  role: "ADMIN",
}));
const existingVendor = await db.orm.public.User.where({ email: "vendor@stockroom.dev" }).first();
const vendor = existingVendor ?? (await db.orm.public.User.create({
  name: "Jordan Lee",
  email: "vendor@stockroom.dev",
  passwordHash,
  role: "VENDOR",
}));
const existingCategory = await db.orm.public.Category
  .where({ name: "Coffee & Tea", ownerId: vendor.id })
  .first();
const category = existingCategory ?? (await db.orm.public.Category.create({
  name: "Coffee & Tea",
  ownerId: vendor.id,
}));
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
for (const product of products) {
  const existing = await db.orm.public.Product.where({ sku: product.sku }).first();
  if (!existing)
    await db.orm.public.Product.create({
      ...product,
      price: new BigNumber(product.price),
      cost: new BigNumber(product.cost),
      ownerId: vendor.id,
      categoryId: category.id,
    });
}
console.log(
  `Seeded admin ${admin.email}, vendor ${vendor.email} (password: stockroom123)`,
);
await db.close();
