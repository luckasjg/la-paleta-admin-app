import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';

// Fuente principal: página oficial del BCV (se actualiza apenas publica,
// incluso si la "Fecha Valor" corresponde al siguiente día hábil).
// Respaldo: ve.dolarapi.com endpoint oficial de euros (/v1/euros).
const BCV_URL = 'https://www.bcv.org.ve/';
const FALLBACK_URL = 'https://ve.dolarapi.com/v1/euros';
const BCV_TIMEOUT_MS = 10_000;
const FALLBACK_TIMEOUT_MS = 10_000;

const SOURCE_BCV = 'BCV directo';
const SOURCE_DOLARAPI = 'Respaldo DolarApi';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'es-VE,es;q=0.9,en;q=0.8',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache',
};

function parseBcvNumber(raw: string): number {
  const cleaned = String(raw || '')
    .replace(/<[^>]*>/g, '')
    .replace(/[^\d.,]/g, '')
    .trim();
  if (!cleaned) return NaN;
  // Formato venezolano: punto para miles y coma para decimales (ej. "1.017,39420000")
  const normalized = cleaned.includes(',')
    ? cleaned.replace(/\./g, '').replace(',', '.')
    : cleaned;
  const value = Number.parseFloat(normalized);
  return Number.isFinite(value) ? value : NaN;
}

function describeFetchError(err: any, targetLabel: string, timeoutMs: number): string {
  if (err?.name === 'AbortError' || err?.name === 'TimeoutError') {
    return `Timeout (${Math.round(timeoutMs / 1000)}s) al conectar con ${targetLabel}`;
  }
  const causeMsg = err?.cause?.message ? ` (${err.cause.message})` : '';
  const code = err?.code || err?.cause?.code;
  const prefix = code ? `[${code}] ` : '';
  const msg = String(err?.message || err || 'Error desconocido');
  return `${prefix}${msg}${causeMsg}`;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number, label: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    throw new Error(describeFetchError(err, label, timeoutMs));
  } finally {
    clearTimeout(timer);
  }
}

async function readFromBcv() {
  const res = await fetchWithTimeout(
    BCV_URL,
    { method: 'GET', headers: BROWSER_HEADERS, redirect: 'follow' },
    BCV_TIMEOUT_MS,
    'bcv.org.ve'
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''} en bcv.org.ve`);
  }
  const html = await res.text();
  // Extrae el valor dentro de #euro ... <strong>...</strong>
  const block = html.match(/id=["']euro["'][\s\S]*?<strong[^>]*>([\s\S]*?)<\/strong>/i);
  if (!block) {
    throw new Error('Selector #euro strong no encontrado en el HTML del BCV');
  }
  const value = parseBcvNumber(block[1]);
  if (!(value > 0)) {
    throw new Error(`Valor inválido en #euro strong: "${block[1].trim().slice(0, 40)}"`);
  }
  const date =
    html.match(/content=["']([^"']+)["'][^>]*class=["'][^"']*date-display-single[^"']*["']/i) ||
    html.match(/class=["'][^"']*date-display-single[^"']*["'][^>]*content=["']([^"']+)["']/i);

  return {
    value,
    updatedAt: date ? date[1] : null,
    source: SOURCE_BCV,
  };
}

async function readFromFallback() {
  const res = await fetchWithTimeout(
    FALLBACK_URL,
    { method: 'GET', headers: { Accept: 'application/json' } },
    FALLBACK_TIMEOUT_MS,
    've.dolarapi.com/v1/euros'
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''} en ve.dolarapi.com/v1/euros`);
  }
  const payload = await res.json();
  let entry: any = null;
  if (Array.isArray(payload)) {
    entry =
      payload.find((x) => String(x?.fuente || '').toLowerCase() === 'oficial') ||
      payload.find((x) => /oficial/i.test(String(x?.nombre || ''))) ||
      payload[0];
  } else if (payload && typeof payload === 'object') {
    entry = payload;
  }

  if (!entry) {
    throw new Error('ve.dolarapi.com/v1/euros no devolvió registros');
  }
  const value = Number(entry.promedio ?? entry.venta ?? entry.compra);
  if (!(value > 0)) {
    throw new Error('ve.dolarapi.com/v1/euros no devolvió una tasa EUR válida');
  }
  return {
    value,
    updatedAt: entry.fechaActualizacion || (entry.fecha ? `${entry.fecha}T00:00:00-04:00` : null),
    source: SOURCE_DOLARAPI,
  };
}

export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e?.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });
    const settings = base44.asServiceRole.entities.ShopSetting;

    const existing = await settings.list();
    const byKey: Record<string, any> = {};
    for (const row of existing || []) byKey[row.key] = row;

    const upsert = async (key: string, value: unknown) => {
      const clean = String(value);
      const row = byKey[key];
      if (row && row.value === clean) return;
      if (row) {
        await settings.update(row.id, { value: clean });
        row.value = clean;
      } else {
        const created = await settings.create({ key, value: clean });
        byKey[key] = created || { key, value: clean };
      }
    };

    const now = new Date().toISOString();
    let eur;
    let bcvError = '';

    try {
      eur = await readFromBcv();
    } catch (e: any) {
      bcvError = String(e?.message || e || 'Error desconocido al consultar BCV').slice(0, 400);
      console.error('BCV directo falló:', bcvError);
      try {
        eur = await readFromFallback();
      } catch (fetchError: any) {
        const fallbackErr = String(fetchError?.message || fetchError || 'Error en respaldo').slice(0, 300);
        const combined = `${bcvError} | Respaldo: ${fallbackErr}`;
        // Ambas fuentes fallaron: se conserva la tasa anterior pero se registra el diagnóstico.
        await upsert('eur_bcv_error', bcvError);
        await upsert('last_bcv_fetch_error', `${now} — ${combined}`);
        return Response.json({
          ok: false,
          kept_previous: true,
          error: combined,
          eur_rate_source: byKey.eur_rate_source?.value || '',
          eur_rate_updated_at: byKey.eur_rate_updated_at?.value || byKey.last_bcv_fetch_at?.value || '',
          eur_bcv_error: bcvError,
          eur_ves: byKey.exchange_rate_eur_ves?.value || null,
        });
      }
    }

    await upsert('exchange_rate_eur_ves', eur.value);
    await upsert('last_bcv_fetch_at', now);
    await upsert('last_bcv_publish_date', eur.updatedAt || '');
    await upsert('last_bcv_fetch_error', '');
    await upsert('eur_rate_source', eur.source);
    await upsert('eur_rate_updated_at', now);
    await upsert('eur_bcv_error', bcvError);

    return Response.json({
      ok: true,
      eur_ves: eur.value,
      published_at: eur.updatedAt,
      source: eur.source,
      eur_rate_source: eur.source,
      eur_rate_updated_at: now,
      eur_bcv_error: bcvError,
      bcv_error: bcvError || null,
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || 'Error interno' }, { status: 500 });
  }
}
