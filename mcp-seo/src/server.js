// Описание инструментов MCP-сервера: Топвизор, Яндекс Метрика, Яндекс Вебмастер.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as tv from "./topvisor.js";
import * as ya from "./yandex.js";
import { defaultDates } from "./http.js";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Формат даты YYYY-MM-DD");
const site = z.string().optional().describe("Домен сайта, например sakh-travel.ru");

function ok(data) {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}

function wrap(fn) {
  return async (args) => {
    try {
      return ok(await fn(args ?? {}));
    } catch (err) {
      return { isError: true, content: [{ type: "text", text: err.message || String(err) }] };
    }
  };
}

export function createServer() {
  const server = new McpServer({ name: "seo-connectors", version: "0.1.0" });
  const tool = (name, description, inputSchema, handler, annotations = { readOnlyHint: true }) =>
    server.registerTool(name, { description, inputSchema, annotations }, wrap(handler));

  /* ============================== Топвизор ============================== */
  tool("topvisor_projects", "Топвизор: список проектов с поисковиками и регионами (index региона нужен для позиций).", {}, () => tv.listProjects());

  tool(
    "topvisor_regions",
    "Топвизор: регионы и поисковики проекта (index, Яндекс/Google, город, устройство).",
    { project_id: z.number().int().optional(), site },
    async (a) => tv.projectRegions(await tv.resolveProject(a)),
  );

  tool(
    "topvisor_positions_summary",
    "Топвизор: сводка позиций между двумя датами — средняя позиция, видимость, ТОП-3/10/30, динамика.",
    {
      project_id: z.number().int().optional(),
      site,
      region_index: z.number().int().optional().describe("Индекс региона; по умолчанию первый регион проекта"),
      date1: date.optional().describe("Начальная дата, по умолчанию 30 дней назад"),
      date2: date.optional().describe("Конечная дата, по умолчанию сегодня"),
    },
    async (a) => {
      const projectId = await tv.resolveProject(a);
      const regionIndex = a.region_index ?? (await tv.projectRegions(projectId))[0]?.index;
      const d = defaultDates(30);
      return tv.positionsSummary({ projectId, regionIndex, date1: a.date1 ?? d.from, date2: a.date2 ?? d.to });
    },
  );

  tool(
    "topvisor_positions_history",
    "Топвизор: позиции каждого запроса по датам проверок (и релевантные URL).",
    {
      project_id: z.number().int().optional(),
      site,
      region_indexes: z.array(z.number().int()).optional().describe("По умолчанию все регионы проекта"),
      date1: date.optional(),
      date2: date.optional(),
      limit: z.number().int().min(1).max(10000).optional().describe("Максимум запросов, по умолчанию 500"),
    },
    async (a) => {
      const projectId = await tv.resolveProject(a);
      const regionIndexes = a.region_indexes ?? (await tv.projectRegions(projectId)).map((r) => r.index);
      const d = defaultDates(14);
      return tv.positionsHistory({ projectId, regionIndexes, date1: a.date1 ?? d.from, date2: a.date2 ?? d.to, limit: a.limit ?? 500 });
    },
  );

  tool(
    "topvisor_keywords",
    "Топвизор: семантическое ядро проекта (запросы и группы).",
    { project_id: z.number().int().optional(), site, limit: z.number().int().min(1).max(10000).optional() },
    async (a) => tv.keywords({ projectId: await tv.resolveProject(a), limit: a.limit ?? 1000 }),
  );

  tool(
    "topvisor_check_price",
    "Топвизор: стоимость проверки позиций проекта (ничего не списывает).",
    { project_id: z.number().int().optional(), site },
    async (a) => tv.checkPrice(await tv.resolveProject(a)),
  );

  tool(
    "topvisor_start_check",
    "Топвизор: ЗАПУСТИТЬ проверку позиций проекта. Списывает деньги с баланса Топвизора — перед вызовом узнайте цену через topvisor_check_price и спросите подтверждение у пользователя.",
    { project_id: z.number().int().optional(), site },
    async (a) => tv.startCheck(await tv.resolveProject(a)),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  );

  tool(
    "topvisor_api",
    "Топвизор: произвольный вызов API v2 (для методов, которых нет в других инструментах). Документация: https://topvisor.com/ru/api/v2/",
    {
      operation: z.enum(["get"]).describe("Разрешено только чтение (get)"),
      path: z.string().regex(/^[a-z0-9_]+\/[a-z0-9_\/]+$/i).describe("Например positions_2/searchers_regions или snapshots_2/history"),
      params: z.record(z.string(), z.any()).optional(),
    },
    (a) => tv.call(a.operation, a.path, a.params ?? {}),
  );

  /* =========================== Яндекс Метрика =========================== */
  tool("metrika_counters", "Метрика: список счётчиков (id, сайт, статус).", {}, () => ya.metrikaCounters());

  tool(
    "metrika_goals",
    "Метрика: цели счётчика (id цели нужен для конверсий, ym:s:goal<ID>reaches).",
    { counter_id: z.number().int().optional(), site },
    async (a) => ya.metrikaGoals(await ya.resolveCounter(a)),
  );

  const PRESETS = {
    overview: { metrics: ["ym:s:visits", "ym:s:users", "ym:s:pageviews", "ym:s:bounceRate", "ym:s:pageDepth", "ym:s:avgVisitDurationSeconds"], dimensions: [] },
    traffic_sources: { metrics: ["ym:s:visits", "ym:s:users", "ym:s:bounceRate", "ym:s:avgVisitDurationSeconds"], dimensions: ["ym:s:lastTrafficSource"] },
    search_engines: { metrics: ["ym:s:visits", "ym:s:users", "ym:s:bounceRate"], dimensions: ["ym:s:lastSearchEngineRoot"] },
    landing_pages: { metrics: ["ym:s:visits", "ym:s:users", "ym:s:bounceRate", "ym:s:avgVisitDurationSeconds"], dimensions: ["ym:s:startURL"] },
    organic_landing_pages: {
      metrics: ["ym:s:visits", "ym:s:users", "ym:s:bounceRate"],
      dimensions: ["ym:s:startURL"],
      filters: "ym:s:lastTrafficSource=='organic'",
    },
    utm_campaigns: { metrics: ["ym:s:visits", "ym:s:users", "ym:s:bounceRate"], dimensions: ["ym:s:lastUTMSource", "ym:s:lastUTMMedium", "ym:s:lastUTMCampaign"] },
    direct_campaigns: { metrics: ["ym:s:visits", "ym:s:users", "ym:s:bounceRate"], dimensions: ["ym:s:lastDirectClickOrderName"] },
    regions: { metrics: ["ym:s:visits", "ym:s:users"], dimensions: ["ym:s:regionCity"] },
    devices: { metrics: ["ym:s:visits", "ym:s:users", "ym:s:bounceRate"], dimensions: ["ym:s:deviceCategory"] },
  };

  tool(
    "metrika_report",
    "Метрика: отчёт по визитам. Готовые пресеты: " +
      Object.keys(PRESETS).join(", ") +
      ". Можно задать свои metrics/dimensions (формат ym:s:...). goal_id добавляет достижения и конверсию цели. Справка: https://yandex.ru/dev/metrika/ru/stat/",
    {
      counter_id: z.number().int().optional(),
      site,
      preset: z.enum(Object.keys(PRESETS)).optional().describe("По умолчанию overview"),
      metrics: z.array(z.string()).max(20).optional(),
      dimensions: z.array(z.string()).max(10).optional(),
      goal_id: z.number().int().optional().describe("Добавить достижения и конверсию этой цели"),
      filters: z.string().optional().describe("Фильтр Метрики, напр. ym:s:lastTrafficSource=='organic'"),
      date1: date.optional().describe("По умолчанию 30 дней назад"),
      date2: date.optional().describe("По умолчанию сегодня"),
      sort: z.string().optional().describe("Например -ym:s:visits"),
      limit: z.number().int().min(1).max(100000).optional(),
    },
    async (a) => {
      const counterId = await ya.resolveCounter(a);
      const p = PRESETS[a.preset ?? (a.metrics ? "" : "overview")] ?? { metrics: [], dimensions: [] };
      const metrics = [...(a.metrics ?? p.metrics)];
      if (a.goal_id) metrics.push(`ym:s:goal${a.goal_id}reaches`, `ym:s:goal${a.goal_id}conversionRate`);
      if (!metrics.length) throw new Error("Укажите preset или metrics.");
      const filters = [p.filters, a.filters].filter(Boolean).join(" AND ") || undefined;
      const d = defaultDates(30);
      return ya.metrikaReport({
        counterId,
        metrics,
        dimensions: a.dimensions ?? p.dimensions,
        filters,
        date1: a.date1 ?? d.from,
        date2: a.date2 ?? d.to,
        sort: a.sort ?? ((a.dimensions ?? p.dimensions).length ? `-${metrics[0]}` : undefined),
        limit: a.limit ?? 100,
      });
    },
  );

  tool(
    "metrika_timeline",
    "Метрика: динамика метрик по дням/неделям/месяцам (например визиты из поиска по дням).",
    {
      counter_id: z.number().int().optional(),
      site,
      metrics: z.array(z.string()).max(10).optional().describe("По умолчанию визиты и посетители"),
      goal_id: z.number().int().optional(),
      group: z.enum(["day", "week", "month"]).optional(),
      filters: z.string().optional(),
      date1: date.optional(),
      date2: date.optional(),
    },
    async (a) => {
      const counterId = await ya.resolveCounter(a);
      const metrics = [...(a.metrics ?? ["ym:s:visits", "ym:s:users"])];
      if (a.goal_id) metrics.push(`ym:s:goal${a.goal_id}reaches`);
      const d = defaultDates(30);
      return ya.metrikaByTime({ counterId, metrics, group: a.group, filters: a.filters, date1: a.date1 ?? d.from, date2: a.date2 ?? d.to });
    },
  );

  /* ========================== Яндекс Вебмастер ========================== */
  tool("webmaster_hosts", "Вебмастер: список сайтов (host_id, подтверждён ли, главное зеркало).", {}, () => ya.webmasterHosts());

  tool("webmaster_summary", "Вебмастер: сводка по сайту — ИКС, страницы в поиске, исключённые, проблемы.", { site, host_id: z.string().optional() }, (a) =>
    ya.webmasterSummary(a),
  );

  tool(
    "webmaster_search_queries",
    "Вебмастер: популярные поисковые запросы — показы, клики, CTR, средняя позиция показа и клика.",
    {
      site,
      host_id: z.string().optional(),
      date_from: date.optional().describe("По умолчанию 30 дней назад"),
      date_to: date.optional(),
      order_by: z.enum(["TOTAL_SHOWS", "TOTAL_CLICKS"]).optional(),
      limit: z.number().int().min(1).max(500).optional(),
      offset: z.number().int().min(0).optional(),
    },
    (a) => {
      const d = defaultDates(30);
      return ya.webmasterQueries(a, { date_from: a.date_from ?? d.from, date_to: a.date_to ?? d.to, order_by: a.order_by, limit: a.limit ?? 100, offset: a.offset ?? 0 });
    },
  );

  tool(
    "webmaster_indexing",
    "Вебмастер: история обхода роботом (по HTTP-кодам) и число страниц в поиске.",
    { site, host_id: z.string().optional(), date_from: date.optional(), date_to: date.optional() },
    (a) => {
      const d = defaultDates(90);
      return ya.webmasterIndexing(a, { date_from: a.date_from ?? d.from, date_to: a.date_to ?? d.to });
    },
  );

  tool(
    "webmaster_search_events",
    "Вебмастер: последние появления и исключения страниц из поиска (с причиной исключения).",
    { site, host_id: z.string().optional(), limit: z.number().int().min(1).max(100).optional(), offset: z.number().int().min(0).optional() },
    (a) => ya.webmasterSearchEvents(a, { limit: a.limit, offset: a.offset }),
  );

  tool("webmaster_diagnostics", "Вебмастер: диагностика сайта — фатальные, критичные и прочие проблемы.", { site, host_id: z.string().optional() }, (a) =>
    ya.webmasterDiagnostics(a),
  );

  tool("webmaster_sitemaps", "Вебмастер: файлы Sitemap сайта и их статус.", { site, host_id: z.string().optional() }, (a) => ya.webmasterSitemaps(a));

  tool("webmaster_recrawl_quota", "Вебмастер: сколько страниц ещё можно отправить на переобход сегодня.", { site, host_id: z.string().optional() }, (a) =>
    ya.webmasterRecrawlQuota(a),
  );

  tool(
    "webmaster_recrawl",
    "Вебмастер: отправить страницу на переобход роботом Яндекса (расходует дневную квоту).",
    { site, host_id: z.string().optional(), url: z.string().url().describe("Полный URL страницы") },
    (a) => ya.webmasterRecrawl(a, a.url),
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  );

  return server;
}
