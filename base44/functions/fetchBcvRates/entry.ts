import { createClientFromRequest } from 'npm:@base44/sdk@0.8.49';

// Fuente principal: portal oficial del BCV (HTTPS y prueba HTTP con redirect manual).
// Espejos BCV verificados (sin API key, consultados en paralelo si falla el BCV directo):
//   1. DolarVZLA CDN: https://rates.dolarvzla.com/bcv/current.json
//   2. Crom Studio:   https://datos.cromstudio.com.ve/tasa
//   3. DolarApi:      https://ve.dolarapi.com/v1/euros
// Entre los espejos que respondan, siempre gana el que tenga la fecha de tasa
// (fecha valor / última actualización) más reciente.
const BCV_HTTPS_URL = 'https://www.bcv.org.ve/';
const BCV_HTTP_URL = 'http://www.bcv.org.ve/';
const DOLARVZLA_URL = 'https://rates.dolarvzla.com/bcv/current.json';
const CROMSTUDIO_URL = 'https://datos.cromstudio.com.ve/tasa';
const DOLARAPI_URL = 'https://ve.dolarapi.com/v1/euros';

const BCV_HTTPS_TIMEOUT_MS = 8_000;
const BCV_HTTP_TIMEOUT_MS = 5_000;
const MIRROR_TIMEOUT_MS = 8_000;

const SOURCE_BCV = 'BCV directo';
const SOURCE_DOLARVZLA = 'DolarVZLA (BCV)';
const SOURCE_CROMSTUDIO = 'Crom Studio (BCV)';
const SOURCE_DOLARAPI = 'DolarApi (BCV)';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'es-VE,es;q=0.9,en;q=0.8',
  'Cache-Control': 'no-cache',
  'Pragma': 'no-cache',
};

const JSON_HEADERS = {
  'User-Agent': BROWSER_HEADERS['User-Agent'],
  'Accept': 'application/json',
  'Cache-Control': 'no-cache',
};

const SPANISH_MONTHS: Record<string, string> = {
  enero: '01',
  febrero: '02',
  marzo: '03',
  abril: '04',
  mayo: '05',
  junio: '06',
  julio: '07',
  agosto: '08',
  septiembre: '09',
  setiembre: '09',
  octubre: '10',
  noviembre: '11',
  diciembre: '12',
};

interface RateCandidate {
  value: number;
  updatedAt: string | null;
  valueDateMs: number;
  updatedAtMs: number;
  source: string;
  priority: number;
}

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

