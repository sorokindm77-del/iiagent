// Топвизор API v2: https://topvisor.com/ru/api/v2/
import { request, requireEnv, normalizeDomain } from "./http.js";

const BASE = "https://api.topvisor.com/v2/json";
const HINT = "Ключ API и User-Id берутся в Топвизоре: Профиль → Настройки → API (см. README).";

function creds() {
  return {
    userId: requireEnv("TOPVISOR_USER_ID", HINT),
    apiKey: requireEnv("TOPVISOR_API_KEY", HINT),
  };
}

/**
 * Вызов метода Топвизора.
 * @param {string} operation get | add | edit | del
 * @param {string} path например "projects_2/projects" или "positions_2/history"
 */
export async function call(operation, path, params = {}) {
  const { userId, apiKey } = creds();
  const data = await request("Топвизор", `${BASE}/${operation}/${path}`, {
    method: "POST",
    headers: { "User-Id": userId, Authorization: `bearer ${apiKey}` },
    body: params,
  });
  if (data && Array.isArray(data.errors) && data.errors.length) {
    const msg = data.errors.map((e) => `${e.code ?? ""} ${e.string ?? e.message ?? JSON.stringify(e)}`.trim()).join("; ");
    throw new Error(`Топвизор: ${msg}`);
  }
  return data && typeof data === "object" && "result" in data ? data.result : data;
}

export function listProjects() {
  return call("get", "projects_2/projects", {
    show_searchers_and_regions: 1,
    fields: ["id", "name", "url", "date", "positions_date", "status_positions"],
  });
}

/** Находит проект по id или по домену сайта. */
export async function resolveProject({ project_id, site }) {
  if (project_id) return Number(project_id);
  if (!site) throw new Error("Укажите project_id или site (домен проекта в Топвизоре).");
  const target = normalizeDomain(site);
  const projects = await listProjects();
  const found = (projects || []).find((p) => normalizeDomain(p.url || p.site || "") === target);
  if (!found) {
    const known = (projects || []).map((p) => p.url || p.name).join(", ");
    throw new Error(`В Топвизоре нет проекта для ${target}. Доступные проекты: ${known || "нет"}`);
  }
  return Number(found.id);
}

/** Регионы проекта (index нужен для запросов позиций). */
export async function projectRegions(projectId) {
  const projects = await listProjects();
  const p = (projects || []).find((x) => Number(x.id) === Number(projectId));
  if (!p) return [];
  const out = [];
  for (const s of p.searchers || []) {
    for (const r of s.regions || []) {
      out.push({ index: r.index, searcher: s.name ?? s.key, region: r.name, region_key: r.key, lang: r.lang, device: r.device_name ?? r.device });
    }
  }
  return out;
}

export function positionsSummary({ projectId, regionIndex, date1, date2 }) {
  return call("get", "positions_2/summary", {
    project_id: projectId,
    region_index: regionIndex,
    dates: [date1, date2],
    show_dynamics: 1,
    show_tops: 1,
    show_avg: 1,
    show_visibility: 1,
    show_median: 1,
  });
}

export function positionsHistory({ projectId, regionIndexes, date1, date2, limit }) {
  return call("get", "positions_2/history", {
    project_id: projectId,
    regions_indexes: regionIndexes,
    date1,
    date2,
    type_range: 2, // все даты проверок в периоде
    show_headers: 1,
    show_exists_dates: 1,
    positions_fields: ["position", "relevant_url"],
    fields: ["name"],
    limit,
  });
}

export function keywords({ projectId, limit }) {
  return call("get", "keywords_2/keywords", {
    project_id: projectId,
    fields: ["id", "name", "group_name", "tags"],
    limit,
  });
}

export function checkPrice(projectId) {
  return call("get", "positions_2/checker/price", { filters: [{ name: "id", operator: "EQUALS", values: [projectId] }] });
}

export function startCheck(projectId) {
  return call("edit", "positions_2/checker/go", { filters: [{ name: "id", operator: "EQUALS", values: [projectId] }] });
}
