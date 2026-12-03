import { createClientFromRequest } from 'npm:@base44/sdk@0.8.44';
import { getSharedSlackToken, resolveChannelId, postToChannel } from '../../shared/slackChannel.ts';
import { LOW_STOCK_CHANNEL, isBelowMinimum, singleAlertText } from '../../shared/lowStock.ts';

// Alerta inmediata: se dispara desde la automatización de entidad Supply (update).
// Solo notifica cuando el insumo CRUZA el umbral hacia abajo (antes estaba bien).
const INTERNAL_BODY_KEYS = new Set(['event', 'data', 'old_data', 'trigger', 'workflow_id', 'automation_id', 'payload_too_large']);
const ALLOWED_ROLES = new Set(['admin', 'gerente', 'user']);

function isInternalSupplyWorkflowCall(req: Request, body: Record<string, any>): boolean {
  const hasServiceAuth = Boolean(req.headers.get('Base44-Service-Authorization'));
  const hasBrowserOrigin = Boolean(
    req.headers.get('origin') ||
    req.headers.get('referer') ||
    req.headers.get('sec-fetch-mode')
  );
  if (!hasServiceAuth || hasBrowserOrigin) return false;
  const keys = Object.keys(body || {});
  if (!keys.every((k) => INTERNAL_BODY_KEYS.has(k))) return false;
  const ev = body?.event;
  if (!ev || typeof ev.entity_id !== 'string' || !ev.entity_id) return false;
  if (ev.entity_name && ev.entity_name !== 'Supply') return false;
  return true;
}

export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const body = await req.json().catch(() => ({}));
    const user = await base44.auth.me().catch((e) => (e?.status === 401 ? null : Promise.reject(e)));

    if (user) {
      if (!ALLOWED_ROLES.has(user.role)) return Response.json({ error: 'Forbidden' }, { status: 403 });
    } else if (!isInternalSupplyWorkflowCall(req, body)) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const entityId = body?.event?.entity_id;
    if (!entityId) return Response.json({ skipped: true, reason: 'missing entity_id' });

    // Nunca confiar en el payload: releer el registro actual desde la DB.
    const supply = await base44.asServiceRole.entities.Supply.get(entityId);
    if (!supply) return Response.json({ skipped: true, reason: 'supply not found' });

    const nowBelow = isBelowMinimum(supply);

    // Reposición: si volvió sobre el mínimo, limpiar la marca y salir.
    if (!nowBelow) {
      if (supply.low_stock_alerted) {
        await base44.asServiceRole.entities.Supply.update(supply.id, {
          low_stock_alerted: false,
          low_stock_alerted_at: null,
        });
      }
      return Response.json({ skipped: true, reason: 'stock ok' });
    }

    // Ya estaba bajo el mínimo y ya se avisó → el recordatorio diario se encarga.
    if (supply.low_stock_alerted) {
      return Response.json({ skipped: true, reason: 'already alerted' });
    }

    const accessToken = await getSharedSlackToken(base44);
    if (!accessToken) return Response.json({ skipped: true, reason: 'no slack connection' });

    const channelId = await resolveChannelId(accessToken, LOW_STOCK_CHANNEL);
    await postToChannel(accessToken, channelId, singleAlertText(supply));

    await base44.asServiceRole.entities.Supply.update(supply.id, {
      low_stock_alerted: true,
      low_stock_alerted_at: new Date().toISOString(),
    });

    return Response.json({ ok: true, supply: supply.name });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}