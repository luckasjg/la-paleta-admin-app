import moment from 'moment';
import { isCreditSale } from '@/lib/creditSales';
import { CASH_METHODS } from '@/lib/receivables';

export const FALLBACK_PAYMENT_LABELS = {
  efectivo: 'Efectivo',
  efectivo_usd: 'Efectivo USD',
  efectivo_ves: 'Efectivo VES',
  pago_movil: 'Pago Móvil',
  pago_movil_b: 'Pago Móvil B',
  punto_venta: 'Tarjeta',
  punto_de_venta_a: 'Punto de Venta A',
  punto_de_venta_b: 'Punto de Venta B',
  zelle: 'Zelle',
  binance: 'Binance',
  mixto: 'Mixto',
  credito: 'Crédito',
  cortesia: 'Cortesía',
};

export function isCashMethod(method) {
  return CASH_METHODS.includes(method) || method === 'efectivo';
}

export function buildPaymentLabelMap(paymentMethods = []) {
  const map = { ...FALLBACK_PAYMENT_LABELS };
  (paymentMethods || []).forEach(m => {
    if (m?.value && m?.label) map[m.value] = m.label;
  });
  return map;
}

export function formatPaymentLabel(method, labelMap = FALLBACK_PAYMENT_LABELS) {
  if (!method) return '—';
  return labelMap[method] || method.replace(/_/g, ' ');
}

export function isCourtesySale(sale) {
  if (!sale || sale.status === 'voided') return false;
  const pays = Array.isArray(sale.payments) ? sale.payments.filter(p => p?.method) : [];
  return sale.payment_method === 'cortesia' || (pays.length === 0 && (sale.total || 0) === 0);
}

/**
 * Devuelve las líneas de pago reales de una venta (no anulada).
 * En ventas mixtas devuelve cada método individual con su monto en USD base.
 */
export function getSalePaymentLines(sale) {
  if (!sale || sale.status === 'voided') return [];
  if (isCreditSale(sale)) {
    return [{ method: 'credito', amountUsd: sale.total || 0, amountVes: 0 }];
  }
  if (isCourtesySale(sale)) {
    return [{ method: 'cortesia', amountUsd: 0, amountVes: 0 }];
  }
  const pays = Array.isArray(sale.payments) ? sale.payments.filter(p => p?.method) : [];
  if (pays.length > 0) {
    return pays.map(p => ({
      method: p.method,
      amountUsd: p.amount_usd_equivalent || 0,
      amountVes: p.amount_ves || 0,
    }));
  }
  const m = sale.payment_method || 'efectivo_usd';
  return [{ method: m, amountUsd: sale.total || 0, amountVes: 0 }];
}

/** true si la venta combinó dos o más métodos distintos. */
export function isMixedSale(sale) {
  if (!sale || sale.status === 'voided') return false;
  const pays = Array.isArray(sale.payments) ? sale.payments.filter(p => p?.method) : [];
  if (pays.length > 0) {
    return new Set(pays.map(p => p.method)).size > 1;
  }
  return sale.payment_method === 'mixto';
}

/**
 * Filtra los abonos de Cuentas por Cobrar que corresponden a una sesión de caja:
 * 1) Todos los vinculados por `cash_register_id === register.id`
 * 2) Más cualquier abono sin `cash_register_id` (legado) cuya `payment_date` caiga
 *    dentro del rango horario del turno (`opened_at`/`created_date` → `closed_at`).
 */
export function getAbonosForRegister(register, abonos = [], allRegisters = []) {
  if (!register || !Array.isArray(abonos) || abonos.length === 0) return [];

  const startRaw = register.opened_at || register.created_date || null;
  const endRaw = register.closed_at || (register.status === 'cerrada' ? register.updated_date || register.created_date : null);

  let start = startRaw ? moment(startRaw) : null;
  const end = endRaw ? moment(endRaw) : null;

  // Fallback para cierres viejos sin opened_at: desde el cierre anterior del mismo día
  if (!register.opened_at && register.date && Array.isArray(allRegisters) && allRegisters.length > 0) {
    const sameDay = allRegisters
      .filter(r => r.date === register.date && r.status === 'cerrada' && (r.closed_at || r.created_date))
      .sort((a, b) => moment(a.closed_at || a.created_date).valueOf() - moment(b.closed_at || b.created_date).valueOf());
    const idx = sameDay.findIndex(r => r.id === register.id);
    if (idx > 0) {
      const prev = sameDay[idx - 1];
      start = moment(prev.closed_at || prev.created_date);
    } else {
      start = moment(register.date).startOf('day');
    }
  }

  return abonos
    .filter(a => {
      if (a.cash_register_id) return a.cash_register_id === register.id;
      const dtRaw = a.payment_date || a.created_date;
      if (!dtRaw) return false;
      const dt = moment(dtRaw);
      if (start && dt.isBefore(start)) return false;
      if (end && dt.isAfter(end)) return false;
      if (!start && !end && register.date) {
        return dt.format('YYYY-MM-DD') === register.date;
      }
      return true;
    })
    .sort((a, b) => moment(a.payment_date || a.created_date).valueOf() - moment(b.payment_date || b.created_date).valueOf());
}

