# Miuvia — смотрим вместе (v2)

Node.js 18+ приложение: каталог с постерами, поиск фильмов/сериалов через TMDB, поиск аниме через Jikan, аккаунты через Supabase, избранное и Watch Party с WebSocket.

## 1. Локальный запуск
1. Установи Node.js 18 или новее.
2. В папке проекта выполни `npm install`.
3. (Необязательно для локального просмотра интерфейса) Настрой TMDB и Supabase по инструкциям ниже.
4. Выполни `npm start`, затем открой `http://localhost:3000`.

## 2. Поиск и постеры
Для поиска фильмов и сериалов нужен бесплатный API-ключ TMDB:
- Создай аккаунт на https://www.themoviedb.org/
- В настройках профиля открой API и запроси ключ.
- На хостинге добавь переменную окружения `TMDB_API_KEY` со значением ключа.
- Не вставляй секретный ключ в `public/` и не публикуй его в GitHub.
Аниме ищется через публичный Jikan API (MyAnimeList), без ключа. Постеры фильмов и сериалов загружаются с TMDB.

## 3. Регистрация, профиль и облачное избранное
Нужен бесплатный проект Supabase:
1. Создай проект на https://supabase.com/.
2. В Project Settings → API скопируй Project URL и anon/public key.
3. В `public/config.js` укажи их в `supabaseUrl` и `supabaseAnonKey`. Это публичный anon key, безопасность обеспечивается RLS-политиками ниже. Никогда не используй service_role key в браузере.
4. В Supabase → SQL Editor выполни:

```sql
create table if not exists public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null,
  item jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

alter table public.favorites enable row level security;

create policy "Users can read their favorites"
on public.favorites for select to authenticated
using (auth.uid() = user_id);

create policy "Users can add their favorites"
on public.favorites for insert to authenticated
with check (auth.uid() = user_id);

create policy "Users can update their favorites"
on public.favorites for update to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

create policy "Users can delete their favorites"
on public.favorites for delete to authenticated
using (auth.uid() = user_id);
```

Профиль использует email и nickname из Supabase Auth. В настройках Auth можно отключить подтверждение email для тестов, но для публичного сайта лучше оставить подтверждение включённым и настроить SMTP.

## 4. Бесплатная публикация и доступ подруги
Для простого запуска можно использовать Render Web Service:
- Создай репозиторий GitHub и загрузи файлы проекта.
- На https://render.com/ создай Web Service из репозитория.
- Build Command: `npm install`
- Start Command: `npm start`
- Добавь `TMDB_API_KEY` в Environment.
- После публикации Render выдаст публичный HTTPS-адрес. Отправь его подруге.

Важно: бесплатные тарифы хостинга могут усыплять приложение после периода бездействия, поэтому обещать бесперебойную работу 24/7 бесплатно нельзя. При пробуждении первый запуск может занять время. Кроме того, временная файловая система бесплатного хостинга может очищаться; избранное хранится в Supabase, а комнаты живут только пока работает сервер. Для постоянно активных комнат потребуется хостинг с постоянным процессом/подходящим тарифом либо отдельная realtime-инфраструктура.

## 5. Совместный просмотр
Создай комнату, отправь подруге ссылку-приглашение или шестизначный код. В поле видео вставь прямой URL на MP4/WebM, который разрешено смотреть. Плеер синхронизирует play/pause, перемотку и время между участниками комнаты.

Сайт не содержит фильмов и не предоставляет пиратские потоки. Синхронизация не может управлять сторонними сайтами или сервисами вроде Netflix; она работает с прямыми видеофайлами, доступными в HTML5-плеере.

## 6. Ограничения текущей версии
- Комнаты и чат работают через WebSocket на одном серверном процессе и сбрасываются при перезапуске.
- Для полноценной защиты аккаунтов, восстановления пароля, аватаров и профилей с редактированием можно добавить отдельный следующий этап.
- TMDB требует указания атрибуции согласно условиям сервиса; проект не аффилирован с TMDB.
