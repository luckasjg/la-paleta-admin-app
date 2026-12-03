import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * Lista los preparados para el módulo Preparados.
 * Admin y gerente: acceso directo. Usuarios con rol "user": sólo si un admin
 * les habilitó "Preparados → ver" en su matriz de permisos.
 */
export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const perms = user.permissions || user.data?.permissions || {};
    const allowed = user.role === 'admin' || user.role === 'gerente' || perms?.preparados?.view === true;
    if (!allowed) return Response.json({ error: 'Forbidden' }, { status: 403 });

    const items = await base44.asServiceRole.entities.Preparation.list('-created_date', 500);
    return Response.json({ items });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}