# Teamboard

Teamboard — канбан-доски для командных проектов. Задаче можно назначить нескольких исполнителей, установить срок и приложить файлы. Участники видят изменения без перезагрузки страницы.

**Веб-приложение работает локально.** Для входа доступны пять готовых профилей. Задачи хранятся в PostgreSQL. Следующий этап — подключить Web, Telegram и MCP к общему API.

[Запуск](#локальный-запуск) · [Команда](#команда-и-модули) · [План работ](docs/PLAN.md) · [Руководство Web](web/README.md) · [Разбор к защите](web/DEFENSE.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img alt="Доска «Первая версия» проекта «Команда разработки» с задачами в четырёх колонках от «К выполнению» до «Готово»" src="docs/images/board-light.png">
</picture>

[Мобильная версия](web/README.md#доска-на-телефоне) · [Светлая тема](docs/images/board-light.png) · [Тёмная тема](docs/images/board-dark.png)

## Локальный запуск

Понадобятся Git, Node.js 24 или новее и npm. Запускайте команды от обычного пользователя. Web сам запустит PostgreSQL. Файл `.env` и ключи внешних сервисов не нужны.

```sh
git clone https://github.com/ewgslove/teamboard.git
cd teamboard/web
npm ci
npm run build
npm start
```

Откройте адрес из терминала, обычно [127.0.0.1:4173](http://127.0.0.1:4173). Создайте карточку на доске «Первая версия», перенесите её в соседнюю колонку и обновите страницу. Карточка должна остаться в новой колонке.

При локальном запуске любой посетитель может выбрать один из пяти готовых профилей без пароля. Используйте только вымышленные данные. [Настройка, остановка и повторный запуск](web/README.md#запуск-из-чистой-копии).

## Команда и модули

| Модуль | Кто ведёт | Что есть в репозитории |
| --- | --- | --- |
| [Web](web/) | [ewgslove](https://github.com/ewgslove) | Приложение на React, TypeScript, Express и PostgreSQL. Доски, поиск, роли и сессии |
| [Ядро](core/) | [cnaaatb](https://github.com/cnaaatb) | План общего API, хранения данных и авторизации |
| [MCP](mcp/) | [kolaykolaykolay3-max](https://github.com/kolaykolaykolay3-max) | Описание инструментов для работы с доской через ИИ-агента |
| [Telegram](telegram/) | Пока не назначен | Список команд для просмотра доски и работы с задачами |

В [плане команды](docs/PLAN.md) собраны задачи, зависимости и пример данных. По заданию один модуль нужно написать на C++, другой — на Go. Выбор языков для ядра, бота и MCP пока предварительный.

## Работа над проектом

1. Выберите пункт [плана](docs/PLAN.md) или [открытую задачу](https://github.com/ewgslove/teamboard/issues). Вопросы можно обсудить в [Discussions](https://github.com/ewgslove/teamboard/discussions).
2. Создайте ветку и проверьте изменения по [инструкции для участников](CONTRIBUTING.md). В [примере настроек](web/.env.example) оставляйте только безопасные значения. Токены и пароли храните вне Git.
3. Откройте pull request в `main` и проверьте [результаты GitHub Actions](https://github.com/ewgslove/teamboard/actions).

[Правила общения](CODE_OF_CONDUCT.md) · [Доступность](ACCESSIBILITY.md) · [Сообщить об уязвимости приватно](SECURITY.md)

## Условия проекта

- [Общее задание и критерии оценки](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/ReadMe.md)
- [Сценарии взаимодействия модулей](https://github.com/VladimirChabanov/alg_and_prog_2026/tree/main/02_practice/03_group_projects/details)
- [Схема приложения](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/img/app.svg)

Перед реализацией проверяйте актуальную редакцию сценариев. Изменения обязательных шагов нужно согласовать с преподавателем.
