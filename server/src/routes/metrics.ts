import { Router, type Request, type Response } from 'express';
import { getAdminUser, getSettings } from '../db/index.js';
import { SESSION_COOKIE, getSession } from '../services/auth.js';
import { collectMetricsSummary, renderPrometheusMetrics } from '../services/metrics.js';

export const metricsRouter = Router();

function authorizeMetrics(req: Request, res: Response): boolean {
  // Allow fully authenticated admin sessions
  const cookieToken = req.cookies?.[SESSION_COOKIE] as string | undefined;
  const session = getSession(cookieToken);
  const admin = getAdminUser();
  if (session && admin && (!admin.totpEnabled || session.totpVerified)) return true;

  // Or bearer / query token matching settings.metricsToken
  const settings = getSettings();
  const authHeader = String(req.headers.authorization || '');
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const provided = bearer || queryToken;

  if (settings.metricsToken && provided === settings.metricsToken) {
    return true;
  }
  res.status(401).json({ error: 'Unauthorized metrics request' });
  return false;
}

metricsRouter.get('/', async (req, res) => {
  if (!authorizeMetrics(req, res)) return;
  const text = await renderPrometheusMetrics();
  res.type('text/plain; version=0.0.4').send(text);
});

metricsRouter.get('/json', async (req, res) => {
  if (!authorizeMetrics(req, res)) return;
  const summary = await collectMetricsSummary();
  res.json(summary);
});
