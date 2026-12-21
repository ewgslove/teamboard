# Готовые профили

При локальном запуске доступны пять профилей персонажей сериала «Офис» (NBC). Владелец проекта «Команда разработки» — Майкл Скотт. Чтобы проверить приглашение, откройте приватное окно и войдите как Тоби Флендерсон. Он пока не состоит в команде.

[Список профилей](shared/demoProfiles.ts) задаёт имена и короткие статусы. Статус виден в аккаунте и при выборе профиля. У созданных в браузере профилей вместо фотографии показываются инициалы. Роли и назначения связаны с постоянными идентификаторами `member-1`…`member-5`. При открытии сохранённого проекта сервер подставляет актуальные имена участников и приглашённых, сохраняя исходные данные в PostgreSQL. В режиме `live` портреты и статусы готовых профилей скрыты.

## Откуда взяты портреты

Для портретов использованы кадры из сериала с сайтов TVmaze и Looper. Квадратные копии размером от 201 до 240 пикселей по стороне хранятся [в Web](public/members). Браузер загружает их с сервера приложения без запросов к сторонним сайтам.

| Персонаж | Актёр | Эпизод | Исходник |
| --- | --- | --- | --- |
| Майкл Скотт | Steve Carell | [Pilot](https://www.tvmaze.com/episodes/47640/the-office-1x01-pilot) | [Фотография](https://static.tvmaze.com/uploads/images/original_untouched/49/124795.jpg) |
| Пэм Бисли | Jenna Fischer | [Halloween](https://www.tvmaze.com/episodes/47650/the-office-2x05-halloween) | [Фотография](https://static.tvmaze.com/uploads/images/original_untouched/194/486287.jpg) |
| Джим Халперт | John Krasinski | [A.A.R.M. (2)](https://www.tvmaze.com/episodes/47838/the-office-9x23-aarm-2) | [Фотография](https://static.tvmaze.com/uploads/images/original_untouched/195/488794.jpg) |
| Дуайт Шрут | Rainn Wilson | [Drug Testing](https://www.tvmaze.com/episodes/47665/the-office-2x20-drug-testing) | [Фотография](https://static.tvmaze.com/uploads/images/original_untouched/194/486433.jpg) |
| Тоби Флендерсон | Paul Lieberstein | [Goodbye, Toby](https://www.looper.com/758136/the-office-episode-you-should-watch-based-on-your-favorite-character/) | [Фотография](https://www.looper.com/img/gallery/the-office-episode-you-should-watch-based-on-your-favorite-character/toby-flenderson-season-4-episode-14-goodbye-toby-1644032578.jpg) |

Изображения принадлежат их правообладателям. Отдельная лицензия на коммерческое использование не подтверждена.
