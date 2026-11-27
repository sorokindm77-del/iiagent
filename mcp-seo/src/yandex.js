// Яндекс Метрика и Яндекс Вебмастер (один OAuth-токен на оба сервиса).
import { request, requireEnv, buildQuery, normalizeDomain } from "./http.js";

const HINT = "Получите OAuth-токен Яндекса с правами metrika:read и webmaster:hostinfo (см. README).";

function auth() {
  return { Authorization: `OAuth ${requireEnv("YANDEX_OAUTH_TOKEN", HINT)}` };
}

/* ------------------------------ Метрика ------------------------------ */
const METRIKA = "https://api-metrika.yandex.net";

export async function metrikaCounters() {
  const data = await request("Метрика", `${METRIKA}/management/v1/counters${buildQuery({ per_page: 1000 })}`, { headers: auth() });
  return (data.counters || []).map((c) => ({ id: c.id, name: c.name, site: c.site2?.site ?? c.site, status: c.status, permission: c.permission }));
}

export async function resolveCounter({ counter_id, site }) {
  if (counter_id) return Number(counter_id);
  if (!site) throw new Error("Укажите counter_id или site (домен сайта).");
  const target = normalizeDomain(site);
  const counters = await metrikaCounters();
  const found = counters.find((c) => normalizeDomain(c.site || "") === target);
  if (!found) throw new Error(`В Метрике нет счётчика для ${target}. Доступные: ${counters.map((c) => `${c.site} (${c.id})`).join(", ") || "нет"}`);
  return Number(found.id);
}

export async function metrikaGoals(counterId) {
  const data = await request("Метрика", `${METRIKA}/management/v1/counter/${counterId}/goals`, { headers: auth() });
  return (data.goals || []).map((g) => ({ id: g.id, name: g.name, type: g.type, is_retargeting: g.is_retargeting }));
}

export async function metrikaReport({ counterId, metrics, dimensions, date1, date2, filters, sort, limit, group, accuracy }) {
  const url =
    `${METRIKA}/stat/v1/data` +
    buildQuery({
      ids: counterId,
      metrics: metrics.join(","),
      dimensions: dimensions?.length ? dimensions.join(",") : undefined,
      date1,
      date2,
      filters,
      sort,
      limit,
      group,
      accuracy: accuracy ?? "full",
      lang: "ru",
    });
  const data = await request("Метрика", url, { headers: auth() });
  return compactMetrika(data);
}

export async function metrikaByTime({ counterId, metrics, date1, date2, group = "day", filters }) {
  const url =
    `${METRIKA}/stat/v1/data/bytime` +
    buildQuery({ ids: counterId, metrics: metrics.join(","), date1, date2, group, filters, accuracy: "full", lang: "ru" });
  const data = await request("Метрика", url, { headers: auth() });
  return {
    metrics: data.query?.metrics,
    dates: data.time_intervals?.map((t) => t[0]),
    totals: data.totals,
    series: (data.data || []).map((row) => ({ dimensions: row.dimensions?.map((d) => d.name), metrics: row.metrics })),
  };
}

/** Сжимает ответ Метрики в удобную для чтения таблицу. */
function compactMetrika(data) {
  const dims = data.query?.dimensions || [];
  const mets = data.query?.metrics || [];
  const rows = (data.data || []).map((row) => {
    const o = {};
    row.dimensions?.forEach((d, i) => (o[dims[i]] = d.name ?? d.id ?? null));
    row.metrics?.forEach((m, i) => (o[mets[i]] = typeof m === "number" ? Math.round(m * 100) / 100 : m));
    return o;
  });
  const totals = {};
  mets.forEach((m, i) => (totals[m] = typeof data.totals?.[i] === "number" ? Math.round(data.totals[i] * 100) / 100 : data.totals?.[i]));
  return {
    period: { date1: data.query?.date1, date2: data.query?.date2 },
    sampled: data.sampled,
    total_rows: data.total_rows,
    totals,
    rows,
  };
}

/* ----------------------------- Вебмастер ----------------------------- */
const WM = "https://api.webmaster.yandex.net/v4";
let cachedUserId;

async function wm(path, { method = "GET", query, body } = {}) {
  return request("Вебмастер", `${WM}${path}${buildQuery(query)}`, { method, headers: auth(), body });
}

