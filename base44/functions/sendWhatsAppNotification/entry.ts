import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { secrets } from 'base44:runtime';
import { formatCouponExpiryCaracas } from '../../shared/couponExpiration.ts';

const VALID_TEMPLATES = ['points_update', 'coupon_assigned', 'promo_campaign'];
const LEVEL_POINTS = 100;

function readEnv(key: string): string {
  let val = '';
  try {
    val = (secrets.get(key) || '').trim();
  } catch {
    // respaldo a Deno.env
  }
  if (!val) {
    try {
      if (typeof Deno !== 'undefined' && Deno.env?.get) {
        val = (Deno.env.get(key) || '').trim();
      }
    } catch {
      // ignore
    }
  }
  if (!val || val.toUpperCase() === 'PENDIENTE') return '';
  return val;
}

/**
 * Normaliza teléfonos móviles venezolanos al formato 584XXXXXXXXX (12 dígitos).
 * Acepta entradas como: 0412-1234567, 4121234567, +58 412 123 4567, 00584121234567, 5804121234567.
 */
function normalizeVePhone(raw: unknown): string | null {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return null;

  if (digits.startsWith('0058')) digits = digits.slice(2);
  if (digits.startsWith('5804') && digits.length === 13) {
    digits = '58' + digits.slice(3);
  } else if (digits.startsWith('04') && digits.length === 11) {
    digits = '58' + digits.slice(1);
  } else if (digits.startsWith('4') && digits.length === 10) {
    digits = '58' + digits;
  }

  return /^584\d{9}$/.test(digits) ? digits : null;
}

function toItems(res: unknown): any[] {
  if (Array.isArray(res)) return res;
  if (res && typeof res === 'object' && Array.isArray((res as any).items)) {
    return (res as any).items;
  }
  return [];
}

async function computeCustomerPoints(db: any, customerId: string) {
  const [settingsRes, salesRes, recvRes, redemptionsRes] = await Promise.all([
    db.ShopSetting.filter({ key: 'loyalty_rules' }).catch(() => []),
    db.Sale.filter({ customer_id: customerId, status: { $ne: 'voided' } }, { limit: 500 }).catch(() => []),
    db.AccountReceivable.filter({ customer_id: customerId }, { limit: 500 }).catch(() => []),
    db.LoyaltyRedemption.filter({ customer_id: customerId }, { limit: 200 }).catch(() => []),
  ]);

  let rules = { points_per_eur: 1, min_visit_eur: 0 };
  const setting = toItems(settingsRes)[0];
  if (setting?.value) {
    try {
      rules = { ...rules, ...JSON.parse(setting.value) };
    } catch {
      // usar defaults
    }
  }

  const rate = Number(rules.points_per_eur) || 0;
  const minVisit = Number(rules.min_visit_eur) || 0;
  const sales = toItems(salesRes);
  const recvBySale = new Map(
    toItems(recvRes)
      .filter((r) => r.sale_id)
      .map((r) => [r.sale_id, r])
  );

  let paidPoints = 0;
  for (const s of sales) {
    const usd = Number(s.total) || 0;
    if (usd < minVisit) continue;
    const pts = Math.floor(usd * rate);
    const r = recvBySale.get(s.id);
    const paidRatio = r && (r.amount_usd || 0) > 0
      ? Math.max(0, 1 - (r.status === 'saldada' ? 0 : Math.max(0, r.balance_usd || 0)) / r.amount_usd)
      : 1;
    paidPoints += Math.floor(pts * paidRatio + 1e-9);
  }

  const redeemedCount = toItems(redemptionsRes).length;
  const unlockedLevels = Math.floor(paidPoints / LEVEL_POINTS);
  const availableRewards = Math.max(0, unlockedLevels - redeemedCount);
  const nextTarget = (unlockedLevels + 1) * LEVEL_POINTS;
  const left = Math.max(0, nextTarget - paidPoints);

  return { paidPoints, unlockedLevels, availableRewards, nextTarget, left, rate, minVisit };
}

