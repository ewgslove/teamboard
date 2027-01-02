# Вход и права доступа в Tandem

[Архитектура](ARCHITECTURE.md) · [API досок](API.md) · [Настройки Web](../web/README.md#подключение-ядра) · [Ядро](../core/README.md) · [Telegram](../telegram/README.md) · [MCP](mcp/README.md)

В Web реализован клиент OAuth. Для тестов есть заглушка сервера авторизации. Сам сервер авторизации ядра, Telegram и MCP пока не реализованы. Локальный вход через готовый профиль работает без OAuth.

Ниже разобраны сценарии из [задания от 27 декабря 2026 года](https://github.com/VladimirChabanov/alg_and_prog_2026/tree/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details). Полные списки задач и проверок разбиты по исполнителям — [ядро](requirements/core.md), [Web](requirements/web.md), [бот](../telegram/README.md#вход-по-коду) и [MCP](../mcp/README.md#подключение-к-ядру). Для Web указано поведение текущего кода. Перед подключением остальных клиентов проверьте [открытые вопросы](#что-нужно-согласовать).

## Какой токен куда отправлять

Сервер авторизации выдаёт токен для одного получателя. Клиент указывает его в параметре `resource`, а сервер записывает в поле `aud` подписанного токена. Поле `sub` обозначает пользователя, `client_id` — приложение, `scope` — выданные права.

| Кто отправляет запрос | Куда | Что передаёт |
| --- | --- | --- |
| Браузер | Web, например `GET /api/workspace` | Cookie `session_id`. Токены остаются на сервере Web |
| Web, Telegram или MCP | API досок по адресу `CORE_URL` | Токен для `urn:core:internal` с `core:read:write` |
| Web или Telegram | Сервер авторизации, например `GET /users/me`, `POST /oauth2/device/confirm` и `POST /users/me/logout` | Токен для `https://<app-host>` с `core:read:write` |
| Клиент ИИ-агента | MCP по адресу `https://<app-host>/mcp` | Токен для `https://<app-host>/mcp` с `mcp:read:write` |

`CORE_URL` — сетевой адрес API. `urn:core:internal` — идентификатор ресурса. Серверные клиенты передают токен доступа в заголовке `Authorization: Bearer <access_token>`. Перед чтением и записью ядро проверяет членство и роль пользователя в проекте. Системная роль администратора сама по себе не даёт прав на доску.

## Регистрация клиентов

1. Разработчик ядра сообщает команде адрес сервера авторизации (`AUTH_ISSUER`) и `CORE_URL` для нужного окружения. В задании издатель токенов находится на `https://<app-host>`. Вне локального компьютера используйте HTTPS.
2. Клиент запрашивает `GET /.well-known/oauth-authorization-server` у доверенного издателя. В [AUT-06] заданы `authorization_endpoint` (`/oauth2/authorize`), `device_authorization_endpoint` (`/oauth2/device/authorize`), `token_endpoint` (`/oauth2/token`) и `jwks_uri` (`/oauth2/jwks`). [Web](../web/server/auth/oauth.ts) сверяет издателя и адреса с настройками.
3. Для предварительной регистрации администратор сервера авторизации отправляет `POST /admin/clients` по [AUT-08]. Нужны активная учётная запись с ролью `admin` и токен для издателя с `admin:read:write`. В JSON передают `client_name`, `client_type`, `redirect_uris`, `grant_types` и `allowed_scopes`.
4. В ответе `201 Created` сервер выдаёт `client_id`. Секрет конфиденциального клиента показывается один раз. Передайте его владельцу сервиса через защищённый канал. У Web, бота и MCP свои настройки. Секреты, коды входа и токены не должны попадать в Git, журналы или сообщения об ошибках.

| Клиент | Что учесть при регистрации |
| --- | --- |
| Web | Конфиденциальный клиент. Для входа по коду Web требует `AUTH_CLIENT_SECRET`. Адрес возврата — `<APP_ORIGIN>/login/callback`. Нужны вход через провайдера и по коду устройства, обновление и обмен токена. Web запрашивает `core:read:write admin:read:write`. Для входа достаточно выданного `core:read:write` |
| Telegram | Боту нужны вход по коду, доступ к доскам и обмен для подтверждения входа на другом устройстве и общего выхода. Условия регистрации и обновления токена предстоит согласовать |
| MCP | Клиент агента запрашивает доступ к MCP. Серверу MCP нужен обмен на токен досок. До регистрации проверьте ограничение [AUT-30](#обмен-токенов) |

Для `POST /oauth2/token` используйте `application/x-www-form-urlencoded`. По [AUT-27] конфиденциальный клиент передаёт в форме `client_id` и `client_secret`. Публичный клиент передаёт `client_id` без секрета. В обоих случаях укажите `grant_type` и параметры выбранного способа получения токена.

## Вход через GitHub и Яндекс

1. Браузер открывает `/login?type=github` или `/login?type=yandex`. [Web](../web/server/auth/login.ts) сохраняет попытку входа, задаёт cookie `auth_session_id` с `Path=/login` и отправляет браузер на `GET /oauth2/authorize` с `state`, `idp_hint`, `resource=urn:core:internal` и параметрами PKCE (`S256`).
2. После входа у провайдера сервер авторизации возвращает браузер на `/login/callback`. Web однократно извлекает попытку, проверяет `state` и меняет `code` на пару токенов с `grant_type=authorization_code`, тем же `redirect_uri`, `resource` и сохранённым `code_verifier`. См. [AUT-20] и [AUT-28].
3. Web проверяет полученный JWT, создаёт сессию и перенаправляет браузер на `/home`. При отмене, неверном `state` или повторном возврате новая сессия не создаётся.

## Вход по коду

Сценарий предусмотрен для Web и [бота](../telegram/README.md). В Web он начинается с `/login?type=code`.

1. Клиент запрашивает `POST /oauth2/device/authorize` с PKCE S256 и ресурсом досок. Пользователю показывает `user_code` и ссылку для подтверждения. `device_code` и `code_verifier` остаются у клиента. По [AUT-25] код действует 300 секунд, начальный интервал опроса составляет 5 секунд.
2. Пользователь открывает в Web `/login/device` на устройстве, где он уже вошёл. Браузер отправляет введённый `user_code` через `POST /login/device`. Web запрашивает `GET /oauth2/device/confirm?user_code=…` и показывает название клиента, ресурс и права.
3. Пользователь подтверждает или отклоняет вход. Браузер отправляет `POST /login/device/confirm` в Web. [Web](../web/server/auth/device.ts) отправляет серверу авторизации `POST /oauth2/device/confirm` с токеном для издателя и полями формы `user_code`, `action` (`approve` или `deny`). Сервер определяет пользователя по токену. См. [AUT-26].
4. Клиент, начавший вход, опрашивает `POST /oauth2/token` с `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `device_code`, `code_verifier` и `resource`. Браузер для этого вызывает `GET /login/code/poll` у Web. Бот будет опрашивать сервер авторизации сам.

По [AUT-31] и [правилам опроса](https://www.rfc-editor.org/rfc/rfc8628.html#section-3.5) при `authorization_pending` дождитесь следующего интервала. При `slow_down` увеличьте интервал на 5 секунд для всех следующих запросов. При `access_denied` или `expired_token` остановите опрос. После одобрения клиент получает пару токенов только один раз.

Возможен и обратный порядок. Человек начинает вход в браузере и вводит показанный код в уже подключённом боте. Тогда сведения о запросе по [AUT-26] показывает бот, он же отправляет решение от имени вошедшего пользователя. Опрос продолжает Web. [Пошаговая проверка в Telegram](../telegram/README.md#вход-по-коду).

## Обмен токенов

[Web](../web/server/auth/oauth.ts) обменивает токен досок на токен для издателя перед запросами к профилям, подтверждением устройства и выходом на всех устройствах. [MCP](mcp/README.md) должен [проверить токен агента](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization#token-handling) для `/mcp` и обменять его на токен для `urn:core:internal`. В обоих случаях пользователь остаётся тем же.

Для [обмена токена](https://www.rfc-editor.org/rfc/rfc8693.html#section-2.1) по [AUT-30] добавьте к форме `POST /oauth2/token` следующие поля. В Telegram обмен потребуется при подтверждении входа другого устройства и выходе со всех устройств по [AUT-15].

| Поле | Значение |
| --- | --- |
| `grant_type` | `urn:ietf:params:oauth:grant-type:token-exchange` |
| `subject_token` | Исходный токен доступа |
| `subject_token_type` | `urn:ietf:params:oauth:token-type:access_token` |
| `resource` | `https://<app-host>` для Web и Telegram при обращении к серверу авторизации или `urn:core:internal` для MCP |

Сервер выдаёт новый `access_token` без `refresh_token`. Исходный токен сохраняет свой срок и назначение. Проверьте `sub`, `aud` и права до обращения к целевому сервису. При отказе обмена запрос к нему не отправляйте.

Web при обмене добавляет `scope=core:read:write`. В ответе Web ожидает ровно это значение `scope`, а также `issued_token_type=urn:ietf:params:oauth:token-type:access_token`, `token_type=Bearer` и `expires_in` в секундах. [Клиент профилей](../web/server/auth/accounts.ts) умеет читать `GET /users/me` и `GET /users/{user_id}`. Браузерные маршруты чтения этих профилей ещё не подключены.

**Ограничение для MCP.** На шаге 9 [AUT-30] сервер сравнивает `client_id` из исходного токена с идентификатором клиента, который выполняет обмен. Если токен выдан агенту, а обмен запрашивает сервер MCP под другим ID, ответом будет `400 invalid_grant`. Если выбранный клиент требует разных ID, согласуйте изменение сценария с преподавателем. Не передавайте секрет сервера агенту или исходный токен в API досок.

## Как обрабатывать ошибки

| Где произошла ошибка | Что делать |
| --- | --- |
| `/oauth2/token`, HTTP 400 | Прочитать `error`. Для `invalid_client` проверить настройки клиента, для `unauthorized_client` — разрешённые гранты, для `invalid_target` и `invalid_scope` — ресурс и права |
| `invalid_grant` | При обновлении завершить сессию и предложить вход. При обмене проверить срок исходного токена и совпадение `client_id`. Повтор с теми же данными не поможет |
| API досок, HTTP 401 или 403 | При 401 восстановить авторизацию. При 403 сообщить об отсутствии доступа. Не менять карточку и не показывать закрытые данные |
| Тайм-аут после отправки команды | Результат записи неизвестен. Сверить состояние доски. Для повтора той же команды сохранить [`requestId` и тело запроса](API.md) |

## Сессии и выход

По [AUT-04.1] токен доступа действует 5 минут. Сервис выбирает открытый ключ из [JWKS][AUT-07] по полю `kid`, проверяет подпись RS256, издателя, получателя, срок и права. По [AUT-29] для обновления клиент передаёт `grant_type=refresh_token`, одноразовый `refresh_token` и исходный `resource`. Сохраните оба новых токена вместе. Повторное использование прежнего токена обновления вернёт `invalid_grant`.

Экземпляры Web используют одну базу PostgreSQL, одинаковые настройки клиента и один внешний адрес. [Попытки входа](../web/server/auth/attempts.ts) и [сессии](../web/server/auth/sessions.ts) доступны каждому экземпляру. При обновлении Web блокирует строку сессии и повторно проверяет срок. Второй запрос получает уже обновлённую пару. Серверу авторизации также нужно общее хранилище для кодов, решений пользователя и токенов обновления.

| Запрос браузера | Что делает Web |
| --- | --- |
| `POST /logout` | Удаляет текущую сессию и очищает cookie. Остальные устройства остаются подключёнными |
| `POST /logout/all` | Вызывает [`POST /users/me/logout`][AUT-15] с токеном для издателя. После подтверждения удаляет все сессии Web этого пользователя в том же окружении |
| `POST /logout/all` при недоступном издателе | Завершает текущую сессию и предупреждает, что выход на остальных устройствах не подтверждён |

По [AUT-15] издатель удаляет токены обновления пользователя. Уже выданные токены доступа других клиентов могут действовать до истечения их срока. Следующая попытка обновить удалённый токен вернёт `invalid_grant` и потребует нового входа.

## Что нужно согласовать

| С кем | Вопрос |
| --- | --- |
| Ядро и Telegram | [AUT-08] требует непустой массив `redirect_uris` и разрешает `refresh_token` только вместе с `authorization_code`. Как зарегистрировать бота для входа по коду и обновления токена? |
| Ядро и MCP | Кто получает исходный токен и кто выполняет обмен с тем же `client_id`? Проверить на выбранном клиенте агента, прежде чем подключать доски |
| Ядро и Web | [AUT-25] возвращает ссылку на `/oauth2/device/confirm`, [WEB-12] просит показать полученную ссылку. Web ведёт пользователя на `/login/device` по [WEB-14], а подтверждение отправляет серверу по [WEB-16]. Какой адрес видит пользователь? |
| Web | [WEB-08] начинает вход с `/login`, [WEB-10] упоминает `/auth/login`. Web использует первый путь. [WEB-07] задаёт версию в пути браузера (`/api/v1`) и передачу ответа сервиса. [Текущий Web](../web/server/app.ts) обслуживает `/api/*` без версии и преобразует ответы. Единый ответ `401 session_expired` при отказе обмена для API профиля пока не реализован |
| Web и ядро | [WEB-04.1], [WEB-07.1] и [обе проверки JWT](requirements/web.md) требуют запас в 60 секунд. Сейчас Web выбирает более ранний срок из `exp` и `expires_in` без запаса. [WEB-04] и [WEB-06] завершают сессию при неудачном обновлении. Web удаляет её при `invalid_grant`, но сохраняет при временной сетевой ошибке |
| Web и ядро | По [WEB-17] обычный выход оставляет токен обновления действующим. Web пытается отозвать его, если издатель указал `revocation_endpoint` |

## Проверка интеграции

Для проверки используйте изолированный стенд и вымышленные данные. Тесты Web работают с заглушками. Перед подключением команды повторите сценарии с отдельным сервером авторизации.

- [Вход и сессии](../web/tests/auth.test.ts). Начать вход через один экземпляр Web, завершить через другой. Повторный callback не создаёт вторую сессию. При двух одновременных запросах с истёкшим токеном происходит одно обновление.
- [Код и обмен](../web/tests/grants.test.ts). Проверить одобрение, отказ, истечение кода, `slow_down` и смену пользователя в ответе. Отдельно проверить оба направления обмена. [Заглушка Web](../web/tests/issuer.ts) поддерживает только обмен токена досок на токен профиля.
- [Выход](../web/tests/login.spec.ts). Проверить два устройства, [недоступность издателя](../web/tests/auth.test.ts) и повторный вход. После общего выхода старый токен обновления должен быть отклонён.
- На общем стенде проверить, что клиент с правом чтения видит доску, но не может перенести карточку. При ошибке обмена у MCP число обращений к ядру должно остаться нулевым.

[AUT-04.1]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-04.1.md
[AUT-06]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-06.md
[AUT-07]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-07.md
[AUT-08]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-08.md
[AUT-15]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-15.md
[AUT-20]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-20.md
[AUT-25]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-25.md
[AUT-26]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-26.md
[AUT-27]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-27.md
[AUT-28]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-28.md
[AUT-29]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-29.md
[AUT-30]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-30.md
[AUT-31]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-31.md
[WEB-04]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-04.md
[WEB-04.1]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-04.1.md
[WEB-06]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-06.md
[WEB-07]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-07.md
[WEB-07.1]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-07.1.md
[WEB-08]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-08.md
[WEB-10]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-10.md
[WEB-12]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-12.md
[WEB-14]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-14.md
[WEB-16]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-16.md
[WEB-17]: https://github.com/VladimirChabanov/alg_and_prog_2026/blob/93655a6f398a3670eb3165b3211b37d96b9d686b/02_practice/03_group_projects/details/Web-бэкенд/WEB-17.md
