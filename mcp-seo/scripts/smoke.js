// Офлайн-проверка: поднимает сервер в памяти, подменяет fetch и проверяет,
// что инструменты регистрируются и ходят в правильные URL с правильными заголовками.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";

process.env.TOPVISOR_USER_ID = "1";
process.env.TOPVISOR_API_KEY = "tv-key";
process.env.YANDEX_OAUTH_TOKEN = "ya-token";

const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  const u = String(url);
  const json = (o) => new Response(JSON.stringify(o), { status: 200 });
  if (u.includes("projects_2/projects"))
    return json({ result: [{ id: 7, name: "Sakh", url: "https://sakh-travel.ru", searchers: [{ name: "Яндекс", regions: [{ index: 3, name: "Южно-Сахалинск" }] }] }] });
  if (u.includes("topvisor")) return json({ result: { ok: true } });
  if (u.endsWith("/management/v1/counters?per_page=1000")) return json({ counters: [{ id: 42, name: "S", site2: { site: "sakh-travel.ru" } }] });
  if (u.includes("/stat/v1/data"))
    return json({ query: { metrics: ["ym:s:visits"], dimensions: ["ym:s:lastTrafficSource"], date1: "a", date2: "b" }, data: [{ dimensions: [{ name: "Поиск" }], metrics: [10] }], totals: [10] });
  if (u.endsWith("/v4/user")) return json({ user_id: 99 });
  if (u.endsWith("/v4/user/99/hosts")) return json({ hosts: [{ host_id: "https:sakh-travel.ru:443", unicode_host_url: "https://sakh-travel.ru", verified: true }] });
  if (u.includes("search-queries/popular"))
    return json({ count: 1, queries: [{ query_text: "туры на сахалин", indicators: { TOTAL_SHOWS: 200, TOTAL_CLICKS: 10, AVG_SHOW_POSITION: 4.44 } }] });
  return json({});
};

const [a, b] = InMemoryTransport.createLinkedPair();
await createServer().connect(a);
const client = new Client({ name: "smoke", version: "0" });
await client.connect(b);

const { tools } = await client.listTools();
console.log(`Инструментов: ${tools.length}`);
console.log(tools.map((t) => t.name).join("\n"));

const assert = (cond, msg) => {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
};
const call = async (name, args) => {
  calls.length = 0;
  const r = await client.callTool({ name, arguments: args });
  assert(!r.isError, `${name}: ${r.content?.[0]?.text}`);
  return JSON.parse(r.content[0].text);
};

await call("topvisor_positions_summary", { site: "sakh-travel.ru" });
const tvCall = calls.at(-1);
assert(tvCall.url.endsWith("/get/positions_2/summary"), "topvisor url");
assert(tvCall.init.headers.Authorization === "bearer tv-key" && tvCall.init.headers["User-Id"] === "1", "topvisor headers");
assert(JSON.parse(tvCall.init.body).project_id === 7 && JSON.parse(tvCall.init.body).region_index === 3, "topvisor resolve");

const rep = await call("metrika_report", { site: "www.sakh-travel.ru", preset: "traffic_sources", goal_id: 5 });
const mUrl = new URL(calls.at(-1).url);
assert(mUrl.searchParams.get("ids") === "42", "metrika counter resolve");
assert(mUrl.searchParams.get("metrics").includes("ym:s:goal5reaches"), "metrika goal");
assert(calls.at(-1).init.headers.Authorization === "OAuth ya-token", "metrika auth");
assert(rep.rows[0]["ym:s:lastTrafficSource"] === "Поиск", "metrika compact");

const q = await call("webmaster_search_queries", { site: "sakh-travel.ru" });
const wUrl = calls.at(-1).url;
assert(wUrl.includes("/v4/user/99/hosts/https%3Asakh-travel.ru%3A443/search-queries/popular"), "webmaster url " + wUrl);
assert(new URL(wUrl).searchParams.getAll("query_indicator").length === 4, "webmaster indicators");
assert(q.queries[0].ctr === 5, "webmaster ctr");

const bad = await client.callTool({ name: "webmaster_summary", arguments: { site: "unknown.ru" } });
assert(bad.isError && bad.content[0].text.includes("не найден"), "error message");

console.log("\nOK: все проверки пройдены");
await client.close();
