import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { BigNumber } from "@prisma/orm-postgres/runtime";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { orm, prisma } from "../db.js";
import { jwtExpiresIn, jwtSecret } from "../config.js";
import { allow, authenticate } from "../middleware/auth.js";

const router = Router();
const bn = (value) => new BigNumber(value);
const roles = ["ADMIN", "USER", "VENDOR"];
const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
});
const productInput = z.object({
  name: z.string().trim().min(2),
  sku: z.string().trim().min(2),
  description: z.string().optional(),
  price: z.coerce.number().nonnegative(),
  cost: z.coerce.number().nonnegative().default(0),
  stock: z.coerce.number().int().nonnegative().default(0),
  lowStockAt: z.coerce.number().int().nonnegative().default(5),
  categoryId: z.string().optional().nullable(),
});
const saleInput = z.object({
  customerId: z.string().optional().nullable(),
  tax: z.coerce.number().nonnegative().default(0),
  method: z.enum(["CASH", "CARD", "BANK_TRANSFER", "MOBILE"]),
  items: z
    .array(
      z.object({
        productId: z.string(),
        quantity: z.coerce.number().int().positive(),
      }),
    )
    .min(1),
});
// Vendors see only the records they own; the fragment is skipped otherwise.
const scopedWith = (user) => (collection) =>
  user.role === "VENDOR" ? collection.where({ ownerId: user.id }) : undefined;
const saleScopedWith = (user) => (collection) =>
  user.role === "VENDOR" ? collection.where({ sellerId: user.id }) : undefined;

router.post("/auth/register", async (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().email().max(254),
      password: z
        .string()
        .min(12)
        .max(72)
        .refine(
          (value) => Buffer.byteLength(value, "utf8") <= 72,
          "Password must be at most 72 bytes.",
        ),
    })
    .strict()
    .safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0].message });
  const { name, password } = parsed.data;
  const email = parsed.data.email.toLowerCase();
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await orm.public.User.select("id", "name", "email", "role").create({
    name,
    email,
    passwordHash,
    role: "USER",
  });
  const token = jwt.sign({}, jwtSecret, {
    subject: user.id,
    expiresIn: jwtExpiresIn,
    issuer: "stockroom-api",
    audience: "stockroom-client",
  });
  res.status(201).json({ token, user });
});

router.post("/auth/login", async (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email().max(254),
      password: z.string().min(1).max(72),
    })
    .strict()
    .safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: "Enter a valid email and password." });
  const user = await orm.public.User
    .where({ email: parsed.data.email.toLowerCase() })
    .first();
  if (
    !user?.active ||
    !(await bcrypt.compare(parsed.data.password, user.passwordHash))
  )
    return res.status(401).json({ error: "Email or password is incorrect." });
  const token = jwt.sign({}, jwtSecret, {
    subject: user.id,
    expiresIn: jwtExpiresIn,
    issuer: "stockroom-api",
    audience: "stockroom-client",
  });
  res.json({ token, user: publicUser(user) });
});
router.use(authenticate);
router.get("/auth/me", (req, res) => res.json({ user: req.user }));
router.post("/auth/logout", (_req, res) => res.status(204).end());

router.get("/dashboard", async (req, res) => {
  const [
    products,
    sales,
    revenue,
    lowStock,
    recentSales,
    movements,
    categoryCounts,
  ] = await Promise.all([
    orm.public.Product
      .where({ active: true })
      .with(scopedWith(req.user))
      .aggregate((a) => ({ count: a.count() }))
      .then((r) => r.count),
    orm.public.Sale
      .with(saleScopedWith(req.user))
      .aggregate((a) => ({ count: a.count() }))
      .then((r) => r.count),
    orm.public.Sale
      .where({ status: "PAID" })
      .with(saleScopedWith(req.user))
      .aggregate((a) => ({ total: a.sum("total") }))
      .then((r) => Number(r.total ?? 0)),
    orm.public.Product
      .where({ active: true })
      .with(scopedWith(req.user))
      .include("category")
      .orderBy((p) => p.stock.asc())
      .limit(6)
      .all(),
    orm.public.Sale
      .with(saleScopedWith(req.user))
      .include("customer")
      .include("items")
      .orderBy((s) => s.createdAt.desc())
      .limit(6)
      .all(),
    orm.public.StockMovement
      .with((q) =>
        req.user.role === "VENDOR" ? q.where({ actorId: req.user.id }) : undefined,
      )
      .include("product")
      .orderBy((m) => m.createdAt.desc())
      .limit(7)
      .all(),
    orm.public.Product
      .where({ active: true })
      .with(scopedWith(req.user))
      .groupBy("categoryId")
      .aggregate((a) => ({ count: a.count() })),
  ]);
  res.json({
    products,
    sales,
    revenue,
    lowStock,
    recentSales,
    movements,
    categoryCounts,
  });
});