function vetMidnightMs(year: string, month: string, day: string): number {
  const ms = Date.parse(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T00:00:00-04:00`);
  return Number.isFinite(ms) ? ms : 0;
}

function parseIsoOrSpanishValueDateMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const text = String(raw).trim();
  if (!text) return 0;

  // Caso 1: Fecha ISO simple YYYY-MM-DD (ej. "2026-12-08")
  const isoDateOnly = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    return vetMidnightMs(isoDateOnly[1], isoDateOnly[2], isoDateOnly[3]);
  }

  // Caso 2: Timestamp ISO completo (ej. "2026-12-07T00:00:00-04:00" o "2026-12-07T21:15:00Z")
  const parsed = Date.parse(text);
  if (Number.isFinite(parsed)) {
    // Convertir a fecha calendario de Venezuela (UTC-4)
    const vetDate = new Date(parsed - 4 * 60 * 60 * 1000);
    const y = String(vetDate.getUTCFullYear());
    const m = String(vetDate.getUTCMonth() + 1).padStart(2, '0');
    const d = String(vetDate.getUTCDate()).padStart(2, '0');
    return vetMidnightMs(y, m, d);
  }

  // Caso 3: Fecha en español (ej. "Lunes, 07 Diciembre  2026")
  const normalized = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const esMatch = normalized.match(/(\d{1,2})\s+(?:de\s+)?([a-z]+)\s+(?:de\s+)?(\d{4})/);
  if (esMatch) {
    const month = SPANISH_MONTHS[esMatch[2]];
    if (month) {
      return vetMidnightMs(esMatch[3], month, esMatch[1]);
    }
  }

  return 0;
}

function parseTimestampMs(raw: string | null | undefined): number {
  if (!raw) return 0;
  const text = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const ms = Date.parse(`${text}T00:00:00-04:00`);
    return Number.isFinite(ms) ? ms : 0;
  }
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : 0;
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

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  label: string
): Promise<Response> {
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

function parseBcvHtml(html: string): RateCandidate {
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

  const updatedAt = date ? date[1] : null;
  const valueDateMs = parseIsoOrSpanishValueDateMs(updatedAt);
  const updatedAtMs = parseTimestampMs(updatedAt) || valueDateMs;

  return {
    value,
    updatedAt,
    valueDateMs,
    updatedAtMs,
    source: SOURCE_BCV,
    priority: 0,
  };
}

async function readFromBcv(): Promise<RateCandidate> {
  const errors: string[] = [];

  // 1. Intento principal por HTTPS
  try {
    const res = await fetchWithTimeout(
      BCV_HTTPS_URL,
      { method: 'GET', headers: BROWSER_HEADERS, redirect: 'follow' },
      BCV_HTTPS_TIMEOUT_MS,
      'https://www.bcv.org.ve'
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''} en https://www.bcv.org.ve`);
    }
    const html = await res.text();
    return parseBcvHtml(html);
  } catch (err: any) {
    errors.push(String(err?.message || err));
  }

  // 2. Intento secundario por HTTP con redirect: 'manual' por si responde sin TLS estricto
  try {
    const res = await fetchWithTimeout(
      BCV_HTTP_URL,
      { method: 'GET', headers: BROWSER_HEADERS, redirect: 'manual' },
      BCV_HTTP_TIMEOUT_MS,
      'http://www.bcv.org.ve'
    );
    if (res.status >= 200 && res.status < 300) {
      const html = await res.text();
      return parseBcvHtml(html);
    }
    const loc = res.headers.get('location');
    throw new Error(
      `HTTP ${res.status}${loc ? ` -> ${loc}` : ''} en http://www.bcv.org.ve`
    );
  } catch (err: any) {
    errors.push(String(err?.message || err));
  }

  throw new Error(errors.join(' | '));
}

async function readFromDolarVzla(): Promise<RateCandidate> {
  const res = await fetchWithTimeout(
    DOLARVZLA_URL,
    { method: 'GET', headers: JSON_HEADERS },
    MIRROR_TIMEOUT_MS,
    'rates.dolarvzla.com'
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} en rates.dolarvzla.com`);
  }
  const payload = await res.json();
  const current = payload?.current;
  const value = Number(current?.eur);
  if (!(value > 0)) {
    throw new Error('rates.dolarvzla.com no devolvió current.eur válido');
  }
  const rawDate = current?.date ? String(current.date) : null;
  const valueDateMs = parseIsoOrSpanishValueDateMs(rawDate);
  const updatedAt = rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? `${rawDate}T00:00:00-04:00`
    : rawDate;
  const updatedAtMs = parseTimestampMs(updatedAt) || valueDateMs;

  return {
    value,
    updatedAt,
    valueDateMs,
    updatedAtMs,
    source: SOURCE_DOLARVZLA,
    priority: 1,
  };
}

async function readFromCromStudio(): Promise<RateCandidate> {
  const res = await fetchWithTimeout(
    CROMSTUDIO_URL,
    { method: 'GET', headers: JSON_HEADERS },
    MIRROR_TIMEOUT_MS,
    'datos.cromstudio.com.ve'
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} en datos.cromstudio.com.ve`);
  }
  const payload = await res.json();
  const value = Number(payload?.tasas?.EUR ?? payload?.tasas?.eur);
  if (!(value > 0)) {
    throw new Error('datos.cromstudio.com.ve no devolvió tasas.EUR válido');
  }
  const updatedAt = payload?.actualizado_el ? String(payload.actualizado_el) : null;
  const valueDateMs =
    parseIsoOrSpanishValueDateMs(payload?.fecha_valor) ||
    parseIsoOrSpanishValueDateMs(updatedAt);
  const updatedAtMs = parseTimestampMs(updatedAt) || valueDateMs;

  return {
    value,
    updatedAt: updatedAt || (payload?.fecha_valor ? String(payload.fecha_valor) : null),
    valueDateMs,
    updatedAtMs,
    source: SOURCE_CROMSTUDIO,
    priority: 2,
  };
}

