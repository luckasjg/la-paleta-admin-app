import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { secrets, waitUntil } from 'base44:runtime';

// Palabras exactas de baja (opt-out) aceptadas en mensajes entrantes de texto.
const OPT_OUT_KEYWORDS = new Set(['BAJA', 'STOP', 'NO MAS', 'SALIR']);

// Orden estricto de progresión de estados de entrega (nunca retrocede).
const DELIVERY_RANK: Record<string, number> = {
  skipped: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Lee un secreto del entorno Base44 (`secrets.get`) con respaldo en `Deno.env.get`.
 * Ignora valores vacíos o marcados como "PENDIENTE".
 */
function readSecret(key: string): string {
  let raw = '';
  try {
    raw = (secrets.get(key) || '').trim();
  } catch {
    // respaldo a Deno.env
  }
  if (!raw) {
    try {
      if (typeof Deno !== 'undefined' && Deno.env?.get) {
        raw = (Deno.env.get(key) || '').trim();
      }
    } catch {
      // ignorar
    }
  }
  if (!raw || raw.toUpperCase() === 'PENDIENTE') return '';
  return raw;
}

/** Comparación en tiempo constante de dos buffers de bytes. */
function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/** Comparación en tiempo constante de cadenas UTF-8. */
function timingSafeEqualStr(a: string, b: string): boolean {
  return timingSafeEqualBytes(encoder.encode(a), encoder.encode(b));
}

/** Convierte una cadena hexadecimal válida a Uint8Array (null si es inválida). */
function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Valida la firma HMAC-SHA256 de Meta (`X-Hub-Signature-256: sha256=...`)
 * directamente sobre los bytes crudos (`ArrayBuffer`/`Uint8Array`) usando
 * Web Crypto API y comparación en tiempo constante.
 */
async function verifyMetaSignature(
  rawBytes: Uint8Array,
  signatureHeader: string,
  appSecret: string
): Promise<boolean> {
  if (!appSecret || !signatureHeader) return false;
  const trimmed = signatureHeader.trim();
  if (!trimmed.toLowerCase().startsWith('sha256=')) return false;

  const providedHex = trimmed.slice(7).trim();
  const providedBytes = hexToBytes(providedHex);
  if (!providedBytes || providedBytes.length !== 32) return false;

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const computedBuf = await crypto.subtle.sign('HMAC', cryptoKey, rawBytes);
  const computedBytes = new Uint8Array(computedBuf);
  return timingSafeEqualBytes(computedBytes, providedBytes);
}

/**
 * Normaliza teléfonos móviles venezolanos al formato 584XXXXXXXXX (12 dígitos).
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

function parseMetaTimestamp(ts: unknown): string {
  const num = Number(ts);
  if (Number.isFinite(num) && num > 0) {
    // Meta envía timestamps en segundos Unix
    const ms = num > 1e12 ? num : num * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  return new Date().toISOString();
}

function formatMetaErrors(errors: unknown): string {
  if (!Array.isArray(errors) || errors.length === 0) return '';
  return errors
    .map((e: any) => {
      const code = e?.code != null ? `[${e.code}]` : '';
      const title = e?.title ? String(e.title) : '';
      const msg = e?.message ? String(e.message) : '';
      const details = e?.error_data?.details ? String(e.error_data.details) : '';
      return [code, title, msg, details].filter(Boolean).join(' ').trim();
    })
    .filter(Boolean)
    .join(' | ')
    .slice(0, 500);
}

function isOptOutText(raw: unknown): boolean {
  const normalized = String(raw || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .toUpperCase();
  return OPT_OUT_KEYWORDS.has(normalized);
}

/**
 * Busca clientes por teléfono normalizado (584XXXXXXXXX), contemplando los
 * formatos locales más comunes almacenados en Customer.phone.
 */
async function findCustomersByPhone(db: any, rawSenderPhone: string): Promise<any[]> {
  const normalizedVe = normalizeVePhone(rawSenderPhone);
  const rawDigits = rawSenderPhone.replace(/\D/g, '');
  if (!normalizedVe && !rawDigits) return [];

  const exactCandidates = new Set<string>();
  if (rawSenderPhone) exactCandidates.add(rawSenderPhone);
  if (rawDigits) exactCandidates.add(rawDigits);
  if (normalizedVe) {
    const local10 = normalizedVe.slice(2); // 4121234567
    exactCandidates.add(normalizedVe); // 584121234567
    exactCandidates.add(`+${normalizedVe}`); // +584121234567
    exactCandidates.add(`0${local10}`); // 04121234567
    exactCandidates.add(local10); // 4121234567
  }

  // 1) Consulta rápida por coincidencia exacta de formatos frecuentes
  const directRes = await db.Customer.filter(
    { phone: { $in: [...exactCandidates] } },
    { limit: 50 }
  ).catch(() => []);
  const directMatches = toItems(directRes);
  if (directMatches.length > 0) return directMatches;

  // 2) Respaldo paginado con cursor: clientes guardados con guiones o espacios (ej. "0412-123-4567")
  const matches: any[] = [];
  const matchesPhone = (c: any): boolean => {
    const cPhone = String(c?.phone || '').trim();
    if (!cPhone) return false;
    if (normalizedVe) return normalizeVePhone(cPhone) === normalizedVe;
    return cPhone.replace(/\D/g, '') === rawDigits;
  };

  let cursor: string | null = null;
  let pages = 0;
  const MAX_PAGES = 40; // Hasta 20.000 clientes (40 x 500) sin truncarse por el límite por defecto
  do {
    const page: any = await db.Customer.filter(
      {},
      { sort: '-created_date', limit: 500, ...(cursor ? { cursor } : {}) }
    ).catch(() => null);
    if (!page) break;
    const batch = toItems(page);
    for (const c of batch) {
      if (matchesPhone(c)) matches.push(c);
    }
    if (Array.isArray(page) || !page.has_more || !page.next_cursor) {
      cursor = null;
    } else {
      cursor = String(page.next_cursor);
    }
    pages++;
  } while (cursor && pages < MAX_PAGES);

  return matches;
}

async function handleStatuses(db: any, statuses: any[]): Promise<void> {
  for (const st of statuses) {
    const providerMessageId = String(st?.id || '').trim();
    const incomingStatus = String(st?.status || '').trim().toLowerCase();
    if (!providerMessageId || !incomingStatus) continue;

    const logsRes = await db.WhatsAppLog.filter(
      { provider_message_id: providerMessageId },
      { limit: 10 }
    ).catch((err: any) => {
      console.error('[whatsappWebhook] Error buscando WhatsAppLog:', err);
      return [];
    });
    const logs = toItems(logsRes);
    if (logs.length === 0) continue;

    const eventIso = parseMetaTimestamp(st?.timestamp);
    const errorsSummary = formatMetaErrors(st?.errors);

    for (const log of logs) {
      const currentStatus = String(log.status || '').trim().toLowerCase();

      if (incomingStatus === 'failed') {
        // No degradar mensajes que ya fueron confirmados como delivered o read.
        if (currentStatus === 'delivered' || currentStatus === 'read') continue;
        await db.WhatsAppLog.update(log.id, {
          status: 'failed',
          error_message: errorsSummary || log.error_message || 'Entrega fallida reportada por Meta',
          status_updated_at: eventIso,
        }).catch((err: any) => {
          console.error('[whatsappWebhook] Error actualizando WhatsAppLog (failed):', err);
        });
        continue;
      }

      if (incomingStatus === 'sent' || incomingStatus === 'delivered' || incomingStatus === 'read') {
        const incomingRank = DELIVERY_RANK[incomingStatus];
        const currentRank = DELIVERY_RANK[currentStatus] ?? -1;

        // Progresión estrictamente hacia adelante: sent (1) -> delivered (2) -> read (3).
        // Si el estado actual era 'failed', solo permitir actualización si llegó delivered/read.
        if (currentStatus === 'failed') {
          if (incomingStatus !== 'delivered' && incomingStatus !== 'read') continue;
        } else if (incomingRank <= currentRank) {
          continue;
        }

        const patch: Record<string, any> = {
          status: incomingStatus,
          status_updated_at: eventIso,
        };
        if (incomingStatus === 'delivered') patch.delivered_at = eventIso;
        if (incomingStatus === 'read') patch.read_at = eventIso;

        await db.WhatsAppLog.update(log.id, patch).catch((err: any) => {
          console.error('[whatsappWebhook] Error actualizando WhatsAppLog:', err);
        });
      }
    }
  }
}

async function handleMessages(db: any, messages: any[], contacts: any[]): Promise<void> {
  const contactList = Array.isArray(contacts) ? contacts : [];

  for (const msg of messages) {
    if (!msg || typeof msg !== 'object') continue;

    // Soporte seguro para cuentas con username / BSUID donde `from` o `wa_id` pueden venir vacíos.
    const rawFrom = String(msg.from || '').trim();
    const fromUserId = String(msg.from_user_id || '').trim();
    const matchedContact = contactList.find(
      (c: any) =>
        (rawFrom && String(c?.wa_id || '').trim() === rawFrom) ||
        (fromUserId && (String(c?.user_id || '').trim() === fromUserId || String(c?.bsuid || '').trim() === fromUserId))
    );
    const contactWaId = String(matchedContact?.wa_id || '').trim();
    const senderPhone = rawFrom || contactWaId;

    const msgType = String(msg.type || '').trim().toLowerCase();
    const textBody = msgType === 'text' ? String(msg.text?.body || '') : '';

    if (!textBody || !isOptOutText(textBody)) continue;

    if (!senderPhone) {
      console.warn('[whatsappWebhook] Baja solicitada sin número de teléfono (BSUID/username):', {
        message_id: msg.id || null,
        from_user_id: fromUserId || null,
        keyword: textBody.trim(),
      });
      continue;
    }

    const customers = await findCustomersByPhone(db, senderPhone);
    if (customers.length === 0) {
      console.log('[whatsappWebhook] Baja solicitada por teléfono no registrado en Customer:', {
        phone: normalizeVePhone(senderPhone) || senderPhone,
        message_id: msg.id || null,
      });
      continue;
    }

    for (const customer of customers) {
      if (customer.whatsapp_opt_in === false) continue;
      await db.Customer.update(customer.id, { whatsapp_opt_in: false }).catch((err: any) => {
        console.error('[whatsappWebhook] Error marcando opt-out en Customer:', customer.id, err);
      });
      console.log('[whatsappWebhook] Cliente dado de baja de WhatsApp (opt-out):', {
        customer_id: customer.id,
        phone: normalizeVePhone(senderPhone) || senderPhone,
        keyword: textBody.trim().toUpperCase(),
      });
    }
  }
}

async function processWebhookPayload(base44: any, payload: any): Promise<void> {
  const db = base44.asServiceRole.entities;
  const entries = Array.isArray(payload?.entry) ? payload.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray(entry?.changes) ? entry.changes : [];
    for (const change of changes) {
      const field = String(change?.field || '').trim();
      const value = change?.value || {};

      if (field === 'message_template_status_update') {
        console.log(
          '[whatsappWebhook] message_template_status_update:',
          JSON.stringify({
            entry_id: entry?.id || null,
            event: value?.event || null,
            message_template_id: value?.message_template_id || null,
            message_template_name: value?.message_template_name || null,
            message_template_language: value?.message_template_language || null,
            reason: value?.reason || null,
            disable_info: value?.disable_info || null,
            other_info: value?.other_info || null,
          })
        );
        continue;
      }

      if (Array.isArray(value?.statuses) && value.statuses.length > 0) {
        await handleStatuses(db, value.statuses);
      }

      if (Array.isArray(value?.messages) && value.messages.length > 0) {
        await handleMessages(db, value.messages, value?.contacts || []);
      }
    }
  }
}