router.get("/products", async (req, res) => {
  const q = String(req.query.q || "");
  const products = await orm.public.Product
    .where({ active: true })
    .with(scopedWith(req.user))
    .with((products_) =>
      q
        ? products_.where((p) =>
            or(p.name.ilike(`%${q}%`), p.sku.ilike(`%${q}%`)),
          )
        : undefined,
    )
    .include("category")
    .include("owner", (o) => o.select("name"))
    .orderBy((p) => p.updatedAt.desc())
    .all();
  res.json(products);
});
router.post("/products", allow("ADMIN", "VENDOR"), async (req, res) => {
  const data = productInput.safeParse(req.body);
  if (!data.success)
    return res.status(400).json({ error: data.error.issues[0].message });
  const d = data.data;
  const product = await orm.public.Product.include("category").create({
    name: d.name,
    sku: d.sku,
    price: bn(d.price),
    cost: bn(d.cost),
    stock: d.stock,
    lowStockAt: d.lowStockAt,
    ownerId: req.user.id,
    ...(d.description !== undefined ? { description: d.description } : {}),
    ...(d.categoryId !== undefined ? { categoryId: d.categoryId } : {}),
  });
  res.status(201).json(product);
});
router.patch("/products/:id", allow("ADMIN", "VENDOR"), async (req, res) => {
  const data = productInput.omit({ stock: true }).partial().safeParse(req.body);
  if (!data.success)
    return res.status(400).json({ error: data.error.issues[0].message });
  const found = await orm.public.Product
    .where({ id: req.params.id })
    .with(scopedWith(req.user))
    .first();
  if (!found) return res.status(404).json({ error: "Product not found." });
  const d = data.data;
  const patch = {};
  if (d.name !== undefined) patch.name = d.name;
  if (d.sku !== undefined) patch.sku = d.sku;
  if (d.description !== undefined) patch.description = d.description;
  if (d.price !== undefined) patch.price = bn(d.price);
  if (d.cost !== undefined) patch.cost = bn(d.cost);
  if (d.stock !== undefined) patch.stock = d.stock;
  if (d.lowStockAt !== undefined) patch.lowStockAt = d.lowStockAt;
  if (d.categoryId !== undefined) patch.categoryId = d.categoryId;
  res.json(
    await orm.public.Product
      .where({ id: found.id })
      .include("category")
      .updateFirst(patch),
  );
});
router.delete("/products/:id", allow("ADMIN", "VENDOR"), async (req, res) => {
  const found = await orm.public.Product
    .where({ id: req.params.id })
    .with(scopedWith(req.user))
    .first();
  if (!found) return res.status(404).json({ error: "Product not found." });
  await orm.public.Product.where({ id: found.id }).updateFirst({ active: false });
  res.status(204).end();
});

router.get("/categories", async (req, res) =>
  res.json(
    await orm.public.Category
      .with(scopedWith(req.user))
      .include("products", (p) => p.count())
      .orderBy((c) => c.name.asc())
      .all(),
  ),
);
router.post("/categories", allow("ADMIN", "VENDOR"), async (req, res) => {
  const parsed = z
    .object({ name: z.string().trim().min(2) })
    .safeParse(req.body);
  if (!parsed.success)
    return res
      .status(400)
      .json({ error: "Category name must contain at least 2 characters." });
  res
    .status(201)
    .json(
      await orm.public.Category.create({
        ...parsed.data,
        ownerId: req.user.id,
      }),
    );
});
router.patch("/categories/:id", allow("ADMIN", "VENDOR"), async (req, res) => {
  const found = await orm.public.Category
    .where({ id: req.params.id })
    .with(scopedWith(req.user))
    .first();
  if (!found) return res.status(404).json({ error: "Category not found." });
  const parsed = z
    .object({ name: z.string().trim().min(2) })
    .safeParse(req.body);
  if (!parsed.success)
    return res
      .status(400)
      .json({ error: "Category name must contain at least 2 characters." });
  res.json(
    await orm.public.Category
      .where({ id: found.id })
      .updateFirst(parsed.data),
  );
});
router.delete("/categories/:id", allow("ADMIN", "VENDOR"), async (req, res) => {
  const found = await orm.public.Category
    .where({ id: req.params.id })
    .with(scopedWith(req.user))
    .first();
  if (!found) return res.status(404).json({ error: "Category not found." });
  await orm.public.Category.where({ id: found.id }).deleteFirst();
  res.status(204).end();
});

