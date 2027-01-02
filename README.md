# <img src="web/public/icons/teamboard.svg" width="32" height="32" alt=""> Tandem

Канбан-доски для командной работы. Создавайте задачи, назначайте исполнителей, следите за сроками и храните файлы в карточках.

**[Локальный запуск](#локальный-запуск)** · [Как пользоваться доской](web/README.md#как-пользоваться-доской) · [Архитектура](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Команда](#команда) · [Как внести изменения](CONTRIBUTING.md)

[Веб-приложение](web/README.md) работает локально со встроенным сервером досок и PostgreSQL. Отдельное [ядро](core/README.md), [Telegram-бот](telegram/README.md) и [MCP-сервер](mcp/README.md) пока описаны только в документации. [Примеры запросов к API](docs/mcp/README.md#запуск-проверки) можно проверить без этих сервисов.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img alt="Доска «Первая версия» с задачами в четырёх колонках от «К выполнению» до «Готово»" src="docs/images/board-light.png">
</picture>

[Доска на телефоне](web/README.md#доска-на-телефоне) · [Горячие клавиши](web/README.md#управление-с-клавиатуры) · [Доступность](web/ACCESSIBILITY.md)

## Локальный запуск

Понадобятся Git, Node.js 24 или новее и npm. Запускайте команды от обычного пользователя. При первом запуске без `.env` и внешних настроек Web сам создаст локальную базу PostgreSQL.

```sh
git clone https://github.com/ewgslove/teamboard.git
cd teamboard/web
npm ci
npm run build
npm start
```

Откройте [127.0.0.1:4173](http://127.0.0.1:4173). На доске «Первая версия» добавьте задачу в колонку «К выполнению» и перетащите её в «В работе». Обновите страницу и проверьте, что задача осталась на месте.

Для остановки нажмите `Ctrl+C`. При следующем запуске без изменений достаточно выполнить `npm start` в каталоге `web`. Данные сохраняются в `web/.local/`.

**Готовые профили доступны без пароля.** Используйте вымышленные данные и не открывайте локальный сервер для общего доступа.

## Команда

| Папка | Кто отвечает | С чего начать |
| --- | --- | --- |
| [web/](web/) — сайт | [ewgslove](https://github.com/ewgslove) | Перенести задачу в «В работе» и проверить, что после обновления страницы она осталась там |
| [core/](core/) — ядро и авторизация | [cnaaatb](https://github.com/cnaaatb) | Вернуть только те проекты и доски, к которым у пользователя есть доступ |
| [telegram/](telegram/) — Telegram-бот | [tetradyoutoo-stack](https://github.com/tetradyoutoo-stack) | Показать список проектов в ответ на команду `/projects` |
| [mcp/](mcp/) — MCP-сервер | [kolaykolaykolay3-max](https://github.com/kolaykolaykolay3-max) | Открыть доску «Первая версия» через `get_board` и показать её колонки |

Начните со [схемы сервисов и порядка подключения](docs/ARCHITECTURE.md). В [контракте API](docs/API.md) описаны четыре маршрута и 16 команд, в [OpenAPI](docs/api/openapi.json) есть примеры запросов и ответов. Для настройки входа см. [регистрацию клиентов и обмен токенов](docs/AUTH.md).

Пока ядро в разработке, для бота и MCP можно взять [готовый пример ответа](docs/mcp/examples.json). После подключения ядра [проверьте одну карточку во всех трёх клиентах](docs/ARCHITECTURE.md#проверка-совместимости).

Следующий шаг для [ядра](core/README.md#уведомления-в-telegram) и [бота](telegram/README.md#уведомления-в-личном-чате) — [личные уведомления в Telegram](docs/notifications/README.md). В плане есть сообщения о назначении задачи, смене статуса и приближающемся сроке. Для разработки подготовлены [примеры ответов ядра](docs/notifications/examples.json).

Помочь с разработкой может каждый. [Как отправить первую правку](CONTRIBUTING.md).

[Сообщить об ошибке](https://github.com/ewgslove/teamboard/issues/new/choose) · [Задать вопрос](https://github.com/ewgslove/teamboard/discussions) · [Безопасность](.github/SECURITY.md)
