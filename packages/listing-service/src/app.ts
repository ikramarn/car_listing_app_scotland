import express from 'express';
import { correlationIdMiddleware } from './middleware/correlationId.middleware';
import { errorMiddleware } from './middleware/error.middleware';
import { listingRouter } from './routes/listing.routes';

const app = express();

// ── Global middleware ────────────────────────────────────────────────────────
app.use(express.json());
app.use(correlationIdMiddleware);

// ── Routes ───────────────────────────────────────────────────────────────────
app.use('/listings', listingRouter);

// ── Health check (used by Kubernetes liveness/readiness probes) ───────────────
app.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

// ── 404 catch-all ─────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found' });
});

// ── Global error handler (must be last) ───────────────────────────────────────
app.use(errorMiddleware);

export { app };
