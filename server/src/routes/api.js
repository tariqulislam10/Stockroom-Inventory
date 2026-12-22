import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { prisma } from "../db.js";
import { allow, authenticate } from "../middleware/auth.js";

const router = Router();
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
const json = (value) =>
  JSON.parse(
    JSON.stringify(value, (_, item) =>
      typeof item === "bigint" ? item.toString() : item,
    ),
  );
const scoped = (user) => (user.role === "VENDOR" ? { ownerId: user.id } : {});
const saleScope = (user) =>
  user.role === "VENDOR" ? { sellerId: user.id } : {};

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
  const user = await prisma.user.create({
    data: { name, email, passwordHash, role: "USER" },
    select: { id: true, name: true, email: true, role: true },
  });
  const token = jwt.sign({}, process.env.JWT_SECRET, {
    subject: user.id,
    expiresIn: process.env.JWT_EXPIRES_IN || "8h",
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
  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });
  if (
    !user?.active ||
    !(await bcrypt.compare(parsed.data.password, user.passwordHash))
  )
    return res.status(401).json({ error: "Email or password is incorrect." });
  const token = jwt.sign({}, process.env.JWT_SECRET, {
    subject: user.id,
    expiresIn: process.env.JWT_EXPIRES_IN || "8h",
    issuer: "stockroom-api",
    audience: "stockroom-client",
  });
  res.json({ token, user: publicUser(user) });
});
router.use(authenticate);
router.get("/auth/me", (req, res) => res.json({ user: req.user }));
router.post("/auth/logout", (_req, res) => res.status(204).end());

router.get("/dashboard", async (req, res) => {
  const where = scoped(req.user);
  const [
    products,
    sales,
    revenue,
    lowStock,
    recentSales,
    movements,
    categoryCounts,
  ] = await Promise.all([
    prisma.product.count({ where: { ...where, active: true } }),
    prisma.sale.count({ where: saleScope(req.user) }),
    prisma.sale.aggregate({
      where: { status: "PAID", ...saleScope(req.user) },
      _sum: { total: true },
    }),
    prisma.product.findMany({
      where: { ...where, active: true },
      orderBy: { stock: "asc" },
      take: 6,
      include: { category: true },
    }),
    prisma.sale.findMany({
      where: saleScope(req.user),
      orderBy: { createdAt: "desc" },
      take: 6,
      include: { customer: true, items: true },
    }),
    prisma.stockMovement.findMany({
      where: req.user.role === "VENDOR" ? { actorId: req.user.id } : {},
      orderBy: { createdAt: "desc" },
      take: 7,
      include: { product: true },
    }),
    prisma.product.groupBy({
      by: ["categoryId"],
      where: { ...where, active: true },
      _count: { _all: true },
    }),
  ]);
  res.json({
    products,
    sales,
    revenue: Number(revenue._sum.total || 0),
    lowStock,
    recentSales,
    movements,
    categoryCounts,
  });
});

