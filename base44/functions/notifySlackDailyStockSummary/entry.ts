import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { getSharedSlackToken, resolveChannelId, postToChannel } from '../../shared/slackChannel.ts';
import { LOW_STOCK_CHANNEL, isBelowMinimum, summaryText } from '../../shared/lowStock.ts';

// Recordatorio diario: resumen consolidado de todos los insumos bajo el mínimo.
const INTERNAL_BODY_KEYS = new Set(['event', 'trigger', 'workflow_id', 'automation_id', 'payload_too_large']);

function isInternalWorkflowCall(req: Request, body: Record<string, unknown>): boolean {
  const hasServiceAuth = Boolean(req.headers.get('Base44-Service-Authorization'));
  const hasBrowserOrigin = Boolean(
    req.headers.get('origin') ||
    req.headers.get('referer') ||
    req.headers.get('sec-fetch-mode')
  );
  if (!hasServiceAuth || hasBrowserOrigin) return false;
  const keys = Object.keys(body || {});
  return keys.every((k) => INTERNAL_BODY_KEYS.has(k));
}

export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const user = await base44.auth.me().catch((e) => (e?.status === 401 ? null : Promise.reject(e)));

    if (user) {
      if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });
    } else if (!isInternalWorkflowCall(req, body)) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Listar todos los insumos paginando.
    const all = [];
    const PAGE = 500;
    for (let page = 0; page < 100; page++) {
      const batch = await base44.asServiceRole.entities.Supply.list('-created_date', PAGE, page * PAGE);
      if (!batch || batch.length === 0) break;
      all.push(...batch);
      if (batch.length < PAGE) break;
    }

    const low = all.filter(isBelowMinimum).sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    if (low.length === 0) {
      return Response.json({ ok: true, low_count: 0, skipped: 'nothing below minimum' });
    }

    const accessToken = await getSharedSlackToken(base44);
    if (!accessToken) return Response.json({ skipped: true, reason: 'no slack connection' });

    const channelId = await resolveChannelId(accessToken, LOW_STOCK_CHANNEL);
    await postToChannel(accessToken, channelId, summaryText(low));

    const now = new Date().toISOString();
    await base44.asServiceRole.entities.Supply.bulkUpdate(
      low.map((s) => ({ id: s.id, low_stock_alerted: true, low_stock_alerted_at: now }))
    );

    return Response.json({ ok: true, low_count: low.length });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}