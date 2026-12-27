import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ShoppingCart, Plus, Minus, Trash2, Gift, AlertTriangle, Coffee, GlassWater, Printer, Pause, BaggageClaim, HandCoins } from 'lucide-react';
import { toast } from 'sonner';
import moment from 'moment';
import { useExchangeRate, formatUSD, formatVES, formatEUR, EUR_PER_USD } from '@/lib/useExchangeRate';
import { useCurrencySymbol } from '@/lib/useCurrencySymbol';
import RateBadge from '@/components/pos/RateBadge';
import MixedPaymentDialog from '@/components/pos/MixedPaymentDialog';
import { depositSalePaymentsToWallets, withdrawChangeTramos } from '@/lib/walletHelpers';
import { isDigitalMethod, aggregateChangeFields } from '@/lib/changeTramos';
import SearchableCombobox from '@/components/shared/SearchableCombobox';
import { buildStockDelta, getStockAt } from '@/lib/stockHelpers';
import { applyCategoryOrder } from '@/lib/categoryOrder';
import RegisterOpenGate from '@/components/pos/RegisterOpenGate';
import PosTabs from '@/components/pos/PosTabs';
import RefundQueue from '@/components/pos/RefundQueue';
import OrderTicket from '@/components/pos/OrderTicket';
import CustomerIdentifyGate from '@/components/pos/CustomerIdentifyGate';
import SaleCustomerBar from '@/components/pos/SaleCustomerBar';
import { touchRecentCustomer } from '@/lib/recentCustomers';
import LoyaltyBenefitAlert from '@/components/pos/LoyaltyBenefitAlert';
import CustomerCouponsAlert from '@/components/pos/CustomerCouponsAlert';
import PrintRelayBadge from '@/components/pos/PrintRelayBadge';
import PremiumChargesPanel from '@/components/pos/PremiumChargesPanel';
import { printComanda, usePrintRelay } from '@/lib/printRelay';
import { getActiveSession, setActiveSession, clearActiveSession } from '@/lib/cashSession';
import { getPendingOrder, clearPendingOrder, buildCartFromOrder } from '@/lib/posHandoff';
import { getUnitFlavors, unitsLabel } from '@/lib/unitFlavors';
import CartUnitFlavors from '@/components/pos/CartUnitFlavors';
import CartUnitToppings from '@/components/pos/CartUnitToppings';
import ToppingsDialog from '@/components/pos/ToppingsDialog';
import PromoSummary from '@/components/pos/PromoSummary';
import VesselChoiceDialog from '@/components/pos/VesselChoiceDialog';
import StockWarningsPanel from '@/components/pos/StockWarningsPanel';
import {
  hasToppings, toppingFields, resizeToppings, withToppings, getUnitToppings,
  toppingsExtraTotal, allowedToppings, deductToppings,
} from '@/lib/toppings';
import { applyPromotions, promosTouchingCart } from '@/lib/promotions';
import { applyLoyaltyBenefit } from '@/lib/loyaltyBenefit';
import ResumeConfirmDialog from '@/components/pos/ResumeConfirmDialog';
import { usePosDraft, clearPosDraft } from '@/lib/usePosDraft';
import { useHeldOrders } from '@/lib/useHeldOrders';
import HoldOrderDialog from '@/components/pos/HoldOrderDialog';
import HeldOrdersDialog from '@/components/pos/HeldOrdersDialog';
import CreditSaleDialog from '@/components/receivables/CreditSaleDialog';
import ReceivablesPanel from '@/components/receivables/ReceivablesPanel';
import { aggregateTrayDemand } from '@/lib/trayDeduction';
import StaffBenefitSelector from '@/components/pos/StaffBenefitSelector';
import ResidualWatcher from '@/components/auditor/ResidualWatcher';
import { getStaffBonusBalance, applyStaffBonus, recordStaffBonusConsumption } from '@/lib/staffBonus';
import {
  splitGramsEqually,
  traySurchargePerGram as traySurchargePerGramShared,
  computeFlavorSurcharge as computeFlavorSurchargeShared,
} from '@/lib/flavorSurcharge';

