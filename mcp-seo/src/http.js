// Общий HTTP-помощник: таймаут, понятные ошибки, без утечки токенов в логи.

const TIMEOUT_MS = Number(process.env.SEO_MCP_TIMEOUT_MS || 60000);

export class ApiError extends Error {
  constructor(service, status, details) {
    super(`${service}: HTTP ${status}${details ? ` — ${details}` : ""}`);
    this.service = service;
    this.status = status;
  }
}

export function requireEnv(name, hint) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Не задана переменная окружения ${name}. ${hint}`);
  }
  return value.trim();
}

/** Собирает query string; массивы превращаются в повторяющиеся параметры (?a=1&a=2). */
export function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) value.forEach((v) => qs.append(key, String(v)));
    else qs.append(key, String(value));
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export async function request(service, url, { method = "GET", headers = {}, body } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === "AbortError") throw new Error(`${service}: превышено время ожидания (${TIMEOUT_MS} мс)`);
    throw new Error(`${service}: сетевая ошибка — ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const details =
      (data && typeof data === "object" && (data.message || data.error_message || data.error_code || JSON.stringify(data.errors || data))) ||
      String(text).slice(0, 500);
    throw new ApiError(service, res.status, details);
  }
  return data;
}

/** Даты по умолчанию: последние N дней (по UTC), формат YYYY-MM-DD. */
export function defaultDates(days = 30) {
  const to = new Date();
  const from = new Date(to.getTime() - (days - 1) * 86400000);
  const fmt = (d) => d.toISOString().slice(0, 10);
  return { from: fmt(from), to: fmt(to) };
}

/** Нормализует домен: "https://www.Site.ru/" -> "site.ru". */
export function normalizeDomain(s) {
  return String(s)
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[:/].*$/, "");
}
