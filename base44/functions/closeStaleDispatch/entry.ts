import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';

/**
 * Cierra manualmente un ticket atrasado en Despacho SIN descontar inventario
 * (ni Tray ni Supply), sin escribir InventoryAdjustment y sin crear recargos
 * PremiumSurchargeCharge. Exclusivo para administradores.
 */
export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e: any) => (e?.status === 401 ? null : Promise.reject(e)));
    if (!user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (user.role !== 'admin') {
      return Response.json(
        { error: 'Forbidden: solo administradores pueden cerrar tickets sin descontar' },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const saleId = String(body?.sale_id || '').trim();
    const reason = String(body?.reason || '').trim().slice(0, 300);

    if (!saleId) {
      return Response.json({ error: 'sale_id es requerido' }, { status: 400 });
    }

    const db = base44.asServiceRole.entities;
    const sale = await db.Sale.get(saleId).catch((e: any) => (e?.status === 404 ? null : Promise.reject(e)));
    if (!sale) {
      return Response.json({ error: 'Venta no encontrada' }, { status: 404 });
    }
    if (sale.status === 'voided' || sale.status !== 'completed') {
      return Response.json({ error: 'La venta fue anulada o cancelada' }, { status: 409 });
    }
    if (sale.dispatch_status !== 'pendiente') {
      return Response.json({ error: 'Este ticket ya no está pendiente de despacho' }, { status: 409 });
    }

    const updatedItems = (Array.isArray(sale.items) ? sale.items : []).map((item: any) => {
      if (!item || typeof item !== 'object') return item;
      const patch: Record<string, any> = {};
      if (item.pending_dispatch === true) patch.pending_dispatch = false;
      if (item.pending_toppings === true) {
        patch.pending_toppings = false;
        patch.pending_included_toppings = 0;
      }
      return Object.keys(patch).length > 0 ? { ...item, ...patch } : item;
    });

    const dispatchedAt = new Date().toISOString();
    const closedBy = String(user.full_name || user.email || user.id || '').trim();

    // Actualiza ÚNICAMENTE la venta; preserva intactos sale_date y cash_register_id.
    // NO toca Tray, Supply, InventoryAdjustment ni crea PremiumSurchargeCharge.
    await db.Sale.update(sale.id, {
      items: updatedItems,
      dispatch_status: 'despachado',
      dispatched_at: dispatchedAt,
      closed_without_deduction: true,
      closed_without_deduction_by: closedBy,
      closed_without_deduction_reason: reason,
    });

    return Response.json({
      ok: true,
      sale_id: sale.id,
      dispatch_status: 'despachado',
      dispatched_at: dispatchedAt,
      closed_without_deduction: true,
      closed_without_deduction_by: closedBy,
      closed_without_deduction_reason: reason,
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || 'Error interno' }, { status: 500 });
  }
}
