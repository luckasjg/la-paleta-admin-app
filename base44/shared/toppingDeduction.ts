// Descuento de insumos de toppings de un ítem de venta desde la ubicación
// configurada en cada producto (`source_location`, por defecto 'production').
// Marca cada topping como `deducted` para que nunca se descuente dos veces
// y acumula su costo real en `toppings_cost` (COGS).
export async function deductItemToppings(db, item) {
  const units = Array.isArray(item.unit_toppings) ? item.unit_toppings : [];
  const todo = units.flat().filter((t) => t && !t.none && !t.deducted && t.product_id);
  if (!todo.length) return item;

  const productIds = [...new Set(todo.map((t) => t.product_id))];
  const prodRes = await db.Product.filter({ id: { $in: productIds } });
  const products = Array.isArray(prodRes) ? prodRes : prodRes.items;
  const locOf = (p) => (p?.source_location === 'warehouse' ? 'warehouse' : 'production');

  const demand = {}; // supply_id -> { production: number, warehouse: number }
  todo.forEach((t) => {
    const p = products.find((x) => x.id === t.product_id);
    const loc = locOf(p);
    (p?.linked_supplies || []).forEach((ls) => {
      if (ls.supply_id && ls.quantity > 0) {
        if (!demand[ls.supply_id]) demand[ls.supply_id] = { production: 0, warehouse: 0 };
        demand[ls.supply_id][loc] += ls.quantity;
      }
    });
  });

  const supplyIds = Object.keys(demand);
  let cost = 0;
  if (supplyIds.length) {
    const supRes = await db.Supply.filter({ id: { $in: supplyIds } });
    const supplies = Array.isArray(supRes) ? supRes : supRes.items;
    await Promise.all(supplies.map((s) => {
      const byLoc = demand[s.id];
      const totalQty = (byLoc.production || 0) + (byLoc.warehouse || 0);
      cost += (s.cost_per_unit || 0) * totalQty;
      if (s.is_infinite) return null;

      const hasNew = Number.isFinite(s.stock_warehouse) || Number.isFinite(s.stock_production);
      let wh = Number.isFinite(s.stock_warehouse) ? s.stock_warehouse : (hasNew ? 0 : (s.stock_current || 0));
      let pr = Number.isFinite(s.stock_production) ? s.stock_production : 0;

      const effPr = Math.min(pr, byLoc.production || 0);
      const effWh = Math.min(wh, byLoc.warehouse || 0);
      if (!(effPr > 0) && !(effWh > 0)) return null;

      pr -= effPr;
      wh -= effWh;
      return db.Supply.update(s.id, {
        stock_warehouse: wh,
        stock_production: pr,
        stock_current: wh + pr,
      });
    }));
  }

  return {
    ...item,
    unit_toppings: units.map((u) => (u || []).map((t) => {
      if (t.none || t.deducted) return t;
      const p = products.find((x) => x.id === t.product_id);
      const own = (p?.linked_supplies || [])
        .filter((ls) => ls.supply_id && ls.quantity > 0)
        .map((ls) => ({ supply_id: ls.supply_id, quantity: ls.quantity }));
      return { ...t, deducted: true, deducted_location: locOf(p), deducted_supplies: own };
    })),
    toppings_cost: +((item.toppings_cost || 0) + cost).toFixed(4),
  };
}