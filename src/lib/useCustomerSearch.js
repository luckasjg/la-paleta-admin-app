import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Búsqueda de clientes en el servidor (nombre, teléfono o cédula).
 * Evita cargar toda la lista, que deja fuera clientes cuando hay muchos registrados.
 */
export function useCustomerSearch(enabled) {
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setTerm(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const { data: customers = [], isFetching } = useQuery({
    queryKey: ['customer_search', term],
    enabled,
    queryFn: async () => {
      const rx = { $regex: escapeRegex(term), $options: 'i' };
      const query = term
        ? { $or: [{ full_name: rx }, { phone: rx }, { cedula: rx }] }
        : {};
      return (await base44.entities.Customer.filter(query, { sort: 'full_name', limit: 50 })).items;
    },
  });

  return { search, setSearch, customers, isFetching };
}