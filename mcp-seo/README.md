# SEO-коннектор для Claude: Топвизор, Яндекс Метрика, Яндекс Вебмастер

MCP-сервер, который даёт Claude доступ к позициям (Топвизор), трафику и целям (Метрика),
поисковым запросам и индексации (Вебмастер). Сайты можно указывать просто доменом:
`sakh-travel.ru`, `prosakh.ru`, `guest-sakhalin.ru`, `flagman-tur.ru`, `sakh-mebel.ru`, `so-fl.ru`, `daryutebe.ru`.

Ключи передаются только через переменные окружения и в репозиторий не попадают.

## Что умеет

| Сервис | Инструменты |
|---|---|
| Топвизор | `topvisor_projects`, `topvisor_regions`, `topvisor_positions_summary` (средняя позиция, видимость, ТОП-3/10/30), `topvisor_positions_history` (позиции по датам), `topvisor_keywords`, `topvisor_check_price`, `topvisor_start_check`*, `topvisor_api` (любой get-метод) |
| Метрика | `metrika_counters`, `metrika_goals`, `metrika_report` (пресеты: `overview`, `traffic_sources`, `search_engines`, `landing_pages`, `organic_landing_pages`, `utm_campaigns`, `direct_campaigns`, `regions`, `devices` + любые свои метрики и конверсия цели), `metrika_timeline` (динамика по дням/неделям) |
| Вебмастер | `webmaster_hosts`, `webmaster_summary` (ИКС, страницы в поиске), `webmaster_search_queries` (показы, клики, CTR, позиция), `webmaster_indexing`, `webmaster_search_events` (что выпало из поиска и почему), `webmaster_diagnostics`, `webmaster_sitemaps`, `webmaster_recrawl_quota`, `webmaster_recrawl`* |

\* Меняют состояние: `topvisor_start_check` списывает деньги с баланса Топвизора, `webmaster_recrawl` тратит дневную квоту переобхода. Остальные инструменты только читают.

Примеры вопросов Claude:
- «Как изменились позиции sakh-travel.ru за месяц? Какие запросы выпали из ТОП-10?»
- «Сколько заявок (цель „Заявка“) пришло с поиска на flagman-tur.ru за ноябрь против октября?»
- «По каким запросам prosakh.ru много показов, но низкий CTR?»
- «Какие страницы guest-sakhalin.ru исключены из поиска и почему?»

---

## Шаг 1. Ключ Топвизора

1. Войдите в [topvisor.com](https://topvisor.com).
2. Откройте настройки аккаунта, раздел **API** (обычно: аватар в правом верхнем углу → «Настройки» → вкладка «API»).
3. Скопируйте **User-Id** (числовой ID пользователя) и **API-ключ** (если ключа нет, нажмите «Создать»).

Это будут `TOPVISOR_USER_ID` и `TOPVISOR_API_KEY`.

## Шаг 2. OAuth-токен Яндекса (один на Метрику и Вебмастер)

1. Войдите в тот Яндекс-аккаунт, где подключены счётчики Метрики и сайты в Вебмастере.
2. Откройте [oauth.yandex.ru/client/new](https://oauth.yandex.ru/client/new) и создайте приложение:
   - название любое, например «Claude SEO»;
   - платформа: **Веб-сервисы**, Redirect URI: `https://oauth.yandex.ru/verification_code`;
   - доступы:
     - **Яндекс.Метрика** → «Получение статистики, чтение параметров своих и доверенных счётчиков» (`metrika:read`);
     - **Яндекс.Вебмастер** → «Получение информации о сайтах» (`webmaster:hostinfo`) и «Добавление сайтов, получение статуса подтверждения прав» (`webmaster:verify`).
3. После создания скопируйте **ClientID** приложения.
4. Откройте в браузере ссылку, подставив свой ClientID:
   `https://oauth.yandex.ru/authorize?response_type=token&client_id=ВАШ_CLIENT_ID`
5. Разрешите доступ, и Яндекс покажет токен. Это `YANDEX_OAUTH_TOKEN`.

Токен действует около года. Когда истечёт, повторите пункт 4.

## Шаг 3. Установка

Нужен Node.js 18 или новее ([nodejs.org](https://nodejs.org)).

```bash
git clone https://github.com/sorokindm77-del/iiagent.git
cd iiagent/mcp-seo
npm install
npm run check   # офлайн-проверка, ключи не нужны
```

## Шаг 4. Подключение к Claude

### Вариант А. Claude Desktop (проще всего)

Откройте Claude Desktop → **Settings → Developer → Edit Config** и добавьте в `claude_desktop_config.json`
(путь замените на свой):

```json
{
  "mcpServers": {
    "seo": {
      "command": "node",
      "args": ["/Users/dmitri/iiagent/mcp-seo/src/index.js"],
      "env": {
        "TOPVISOR_USER_ID": "123456",
        "TOPVISOR_API_KEY": "ваш-ключ-топвизора",
        "YANDEX_OAUTH_TOKEN": "ваш-токен-яндекса"
      }
    }
  }
}
```

На Windows путь пишется так: `"C:\\Users\\Dmitri\\iiagent\\mcp-seo\\src\\index.js"`.
Перезапустите Claude Desktop, инструменты появятся в меню коннекторов.

### Вариант Б. Claude Code

```bash
claude mcp add seo \
  -e TOPVISOR_USER_ID=123456 -e TOPVISOR_API_KEY=... -e YANDEX_OAUTH_TOKEN=... \
  -- node /путь/к/iiagent/mcp-seo/src/index.js
```

### Вариант В. Кастомный коннектор в claude.ai (веб, телефон, проекты)

claude.ai подключается к коннектору из интернета, поэтому сервер нужно запустить на хостинге с публичным HTTPS-адресом
(VPS, Render, Railway, Timeweb Cloud и т.п.):

```bash
export TOPVISOR_USER_ID=... TOPVISOR_API_KEY=... YANDEX_OAUTH_TOKEN=...
export MCP_SECRET=$(openssl rand -hex 24)   # длинный случайный секрет
export PORT=8787
npm run start:http
```

Сервер отвечает только по адресу `https://ваш-домен/mcp/<MCP_SECRET>`, все остальные пути отдают 404.
Этот адрес добавьте в claude.ai: **Settings → Connectors → Add custom connector**. Держите адрес в секрете:
кто его знает, тот может читать вашу статистику.

---

## Переменные окружения

| Переменная | Нужна для |
|---|---|
| `TOPVISOR_USER_ID`, `TOPVISOR_API_KEY` | Топвизор |
| `YANDEX_OAUTH_TOKEN` | Метрика и Вебмастер |
| `MCP_SECRET`, `PORT` | только HTTP-режим |
| `SEO_MCP_TIMEOUT_MS` | таймаут запросов, по умолчанию 60000 |

Если какой-то ключ не задан, остальные сервисы всё равно работают, а Claude получит понятную ошибку, что именно не настроено.