router.get("/customers", async (_req, res) =>
  res.json(
    await orm.public.Customer
      .orderBy((c) => c.createdAt.desc())
      .limit(200)
      .all(),
  ),
);
router.post("/customers", allow("ADMIN"), async (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2),
      email: z.string().email().optional().or(z.literal("")),
      phone: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0].message });
  res
    .status(201)
    .json(
      await orm.public.Customer.create({
        name: parsed.data.name,
        ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
        email: parsed.data.email || null,
      }),
    );
});
router.patch("/customers/:id", allow("ADMIN"), async (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).optional(),
      email: z.string().email().optional().or(z.literal("")),
      phone: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0].message });
  res.json(
    await orm.public.Customer
      .where({ id: req.params.id })
      .updateFirst({
        ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
        ...(parsed.data.phone !== undefined ? { phone: parsed.data.phone } : {}),
        ...(parsed.data.email !== undefined
          ? { email: parsed.data.email || null }
          : {}),
      }),
  );
});
router.delete("/customers/:id", allow("ADMIN"), async (req, res) => {
  await orm.public.Customer.where({ id: req.params.id }).deleteFirst();
  res.status(204).end();
});

router.get("/sales", async (req, res) =>
  res.json(
    await orm.public.Sale
      .with(saleScopedWith(req.user))
      .include("customer")
      .include("seller", (s) => s.select("name"))
      .include("items", (items) => items.include("product"))
      .include("payment")
      .orderBy((s) => s.createdAt.desc())
      .limit(300)
      .all(),
  ),
);
router.post("/sales", allow("ADMIN", "VENDOR"), async (req, res) => {
  const parsed = saleInput.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0].message });
  try {
    const result = await prisma.transaction(async (tx) => {
      const merged = [
        ...parsed.data.items
          .reduce(
            (m, i) =>
              m.set(i.productId, (m.get(i.productId) || 0) + i.quantity),
            new Map(),
          )
          .entries(),
      ].map(([productId, quantity]) => ({ productId, quantity }));
      const products = await tx.orm.public.Product
        .where({ active: true })
        .with(scopedWith(req.user))
        .with((q) => q.where((p) => p.id.in(merged.map((i) => i.productId))))
        .all();
      if (products.length !== merged.length)
        throw Object.assign(
          new Error("One or more products are unavailable."),
          { status: 400 },
        );
      for (const item of merged) {
        const p = products.find((x) => x.id === item.productId);
        if (p.stock < item.quantity)
          throw Object.assign(
            new Error(`${p.name} has only ${p.stock} in stock.`),
            { status: 400 },
          );
      }
      const items = merged.map((i) => {
        const p = products.find((x) => x.id === i.productId);
        return {
          ...i,
          unitPrice: p.price,
          lineTotal: bn(Number(p.price) * i.quantity),
        };
      });
      const subtotal = items.reduce((sum, i) => sum + Number(i.lineTotal), 0);
      const total = subtotal + parsed.data.tax;
      const number = `S-${randomUUID().slice(0, 8).toUpperCase()}`;
      const sale = await tx.orm.public.Sale
        .include("items")
        .create({
          number,
          status: "PAID",
          subtotal: bn(subtotal),
          tax: bn(parsed.data.tax),
          total: bn(total),
          customerId: parsed.data.customerId || null,
          sellerId: req.user.id,
          items: (v) => v.create(items),
        });
      for (const item of merged) {
        const updated = await tx.orm.public.Product
          .where((p) => and(p.id.eq(item.productId), p.stock.gte(item.quantity)))
          .updateAndCount((p, { fns }) => ({
            stock: fns.raw`${p.stock} - ${item.quantity}`.returns("pg/int4@1"),
          }));
        if (updated !== 1)
          throw Object.assign(
            new Error("Stock changed during checkout. Please retry the sale."),
            { status: 409 },
          );
        await tx.orm.public.StockMovement.create({
          type: "OUT",
          quantity: item.quantity,
          note: `Sale ${sale.number}`,
          productId: item.productId,
          actorId: req.user.id,
        });
      }
      await tx.orm.public.Payment.create({
        saleId: sale.id,
        amount: bn(total),
        method: parsed.data.method,
      });
      return sale;
    });
    res.status(201).json(result);
  } catch (error) {
    res
      .status(error.status || 500)
      .json({
        error: error.status ? error.message : "Could not complete the sale.",
      });
  }
});