export async function webmasterUserId() {
  if (!cachedUserId) cachedUserId = (await wm("/user")).user_id;
  return cachedUserId;
}

export async function webmasterHosts() {
  const uid = await webmasterUserId();
  const data = await wm(`/user/${uid}/hosts`);
  return (data.hosts || []).map((h) => ({
    host_id: h.host_id,
    url: h.unicode_host_url || h.ascii_host_url,
    verified: h.verified,
    main_mirror: h.main_mirror?.unicode_host_url,
  }));
}

/** host_id вида "https:sakh-travel.ru:443" или домен "sakh-travel.ru". */
export async function resolveHost({ host_id, site }) {
  if (host_id) return host_id;
  if (!site) throw new Error("Укажите site (домен) или host_id.");
  const target = normalizeDomain(site);
  const hosts = await webmasterHosts();
  const matches = hosts.filter((h) => normalizeDomain(h.url) === target);
  if (!matches.length) throw new Error(`Сайт ${target} не найден в Вебмастере. Доступные: ${hosts.map((h) => h.url).join(", ") || "нет"}`);
  // Предпочитаем подтверждённый https-хост без www.
  matches.sort((a, b) => score(b) - score(a));
  return matches[0].host_id;
  function score(h) {
    return (h.verified ? 4 : 0) + (h.host_id.startsWith("https:") ? 2 : 0) + (h.url.includes("://www.") ? 0 : 1);
  }
}

async function hostPath(args, suffix = "") {
  const uid = await webmasterUserId();
  const hostId = await resolveHost(args);
  return `/user/${uid}/hosts/${encodeURIComponent(hostId)}${suffix}`;
}

export async function webmasterSummary(args) {
  return wm(await hostPath(args, "/summary"));
}

export async function webmasterQueries(args, { date_from, date_to, order_by = "TOTAL_SHOWS", limit = 100, offset = 0 }) {
  const data = await wm(await hostPath(args, "/search-queries/popular"), {
    query: {
      order_by,
      query_indicator: ["TOTAL_SHOWS", "TOTAL_CLICKS", "AVG_SHOW_POSITION", "AVG_CLICK_POSITION"],
      date_from,
      date_to,
      limit,
      offset,
    },
  });
  return {
    period: { date_from: data.date_from, date_to: data.date_to },
    count: data.count,
    queries: (data.queries || []).map((q) => {
      const ind = q.indicators || {};
      const shows = ind.TOTAL_SHOWS ?? 0;
      const clicks = ind.TOTAL_CLICKS ?? 0;
      return {
        query: q.query_text,
        shows,
        clicks,
        ctr: shows ? Math.round((clicks / shows) * 10000) / 100 : 0,
        avg_show_position: round(ind.AVG_SHOW_POSITION),
        avg_click_position: round(ind.AVG_CLICK_POSITION),
      };
    }),
  };
}

export async function webmasterIndexing(args, { date_from, date_to }) {
  const [history, inSearch] = await Promise.all([
    wm(await hostPath(args, "/indexing/history"), { query: { date_from, date_to } }),
    wm(await hostPath(args, "/search-urls/in-search/history"), { query: { date_from, date_to } }).catch((e) => ({ error: e.message })),
  ]);
  return { crawled_by_http_code: history.indicators, pages_in_search: inSearch.history ?? inSearch };
}

export async function webmasterSearchEvents(args, { limit = 100, offset = 0 }) {
  return wm(await hostPath(args, "/search-urls/events/samples"), { query: { limit, offset } });
}

export async function webmasterDiagnostics(args) {
  return wm(await hostPath(args, "/diagnostics"));
}

export async function webmasterSitemaps(args) {
  return wm(await hostPath(args, "/sitemaps"), { query: { limit: 100 } });
}

export async function webmasterRecrawl(args, url) {
  const path = await hostPath(args, "/recrawl/queue");
  const result = await wm(path, { method: "POST", body: { url } });
  const quota = await wm(await hostPath(args, "/recrawl/quota")).catch(() => null);
  return { queued: result, quota };
}

export async function webmasterRecrawlQuota(args) {
  return wm(await hostPath(args, "/recrawl/quota"));
}

function round(n) {
  return typeof n === "number" ? Math.round(n * 10) / 10 : n ?? null;
}
