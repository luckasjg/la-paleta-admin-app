import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { base44 } from '@/api/base44Client';

/**
 * Carga directa de las ventas de un cierre de caja, sin depender de la lista
 * general. Primero busca por cash_register_id; si el cierre es antiguo y no
 * tiene ventas vinculadas, usa el método legado por rango horario del día.
 */
export async function fetchSalesForRegister(register, registers = []) {
  if (!register?.id) return [];
  const linked = await base44.entities.Sale.filter({ cash_register_id: register.id }, '-sale_date', 2000);
  const linkedValid = (linked || []).filter(s => s.status !== 'voided');
  if (linkedValid.length > 0) return linkedValid;

  const regDate = register.date;
  if (!regDate) return [];
  const dayStart = moment(regDate).startOf('day');
  const dayEnd = moment(regDate).endOf('day');
  const daySales = await base44.entities.Sale.filter(
    { sale_date: { $gte: dayStart.toISOString(), $lte: dayEnd.toISOString() } },
    '-sale_date',
    2000
  );

  const regCreated = register.created_date ? moment(register.created_date) : null;
  const sameDay = registers
    .filter(r => r.date === regDate && r.status === 'cerrada' && r.created_date)
    .sort((a, b) => moment(a.created_date).valueOf() - moment(b.created_date).valueOf());
  const idx = sameDay.findIndex(r => r.id === register.id);
  const prev = idx > 0 ? sameDay[idx - 1] : null;
  const prevCreated = prev?.created_date ? moment(prev.created_date) : null;

  return (daySales || []).filter(s => {
    if (!s.sale_date || s.status === 'voided' || s.cash_register_id) return false;
    if (moment(s.sale_date).format('YYYY-MM-DD') !== regDate) return false;
    if (regCreated && moment(s.sale_date).isAfter(regCreated)) return false;
    if (prevCreated && !moment(s.sale_date).isAfter(prevCreated)) return false;
    return true;
  });
}

export function useRegisterSales(register, registers = []) {
  return useQuery({
    queryKey: ['sales', 'register', register?.id],
    queryFn: () => fetchSalesForRegister(register, registers),
    enabled: Boolean(register?.id),
  });
}