router.get("/stock", async (req, res) =>
  res.json(
    await orm.public.StockMovement
      .with((q) =>
        req.user.role === "VENDOR" ? q.where({ actorId: req.user.id }) : undefined,
      )
      .include("product")
      .include("actor", (a) => a.select("name"))
      .orderBy((m) => m.createdAt.desc())
      .limit(300)
      .all(),
  ),
);
router.post("/stock", allow("ADMIN", "VENDOR"), async (req, res) => {
  const parsed = z
    .object({
      productId: z.string(),
      type: z.enum(["IN", "OUT"]),
      quantity: z.coerce.number().int().positive(),
      note: z.string().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0].message });
  try {
    const movement = await prisma.transaction(async (tx) => {
      const p = await tx.orm.public.Product
        .where({ id: parsed.data.productId, active: true })
        .with(scopedWith(req.user))
        .first();
      if (!p)
        throw Object.assign(new Error("Product not found."), { status: 404 });
      if (parsed.data.type === "OUT" && p.stock < parsed.data.quantity)
        throw Object.assign(new Error(`Only ${p.stock} units are available.`), {
          status: 400,
        });
      await tx.orm.public.Product
        .where({ id: p.id })
        .updateFirst((f, { fns }) => ({
          stock: fns
            .raw`${f.stock} ${parsed.data.type === "IN" ? "+" : "-"} ${parsed.data.quantity}`
            .returns("pg/int4@1"),
        }));
      return tx.orm.public.StockMovement
        .include("product")
        .create({
          ...(parsed.data.note !== undefined ? { note: parsed.data.note } : {}),
          type: parsed.data.type,
          quantity: parsed.data.quantity,
          productId: parsed.data.productId,
          actorId: req.user.id,
        });
    });
    res.status(201).json(movement);
  } catch (e) {
    res
      .status(e.status || 500)
      .json({ error: e.status ? e.message : "Could not update stock." });
  }
});

