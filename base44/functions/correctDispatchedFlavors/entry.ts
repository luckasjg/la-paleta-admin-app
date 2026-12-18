import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

// Corrige (solo admin) los sabores de un ítem ya servido: devuelve los gramos
// a las bandejas anteriores y los descuenta de las nuevas.
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Solo administradores' }, { status: 403 });

    const { sale_id, item_index, units } = await req.json().catch(() => ({}));
    if (!sale_id || !Number.isInteger(item_index) || !Array.isArray(units)) {
      return Response.json({ error: 'Datos inválidos' }, { status: 400 });
    }

    const db = base44.asServiceRole.entities;
    const sale = await db.Sale.get(sale_id).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
    if (!sale) return Response.json({ error: 'Venta no encontrada' }, { status: 404 });
    if (sale.status !== 'completed') return Response.json({ error: 'La venta fue anulada' }, { status: 400 });

    const items = [...(sale.items || [])];
    const item = items[item_index];
    if (!item || item.pending_dispatch || !item.flavors?.length) {
      return Response.json({ error: 'Este ítem no tiene sabores servidos' }, { status: 400 });
    }
    const qty = item.quantity || 1;
    if (units.length !== qty || units.some((u) => !Array.isArray(u) || u.length === 0 || u.length > 5)) {
      return Response.json({ error: 'Cada unidad necesita entre 1 y 5 sabores' }, { status: 400 });
    }

    const newIds = [...new Set(units.flat())];
    const oldIds = [...new Set(item.flavors.map((f) => f.tray_id).filter(Boolean))];
    const res = await db.Tray.filter({ id: { $in: [...new Set([...newIds, ...oldIds])] } });
    const trays = Array.isArray(res) ? res : res.items;
    const byId = Object.fromEntries(trays.map((t) => [t.id, t]));
    const missing = newIds.find((id) => !byId[id]);
    if (missing) return Response.json({ error: 'Bandeja no encontrada' }, { status: 400 });
    const blocked = newIds.map((id) => byId[id]).find((t) => t.status !== 'activa');
    if (blocked) return Response.json({ error: `La bandeja "${blocked.recipe_name}" no está activa` }, { status: 400 });

    // Delta de gramos por bandeja: + devuelve, − descuenta
    const delta = {};
    item.flavors.forEach((f) => { if (f.tray_id) delta[f.tray_id] = (delta[f.tray_id] || 0) + (f.grams || 0); });
    const gramsPerUnit = item.grams || 80;
    const unitFlavors = units.map((ids) => {
      const g = +(gramsPerUnit / ids.length).toFixed(2);
      return ids.map((id) => {
        delta[id] = (delta[id] || 0) - g;
        return { tray_id: id, recipe_name: byId[id].recipe_name, grams: g };
      });
    });
    const totals = {};
    unitFlavors.flat().forEach((f) => { totals[f.tray_id] = (totals[f.tray_id] || 0) + f.grams; });
    const flavors = Object.entries(totals).map(([id, grams]) => ({ tray_id: id, recipe_name: byId[id].recipe_name, grams: +grams.toFixed(2) }));

    items[item_index] = {
      ...item,
      flavors,
      unit_flavors: unitFlavors,
      tray_id: unitFlavors[0][0].tray_id,
      flavor: qty > 1
        ? unitFlavors.map((u) => u.map((f) => f.recipe_name).join(' + ')).join(' | ')
        : unitFlavors[0].map((f) => f.recipe_name).join(' + '),
    };
    await db.Sale.update(sale.id, { items });

    await Promise.all(Object.entries(delta).filter(([id, d]) => byId[id] && Math.abs(d) > 0.001).map(([id, d]) => {
      const tray = byId[id];
      const remaining = +((tray.remaining_grams || 0) + d).toFixed(2);
      const update = { remaining_grams: remaining };
      if (tray.status === 'activa' && remaining <= 0) {
        Object.assign(update, { status: 'agotada', in_vitrine: false, closed_at: new Date().toISOString() });
      }
      return db.Tray.update(id, update);
    }));

    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}