async function readFromDolarApi(): Promise<RateCandidate> {
  const res = await fetchWithTimeout(
    DOLARAPI_URL,
    { method: 'GET', headers: JSON_HEADERS },
    MIRROR_TIMEOUT_MS,
    've.dolarapi.com/v1/euros'
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} en ve.dolarapi.com/v1/euros`);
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
  const updatedAt = entry.fechaActualizacion || (entry.fecha ? `${entry.fecha}T00:00:00-04:00` : null);
  const valueDateMs = parseIsoOrSpanishValueDateMs(updatedAt);
  const updatedAtMs = parseTimestampMs(updatedAt) || valueDateMs;

  return {
    value,
    updatedAt,
    valueDateMs,
    updatedAtMs,
    source: SOURCE_DOLARAPI,
    priority: 3,
  };
}

function pickFreshestCandidate(candidates: RateCandidate[]): RateCandidate {
  const sorted = [...candidates].sort((a, b) => {
    // 1. Prioriza siempre la fecha valor BCV más reciente (ej. 2026-12-08 > 2026-12-07)
    if (b.valueDateMs !== a.valueDateMs) return b.valueDateMs - a.valueDateMs;
    // 2. En empate de fecha valor, prioriza el timestamp de actualización más reciente
    if (b.updatedAtMs !== a.updatedAtMs) return b.updatedAtMs - a.updatedAtMs;
    // 3. En empate exacto, usa prioridad determinística
    return a.priority - b.priority;
  });
  return sorted[0];
}

async function readFromMirrors() {
  const mirrorDefs = [
    { name: SOURCE_DOLARVZLA, fn: readFromDolarVzla },
    { name: SOURCE_CROMSTUDIO, fn: readFromCromStudio },
    { name: SOURCE_DOLARAPI, fn: readFromDolarApi },
  ];

  const settled = await Promise.allSettled(mirrorDefs.map((m) => m.fn()));
  const candidates: RateCandidate[] = [];
  const errors: string[] = [];
  const diagnostics: Array<Record<string, unknown>> = [];

  settled.forEach((result, i) => {
    const label = mirrorDefs[i].name;
    if (result.status === 'fulfilled') {
      const c = result.value;
      candidates.push(c);
      diagnostics.push({
        source: c.source,
        ok: true,
        eur: c.value,
        updatedAt: c.updatedAt,
      });
    } else {
      const msg = String(result.reason?.message || result.reason || 'Error desconocido');
      errors.push(`${label}: ${msg}`);
      diagnostics.push({
        source: label,
        ok: false,
        error: msg,
      });
    }
  });

  if (candidates.length === 0) {
    throw new Error(errors.join(' | '));
  }

  return {
    winner: pickFreshestCandidate(candidates),
    diagnostics,
    mirrorErrors: errors,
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
    let eur: RateCandidate;
    let bcvDirectError = '';
    let mirrorsChecked: Array<Record<string, unknown>> = [];

    try {
      eur = await readFromBcv();
    } catch (e: any) {
      bcvDirectError = String(e?.message || e || 'Error desconocido al consultar BCV').slice(0, 400);
      console.warn('BCV directo falló, consultando espejos en paralelo:', bcvDirectError);
      try {
        const mirrorResult = await readFromMirrors();
        eur = mirrorResult.winner;
        mirrorsChecked = mirrorResult.diagnostics;
      } catch (mirrorErr: any) {
        const mirrorsError = String(mirrorErr?.message || mirrorErr || 'Error en espejos').slice(0, 500);
        const combined = `BCV directo: ${bcvDirectError} | Espejos: ${mirrorsError}`;
        // TODAS las fuentes fallaron: se conserva la tasa en caché y se registra el error.
        await upsert('eur_bcv_error', combined);
        await upsert('last_bcv_fetch_error', `${now} — ${combined}`);
        return Response.json({
          ok: false,
          kept_previous: true,
          error: combined,
          eur_rate_source: byKey.eur_rate_source?.value || '',
          eur_rate_updated_at: byKey.eur_rate_updated_at?.value || byKey.last_bcv_fetch_at?.value || '',
          eur_bcv_error: combined,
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
    await upsert('eur_bcv_error', '');

    return Response.json({
      ok: true,
      eur_ves: eur.value,
      published_at: eur.updatedAt,
      source: eur.source,
      eur_rate_source: eur.source,
      eur_rate_updated_at: now,
      eur_bcv_error: '',
      bcv_direct_error: bcvDirectError || null,
      mirrors_checked: mirrorsChecked,
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || 'Error interno' }, { status: 500 });
  }
}