export default function POS() {
  const [cart, setCart] = useState([]);
  const [saleCustomer, setSaleCustomer] = useState(null);
  const [bonusStaff, setBonusStaff] = useState(null);
  const { data: bonusBalance } = useQuery({
    queryKey: ['staff_bonus_balance', bonusStaff?.id],
    enabled: !!bonusStaff,
    queryFn: () => getStaffBonusBalance(bonusStaff),
  });
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [flavorDialog, setFlavorDialog] = useState(null);
  const [editingIndex, setEditingIndex] = useState(null);
  const [editingUnit, setEditingUnit] = useState(0);
  const [selectedFlavors, setSelectedFlavors] = useState([]);
  // Toppings de una unidad en edición: { index, unit, name, qty, included, current }
  const [toppingTarget, setToppingTarget] = useState(null);
  // Promociones quitadas manualmente en esta venta
  const [disabledPromos, setDisabledPromos] = useState([]);
  const [loyaltyBenefit, setLoyaltyBenefit] = useState(null);
  const [payDialog, setPayDialog] = useState(false);
  // Pestañas del POS: cobro de ventas y cola de devoluciones por pago móvil.
  const [posTab, setPosTab] = useState('vender');
  const [creditDialog, setCreditDialog] = useState(false);
  // Diálogo para elegir Taza (cerámica) vs Vaso (desechable) — sólo en productos con vessel_optional
  const [vesselDialog, setVesselDialog] = useState(null);
  // Origen de Materia Prima para esta venta (aplica a toda la orden).
  // Fijo en Laboratorio de Producción (el selector se quitó del panel).
  const sourceLocation = 'production';
  const setSourceLocation = () => {};
  // Tasas centrales del BCV: el precio base sigue en USD y el cobro se hace en EUR.
  const {
    eurVes, isManual, lastFetch,
  } = useExchangeRate();
  // Paridad fija del negocio: 1 USD de precio base = 1 EUR cobrado.
  const toEur = (usdAmount) => (usdAmount || 0) * EUR_PER_USD;
  const { symbol: currency } = useCurrencySymbol();
  // Relay de impresión local (si corre en este equipo, la comanda sale sin diálogo)
  const { available: relayAvailable, checking: relayChecking } = usePrintRelay();
  const qc = useQueryClient();

  // ── Sesión de caja activa (obligatoria para vender) ──────────────────────
  // Verificamos contra el servidor que exista una CashRegister 'abierta'.
  // Si la del localStorage ya no existe/cerró, la limpiamos.
  const { data: activeSession, isLoading: loadingSession } = useQuery({
    queryKey: ['active_cash_session'],
    queryFn: async () => {
      const local = getActiveSession();
      if (local?.id) {
        // Validar contra el servidor
        try {
          const rec = await base44.entities.CashRegister.filter({ id: local.id });
          const found = Array.isArray(rec) ? rec[0] : rec;
          if (found && found.status === 'abierta') return local;
        } catch { /* fallthrough */ }
        clearActiveSession();
      }
      // Buscar cualquier sesión abierta (por si fue abierta en otro dispositivo)
      const open = await base44.entities.CashRegister.filter({ status: 'abierta' });
      if (Array.isArray(open) && open.length > 0) {
        const s = open[0];
        const session = {
          id: s.id,
          staff_id: s.staff_id,
          staff_name: s.staff_name,
          shift: s.shift,
          date: s.date,
          opened_at: s.opened_at,
        };
        setActiveSession(session);
        return session;
      }
      return null;
    },
    staleTime: 30 * 1000,
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => base44.entities.Product.list(),
  });

  const { data: rawTrays = [] } = useQuery({
    queryKey: ['trays', 'active'],
    queryFn: () => base44.entities.Tray.filter({ status: 'activa' }),
  });
  // Excluye estrictamente bandejas suspendidas, desechadas o agotadas.
  const trays = rawTrays.filter(t => t.status === 'activa');

  const { data: recipes = [] } = useQuery({
    queryKey: ['recipes'],
    queryFn: () => base44.entities.Recipe.list(),
  });

  const { data: supplies = [] } = useQuery({
    queryKey: ['supplies'],
    queryFn: () => base44.entities.Supply.list(),
  });

  const { data: wallets = [] } = useQuery({
    queryKey: ['wallets'],
    queryFn: () => base44.entities.Wallet.list(),
  });

  const { data: promotions = [] } = useQuery({
    queryKey: ['promotions', 'active'],
    queryFn: () => base44.entities.Promotion.filter({ active: true }),
  });

  // Devoluciones por pago móvil aún no enviadas — alimenta el badge de la pestaña.
  const { data: pendingRefunds = [] } = useQuery({
    queryKey: ['refund_requests', 'pendiente'],
    queryFn: () => base44.entities.RefundRequest.filter({ status: 'pendiente' }, 'created_date'),
  });
  const pendingRefundsCount = pendingRefunds.length;

  // ── Pedido del menú móvil enviado al POS para cobrar ─────────────────────
  const [linkedOrder, setLinkedOrder] = useState(null);
  useEffect(() => {
    if (products.length === 0) return;
    const pending = getPendingOrder();
    if (!pending) return;
    clearPendingOrder();
    setCart(buildCartFromOrder(pending, products));
    setLinkedOrder(pending);
    if (pending.customer_id) {
      base44.entities.Customer.filter({ id: pending.customer_id }).then((r) => {
        const c = Array.isArray(r) ? r[0] : r?.items?.[0];
        if (c) setSaleCustomer(c);
      });
    }
    toast.success(`Pedido ${pending.order_number || ''} cargado en el carrito`);
  }, [products]);

  // ── Borrador de la venta en curso ────────────────────────────────────────
  // Conserva el carrito, el origen de insumos y el pedido vinculado en el
  // dispositivo, para que cambiar de departamento no borre la venta a medias.
  const { restored, dismissRestored } = usePosDraft(
    { cart, sourceLocation, linkedOrder },
    { setCart, setSourceLocation, setLinkedOrder }
  );

  // ── Pedidos en espera ────────────────────────────────────────────────────
  const { heldOrders, nextTurn, hold, discard } = useHeldOrders();
  const [holdDialog, setHoldDialog] = useState(false);
  const [heldListDialog, setHeldListDialog] = useState(false);
  // Pedido pendiente de reanudar mientras se confirma sobrescribir el carrito.
  const [pendingResume, setPendingResume] = useState(null);
  // Aviso cuando el pedido reanudado se armó en otra sesión de caja.
  const [resumedFromOtherSession, setResumedFromOtherSession] = useState(null);

  const confirmHold = (name) => {
    hold({
      name,
      cart,
      sourceLocation,
      linkedOrder,
      total_snapshot: toEur(cart.reduce((s, i) => s + i.subtotal, 0)),
      eur_ves: eurVes,
      cash_register_id: activeSession?.id || null,
      staff_name: activeSession?.staff_name || '',
      customer: saleCustomer && !saleCustomer.none ? {
        customer_id: saleCustomer.id, customer_name: saleCustomer.full_name,
        customer_cedula: saleCustomer.cedula, customer_phone: saleCustomer.phone,
      } : null,
    });
    touchRecentCustomer(saleCustomer, activeSession?.id);
    setCart([]);
    setLinkedOrder(null);
    setSaleCustomer(null);
    clearPosDraft();
    setHoldDialog(false);
    toast.success(`Pedido guardado en espera (turno #${nextTurn})`);
  };

  const applyResume = (order) => {
    setCart(order.cart || []);
    setSourceLocation(order.sourceLocation || 'production');
    setLinkedOrder(order.linkedOrder || null);
    const hc = order.customer;
    setSaleCustomer(hc?.customer_id
      ? { id: hc.customer_id, full_name: hc.customer_name, cedula: hc.customer_cedula, phone: hc.customer_phone }
      : { none: true });
    if (hc?.customer_id) {
      base44.entities.Customer.filter({ id: hc.customer_id }).then((r) => { if (r[0]) setSaleCustomer(r[0]); });
    }
    discard(order.id);
    setHeldListDialog(false);
    setPendingResume(null);
    if (order.cash_register_id && order.cash_register_id !== activeSession?.id) {
      setResumedFromOtherSession(order);
    } else {
      setResumedFromOtherSession(null);
    }
    toast.success(`Turno #${order.turn} reanudado`);
  };

  const requestResume = (order) => {
    if (cart.length > 0) setPendingResume(order);
    else applyResume(order);
  };

  const activeProducts = products.filter(p => p.is_active !== false);

  // Build dynamic categories from active products. El orden por defecto se
  // mantiene como fallback; si el usuario reordena en /productos, se respeta
  // esa preferencia (persistida en localStorage).
  const categoryOrder = ['helado', 'cafe', 'merengada', 'adicional', 'otro'];
  const allCats = [...new Set(activeProducts.map(p => p.category).filter(Boolean))];
  const baseCategories = [
    ...categoryOrder.filter(c => allCats.includes(c)),
    ...allCats.filter(c => !categoryOrder.includes(c)),
  ];
  const categories = applyCategoryOrder(baseCategories);

  const activeCat = selectedCategory || categories[0] || 'helado';
  const filteredProducts = activeProducts
    .filter(p => p.category === activeCat)
    .sort((a, b) => {
      const oa = a.sort_order ?? 99;
      const ob = b.sort_order ?? 99;
      if (oa !== ob) return oa - ob;
      return (a.name || '').localeCompare(b.name || '');
    });

  // A product needs flavor selection if explicitly flagged OR if it's a helado (legacy default)
  const productNeedsFlavor = (p) => p.requires_flavor === true || p.category === 'helado';
  const productMaxFlavors = (p) => Math.max(1, p.max_flavors || p.flavor_count || 1);


  const pushSimpleProductToCart = (product, vessel = null) => {
    setCart(prev => {
      const existing = prev.find(i =>
        i.product_id === product.id && !i.tray_id && !i.is_courtesy && (i.vessel || null) === vessel
      );
      if (existing) {
        return prev.map(i => {
          if (i !== existing) return i;
          if (hasToppings(i)) return repriceSimple(resizeToppings({ ...i, quantity: i.quantity + 1 }, i.quantity + 1));
          return { ...i, quantity: i.quantity + 1, subtotal: (i.quantity + 1) * i.unit_price };
        });
      }
      return [...prev, resizeToppings({
        ...toppingFields(product),
        ...(product.included_toppings_count > 0 ? { base_price: product.price } : {}),
        product_id: product.id,
        product_name: product.name,
        category: product.category,
        recipe_id: product.recipe_id,
        utensil_supply_id: product.utensil_supply_id || '',
        linked_supplies: Array.isArray(product.linked_supplies) ? product.linked_supplies : [],
        source_location: product.source_location === 'warehouse' ? 'warehouse' : 'production',
        grams: product.grams_per_serving || 0,
        quantity: 1,
        unit_price: product.price,
        subtotal: product.price,
        is_courtesy: false,
        vessel, // 'taza' | 'vaso' | null
      }, 1)];
    });
  };

  // Precio de un ítem sin sabores: base × cantidad + toppings extra cobrados.
  const repriceSimple = (it) => {
    const qty = it.quantity || 1;
    const full = qty * (it.base_price ?? it.unit_price) + toppingsExtraTotal(it);
    return { ...it, unit_price: +(full / qty).toFixed(4), subtotal: it.is_courtesy ? 0 : +full.toFixed(2) };
  };

  const openToppings = (index, unit = 0) => {
    const item = cart[index];
    if (!item) return;
    setToppingTarget({
      index, unit, name: item.product_name, qty: item.quantity || 1,
      included: item.included_toppings_count || 0,
      allowed: item.allowed_topping_ids || [],
      current: getUnitToppings(item)[unit] || [],
    });
  };

  const saveUnitToppings = (list) => {
    const { index, unit } = toppingTarget;
    setCart(prev => prev.map((it, i) => {
      if (i !== index) return it;
      const units = getUnitToppings(it);
      units[unit] = list;
      const next = withToppings(it, units);
      return it.pending_dispatch ? applyUnits(next, getUnitFlavors(next)) : repriceSimple(next);
    }));
    setToppingTarget(null);
  };

  // Abre el selector de sabores para un ítem pendiente ya en el carrito.
  const openFlavorsForItem = (index, unit = 0) => {
    const item = cart[index];
    const product = products.find(p => p.id === item?.product_id);
    if (!product) return;
    const totalGrams = product.grams_per_serving || 80;
    const portions = splitGramsEqually(totalGrams, productMaxFlavors(product));
    setEditingIndex(index);
    setEditingUnit(unit);
    setFlavorDialog(product);
    const current = getUnitFlavors(item)[unit] || [];
    if (current.length) {
      const chosen = current.map(f => ({ tray_id: f.tray_id, grams: f.grams }));
      const rest = totalGrams - chosen.reduce((s, f) => s + (parseFloat(f.grams) || 0), 0);
      setSelectedFlavors(rest > 0 ? [...chosen, { tray_id: '', grams: rest }] : chosen);
    } else {
      setSelectedFlavors(portions.map(g => ({ tray_id: '', grams: g })));
    }
  };

  const addToCart = (product) => {
    if (productNeedsFlavor(product)) {
      // Entra directo al carrito sin sabores; el heladero despacha en vitrina.
      setCart(prev => [...prev, resizeToppings({
        ...toppingFields(product),
        product_id: product.id,
        product_name: product.name,
        category: product.category,
        recipe_id: product.recipe_id,
        flavors: [],
        pending_dispatch: true,
        utensil_supply_id: product.utensil_supply_id || '',
        linked_supplies: Array.isArray(product.linked_supplies) ? product.linked_supplies : [],
        source_location: product.source_location === 'warehouse' ? 'warehouse' : 'production',
        grams: product.grams_per_serving || 80,
        quantity: 1,
        base_price: product.price,
        flavor_surcharge: 0,
        unit_price: product.price,
        subtotal: product.price,
        is_courtesy: false,
      }, 1)]);
    } else if (product.vessel_optional) {
      // Pide elección de recipiente antes de añadir
      setVesselDialog(product);
    } else {
      pushSimpleProductToCart(product);
    }
  };

  const confirmVesselChoice = (vessel) => {
    if (!vesselDialog) return;
    pushSimpleProductToCart(vesselDialog, vessel);
    setVesselDialog(null);
  };

  const targetGrams = flavorDialog?.grams_per_serving || 80;
  const maxFlavors = flavorDialog ? productMaxFlavors(flavorDialog) : 1;
  const totalFlavorGrams = selectedFlavors.reduce((s, f) => s + (parseFloat(f.grams) || 0), 0);
  const flavorGramsOk = Math.abs(totalFlavorGrams - targetGrams) <= 1;
  // Basta con un sabor (ej. el premium); el resto se elige en Despacho.
  const allFlavorsFilled = selectedFlavors.some(f => f.tray_id);
  const pendingSlots = selectedFlavors.filter(f => !f.tray_id).length;

  // Adding/removing a slot re-divides grams equally so the cashier never has to do the math.
  const addFlavorSlot = () => {
    if (selectedFlavors.length >= maxFlavors) return;
    const n = selectedFlavors.length + 1;
    const portions = splitGramsEqually(targetGrams, n);
    setSelectedFlavors(prev => prev.map((f, i) => ({ ...f, grams: portions[i] })).concat([{ tray_id: '', grams: portions[n - 1] }]));
  };

  const removeFlavorSlot = (idx) => {
    setSelectedFlavors(prev => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0) return next;
      const portions = splitGramsEqually(targetGrams, next.length);
      return next.map((f, i) => ({ ...f, grams: portions[i] }));
    });
  };

  const updateFlavorSlot = (idx, field, value) => {
    setSelectedFlavors(prev => prev.map((f, i) => i === idx ? { ...f, [field]: value } : f));
  };

  // Lógica compartida con el menú móvil (@/lib/flavorSurcharge)
  const traySurchargePerGram = (trayId) => traySurchargePerGramShared(trayId, trays, recipes);
  const computeFlavorSurcharge = (flavors) => computeFlavorSurchargeShared(flavors, trays, recipes);

  const previewSurcharge = flavorDialog ? computeFlavorSurcharge(selectedFlavors) : 0;

  // Recalcula un helado a partir de sus sabores por unidad: cada unidad lleva
  // su propio recargo; el precio unitario es el promedio para que
  // cantidad × precio siga dando el total exacto.
  const applyUnits = (rawItem, units, incomplete = false) => {
    const qty = units.length;
    const item = resizeToppings(rawItem, qty);
    const base = item.base_price ?? item.unit_price;
    const surcharges = units.map(u => +computeFlavorSurcharge(u).toFixed(2));
    const totalSurcharge = surcharges.reduce((s, x) => s + x, 0);
    const full = qty * base + totalSurcharge + toppingsExtraTotal(item);
    const label = unitsLabel(units);
    const pendingUnit = qty === 1 && incomplete;
    return {
      ...item,
      quantity: qty,
      unit_flavors: units,
      unit_surcharges: surcharges,
      flavors: units[0],
      flavor: label ? label + (pendingUnit ? ' + por elegir en vitrina' : '') : undefined,
      tray_id: units[0][0]?.tray_id,
      flavor_surcharge: +(totalSurcharge / qty).toFixed(4),
      unit_price: +(full / qty).toFixed(4),
      subtotal: item.is_courtesy ? 0 : +full.toFixed(2),
    };
  };

  const copyFirstUnit = (index) => {
    setCart(prev => prev.map((it, i) => {
      if (i !== index) return it;
      const units = getUnitFlavors(it);
      return applyUnits(it, units.map(() => units[0].map(f => ({ ...f }))));
    }));
  };

  const addIceCreamToCart = () => {
    if (!flavorDialog || !allFlavorsFilled) return;
    const product = flavorDialog;
    const chosen = selectedFlavors.filter(f => f.tray_id);
    const flavorLabel = chosen.map(f => {
      const tray = trays.find(t => t.id === f.tray_id);
      return tray ? tray.recipe_name : '';
    }).join(' + ') + (chosen.length < selectedFlavors.length ? ' + por elegir en vitrina' : '');

    const surcharge = computeFlavorSurcharge(selectedFlavors);
    const finalPrice = +(product.price + surcharge).toFixed(2);

    const newItem = {
      ...toppingFields(product),
      product_id: product.id,
      product_name: product.name,
      category: product.category,
      recipe_id: product.recipe_id,
      pending_dispatch: true,
      flavor: flavorLabel,
      flavors: chosen.map(f => {
        const tray = trays.find(t => t.id === f.tray_id);
        return { tray_id: f.tray_id, recipe_name: tray?.recipe_name || '', grams: parseFloat(f.grams) || 0 };
      }),
      tray_id: chosen[0].tray_id,
      utensil_supply_id: product.utensil_supply_id || '',
      linked_supplies: Array.isArray(product.linked_supplies) ? product.linked_supplies : [],
      source_location: product.source_location === 'warehouse' ? 'warehouse' : 'production',
      grams: targetGrams,
      quantity: 1,
      base_price: product.price,
      flavor_surcharge: +surcharge.toFixed(2),
      unit_price: finalPrice,
      subtotal: finalPrice,
      is_courtesy: false,
    };
    setCart(prev => {
      if (editingIndex != null && prev[editingIndex]) {
        return prev.map((it, i) => {
          if (i !== editingIndex) return it;
          const units = getUnitFlavors(it);
          units[editingUnit] = newItem.flavors;
          return applyUnits({ ...it, base_price: product.price }, units, chosen.length < selectedFlavors.length);
        });
      }
      return [...prev, resizeToppings({ ...newItem, unit_flavors: [newItem.flavors], unit_surcharges: [newItem.flavor_surcharge] }, 1)];
    });

    setEditingIndex(null);
    setEditingUnit(0);
    setFlavorDialog(null);
    setSelectedFlavors([]);
  };

  const updateQty = (index, delta) => {
    // Helados: cada unidad conserva sus sabores; + añade una unidad vacía al final, − quita la última.
    const target = cart[index];
    if (target?.pending_dispatch) {
      const newQty = (target.quantity || 1) + delta;
      setCart(prev => newQty <= 0
        ? prev.filter((_, i) => i !== index)
        : prev.map((it, i) => (i === index ? applyUnits(it, getUnitFlavors(it, newQty)) : it)));
      return;
    }
    setCart(prev => prev.map((item, i) => {
      if (i !== index) return item;
      const newQty = Math.max(0, item.quantity + delta);
      if (newQty === 0) return null;
      if (hasToppings(item)) return repriceSimple(resizeToppings({ ...item, quantity: newQty }, newQty));
      const price = item.is_courtesy ? 0 : item.unit_price;
      return { ...item, quantity: newQty, subtotal: newQty * price };
    }).filter(Boolean));
  };

  const removeItem = (index) => {
    setCart(prev => prev.filter((_, i) => i !== index));
  };

  const toggleCourtesy = (index) => {
    setCart(prev => prev.map((item, i) => {
      if (i !== index) return item;
      const newIsCourtesy = !item.is_courtesy;
      return {
        ...item,
        is_courtesy: newIsCourtesy,
        subtotal: newIsCourtesy ? 0 : item.quantity * item.unit_price,
      };
    }));
  };

  // Promociones: se evalúan sobre el precio ya ajustado por el bono del colaborador.
  const promo = applyPromotions(applyStaffBonus(cart, bonusStaff, bonusBalance), promotions, disabledPromos);
  const loyalty = applyLoyaltyBenefit(promo.items, loyaltyBenefit);
  const pricedCart = loyalty.items;
  useEffect(() => { setLoyaltyBenefit(null); }, [saleCustomer?.id]);
  const removedPromos = promosTouchingCart(cart, promotions).filter(p => disabledPromos.includes(p.id));
  const total = +pricedCart.reduce((sum, i) => sum + i.subtotal, 0).toFixed(2);
  // Orden totalmente gratuita (todos los ítems marcados como cortesía)
  const isCourtesyOrder = cart.length > 0 && total === 0 && pricedCart.every(i => i.is_courtesy);

  // ── Stock warnings: aggregate grams demanded per tray across the cart ──
  // and compare against current tray stock. Returns one entry per overdrawn tray.
  const stockWarnings = React.useMemo(() => {
    const demand = aggregateTrayDemand(cart); // tray_id -> total grams demanded by the cart
    const warnings = [];
    for (const [trayId, demanded] of Object.entries(demand)) {
      const tray = trays.find(t => t.id === trayId);
      if (!tray) continue;
      const available = tray.remaining_grams || 0;
      if (demanded > available) {
        warnings.push({
          tray_id: trayId,
          name: tray.recipe_name,
          demanded,
          available,
          missing: demanded - available,
        });
      }
    }
    return warnings;
  }, [cart, trays]);

  const getCurrentShift = () => {
    const hour = moment().hour();
    if (hour < 12) return 'manana';
    if (hour < 18) return 'tarde';
    return 'noche';
  };

  const completeSale = useMutation({
    mutationFn: async ({ payments, exchange_rate, changeBreakdown, credit }) => {
      // ── Aggregate ALL grams demanded per tray across the ENTIRE cart ────────
      // Una sola actualización por bandeja (evita sobrescribir deducciones cuando
      // la misma bandeja aparece en varios ítems) y el desglose por sabor manda,
      // así un helado de 2 o 3 sabores descuenta de CADA bandeja su porción.
      const trayDemand = aggregateTrayDemand(cart); // tray_id -> total grams

      // Apply tray deductions ONCE per tray. Allow negative remaining_grams so the
      // full real deduction is recorded (physical audit will reconcile any merma).
      for (const [trayId, gramsToDeduct] of Object.entries(trayDemand)) {
        const tray = trays.find(t => t.id === trayId);
        if (!tray) continue;
        const newRemaining = (tray.remaining_grams || 0) - gramsToDeduct;
        await base44.entities.Tray.update(trayId, {
          remaining_grams: newRemaining,
          status: newRemaining <= 0 ? 'agotada' : 'activa',
          ...(newRemaining <= 0 ? { in_vitrine: false, closed_at: new Date().toISOString() } : {}),
        });
      }

      // ── Aggregate supply deductions across the ENTIRE cart ────────────────
      // Combines: (1) ingredientes de recetas (café/merengada),
      //           (2) linked_supplies del producto (múltiples insumos/utensilios),
      //           (3) utensil_supply_id legacy (sólo si no hay linked_supplies).
      // Una sola actualización por insumo evita sobrescrituras.
      const supplyDemand = {}; // supply_id -> { production: cantidad, warehouse: cantidad }
      const addDemand = (supplyId, qty, loc = sourceLocation) => {
        if (!supplyId || !(qty > 0)) return;
        const targetLoc = loc === 'warehouse' ? 'warehouse' : 'production';
        if (!supplyDemand[supplyId]) supplyDemand[supplyId] = { production: 0, warehouse: 0 };
        supplyDemand[supplyId][targetLoc] += qty;
      };

      for (const item of cart) {
        const itemLoc = item.source_location
          || products.find(p => p.id === item.product_id)?.source_location
          || sourceLocation;

        // (1) Recetas (café/merengada)
        if ((item.category === 'cafe' || item.category === 'merengada') && item.recipe_id) {
          const recipe = recipes.find(r => r.id === item.recipe_id);
          if (recipe) {
            for (const ing of (recipe.ingredients || [])) {
              addDemand(ing.supply_id, (ing.quantity || 0) * item.quantity, itemLoc);
            }
          }
        }

        // (2) linked_supplies (nuevo: múltiples insumos)
        const linked = Array.isArray(item.linked_supplies) ? item.linked_supplies : [];
        if (linked.length > 0) {
          for (const ls of linked) {
            // Si el cajero eligió "taza" (cerámica), no descontamos utensilios desechables.
            if (item.vessel === 'taza' && ls.type === 'utensilio') continue;
            addDemand(ls.supply_id, (ls.quantity || 0) * item.quantity, itemLoc);
          }
        } else if (item.utensil_supply_id) {
          // (3) Fallback legacy: utensil_supply_id (1 unidad por venta).
          // En modo "taza" tampoco descontamos el utensilio legacy.
          if (item.vessel !== 'taza') {
            addDemand(item.utensil_supply_id, item.quantity, itemLoc);
          }
        }
      }

      // (4) Toppings: si ya no quedan cupos pendientes se descuentan ahora; si
      // quedan, se descuentan todos al completarlos en Despacho (nunca dos veces).
      const saleItems = pricedCart.map(i => {
        if (!hasToppings(i) || i.pending_toppings) return i;
        const r = deductToppings(i, products, supplies);
        r.lines.forEach(l => addDemand(l.supply_id, l.quantity, l.location));
        return r.item;
      });

      // Aplicar descuentos UNA sola vez por insumo desde la ubicación configurada en cada producto.
      for (const [supplyId, byLoc] of Object.entries(supplyDemand)) {
        const supply = supplies.find(s => s.id === supplyId);
        if (!supply || supply.is_infinite) continue;
        let working = {
          ...supply,
          stock_warehouse: getStockAt(supply, 'warehouse'),
          stock_production: getStockAt(supply, 'production'),
        };
        let payload = null;
        for (const loc of ['production', 'warehouse']) {
          const qtyToDeduct = byLoc[loc] || 0;
          if (!(qtyToDeduct > 0)) continue;
          // Limitamos al disponible en la ubicación para no dejar negativos.
          const avail = getStockAt(working, loc);
          const effective = Math.min(avail, qtyToDeduct);
          if (!(effective > 0)) continue;
          payload = buildStockDelta(working, loc, -effective);
          working = { ...working, ...payload };
        }
        if (payload) {
          await base44.entities.Supply.update(supplyId, payload);
        }
      }

      // Derive legacy summary fields for backwards compatibility with reports/cash register
      const cashUSD = payments
        .filter(p => p.method === 'efectivo_usd' || p.method === 'efectivo_ves')
        .reduce((s, p) => s + (p.amount_usd_equivalent || 0), 0);
      const digitalUSD = payments
        .filter(p => p.method !== 'efectivo_usd' && p.method !== 'efectivo_ves')
        .reduce((s, p) => s + (p.amount_usd_equivalent || 0), 0);
      const legacyMethod = credit ? 'credito' : payments.length === 0
        ? 'cortesia'
        : (payments.length > 1 ? 'mixto' : payments[0].method);

      // ── Vinculación obligatoria con la sesión de caja activa ─────────
      if (!activeSession?.id) {
        throw new Error('No hay sesión de caja abierta. Abre la caja antes de vender.');
      }

      // ── Devolución por pago móvil / transferencia ────────────────────
      // Se crea la solicitud ANTES de la venta para poder enlazarla en el mismo
      // create (los cajeros no tienen permiso de editar ventas ya creadas).
      // Una solicitud por cada tramo digital del vuelto.
      const breakdown = [];
      const refunds = [];
      for (const t of changeBreakdown || []) {
        if (!isDigitalMethod(t.method)) { breakdown.push(t); continue; }
        const refund = await base44.entities.RefundRequest.create({
          method: t.method,
          amount_native: t.amount_native,
          currency: t.currency,
          amount_usd_equivalent: t.amount_usd_equivalent,
          exchange_rate,
          customer_data: t.customer_data || {},
          reference: t.reference || '',
          wallet_id: t.wallet_id,
          wallet_name: t.wallet_name,
          status: 'pendiente',
          cash_register_id: activeSession.id,
          staff_name: activeSession.staff_name,
        });
        refunds.push(refund);
        breakdown.push({ ...t, refund_request_id: refund.id });
      }

      // Correlativo del turno (sesión de caja activa)
      const shiftSalesCount = await base44.entities.Sale.count({ cash_register_id: activeSession.id });
      const hasPendingDispatchItems = cart.some(i => i.pending_dispatch || i.pending_toppings);

      const sale = await base44.entities.Sale.create({
        dispatch_status: hasPendingDispatchItems ? 'pendiente' : 'despachado',
        ticket_number: shiftSalesCount + 1,
        ...(credit
          ? { customer_id: credit.id, customer_name: credit.full_name, customer_cedula: credit.cedula }
          : saleCustomer && !saleCustomer.none ? { customer_id: saleCustomer.id, customer_name: saleCustomer.full_name, customer_cedula: saleCustomer.cedula } : {}),
        ...(bonusStaff ? { benefit_staff_id: bonusStaff.id, benefit_staff_name: bonusStaff.full_name } : {}),
        items: saleItems.map(i => ({
          ...i,
          unit_price_eur: +((i.unit_price || 0) * EUR_PER_USD).toFixed(2),
          subtotal_eur: +((i.subtotal || 0) * EUR_PER_USD).toFixed(2),
        })),
        total,
        discount_amount: +(promo.discount + loyalty.discount).toFixed(2),
        applied_promotions: loyalty.discount > 0
          ? [...promo.applied, { promotion_id: 'loyalty', name: `Fidelidad Nivel ${loyaltyBenefit.level}`, amount: loyalty.discount }]
          : promo.applied,
        total_eur: +(total * EUR_PER_USD).toFixed(2),
        exchange_rate,
        exchange_rate_eur_ves: exchange_rate,
        payments,
        payment_method: legacyMethod,
        cash_amount: +cashUSD.toFixed(2),
        digital_amount: +digitalUSD.toFixed(2),
        sale_date: new Date().toISOString(),
        shift: getCurrentShift(),
        cash_register_id: activeSession.id,
        staff_id: activeSession.staff_id,
        staff_name: activeSession.staff_name,
        ...aggregateChangeFields(breakdown),
      });

      if (bonusStaff) await recordStaffBonusConsumption(bonusStaff, pricedCart, sale);

      // Canje de fidelidad: solo se registra si el beneficio quedó aplicado en la venta
      if (loyaltyBenefit && loyalty.discount > 0 && saleCustomer && !saleCustomer.none) {
        await base44.entities.LoyaltyRedemption.create({
          customer_id: saleCustomer.id, customer_name: saleCustomer.full_name, level: loyaltyBenefit.level,
          redeemed_at: new Date().toISOString(), staff_name: activeSession.staff_name || '', cash_register_id: activeSession.id,
        });
        qc.invalidateQueries({ queryKey: ['loyalty_redemptions', saleCustomer.id] });
      }

      // Venta a crédito: genera la cuenta por cobrar del cliente
      if (credit) {
        await base44.entities.AccountReceivable.create({
          customer_id: credit.id,
          customer_name: credit.full_name,
          customer_phone: credit.phone,
          sale_id: sale?.id,
          amount_usd: total,
          paid_usd: 0,
          balance_usd: total,
          status: 'pendiente',
          cash_register_id: activeSession.id,
          staff_name: activeSession.staff_name,
          sale_date: sale?.sale_date || new Date().toISOString(),
        });
      }

      // Enlazar la devolución con la venta y notificar a Slack #caja para que
      // el encargado ejecute el envío; la cola se gestiona en POS → Devoluciones.
      for (const refund of refunds) {
        await base44.entities.RefundRequest.update(refund.id, { sale_id: sale?.id });
        try {
          await base44.functions.invoke('notifySlackPagoMovilRefund', { refund_request_id: refund.id });
        } catch (e) {
          console.error('Error notificando devolución a Slack:', e);
        }
      }

      // Vincular el pedido del menú móvil con esta venta (si aplica)
      if (linkedOrder?.id) {
        await base44.entities.Order.update(linkedOrder.id, {
          linked_sale_id: sale?.id,
          payment_method_agreed: legacyMethod,
        });
      }

      // Depositar pagos en las billeteras vinculadas (no bloquea si falla)
      try {
        await depositSalePaymentsToWallets({
          payments,
          exchange_rate,
          sale_id: sale?.id,
          wallets,
        });
        // Salida del vuelto desde la billetera elegida por el cajero
        if (breakdown.length) {
          await withdrawChangeTramos({ breakdown, exchange_rate, sale_id: sale?.id, wallets });
        }
      } catch (e) {
        console.error('Error actualizando billeteras:', e);
      }

      // Notificación automática de puntos por WhatsApp en segundo plano (nunca bloquea el cobro)
      const targetCustomer = credit || (saleCustomer && !saleCustomer.none ? saleCustomer : null);
      if (targetCustomer?.id && targetCustomer.whatsapp_opt_in !== false && targetCustomer.phone) {
        base44.functions.invoke('sendWhatsAppNotification', {
          customer_id: targetCustomer.id,
          template_type: 'points_update',
          data: {
            sale_id: sale?.id,
            sale_total: total,
            is_credit: Boolean(credit),
          },
        }).catch((e) => console.error('Error enviando WhatsApp de puntos:', e));
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['trays'] });
      qc.invalidateQueries({ queryKey: ['supplies'] });
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['wallet_transactions'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['refund_requests'] });
      setLinkedOrder(null);
      setCart([]);
      setSaleCustomer(null);
      setBonusStaff(null);
      setDisabledPromos([]);
      qc.invalidateQueries({ queryKey: ['staff_bonus_balance'] });
      clearPosDraft();
      setResumedFromOtherSession(null);
      setPayDialog(false);
      setCreditDialog(false);
      qc.invalidateQueries({ queryKey: ['receivables'] });
      qc.invalidateQueries({ queryKey: ['customer_debt'] });
      toast.success('¡Venta registrada!');
    },
    onError: (err) => toast.error(err.message),
  });

  const totalVES = toEur(total) * eurVes;

  // ── Bloqueo del POS si no hay sesión de caja abierta ─────────────────────
  if (loadingSession) {
    return (
      <div className="flex items-center justify-center min-h-[calc(100vh-7rem)]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-primary/20 border-t-primary rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground">Verificando sesión de caja...</p>
        </div>
      </div>
    );
  }

  if (!activeSession) {
    return <RegisterOpenGate onOpened={() => qc.invalidateQueries({ queryKey: ['active_cash_session'] })} />;
  }

  if (posTab === 'devoluciones') {
    return (
      <div className="space-y-4">
        <PosTabs value={posTab} onChange={setPosTab} pendingRefunds={pendingRefundsCount} />
        <RefundQueue />
      </div>
    );
  }

  if (posTab === 'cobranza') {
    return (
      <div className="space-y-4">
        <PosTabs value={posTab} onChange={setPosTab} pendingRefunds={pendingRefundsCount} />
        <ReceivablesPanel />
      </div>
    );
  }

  if (!saleCustomer && cart.length === 0 && !linkedOrder) {
    return (
      <>
        <PosTabs value={posTab} onChange={setPosTab} pendingRefunds={pendingRefundsCount} />
        <PremiumChargesPanel session={activeSession} wallets={wallets} eurVes={eurVes} />
        <CustomerIdentifyGate sessionId={activeSession?.id} onDone={setSaleCustomer} />
      </>
    );
  }

  return (
    <>
    <ResidualWatcher />
    <PosTabs value={posTab} onChange={setPosTab} pendingRefunds={pendingRefundsCount} />
    <PremiumChargesPanel session={activeSession} wallets={wallets} eurVes={eurVes} />
    <SaleCustomerBar saleCustomer={saleCustomer} setSaleCustomer={setSaleCustomer} sessionId={activeSession?.id} />
    {saleCustomer && !saleCustomer.none && <LoyaltyBenefitAlert
      key={saleCustomer.id}
      customer={saleCustomer}
      applied={!!loyaltyBenefit}
      missingProduct={loyalty.missing}
      onApply={setLoyaltyBenefit}
      onRemove={() => setLoyaltyBenefit(null)}
    />}
    {saleCustomer && !saleCustomer.none && <CustomerCouponsAlert key={`coupons-${saleCustomer.id}`} customer={saleCustomer} />}
    <div className="flex flex-col md:flex-row gap-3 lg:gap-4 h-[calc(100vh-8rem)] mt-3">
      {/* Product Grid */}
      <div className="flex-1 flex flex-col min-h-0">
        <div className="mb-3 space-y-2">
          <div className="flex justify-end items-center gap-2">
            <Button
              variant="outline" size="sm" className="h-8"
              onClick={() => setHeldListDialog(true)}
              disabled={heldOrders.length === 0}
            >
              <BaggageClaim className="h-4 w-4 mr-1" /> En espera ({heldOrders.length})
            </Button>
            <RateBadge eurVes={eurVes} isManual={isManual} lastFetch={lastFetch} />
          </div>
          <div className="flex flex-wrap gap-1.5 w-full">
            {categories.map(c => {
              const isActive = activeCat === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedCategory(c)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] lg:text-sm font-bold capitalize border-2 transition-all active:scale-95 whitespace-nowrap ${
                    isActive
                      ? 'bg-[#1a365d] text-white border-[#1a365d] shadow-md'
                      : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200 hover:border-slate-300'
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 mb-3 px-1 py-1.5 rounded-md bg-primary/5 border border-primary/20 text-xs">
          <span className="text-muted-foreground">
            Sesión abierta por <strong className="text-foreground">{activeSession.staff_name}</strong>
            {' · '}turno <span className="capitalize">{activeSession.shift}</span>
          </span>
          <span className="text-[10px] text-muted-foreground font-mono">
            {moment(activeSession.opened_at).format('DD/MM HH:mm')}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          <div
            className="grid gap-2"
            style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}
          >
            {filteredProducts.map(p => (
              <button
                key={p.id}
                onClick={() => addToCart(p)}
                className="bg-card border border-border rounded-xl p-2.5 text-left hover:shadow-lg hover:border-primary/30 transition-all active:scale-95 min-w-0"
              >
                <p className="font-semibold text-sm leading-tight break-words">{p.name}</p>
                {p.size_label && <p className="text-[11px] text-muted-foreground truncate">{p.size_label}</p>}
                <div className="mt-1.5 flex items-center justify-between gap-1 min-w-0">
                  <span className="text-base font-bold text-primary truncate">{formatEUR(toEur(p.price))}</span>
                  {p.grams_per_serving > 0 && (
                    <Badge variant="secondary" className="text-[10px] px-1.5 shrink-0">{p.grams_per_serving}g</Badge>
                  )}
                </div>
              </button>
            ))}
            {filteredProducts.length === 0 && (
              <div className="col-span-full text-center py-12 text-muted-foreground">
                No hay productos en esta categoría
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Cart */}
      <Card className="md:w-56 lg:w-72 xl:w-96 flex flex-col max-h-full shrink-0">
        <div className="p-4 border-b border-border flex items-center gap-2">
          <ShoppingCart className="h-5 w-5 text-primary" />
          <h2 className="font-semibold">Orden Actual</h2>
          <Badge variant="secondary" className="ml-auto">{cart.length}</Badge>
        </div>

        {restored && cart.length > 0 && (
          <button
            type="button"
            onClick={dismissRestored}
            className="w-full px-4 py-2 bg-emerald-50 text-emerald-800 text-[11px] text-left border-b border-emerald-200 hover:bg-emerald-100 transition-colors"
          >
            Borrador recuperado · tu venta en curso se conservó
          </button>
        )}

        {resumedFromOtherSession && (
          <button
            type="button"
            onClick={() => setResumedFromOtherSession(null)}
            className="w-full px-4 py-2 bg-amber-50 text-amber-800 text-[11px] text-left border-b border-amber-200 hover:bg-amber-100 transition-colors"
          >
            Turno #{resumedFromOtherSession.turn} se armó en un turno anterior
            {resumedFromOtherSession.staff_name ? ` (${resumedFromOtherSession.staff_name})` : ''} ·
            se cobrará en la sesión de caja actual
          </button>
        )}

        {linkedOrder && (
          <div className="px-4 py-2 bg-blue-100 text-blue-700 text-xs border-b border-border">
            Cobrando pedido <strong>{linkedOrder.order_number}</strong> · {linkedOrder.customer_name}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-3 space-y-2 min-h-0">
          <StaffBenefitSelector staff={bonusStaff} onChange={setBonusStaff} balance={bonusBalance} />
          {pricedCart.map((item, idx) => (
            <div key={idx} className={`flex flex-col gap-1.5 p-2 rounded-lg transition-colors ${item.is_courtesy ? 'bg-amber-50 border border-amber-200' : 'bg-secondary/50'}`}>
              <div className="min-w-0">
                <div className="flex items-start gap-1.5">
                  <p className="text-sm font-medium leading-snug break-words">{item.product_name}</p>
                  {item.is_courtesy && <Gift className="h-3.5 w-3.5 text-amber-500 flex-shrink-0" />}
                </div>
                {item.pending_dispatch && item.quantity > 1 ? (
                  <CartUnitFlavors item={item} onEditUnit={(u) => openFlavorsForItem(idx, u)} onCopyFirst={() => copyFirstUnit(idx)} />
                ) : item.pending_dispatch ? (
                  <button type="button" onClick={() => openFlavorsForItem(idx)} className="text-xs text-left underline-offset-2 hover:underline">
                    {item.flavor
                      ? <span className="text-muted-foreground">{item.flavor} · {item.grams}g</span>
                      : <span className="text-amber-700 font-medium">Sabores pendientes · tocar para elegir</span>}
                  </button>
                ) : item.flavor && <p className="text-xs text-muted-foreground">{item.flavor} · {item.grams}g</p>}
                {hasToppings(item) && (
                  <CartUnitToppings item={item} onEditUnit={(u) => openToppings(idx, u)} fmt={(v) => formatEUR(toEur(v))} />
                )}
                {item.promo_discount > 0 && (
                  <span className="mt-1 inline-flex rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[10px] font-semibold">
                    {item.promo_names?.join(' + ')} · -{formatEUR(toEur(item.promo_discount))}
                  </span>
                )}
                {item.vessel && (
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                    {item.vessel === 'taza'
                      ? <><Coffee className="h-3 w-3" /> En taza</>
                      : <><GlassWater className="h-3 w-3" /> En vaso</>
                    }
                  </p>
                )}
                {item.flavor_surcharge > 0 && (
                  <p className="text-[10px] text-amber-700 font-medium">
                    Base {formatEUR(toEur(item.base_price))} + recargo {formatEUR(toEur(item.flavor_surcharge))}
                  </p>
                )}
                {item.is_courtesy && <p className="text-xs text-amber-600 font-medium">{item.staff_unlimited ? 'Cortesía · colaborador ilimitado' : item.bonus_free_qty ? 'Cortesía · bono colaborador' : 'Cortesía'}</p>}
                {item.staff_discount && <p className="text-xs text-primary font-medium">{item.bonus_free_qty ? `${item.bonus_free_qty} de bono · ` : ''}{item.bonus_amount_usd > 0 ? `${formatEUR(toEur(item.bonus_amount_usd))} de bono · ` : ''}resto con {bonusStaff?.discount_percentage}% dto.</p>}
              </div>
              <div className="flex items-center gap-2">
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => updateQty(idx, -1)}>
                  <Minus className="h-3 w-3" />
                </Button>
                <span className="text-sm font-mono w-5 text-center">{item.quantity}</span>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => updateQty(idx, 1)}>
                  <Plus className="h-3 w-3" />
                </Button>
              </div>
              <div className={`flex-1 text-right ${item.is_courtesy ? 'text-amber-600' : ''}`}>
                {item.promo_discount > 0 && <div className="text-[10px] text-muted-foreground line-through">{formatEUR(toEur(item.subtotal_before_promo))}</div>}
                <div className="text-sm font-semibold">{formatEUR(toEur(item.subtotal))}</div>
                <div className="text-[10px] text-muted-foreground font-mono">{formatVES(toEur(item.subtotal) * eurVes)}</div>
              </div>
              <div className="flex gap-0.5">
                <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => removeItem(idx)}>
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
              </div>
            </div>
          ))}
          {cart.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
              <ShoppingCart className="h-8 w-8 mb-2 opacity-30" />
              <p className="text-sm">Carrito vacío</p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-border space-y-3">
          {cart.some(i => i.is_courtesy) && (
            <div className="flex items-center justify-between text-xs text-amber-600">
              <span className="flex items-center gap-1"><Gift className="h-3 w-3" /> Cortesías incluidas</span>
              <span>Inventario se descuenta igual</span>
            </div>
          )}
          <StockWarningsPanel warnings={stockWarnings} />
          <PromoSummary
            applied={promo.applied}
            disabled={removedPromos}
            discount={promo.discount}
            fmt={(v) => formatEUR(toEur(v))}
            onRemove={(id) => setDisabledPromos(prev => [...prev, id])}
            onRestore={(id) => setDisabledPromos(prev => prev.filter(x => x !== id))}
          />
          <div className="flex items-end justify-between">
            <span className="text-lg font-bold">Total</span>
            <div className="text-right">
              <div className="text-2xl font-bold text-primary leading-tight">{formatEUR(toEur(total))}</div>
              <div className="text-sm text-muted-foreground font-mono">{formatVES(totalVES)}</div>
              <div className="text-[11px] text-muted-foreground">base {formatUSD(total)}</div>
            </div>
          </div>
          <Button
            className="w-full h-12 text-base"
            disabled={cart.length === 0 || completeSale.isPending}
            onClick={() => {
              // Orden 100% cortesía: no se pide método de pago
              if (isCourtesyOrder) {
                completeSale.mutate({
                  payments: [],
                  exchange_rate: eurVes,
                });
              } else {
                setPayDialog(true);
              }
            }}
          >
            {isCourtesyOrder ? <><Gift className="h-4 w-4 mr-1" /> Confirmar Cortesía</> : 'Cobrar'}
          </Button>
          {!isCourtesyOrder && (
            <Button
              variant="outline"
              className="w-full h-10"
              disabled={cart.length === 0 || completeSale.isPending}
              onClick={() => setCreditDialog(true)}
            >
              <HandCoins className="h-4 w-4 mr-1" /> Vender a crédito
            </Button>
          )}
          <div className="flex justify-center">
            <PrintRelayBadge available={relayAvailable} checking={relayChecking} />
          </div>
        </div>
      </Card>

      {/* Flavor selection dialog */}
      <Dialog open={!!flavorDialog} onOpenChange={() => { setFlavorDialog(null); setEditingIndex(null); }}>
        <DialogContent className="w-[calc(100%-2rem)] max-w-md grid-cols-1 [&>*]:min-w-0 overflow-hidden">
          <DialogHeader>
            <DialogTitle className="pr-6 break-words">
              Seleccionar Sabor — {flavorDialog?.name}
              {editingIndex != null && (cart[editingIndex]?.quantity || 1) > 1 && ` · Unidad ${editingUnit + 1}`}
              <p className="text-sm font-normal text-muted-foreground mt-0.5">{targetGrams}g en total</p>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            {selectedFlavors.map((fl, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <div className="flex-1 min-w-0">
                  <SearchableCombobox
                    value={fl.tray_id}
                    onChange={v => updateFlavorSlot(idx, 'tray_id', v)}
                    options={trays.filter(t => t.status === 'activa' && t.in_vitrine === true).map(t => {
                      const stock = t.remaining_grams || 0;
                      const premium = traySurchargePerGram(t.id) > 0;
                      return {
                        value: t.id,
                        label: premium ? `★ ${t.recipe_name}` : t.recipe_name,
                        sublabel: `${premium ? 'Premium · ' : ''}${stock.toFixed(0)}g${stock < 200 ? ' ⚠️ bajo' : ''}`,
                      };
                    })}
                    placeholder={`Sabor ${idx + 1}`}
                    searchPlaceholder="Buscar sabor..."
                    emptyText="Sin sabores"
                  />
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <input
                    type="number"
                    min={1}
                    max={targetGrams}
                    value={fl.grams}
                    onChange={e => updateFlavorSlot(idx, 'grams', e.target.value)}
                    className="w-16 border border-input rounded-md px-2 py-1.5 text-sm text-center"
                  />
                  <span className="text-xs text-muted-foreground">g</span>
                </div>
                {selectedFlavors.length > 1 && (
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive flex-shrink-0" onClick={() => removeFlavorSlot(idx)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            ))}

            <div className="flex items-center justify-between">
              {selectedFlavors.length < maxFlavors ? (
                <Button variant="outline" size="sm" onClick={addFlavorSlot} className="text-xs">
                  <Plus className="h-3 w-3 mr-1" /> Agregar sabor ({selectedFlavors.length}/{maxFlavors})
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">Máx. {maxFlavors} sabores</span>
              )}
              <span className={`text-sm font-semibold ${flavorGramsOk ? 'text-primary' : 'text-destructive'}`}>
                {totalFlavorGrams}g / {targetGrams}g
              </span>
            </div>

            {pendingSlots > 0 && allFlavorsFilled && (
              <p className="text-xs text-muted-foreground">{pendingSlots} sabor(es) sin elegir · se asignarán en Despacho</p>
            )}

            {!flavorGramsOk && (
              <p className="text-xs text-destructive">Los gramos deben sumar exactamente {targetGrams}g</p>
            )}

            {/* Resumen de precio con recargo proporcional */}
            {flavorDialog && (
              <div className="rounded-md border border-border bg-muted/40 p-2.5 text-xs space-y-1 font-mono">
                <div className="flex justify-between text-muted-foreground">
                  <span>Precio base</span>
                  <span>{formatEUR(toEur(flavorDialog.price || 0))}</span>
                </div>
                {previewSurcharge > 0 && (
                  <div className="flex justify-between text-amber-700">
                    <span>Recargo sabor</span>
                    <span>+{formatEUR(toEur(previewSurcharge))}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-primary border-t pt-1">
                  <span>Precio final</span>
                  <span>{formatEUR(toEur((flavorDialog.price || 0) + previewSurcharge))}</span>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setFlavorDialog(null); setEditingIndex(null); }}>Cancelar</Button>
            <Button onClick={addIceCreamToCart} disabled={!allFlavorsFilled || !flavorGramsOk}>{editingIndex != null ? 'Guardar' : 'Agregar'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ToppingsDialog
        target={toppingTarget}
        toppings={toppingTarget ? allowedToppings(toppingTarget.allowed, products) : []}
        fmt={(v) => formatEUR(toEur(v))}
        onSave={saveUnitToppings}
        onClose={() => setToppingTarget(null)}
      />

      <VesselChoiceDialog product={vesselDialog} onChoose={confirmVesselChoice} onClose={() => setVesselDialog(null)} />

      {/* Mixed Payment dialog */}
      <MixedPaymentDialog
        open={payDialog}
        onOpenChange={setPayDialog}
        totalUSD={total}
        eurVes={eurVes}
        wallets={wallets}
        isProcessing={completeSale.isPending}
        onConfirm={(data) => completeSale.mutate(data)}
        onHold={() => { setPayDialog(false); setHoldDialog(true); }}
        onPrintComanda={() => printComanda({
          cart,
          staffName: activeSession.staff_name,
          shift: activeSession.shift,
          turn: nextTurn,
        })}
      />

      <CreditSaleDialog
        open={creditDialog}
        onOpenChange={setCreditDialog}
        totalUSD={total}
        isProcessing={completeSale.isPending}
        onConfirm={(customer) => completeSale.mutate({ payments: [], exchange_rate: eurVes, credit: customer })}
      />

      {/* Pedidos en espera */}
      <HoldOrderDialog
        open={holdDialog}
        onOpenChange={setHoldDialog}
        nextTurn={nextTurn}
        totalLabel={formatEUR(toEur(total))}
        onConfirm={confirmHold}
      />
      <HeldOrdersDialog
        open={heldListDialog}
        onOpenChange={setHeldListDialog}
        heldOrders={heldOrders}
        activeSessionId={activeSession.id}
        onResume={requestResume}
        onDiscard={(o) => { discard(o.id); toast.success(`Turno #${o.turn} descartado`); }}
      />
      <ResumeConfirmDialog
        pending={pendingResume}
        cartCount={cart.length}
        onCancel={() => setPendingResume(null)}
        onConfirm={applyResume}
      />

      {/* Comanda oculta — sólo visible al imprimir */}
      <OrderTicket cart={cart} staffName={activeSession.staff_name} shift={activeSession.shift} />
    </div>
    </>
  );
}