router.get("/payments", async (req, res) =>
  res.json(
    await orm.public.Payment
      .with((q) =>
        req.user.role === "VENDOR"
          ? q.where((p) => p.sale.sellerId.eq(req.user.id))
          : undefined,
      )
      .include("sale", (sale) => sale.include("customer"))
      .orderBy((p) => p.createdAt.desc())
      .limit(300)
      .all(),
  ),
);
router.get("/notifications", async (req, res) => {
  const low = await orm.public.Product
    .where({ active: true })
    .with(scopedWith(req.user))
    .select("id", "name", "stock", "lowStockAt")
    .all();
  res.json(
    low
      .filter((p) => p.stock <= p.lowStockAt)
      .map((p) => ({
        id: p.id,
        title: "Low stock",
        message: `${p.name} has ${p.stock} units remaining.`,
      })),
  );
});
router.get("/reports/sales.csv", async (req, res) => {
  const sales = await salesForReport(req.user);
  const cell = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const rows = [
    ["Sale", "Date", "Customer", "Status", "Subtotal", "Tax", "Total"],
    ...sales.map((s) => [
      s.number,
      s.createdAt.toISOString(),
      s.customer?.name || "Walk-in",
      s.status,
      s.subtotal,
      s.tax,
      s.total,
    ]),
  ];
  res.setHeader("Content-Type", "text/csv");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="stockroom-sales.csv"',
  );
  res.send(rows.map((r) => r.map(cell).join(",")).join("\r\n"));
});
async function salesForReport(user) {
  return orm.public.Sale
    .with(saleScopedWith(user))
    .include("customer")
    .orderBy((s) => s.createdAt.desc())
    .all();
}
router.get("/reports/sales.xlsx", async (req, res) => {
  const sales = await salesForReport(req.user);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Sales");
  sheet.columns = [
    { header: "Sale", key: "number", width: 18 },
    { header: "Date", key: "date", width: 24 },
    { header: "Customer", key: "customer", width: 24 },
    { header: "Status", key: "status", width: 16 },
    { header: "Subtotal", key: "subtotal", width: 14 },
    { header: "Tax", key: "tax", width: 12 },
    { header: "Total", key: "total", width: 14 },
  ];
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF25344A" },
  };
  sales.forEach((s) =>
    sheet.addRow({
      number: s.number,
      date: s.createdAt,
      customer: s.customer?.name || "Walk-in",
      status: s.status,
      subtotal: Number(s.subtotal),
      tax: Number(s.tax),
      total: Number(s.total),
    }),
  );
  sheet.getColumn("date").numFmt = "yyyy-mm-dd hh:mm";
  for (const key of ["subtotal", "tax", "total"])
    sheet.getColumn(key).numFmt = "$#,##0.00";
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="stockroom-sales.xlsx"',
  );
  await workbook.xlsx.write(res);
  res.end();
});
router.get("/reports/sales.pdf", async (req, res) => {
  const sales = await salesForReport(req.user);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="stockroom-sales.pdf"',
  );
  const doc = new PDFDocument({ size: "A4", margin: 48 });
  doc.pipe(res);
  doc.fontSize(20).fillColor("#202a39").text("Stockroom sales report");
  doc
    .moveDown(0.3)
    .fontSize(9)
    .fillColor("#7d8794")
    .text(
      `Generated ${new Date().toLocaleString()} · ${sales.length} transactions`,
    );
  doc.moveDown(1.2);
  doc
    .fontSize(8)
    .fillColor("#344055")
    .text("SALE", 48, doc.y, { continued: true, width: 83 })
    .text("DATE", { continued: true, width: 83 })
    .text("CUSTOMER", { continued: true, width: 105 })
    .text("STATUS", { continued: true, width: 70 })
    .text("TOTAL", { align: "right" });
  doc
    .moveDown(0.5)
    .moveTo(48, doc.y)
    .lineTo(547, doc.y)
    .strokeColor("#dfe3e8")
    .stroke();
  doc.moveDown(0.5);
  for (const sale of sales) {
    if (doc.y > 740) doc.addPage();
    doc
      .fontSize(8)
      .fillColor("#374151")
      .text(sale.number, 48, doc.y, { continued: true, width: 83 })
      .text(sale.createdAt.toISOString().slice(0, 10), {
        continued: true,
        width: 83,
      })
      .text(sale.customer?.name || "Walk-in", { continued: true, width: 105 })
      .text(sale.status, { continued: true, width: 70 })
      .text(`$${Number(sale.total).toFixed(2)}`, { align: "right" });
    doc.moveDown(0.7);
  }
  doc.end();
});
router.get("/users", allow("ADMIN"), async (_req, res) =>
  res.json(
    await orm.public.User.select(
      "id",
      "name",
      "email",
      "role",
      "active",
      "createdAt",
    )
      .orderBy((u) => u.createdAt.desc())
      .all(),
  ),
);
router.post("/users", allow("ADMIN"), async (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2),
      email: z.string().email(),
      password: z.string().min(8),
      role: z.enum(roles),
    })
    .safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0].message });
  const { password, ...data } = parsed.data;
  res
    .status(201)
    .json(
      await orm.public.User.select("id", "name", "email", "role", "active").create({
        name: data.name,
        email: data.email.toLowerCase(),
        role: data.role,
        passwordHash: await bcrypt.hash(password, 12),
      }),
    );
});
router.patch("/users/:id", allow("ADMIN"), async (req, res) => {
  if (req.params.id === req.user.id)
    return res
      .status(400)
      .json({ error: "You cannot change your own access here." });
  const parsed = z
    .object({ role: z.enum(roles).optional(), active: z.boolean().optional() })
    .safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: "Invalid user update." });
  const patch = {};
  if (parsed.data.role !== undefined) patch.role = parsed.data.role;
  if (parsed.data.active !== undefined) patch.active = parsed.data.active;
  res.json(
    await orm.public.User.select("id", "name", "email", "role", "active")
      .where({ id: req.params.id })
      .updateFirst(patch),
  );
});

export default router;