async function buildMessage(
  db: any,
  templateType: string,
  customer: any,
  data: Record<string, any>
): Promise<string> {
  const fullName = String(customer?.full_name || data.customer_name || 'Cliente').trim();
  const firstName = fullName.split(/\s+/)[0] || 'Cliente';

  if (templateType === 'points_update') {
    let summary = {
      paidPoints: Number(data.points_total) || 0,
      availableRewards: Number(data.available_rewards) || 0,
      left: Number(data.left) || 0,
      nextTarget: Number(data.next_target) || LEVEL_POINTS,
      rate: 1,
      minVisit: 0,
    };

    if (customer?.id && data.points_total == null) {
      summary = await computeCustomerPoints(db, customer.id);
    }

    const saleTotal = Number(data.sale_total) || 0;
    const earned = data.points_earned != null
      ? Number(data.points_earned)
      : (saleTotal >= summary.minVisit ? Math.floor(saleTotal * summary.rate) : 0);

    const earnedText = earned > 0 && !data.is_credit
      ? `Sumaste +${earned} punto${earned === 1 ? '' : 's'} con tu compra de hoy.`
      : 'Registramos tu visita de hoy.';

    const progressText = summary.availableRewards > 0
      ? `¡Tienes ${summary.availableRewards} beneficio${summary.availableRewards > 1 ? 's' : ''} listo${summary.availableRewards > 1 ? 's' : ''} para canjear!`
      : `Llevas ${summary.paidPoints} puntos acumulados y te faltan solo ${summary.left} para tu próximo beneficio.`;

    return `¡Hola ${firstName}! Gracias por tu compra en La Paleta 🍦\n${earnedText}\n${progressText}\n¡Te esperamos pronto!`;
  }

  if (templateType === 'coupon_assigned') {
    let coupon = data;
    const couponId = data.coupon_id;
    if (couponId && (!data.title || !data.benefit || data.expires_at === undefined)) {
      const fetched = await db.CustomerCoupon.get(couponId).catch(() => null);
      if (fetched) coupon = { ...fetched, ...data };
    }
    const title = String(coupon.title || 'Cupón especial').trim();
    const benefit = String(coupon.benefit || '').trim();
    const desc = String(coupon.description || '').trim();
    const expiresFormatted = formatCouponExpiryCaracas(coupon.expires_at) || String(coupon.expires_at_formatted || '').trim();
    const expires = expiresFormatted ? `\nVálido hasta: ${expiresFormatted}` : '';
    const lines = [
      `¡Hola ${firstName}! Tienes un nuevo cupón en La Paleta 🎁`,
      benefit ? `*${title}*: ${benefit}` : `*${title}*`,
      desc ? desc : '',
    ].filter(Boolean);
    return `${lines.join('\n')}${expires}\nMuestra este mensaje o indica tu cédula en caja para canjearlo. 🍦`;
  }

  // promo_campaign
  const rawMessage = String(data.message || '').trim();
  const points = data.points != null ? String(data.points) : '';
  const left = data.left != null ? String(data.left) : '';
  if (rawMessage) {
    return rawMessage
      .replace(/\{nombre\}|\{name\}/gi, firstName)
      .replace(/\{nombre_completo\}/gi, fullName)
      .replace(/\{puntos\}/gi, points)
      .replace(/\{faltan\}/gi, left);
  }
  return `¡Hola ${firstName}! Tenemos novedades y beneficios especiales esperándote en La Paleta 🍦 ¡Visítanos pronto!`;
}

