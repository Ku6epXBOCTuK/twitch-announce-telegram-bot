# Poster Bot — Telegram + Twitch + Discord на Vercel

Бот в личке: присылаешь ему сообщение → он постит его в Telegram-канал и
Discord-канал с изображениями из сообщения. Когда начинается стрим на Twitch →
бот отправляет уведомление в отдельный Discord-канал. Дополнительно бот может
принимать webhook с названием трека и постить его в отдельный music-канал. Без
серверов: только webhook, serverless Vercel.

Технический план: [`docs/PLAN-BOT.md`](docs/PLAN-BOT.md).

## Что тебе понадобится сделать один раз

1. Создать Telegram-бота и канал — [Шаг 1](#1-telegram-бот-и-канал)
2. Создать два Discord-канала и вебхука — [Шаг 2](#2-discord-два-канала)
3. Создать Twitch-приложение и узнать ID канала —
   [Шаг 3](#3-twitch-приложение-и-id-канала)
4. Сгенерировать секреты `EVENTSUB_SECRET` и `TELEGRAM_WEBHOOK_SECRET` —
   [Шаг 4](#4-секреты)
5. Создать проект на Vercel и сохранить секреты — [Шаг 5](#5-vercel)
6. Задеплоить и включить webhook + подписку — [Шаг 6](#6-после-деплоя-один-раз)

Вся настройка руками занимает **~20 минут**.

---

## Сводка секретов

| Переменная                          | Обязательный | Откуда берёшь                                           | Что это                               |
| ----------------------------------- | ------------ | ------------------------------------------------------- | ------------------------------------- |
| `TELEGRAM_BOT_TOKEN`                | да           | Шаг 1: @BotFather                                       | токен бота                            |
| `TELEGRAM_CHANNEL_ID`               | да           | Шаг 1: id канала (`@channel` или `-100...`)             | куда постить                          |
| `ALLOWED_USER_IDS`                  | да           | Шаг 1: твой Telegram user_id                            | кто может отправлять сообщения боту   |
| `TELEGRAM_WEBHOOK_SECRET`           | нет          | Шаг 4: как и `EVENTSUB_SECRET`                          | защита webhook Telegram (желательно)  |
| `TELEGRAM_MUSIC_CHANNEL_ID`         | нет          | Шаг 1: id music-канала (`@channel` или `-100...`)       | куда постить треки из music webhook   |
| `MUSIC_WEBHOOK_SECRET`              | нет          | Шаг 4: сгенерировать случайную строку                   | защита `POST /api/music`              |
| `DISCORD_STREAM_ONLINE_WEBHOOK_URL` | нет          | Discord: вебхук канала уведомлений                      | публикация сообщений о начале стрима  |
| `DISCORD_POSTS_WEBHOOK_URL`         | нет          | Discord: вебхук канала для постов                       | публикация сообщений из лички         |
| `TWITCH_CLIENT_ID`                  | да           | Шаг 3: dev.twitch.tv → приложение                       | идентификатор приложения              |
| `TWITCH_CLIENT_SECRET`              | да           | Шаг 3: там же                                           | секрет приложения                     |
| `TWITCH_BROADCASTER_USER_ID`        | да           | Шаг 3: конвертер username → ID                          | чей стрим отслеживаем                 |
| `EVENTSUB_SECRET`                   | да           | Шаг 4: сгенерировать (**после подписки менять нельзя**) | ключ проверки подписей webhook Twitch |
| `PUBLIC_BASE_URL`                   | да           | Шаг 5: домен `https://<проект>.vercel.app`              | адрес твоих функций                   |

---

## 1. Telegram: бот и канал

1. Напиши в поиске Telegram **[BotFather](https://t.me/BotFather)** → `/newbot`
   → имя → username (заканчивается на `bot`) → выдаст токен вида
   `123456:AAF...`. Он и есть `TELEGRAM_BOT_TOKEN`.
2. Создай канал (или используй существующий). Добавь бота в него **админом**.
3. Узнай ID канала:
   - публичный: просто `@username` канала (например `@my_posts`);
   - приватный: отправь в канал любое сообщение, потом в браузере открой
     `https://api.telegram.org/bot<ТОКЕН>/getUpdates` — в JSON найди
     `"chat": {"id": -100...}` — это `TELEGRAM_CHANNEL_ID`.
4. `ALLOWED_USER_IDS` — твой user_id. Узнать: напиши сообщение
   [@userinfobot](https://t.me/userinfobot) — там `Id: NNNNNNN`.
5. `TELEGRAM_WEBHOOK_SECRET` — сгенерируй так же, как `EVENTSUB_SECRET`
   ([Шаг 4](#4-секреты), пункт 3). Она же понадобится на
   [Шаге 6](#6-после-деплоя-один-раз).

## 2. Discord: два канала

1. В Discord открой канал для уведомлений о начале стрима → **Edit Channel** →
   **Integrations** → **Webhooks** → **New Webhook**. Скопируй URL в
   `DISCORD_STREAM_ONLINE_WEBHOOK_URL`.
2. Создай второй вебхук для обычных постов и сохрани его URL в
   `DISCORD_POSTS_WEBHOOK_URL`.
3. Оба URL являются секретами: не публикуй их и не добавляй в код.

Если переменные Discord не заданы, Telegram продолжает работать без Discord.
Сообщения с фотографиями отправляются в Discord как вложения; остальные файлы
передаются как есть, если Discord принимает их.

## 3. Twitch: приложение и ID канала

1. [dev.twitch.tv](https://dev.twitch.tv/console/apps) → **Register Your
   Application**:
   - Name — любое (например `poster-bot`);
   - OAuth Redirect URL — можно `http://localhost`;
   - Category — Application Integration. Запиши **Client ID** и кликни **New
     Secret** → **Client Secret**.
2. Числовой ID канала (`TWITCH_BROADCASTER_USER_ID`) — с помощью конвертера:
   [streamweasels.com — Twitch username → user ID](https://www.streamweasels.com/tools/convert-twitch-username-to-user-id/).
   Впиши точный username канала (тот, что в URL стрима) — получишь числовой ID.

3. Webhook-функциональность EventSub в приложении доступна: зайди в
   dev.twitch.tv — приложение уже имеет нужное. Дополнительные настройки не
   требуются.

## 4. Секреты

Одной командой генерируются и `EVENTSUB_SECRET`, и `TELEGRAM_WEBHOOK_SECRET` —
это независимые случайные строки, каждая своим запуском (64 hex-символа —
укладывается в лимит Twitch 10–100 ASCII):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Сохрани оба значения в менеджере паролей. Правила:

- **`EVENTSUB_SECRET`** — после создания подписки зафиксирован внутри подписки
  на сервере Twitch. Менять в env — только вместе с удалением и пересозданием
  подписки (см. управление ниже).
- **`TELEGRAM_WEBHOOK_SECRET`** — значение должно совпадать с тем, что ты
  передашь в `secret_token` при включении webhook на
  [Шаге 6](#6-после-деплоя-один-раз).

## 5. Vercel

1. Создай проект: [vercel.com/new](https://vercel.com/new) → Import. Репо можно
   подключить позже; минимально достаточно `vercel link` из CLI или задеплоить
   через `vercel --prod`.
2. **Environment Variables** — Settings → Environment Variables → Add. Внеси
   **все** переменные из таблицы выше (для всех окружений: Development, Preview,
   Production). Значения те же, что в `.env` локально.
3. Забери домен: Deployments → твой деплой → URL вида
   `https://<project>-<hash>.vercel.app`. Удобнее задать своё имя подпроекта
   (`Settings → Project name`) и использовать `https://<project>.vercel.app`.
   Это значение `PUBLIC_BASE_URL` — указывает сюда же, без `www` и без слэша на
   конце.

## 6. После деплоя (один раз)

1. Проверь, что функции живы: `https://<project>.vercel.app/api/setup` (GET) —
   вернёт JSON со статусом конфигурации.
2. Включи Telegram webhook:

   ```bash
   curl -X POST "https://api.telegram.org/bot<ТОКЕН>/setWebhook" -H "Content-Type: application/json" -d "{\"url\":\"https://<project>.vercel.app/api/telegram\",\"secret_token\":\"<TELEGRAM_WEBHOOK_SECRET>\"}"
   ```

   Ответ: `{"ok":true}`. Проверка:
   `https://api.telegram.org/bot<ТОКЕН>/getWebhookInfo`. В `secret_token`
   подставь **ту же** строку `TELEGRAM_WEBHOOK_SECRET`, что положила в env.

3. Создай Twitch-подписку:
   - из бота: напиши `/menu` → **Включить**;
   - или GET `https://<project>.vercel.app/api/setup`;
   - или локально: `npm run subscribe`. Подписка идемпотентная: повторный запуск
     дубль не создаст.

## 7. Music webhook (опционально)

1. Создай отдельный Telegram-канал для music feed и добавь бота **админом** с
   правом публиковать сообщения.
2. Узнай ID канала так же, как в [Шаге 1](#1-telegram-бот-и-канал), и сохрани в
   `TELEGRAM_MUSIC_CHANNEL_ID`.
3. Сгенерируй `MUSIC_WEBHOOK_SECRET` (как в [Шаге 4](#4-секреты)) и сохрани в
   env на Vercel.
4. Отправляй `POST` на `https://<project>.vercel.app/api/music`:

   ```bash
   curl -X POST "https://<project>.vercel.app/api/music" \
     -H "Content-Type: application/json" \
     -H "x-webhook-secret: <MUSIC_WEBHOOK_SECRET>" \
     -d '{"track":"Artist - Title"}'
   ```

   Успех: `{"ok":true}`. Неверный секрет: `401`. Невалидный JSON или пустой
   `track`: `400`. Если env music-фичи не настроены, endpoint вернёт `500` с
   описанием конфигурации.

## Управление подпиской

| Действие               | Как                                                 |
| ---------------------- | --------------------------------------------------- |
| Статус                 | бот: `/menu` → «Статус подписки» / `npm run status` |
| Включить / пересоздать | бот: `/menu` → «Включить» / `npm run subscribe`     |
| Выключить              | бот: `/menu` → «Выключить» / `npm run unsubscribe`  |

Важно: подписка у Twitch **не истекает**, но Твич может её отозвать сам при
длительной недоступности callback. При удалении приложения в dev.twitch.tv —
сначала выключи подписку в боте, иначе события продолжат лететь на старый адрес.

## Если что-то не работает

Все сбои бот присылает в личку (всем `ALLOWED_USER_IDS`), поэтому искать причину
в логах Vercel не обязательно. В сообщении — код и текст ответа Telegram как
есть, плюс чат, в который не удалось отправить: `Куда: канал -100…`. Отдельная
строка `💡` появляется только тогда, когда Telegram прислал структурированные
параметры (лимит частоты, переезд чата в супергруппу).

| Что видно в личке                                     | Причина и что делать                                                                                                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Telegram API 400: … chat not found`                  | Бот не видит канал, куда постит: неверный `TELEGRAM_CHANNEL_ID` (для приватного канала это `-100…`) или бот не добавлен в канал администратором.                              |
| `Telegram API 400: … not enough rights`               | Боту в канале не выдано право «Публикация сообщений»: Управление → Администраторы → бот.                                                                                      |
| `Telegram API 403: … bot is not a member`             | Бота нет в канале: добавь его и сделай администратором.                                                                                                                       |
| `подпись не сошлась`                                  | `EVENTSUB_SECRET` в env не совпадает с секретом, зашитым в подписку → выключи и включи подписку заново (`/menu` → «Выключить», затем «Включить»).                             |
| `stream.online … retry 1`                             | Twitch повторяет доставку того же события. При ответе `204` повторов быть не должно: такой лог значит, что предыдущий ответ до Twitch не дошёл (таймаут функции или падение). |
| `admin notify failed: …` (в логах Vercel, не в личке) | Уведомление админу не доставлено — обычно админ заблокировал бота или неверный `ALLOWED_USER_IDS`.                                                                            |

### Как бот отвечает Twitch

Получив `stream.online`, бот подтверждает доставку (`204`) **всегда**, даже если
пост в Telegram не удался. Иначе Twitch повторит то же сообщение (одно и то же
`message-id` приходит много раз, каждый раз запуская отправку заново), а после
серии ошибок отзовёт подписку со статусом `notification_failures_exceeded`. Сбой
постинга приходит отдельным уведомлением в личку — такой пост нужно
продублировать вручную.
