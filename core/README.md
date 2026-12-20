# Ядро

[К проекту](../README.md) · Предлагаемый язык — Go

В каталоге подготовлены структура и [план работ](../docs/PLAN.md). Реализации общего сервера здесь пока нет. Для локальной демонстрации Web использует [учебное ядро](../web/server/demo/).

Ядро будет хранить данные досок и проверять, кто может их читать и менять. При переносе карточки нужно проверить участника, проект и целевую колонку до изменения данных.

## Структура

| Путь | Задачи |
| --- | --- |
| `cmd/server` | Запуск сервера, конфигурация и подключение хранилища |
| `internal/board` | Проекты, участие, доски, колонки, задачи и права |
| `internal/auth` | Вход, авторизация клиентов и работа с токенами |

## Первый результат

Создать проект с двумя колонками, добавить карточку, перенести её и прочитать обновлённую доску. При попытке переноса в чужой проект карточка остаётся в исходной колонке.

Согласуйте [методы Web](../web/README.md#временные-методы-досок) и [общий пример карточки](../docs/PLAN.md#пример-данных-для-совместной-проверки). При повторной отправке одной команды с тем же `requestId` нельзя создавать дубликат. Для `renameColumn` сверяйте `expectedName` с сохранённым названием в одной транзакции с записью. Если имя уже изменилось, верните HTTP 409 и сохраните текущую версию.

Чтобы запросы могли обрабатывать разные экземпляры сервера, состояние досок и сессий должно быть доступно каждому из них. Предлагаемое общее хранилище — PostgreSQL.

## Авторизация

[Редакция задания от 20 декабря 2026 года](https://github.com/VladimirChabanov/alg_and_prog_2026/commit/9b017f870627fceef9a43628d583fe69a75ae155) · [Указатель сценариев](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/_Сценарии%20Сервера%20авторизации.md) · [Последняя версия](https://github.com/VladimirChabanov/alg_and_prog_2026/tree/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации)

Сервер авторизации отвечает за вход, учётные записи и токены. Сервер ресурсов проверяет права пользователя на проект и выполняет операции с доской. Для Яндекс ID и GitHub опубликованы отдельные сценарии. Таблица помогает найти требования к каждому этапу.

| Этап | Что реализовать | Сценарии |
| --- | --- | --- |
| Модели | Хранить клиентов, определять их тип и различать пользователей по провайдеру и ID | [AUT-01](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-01.md) · [AUT-01.1](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-01.1.md) · [AUT-02](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-02.md) |
| Подпись | Хранить и обновлять ключи, публиковать открытые ключи (JWKS) | [AUT-03](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-03.md) · [AUT-03.1](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-03.1.md) · [AUT-07](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-07.md) |
| Сессии | Хранить состояние входа и выдавать токены | [AUT-04](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-04.md) · [AUT-04.1](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-04.1.md) · [AUT-05](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-05.md) |
| Регистрация клиента | Опубликовать метаданные, создать клиента, получить список и настройки, изменить их и обновить секрет | [AUT-06](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-06.md) · [AUT-08](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-08.md) · [AUT-09](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-09.md) · [AUT-10](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-10.md) · [AUT-11](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-11.md) · [AUT-12](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-12.md) |
| Профили | Получить свой профиль, найти участника по ID, завершить сессии на всех устройствах | [AUT-13](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-13.md) · [AUT-14](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-14.md) · [AUT-15](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-15.md) |
| Учётные записи | Создать пользователя при первом входе. Администратору дать просмотр списка, карточки и изменение учётной записи | [AUT-16](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-16.md) · [AUT-17](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-17.md) · [AUT-18](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-18.md) · [AUT-19](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-19.md) |
| Вход через браузер | Проверить запрос, направить пользователя в Яндекс ID или GitHub и обработать возврат | [AUT-20](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-20.md) · [AUT-21](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-21.md) · [AUT-22](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-22.md) · [AUT-23](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-23.md) · [AUT-24](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-24.md) |
| Подключение устройства | Выдать код, получить решение пользователя и обменять код на токены | [AUT-25](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-25.md) · [AUT-26](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-26.md) · [AUT-31](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-31.md) |
| Токены | Проверить клиента, обменять код входа, обновить пару токенов или получить токен для другого сервиса | [AUT-27](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-27.md) · [AUT-28](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-28.md) · [AUT-29](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-29.md) · [AUT-30](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/9b017f870627fceef9a43628d583fe69a75ae155/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT-30.md) |

### Что согласовать с клиентами

- **Web.** Для доступа к доскам используем `resource=urn:core:internal` по AUT-20. При каждом обмене кода и обновлении сессии передаём тот же ресурс. Значение `aud` в JWT должно совпадать с ним. Время жизни токена доступа по AUT-04.1 — 300 секунд.
- **Telegram и MCP.** До интеграции сверьте написание ресурса в AUT-25 и AUT-30 с AUT-20. В редакции от 20 декабря оно различается. Сравнивайте идентификаторы точно, без замены похожих букв при проверке токена.
- **Профили и выход на всех устройствах.** Для AUT-13–15 нужен токен с `aud` сервера авторизации. Уточните у преподавателя, поддерживает ли AUT-30 обмен с `resource=https://<app-host>`. Пока в перечне целевых ресурсов указан только API ядра. Системная роль из профиля не даёт прав на доску.

## Что проверить

- Повторный вход через того же провайдера возвращает существующую учётную запись.
- Пользователь видит только доступные ему проекты.
- Смена роли влияет на следующую операцию с карточкой.
- После перезапуска сервера доска сохраняется.