async function sendViaProvider(
  phone: string,
  message: string,
  templateType: string
): Promise<{ status: 'sent' | 'failed' | 'skipped'; providerMessageId?: string; errorMessage?: string; invalidNumber?: boolean }> {
  const apiUrl = readEnv('WHATSAPP_API_URL');
  const apiKey = readEnv('WHATSAPP_API_KEY');
  const phoneId = readEnv('WHATSAPP_PHONE_ID');
  const waToken = readEnv('WHATSAPP_TOKEN');

  // 1) Proveedor HTTP personalizado / Evolution API / Gateway (WHATSAPP_API_URL + WHATSAPP_API_KEY)
  if (apiUrl && apiKey && /^https?:\/\//i.test(apiUrl)) {
    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'apikey': apiKey,
        },
        body: JSON.stringify({
          number: phone,
          phone,
          to: phone,
          text: message,
          message,
          template_type: templateType,
        }),
      });

      const text = await res.text().catch(() => '');
      let parsed: any = null;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        // respuesta texto plano
      }

      if (!res.ok) {
        const errMsg = parsed?.error?.message || parsed?.message || text || `HTTP ${res.status}`;
        const invalidNumber = /not\s+registered|invalid\s+number|not\s+on\s+whatsapp|exists.*false/i.test(errMsg);
        return { status: 'failed', errorMessage: String(errMsg).slice(0, 500), invalidNumber };
      }

      const providerMessageId = String(
        parsed?.key?.id ||
        parsed?.messageId ||
        parsed?.id ||
        parsed?.messages?.[0]?.id ||
        ''
      );
      return { status: 'sent', providerMessageId };
    } catch (e: any) {
      return { status: 'failed', errorMessage: String(e?.message || e).slice(0, 500) };
    }
  }

  // 2) Meta WhatsApp Cloud API (WHATSAPP_PHONE_ID + WHATSAPP_TOKEN)
  if (phoneId && waToken) {
    try {
      const url = `https://graph.facebook.com/v27.0/${encodeURIComponent(phoneId)}/messages`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${waToken}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: phone,
          type: 'text',
          text: { preview_url: false, body: message },
        }),
      });

      const parsed: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        const metaErr = parsed?.error || {};
        const errCode = metaErr.code;
        const errSubcode = metaErr.error_subcode;
        const fbtraceId = metaErr.fbtrace_id;
        const baseMsg = metaErr.message || `HTTP ${res.status}`;
        const metaParts = [
          errCode != null ? `code=${errCode}` : '',
          errSubcode != null ? `subcode=${errSubcode}` : '',
          fbtraceId ? `fbtrace_id=${fbtraceId}` : '',
        ].filter(Boolean);
        const errMsg = metaParts.length ? `[${metaParts.join(' ')}] ${baseMsg}` : String(baseMsg);
        const invalidNumber = errCode === 131026 || /not\s+a\s+valid\s+whatsapp/i.test(String(baseMsg));
        return { status: 'failed', errorMessage: String(errMsg).slice(0, 500), invalidNumber };
      }

      const providerMessageId = String(parsed?.messages?.[0]?.id || '');
      return { status: 'sent', providerMessageId };
    } catch (e: any) {
      return { status: 'failed', errorMessage: String(e?.message || e).slice(0, 500) };
    }
  }

  return {
    status: 'skipped',
    errorMessage: 'Proveedor de WhatsApp no configurado (WHATSAPP_API_URL/WHATSAPP_API_KEY o WHATSAPP_PHONE_ID/WHATSAPP_TOKEN)',
  };
}

