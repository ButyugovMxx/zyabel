# Портфолио Максима Бутюгова

Flask отдаёт портфолио на `/` и аркаду «Поймай пакет» на `/magic`. После входа через Яндекс ID можно сыграть зачётный раунд и посмотреть общий рейтинг на `/magic/rating`.

В аркаде удерживай ← или →, чтобы плавно перемещать падающий термин. Нажми ↓, чтобы ускорить падение. На телефоне можно удерживать экранные стрелки или нажать прямо на корзинку. Каждые пять попаданий подряд меняют порядок корзинок, каждые десять повышают скорость. В конце каждой волны игра показывает сборку кадра Ethernet. В аркаде можно играть без входа и без лимита попыток.

Зачётный раунд состоит из 14 карточек. Четвёртая ошибка завершает попытку. Пять зачётных попыток восстанавливаются через час после первой. Таблица учитывает лучший результат каждого игрока по числу ошибок, включая результаты прежнего челленджа. Попытки и результаты хранятся в `instance/router.sqlite3`.

## Режим TCP/IP

| Уровень | Термины |
| --- | --- |
| 1. Прикладной | HTTP, DNS, DHCP |
| 2. Транспортный | TCP, UDP |
| 3. Сетевой | IP, ICMP, TTL |
| 4. Канальный | ARP, IEEE 802.3, VLAN |

Игра использует четырёхуровневую модель TCP/IP. ICMP относится к сетевому уровню, ARP и VLAN — к канальному. [RFC 1122](https://www.rfc-editor.org/rfc/rfc1122.html#section-1.1.3) · [IEEE 802.1Q](https://1.ieee802.org/maintenance/p802-1q-rev/)

## Локальный запуск

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m flask --app app run
```

Открой `http://127.0.0.1:5000` и нажми «magic», чтобы сыграть в аркаду. С `MAGIC_DEMO=1` можно проверить зачётный режим с демоаккаунтом. Демораунды проходят вне рейтинга.

## Публичный доступ с этого компьютера

Запусти Flask через Gunicorn и направь публичный HTTPS-туннель на порт 5000. Сайт будет доступен, пока работают компьютер, Gunicorn и туннель. Для сдачи нужен адрес, который сохраняется после переподключения туннеля.

```bash
source .venv/bin/activate
gunicorn --bind 127.0.0.1:5000 --threads=4 'app:create_app()'
```

Для входа через Яндекс ID добавь в кабинете Яндекс OAuth Redirect URI вида `https://твой-домен/auth/yandex/callback`. Укажи тот же адрес в `YANDEX_REDIRECT_URI`, внеси `YANDEX_CLIENT_ID` и `YANDEX_CLIENT_SECRET` в `.env` и перезапусти Gunicorn. Для публичной демонстрации с Яндекс ID оставь `MAGIC_DEMO=0`.

## Вход через Яндекс ID локально

1. Создай [приложение для авторизации пользователей в Яндекс OAuth](https://oauth.yandex.ru/client/new/id/) и выбери платформу «Веб-сервисы».
2. Укажи `http://127.0.0.1:5000/auth/yandex/callback` как Redirect URI. Вход начинай с `127.0.0.1:5000`, чтобы браузер отправил cookie той же сессии после возврата.
3. Из прав доступа выбери «Логин, имя и фамилия, пол» (`login:info`). Приложение использует имя для приветствия, а из идентификатора формирует позывной и порядок узлов. Токен используется только для запроса профиля.
4. Скопируй `.env.example` в `.env`. Заполни `YANDEX_CLIENT_ID` и `YANDEX_CLIENT_SECRET` из кабинета Яндекса. Сгенерируй значение для `FLASK_SECRET_KEY` командой `python -c 'import secrets; print(secrets.token_hex(32))'`.
5. Перезапусти Flask и проверь кнопку «Войти с Яндекс ID».

[Документация по регистрации приложения](https://yandex.ru/dev/id/doc/ru/register-auth) · [Обмен кода на токен](https://yandex.ru/dev/id/doc/ru/codes/code-url)

## Панорама для архивной открытки

Файл `static/neva-twilight.webp` создан встроенным ImageGen по этому запросу.

```
Use case: photorealistic-natural. Asset type: a landscape photographic background for an interactive weather postcard. A realistic, cinematic long-exposure **summer white night over the Neva River in Saint Petersburg, Russia**, seen from water level from the opposite granite embankment, recognizable Admiralty golden spire and dome of Saint Isaac’s Cathedral at a believable distance, an unbroken row of warm-lit classical facades, thin shimmering ripples and warm lamp reflections on the near river. Low, wide horizon at about 54 percent from top; generous uncluttered pale blue-violet dusk sky and muted rose near the horizon in the upper half so our later app can animate ink, rain and light there. Foreground water occupies roughly 32 percent. Refined 35mm editorial photography, natural lilac dusk and deep navy, warm and delicate amber city lamps, abundant clear architectural detail, subtle film grain, a quietly uncanny atmosphere with an otherwise ordinary sky. Wide landscape 3:2, carefully balanced across the center for crop. Keep the sky clear of fireworks, auroras and lightning, no heavy fog. No people nearby, no foreground boats, no words, lettering, UI, borders, logos, or watermark. Just a beautiful consistent city photograph.
```
