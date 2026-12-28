import 'express-async-errors';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import api from './routes/api.js';
import service from './service.mjs';
import { prisma } from './db.js';
import { clientOrigins, jwtSecret } from './config.js';

if (jwtSecret.length < 32) throw new Error('Set the JWT_SECRET platform variable to at least 32 characters.');
const app = express();
app.use(helmet());
if (clientOrigins.length) app.use(cors({ origin: clientOrigins }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));
app.use('/api/auth/register', rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }));
app.get('/api/health', async (_req, res) => {
  try {
    await prisma.execute(prisma.raw.sql`SELECT 1`.affectedCount().build());
    res.json({ status: 'ok', database: 'connected' });
  } catch (error) {
    console.error('Database health check failed:', error);
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});
app.use('/api', api);

const staticDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'static');
app.use(express.static(staticDir));
app.get(/^\/(?!api(\/|$)).*/, (_req, res, next) => {
  res.sendFile(path.join(staticDir, 'index.html'), (error) => error && next(error));
});
app.use((err, _req, res, _next) => {
  if (err.code === 'P2002') return res.status(409).json({ error: 'That value already exists.' });
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') return res.status(401).json({ error: 'Your session is invalid or expired.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});
const port = service.port();
app.listen(port, '0.0.0.0', () => console.log(`Stockroom API listening on ${port}`));