export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e: any) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await req.json().catch(() => ({}));
    const templateType = String(body?.template_type || '').trim();
    if (!VALID_TEMPLATES.includes(templateType)) {
      return Response.json({ error: `template_type inválido. Usa: ${VALID_TEMPLATES.join(', ')}` }, { status: 400 });
    }

    const isManager = ['admin', 'gerente'].includes(user.role);
    if ((templateType === 'promo_campaign' || templateType === 'coupon_assigned') && !isManager) {
      return Response.json({ error: 'Forbidden' }, { status: 403 });
    }

    const db = base44.asServiceRole.entities;
    const customerId = body?.customer_id ? String(body.customer_id) : '';
    // El destino siempre es el teléfono guardado del cliente: nunca uno enviado por el llamante.
    if (!customerId) return Response.json({ error: 'customer_id es requerido' }, { status: 400 });

    let data = (body?.data && typeof body.data === 'object') ? { ...body.data } : {};
    if (body?.coupon_id && !data.coupon_id) data.coupon_id = body.coupon_id;
    if (body?.message && !data.message) data.message = body.message;
    delete data.customer_name;

    const customer = await db.Customer.get(customerId).catch((e: any) => (e.status === 404 ? null : Promise.reject(e)));
    if (!customer) {
      return Response.json({ error: 'Cliente no encontrado' }, { status: 404 });
    }

    if (templateType === 'points_update') {
      // Solo tras una venta real y reciente de este cliente; los datos salen de la venta, no del llamante.
      const saleId = data.sale_id ? String(data.sale_id) : '';
      const sale = saleId ? await db.Sale.get(saleId).catch((e: any) => (e.status === 404 ? null : Promise.reject(e))) : null;
      const recent = sale && Date.now() - new Date(sale.created_date).getTime() < 30 * 60 * 1000;
      if (!sale || sale.customer_id !== customer.id || sale.status === 'voided' || (!isManager && !recent)) {
        return Response.json({ error: 'Forbidden' }, { status: 403 });
      }
      data = { sale_id: sale.id, sale_total: Number(sale.total) || 0, is_credit: Boolean(data.is_credit) };
    }

    const customerName = String(customer.full_name || '').trim();
    const rawPhone = String(customer.phone || '').trim();

    const writeLog = async (entry: Record<string, any>) => {
      try {
        await db.WhatsAppLog.create({
          customer_id: customer?.id || customerId || '',
          customer_name: customerName,
          phone: entry.phone || rawPhone,
          template_type: templateType,
          message_preview: String(entry.message_preview || '').slice(0, 500),
          status: entry.status,
          provider_message_id: entry.provider_message_id || '',
          error_message: entry.error_message || '',
        });
      } catch (logErr) {
        console.error('Error registrando WhatsAppLog:', logErr);
      }
    };

    // 1) Respetar preferencia de opt-in del cliente
    if (customer && customer.whatsapp_opt_in === false) {
      const reason = 'Cliente con notificaciones de WhatsApp desactivadas (whatsapp_opt_in = false)';
      await writeLog({ phone: rawPhone, status: 'skipped', error_message: reason });
      return Response.json({ sent: false, status: 'skipped', reason: 'opt_out' });
    }

    // 2) Normalizar teléfono venezolano a 584XXXXXXXXX
    const normalizedPhone = normalizeVePhone(rawPhone);
    if (!normalizedPhone) {
      const reason = `Teléfono inválido para WhatsApp Venezuela: "${rawPhone || 'vacío'}"`;
      if (customer?.id) {
        await db.Customer.update(customer.id, { whatsapp_valid: false }).catch(() => {});
      }
      await writeLog({ phone: rawPhone, status: 'skipped', error_message: reason });
      return Response.json({ sent: false, status: 'skipped', reason: 'invalid_phone', error: reason });
    }

    // 3) Construir texto de la plantilla
    const message = await buildMessage(db, templateType, customer, data);

    // 4) Enviar mediante el proveedor configurado en Deno.env
    const result = await sendViaProvider(normalizedPhone, message, templateType);

    await writeLog({
      phone: normalizedPhone,
      message_preview: message,
      status: result.status,
      provider_message_id: result.providerMessageId || '',
      error_message: result.errorMessage || '',
    });

    if (customer?.id) {
      if (result.status === 'sent') {
        await db.Customer.update(customer.id, {
          whatsapp_valid: true,
          last_whatsapp_sent_at: new Date().toISOString(),
        }).catch(() => {});
      } else if (result.invalidNumber) {
        await db.Customer.update(customer.id, { whatsapp_valid: false }).catch(() => {});
      }
    }

    return Response.json({
      ok: result.status !== 'failed',
      sent: result.status === 'sent',
      status: result.status,
      phone: normalizedPhone,
      provider_message_id: result.providerMessageId || '',
      error: result.errorMessage || undefined,
      message_preview: message,
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || 'Error interno' }, { status: 500 });
  }
}