/**
 * Calcula el desglose real por método de pago combinando:
 * - Ventas cobradas del turno (descomponiendo pagos mixtos en sus métodos reales)
 * - Abonos a Cuentas por Cobrar recibidos en el turno
 * - Ventas a crédito y cortesías por separado
 * Además entrega el grupo compuesto `mixto` para filtrar ventas con pago mixto
 * sin duplicar los totales de efectivo y digital.
 */
export function computeClosingMethodAudit(sales = [], abonos = []) {
  const validSales = sales.filter(s => s.status !== 'voided');
  const methods = {}; // method -> { method, salesAmount, salesCount, abonosAmount, abonosCount, totalAmount, isCash, isCredit, isCourtesy }

  const ensure = (method) => {
    if (!methods[method]) {
      methods[method] = {
        method,
        salesAmount: 0,
        salesCount: 0,
        abonosAmount: 0,
        abonosCount: 0,
        totalAmount: 0,
        isCash: isCashMethod(method),
        isCredit: method === 'credito',
        isCourtesy: method === 'cortesia',
      };
    }
    return methods[method];
  };

  let mixedCount = 0;
  let mixedTotal = 0;

  validSales.forEach(s => {
    if (isMixedSale(s)) {
      mixedCount += 1;
      mixedTotal += s.total || 0;
    }
    const lines = getSalePaymentLines(s);
    const seen = new Set();
    lines.forEach(l => {
      const entry = ensure(l.method);
      entry.salesAmount += l.amountUsd || 0;
      entry.totalAmount += l.amountUsd || 0;
      if (!seen.has(l.method)) {
        entry.salesCount += 1;
        seen.add(l.method);
      }
    });
  });

  (abonos || []).forEach(a => {
    const m = a.method || 'efectivo_usd';
    const amt = a.amount_usd_equivalent || 0;
    const entry = ensure(m);
    entry.abonosAmount += amt;
    entry.abonosCount += 1;
    entry.totalAmount += amt;
  });

  const entries = Object.values(methods);
  const cashInTotal = entries
    .filter(e => e.isCash)
    .reduce((sum, e) => sum + e.totalAmount, 0);
  const digitalTotal = entries
    .filter(e => !e.isCash && !e.isCredit && !e.isCourtesy && e.method !== 'mixto')
    .reduce((sum, e) => sum + e.totalAmount, 0);
  const abonosCash = (abonos || [])
    .filter(a => isCashMethod(a.method))
    .reduce((sum, a) => sum + (a.amount_usd_equivalent || 0), 0);
  const abonosDigital = (abonos || [])
    .filter(a => !isCashMethod(a.method))
    .reduce((sum, a) => sum + (a.amount_usd_equivalent || 0), 0);
  const abonosTotal = abonosCash + abonosDigital;

  return {
    methods,
    entries,
    mixed: { count: mixedCount, total: mixedTotal },
    cashInTotal,
    digitalTotal,
    abonosCash,
    abonosDigital,
    abonosTotal,
  };
}

export function saleMatchesMethodFilter(sale, selectedMethod) {
  if (!selectedMethod || selectedMethod === 'all') return true;
  if (sale.status === 'voided') return false;
  if (selectedMethod === 'mixto') return isMixedSale(sale);
  if (selectedMethod === 'credito') return isCreditSale(sale);
  if (selectedMethod === 'cortesia') return isCourtesySale(sale);
  const lines = getSalePaymentLines(sale);
  return lines.some(l => l.method === selectedMethod);
}

export function abonoMatchesMethodFilter(abono, selectedMethod) {
  if (!selectedMethod || selectedMethod === 'all') return true;
  if (selectedMethod === 'mixto' || selectedMethod === 'credito' || selectedMethod === 'cortesia') return false;
  return abono.method === selectedMethod;
}

/**
 * Monto de una venta atribuible al filtro activo:
 * - Para 'all', 'mixto', 'credito': s.total
 * - Para un método individual: suma de los pagos de esa venta hechos con ese método
 *   (crucial para ventas mixtas).
 */
export function getSaleAmountForFilter(sale, selectedMethod) {
  if (!sale || sale.status === 'voided') return 0;
  if (!selectedMethod || selectedMethod === 'all' || selectedMethod === 'mixto' || selectedMethod === 'credito') {
    return sale.total || 0;
  }
  if (selectedMethod === 'cortesia') return 0;
  return getSalePaymentLines(sale)
    .filter(l => l.method === selectedMethod)
    .reduce((sum, l) => sum + (l.amountUsd || 0), 0);
}
