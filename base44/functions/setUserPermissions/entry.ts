import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

const ACTIONS = ['view', 'edit', 'delete'];

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const me = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!me) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (me.role !== 'admin') return Response.json({ error: 'Solo un administrador puede cambiar permisos' }, { status: 403 });

    const { userId, permissions } = await req.json().catch(() => ({}));
    if (!userId || typeof permissions !== 'object' || permissions === null || Array.isArray(permissions)) {
      return Response.json({ error: 'userId y permissions son requeridos' }, { status: 400 });
    }

    // Normaliza: solo claves de módulo simples con view/edit/delete booleanos.
    const clean = {};
    for (const [key, val] of Object.entries(permissions)) {
      if (!/^[a-z_]{1,40}$/.test(key) || typeof val !== 'object' || val === null) continue;
      const entry = {};
      for (const a of ACTIONS) entry[a] = Boolean(val[a]);
      if (entry.edit || entry.delete) entry.view = true;
      clean[key] = entry;
    }

    await base44.asServiceRole.entities.User.update(userId, { permissions: clean });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}