/**
 * Ejecuta el procesamiento en segundo plano sin bloquear el HTTP 200 hacia Meta.
 * Usa `waitUntil` de `base44:runtime` (con respaldo a `EdgeRuntime.waitUntil`).
 */
function runInBackground(task: Promise<unknown>): void {
  const safeTask = task.catch((err) => {
    console.error('[whatsappWebhook] Error en procesamiento en segundo plano:', err);
  });

  try {
    if (typeof waitUntil === 'function') {
      waitUntil(safeTask);
      return;
    }
  } catch {
    // respaldo
  }

  const edgeRuntime = (globalThis as any).EdgeRuntime;
  if (edgeRuntime && typeof edgeRuntime.waitUntil === 'function') {
    edgeRuntime.waitUntil(safeTask);
  }
}

export default async function (req: Request): Promise<Response> {
  try {
    const method = req.method.toUpperCase();

    // 1) Verificación inicial del webhook de Meta (GET)
    if (method === 'GET') {
      const url = new URL(req.url);
      const mode = url.searchParams.get('hub.mode') || '';
      const token = url.searchParams.get('hub.verify_token') || '';
      const challenge = url.searchParams.get('hub.challenge');
      const expectedToken = readSecret('WHATSAPP_VERIFY_TOKEN');

      if (
        mode === 'subscribe' &&
        expectedToken &&
        token &&
        challenge !== null &&
        timingSafeEqualStr(token, expectedToken)
      ) {
        return new Response(challenge, {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      return new Response('Forbidden', {
        status: 403,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    // 2) Recepción de eventos de Meta (POST)
    if (method === 'POST') {
      // Leer bytes crudos con arrayBuffer() ANTES de decodificar JSON para HMAC-SHA256 exacto
      const rawBytes = new Uint8Array(await req.arrayBuffer());
      const appSecret = readSecret('META_APP_SECRET');
      if (!appSecret) {
        console.error('[whatsappWebhook] META_APP_SECRET no configurado; rechazando petición.');
        return new Response('Unauthorized', {
          status: 401,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      const signatureHeader =
        req.headers.get('x-hub-signature-256') ||
        req.headers.get('X-Hub-Signature-256') ||
        '';
      const signatureValid = await verifyMetaSignature(rawBytes, signatureHeader, appSecret);
      if (!signatureValid) {
        console.warn('[whatsappWebhook] Firma X-Hub-Signature-256 inválida o ausente.');
        return new Response('Forbidden', {
          status: 403,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      let payload: any;
      try {
        const rawText = rawBytes.byteLength > 0 ? decoder.decode(rawBytes) : '';
        payload = rawText ? JSON.parse(rawText) : {};
      } catch {
        return new Response('Bad Request: invalid JSON', {
          status: 400,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }

      const base44 = createClientFromRequest(req);
      // Responder 200 de inmediato a Meta y persistir en segundo plano con waitUntil
      runInBackground(processWebhookPayload(base44, payload));

      return new Response('EVENT_RECEIVED', {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    return new Response('Method Not Allowed', {
      status: 405,
      headers: {
        Allow: 'GET, POST',
        'Content-Type': 'text/plain; charset=utf-8',
      },
    });
  } catch (error: any) {
    console.error('[whatsappWebhook] Error no controlado:', error);
    return new Response('Internal Server Error', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}
