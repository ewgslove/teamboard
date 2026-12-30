# <img src="web/public/icons/teamboard.svg" width="32" height="32" alt=""> Tandem

Канбан-доски для командной работы. Создавайте задачи, назначайте исполнителей, следите за сроками и храните файлы в карточках.

**[Локальный запуск](#локальный-запуск)** · [Как пользоваться доской](web/README.md#как-пользоваться-доской) · [Архитектура](docs/ARCHITECTURE.md) · [Как внести изменения](CONTRIBUTING.md)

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

[Сообщить об ошибке](https://github.com/ewgslove/teamboard/issues/new/choose) · [Задать вопрос](https://github.com/ewgslove/teamboard/discussions) · [Безопасность](.github/SECURITY.md)