router.get("/products", async (req, res) => {
  const q = String(req.query.q || "");
  const products = await prisma.product.findMany({
    where: {
      ...scoped(req.user),
      active: true,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { sku: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    include: { category: true, owner: { select: { name: true } } },
    orderBy: { updatedAt: "desc" },
  });
  res.json(products);
});
router.post("/products", allow("ADMIN", "VENDOR"), async (req, res) => {
  const data = productInput.safeParse(req.body);
  if (!data.success)
    return res.status(400).json({ error: data.error.issues[0].message });
  const product = await prisma.product.create({
    data: { ...data.data, ownerId: req.user.id },
    include: { category: true },
  });
  res.status(201).json(product);
});
router.patch("/products/:id", allow("ADMIN", "VENDOR"), async (req, res) => {
  const data = productInput.omit({ stock: true }).partial().safeParse(req.body);
  if (!data.success)
    return res.status(400).json({ error: data.error.issues[0].message });
  const found = await prisma.product.findFirst({
    where: { id: req.params.id, ...scoped(req.user) },
  });
  if (!found) return res.status(404).json({ error: "Product not found." });
  res.json(
    await prisma.product.update({
      where: { id: found.id },
      data: data.data,
      include: { category: true },
    }),
  );
});
router.delete("/products/:id", allow("ADMIN", "VENDOR"), async (req, res) => {
  const found = await prisma.product.findFirst({
    where: { id: req.params.id, ...scoped(req.user) },
  });
  if (!found) return res.status(404).json({ error: "Product not found." });
  await prisma.product.update({
    where: { id: found.id },
    data: { active: false },
  });
  res.status(204).end();
});

router.get("/categories", async (req, res) =>
  res.json(
    await prisma.category.findMany({
      where: scoped(req.user),
      include: { _count: { select: { products: true } } },
      orderBy: { name: "asc" },
    }),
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
      await prisma.category.create({
        data: { ...parsed.data, ownerId: req.user.id },
      }),
    );
});
router.patch("/categories/:id", allow("ADMIN", "VENDOR"), async (req, res) => {
  const found = await prisma.category.findFirst({
    where: { id: req.params.id, ...scoped(req.user) },
  });
  if (!found) return res.status(404).json({ error: "Category not found." });
  const parsed = z
    .object({ name: z.string().trim().min(2) })
    .safeParse(req.body);
  if (!parsed.success)
    return res
      .status(400)
      .json({ error: "Category name must contain at least 2 characters." });
  res.json(
    await prisma.category.update({
      where: { id: found.id },
      data: parsed.data,
    }),
  );
});
router.delete("/categories/:id", allow("ADMIN", "VENDOR"), async (req, res) => {
  const found = await prisma.category.findFirst({
    where: { id: req.params.id, ...scoped(req.user) },
  });
  if (!found) return res.status(404).json({ error: "Category not found." });
  await prisma.category.delete({ where: { id: found.id } });
  res.status(204).end();
});

router.get("/customers", async (_req, res) =>
  res.json(
    await prisma.customer.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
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
      await prisma.customer.create({
        data: { ...parsed.data, email: parsed.data.email || null },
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
    await prisma.customer.update({
      where: { id: req.params.id },
      data: {
        ...parsed.data,
        ...(parsed.data.email !== undefined
          ? { email: parsed.data.email || null }
          : {}),
      },
    }),
  );
});
router.delete("/customers/:id", allow("ADMIN"), async (req, res) => {
  await prisma.customer.delete({ where: { id: req.params.id } });
  res.status(204).end();
});

router.get("/sales", async (req, res) =>
  res.json(
    await prisma.sale.findMany({
      where: saleScope(req.user),
      orderBy: { createdAt: "desc" },
      take: 300,
      include: {
        customer: true,
        seller: { select: { name: true } },
        items: { include: { product: true } },
        payment: true,
      },
    }),
  ),
);
router.post("/sales", allow("ADMIN", "VENDOR"), async (req, res) => {
  const parsed = saleInput.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ error: parsed.error.issues[0].message });
  try {
    const result = await prisma.$transaction(async (tx) => {
      const merged = [
        ...parsed.data.items
          .reduce(
            (m, i) =>
              m.set(i.productId, (m.get(i.productId) || 0) + i.quantity),
            new Map(),
          )
          .entries(),
      ].map(([productId, quantity]) => ({ productId, quantity }));
      const products = await tx.product.findMany({
        where: {
          id: { in: merged.map((i) => i.productId) },
          ...scoped(req.user),
          active: true,
        },
      });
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
          lineTotal: Number(p.price) * i.quantity,
        };
      });
      const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
      const total = subtotal + parsed.data.tax;
      const number = `S-${randomUUID().slice(0, 8).toUpperCase()}`;
      const sale = await tx.sale.create({
        data: {
          number,
          status: "PAID",
          subtotal,
          tax: parsed.data.tax,
          total,
          customerId: parsed.data.customerId || null,
          sellerId: req.user.id,
          items: { create: items },
        },
        include: { items: true },
      });
      for (const item of merged) {
        const update = await tx.product.updateMany({
          where: { id: item.productId, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } },
        });
        if (update.count !== 1)
          throw Object.assign(
            new Error("Stock changed during checkout. Please retry the sale."),
            { status: 409 },
          );
        await tx.stockMovement.create({
          data: {
            type: "OUT",
            quantity: item.quantity,
            note: `Sale ${sale.number}`,
            productId: item.productId,
            actorId: req.user.id,
          },
        });
      }
      await tx.payment.create({
        data: { saleId: sale.id, amount: total, method: parsed.data.method },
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
    await prisma.stockMovement.findMany({
      where: req.user.role === "VENDOR" ? { actorId: req.user.id } : {},
      orderBy: { createdAt: "desc" },
      take: 300,
      include: { product: true, actor: { select: { name: true } } },
    }),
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
    const movement = await prisma.$transaction(async (tx) => {
      const p = await tx.product.findFirst({
        where: { id: parsed.data.productId, ...scoped(req.user), active: true },
      });
      if (!p)
        throw Object.assign(new Error("Product not found."), { status: 404 });
      if (parsed.data.type === "OUT" && p.stock < parsed.data.quantity)
        throw Object.assign(new Error(`Only ${p.stock} units are available.`), {
          status: 400,
        });
      await tx.product.update({
        where: { id: p.id },
        data: {
          stock: {
            [parsed.data.type === "IN" ? "increment" : "decrement"]:
              parsed.data.quantity,
          },
        },
      });
      return tx.stockMovement.create({
        data: { ...parsed.data, actorId: req.user.id },
        include: { product: true },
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
    await prisma.payment.findMany({
      where:
        req.user.role === "VENDOR" ? { sale: { sellerId: req.user.id } } : {},
      orderBy: { createdAt: "desc" },
      take: 300,
      include: { sale: { include: { customer: true } } },
    }),
  ),
);
router.get("/notifications", async (req, res) => {
  const low = await prisma.product.findMany({
    where: { ...scoped(req.user), active: true },
    select: { id: true, name: true, stock: true, lowStockAt: true },
  });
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
  return prisma.sale.findMany({
    where: saleScope(user),
    include: { customer: true },
    orderBy: { createdAt: "desc" },
  });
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
    await prisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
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
      await prisma.user.create({
        data: {
          ...data,
          email: data.email.toLowerCase(),
          passwordHash: await bcrypt.hash(password, 12),
        },
        select: { id: true, name: true, email: true, role: true, active: true },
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
  res.json(
    await prisma.user.update({
      where: { id: req.params.id },
      data: parsed.data,
      select: { id: true, name: true, email: true, role: true, active: true },
    }),
  );
});

export default router;
