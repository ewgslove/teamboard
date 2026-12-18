# Ядро

[К проекту](../README.md) · Предлагаемый язык — Go

Ядро хранит данные досок и проверяет, кто может их читать и менять. Клиенты обращаются к одному API. При переносе карточки ядро проверяет участника, проект и целевую колонку до изменения данных.

## Структура

| Путь | Задачи |
| --- | --- |
| `cmd/server` | Запуск сервера, конфигурация и подключение хранилища |
| `internal/board` | Проекты, участие, доски, колонки, задачи и права |
| `internal/auth` | Вход, авторизация клиентов и работа с токенами |

## Первый результат

Создать проект с двумя колонками, добавить карточку, перенести её и прочитать обновлённую доску. При попытке переноса в чужой проект карточка остаётся в исходной колонке.

Чтобы запросы могли обрабатывать разные экземпляры сервера, состояние досок и сессий должно быть доступно каждому из них. Предлагаемое общее хранилище — PostgreSQL.

## Авторизация

В общем задании указаны Яндекс ID и GitHub. Для Яндекс ID уже опубликован подробный сценарий. Ссылки ниже ведут к требованиям преподавателя, а не к готовым функциям.

### Начало работы и вход

- [AUT001 · Метаданные сервера](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT001.md)
- [AUT002 · Начало авторизации](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT002.md)
- [AUT003 · Определение клиента](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT003.md)
- [AUT004 · Вход через Яндекс ID](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT004.md)
- [AUT005 · Возврат из Яндекс ID](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT005.md)

### Токены

- [AUT006 · Обработка запроса токена](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT006.md)
- [AUT007 · Обмен кода авторизации](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT007.md)
- [AUT008 · Обновление токена](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT008.md)
- [AUT009 · Обмен кода устройства](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT009.md)
- [AUT010 · Обмен токена между сервисами](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT010.md)

### Учётные записи, ключи и устройства

- [AUT011 · Создание пользователя](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT011.md)
- [AUT012 · Выдача токенов](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT012.md)
- [AUT013 · Ключи подписи](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT013.md)
- [AUT014 · Начало привязки устройства](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT014.md)
- [AUT015 · Подтверждение устройства](https://github.com/VladimirChabanov/alg_and_prog_2026/blob/main/02_practice/03_group_projects/details/Ядро/Сервер_авторизации/AUT015.md)

## Что проверить

- Повторный вход через того же провайдера возвращает существующую учётную запись.
- Пользователь видит только доступные ему проекты.
- Смена роли влияет на следующую операцию с карточкой.
- После перезапуска сервера доска сохраняется.
