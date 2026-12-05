const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 16 * 1024 });
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.use(express.json({ limit: '30kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// TMDB proxy keeps the API key on the server. Add TMDB_API_KEY in hosting settings.
app.get('/api/search', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 100);
  const type = ['movie', 'tv'].includes(req.query.type) ? req.query.type : 'multi';
  if (!q) return res.json({ results: [] });
  if (!process.env.TMDB_API_KEY) return res.status(503).json({
    error: 'Поиск фильмов и сериалов пока не настроен. Добавь TMDB_API_KEY в переменные окружения.'
  });
  try {
    const url = new URL(`https://api.themoviedb.org/3/search/${type}`);
    url.searchParams.set('api_key', process.env.TMDB_API_KEY);
    url.searchParams.set('language', 'ru-RU');
    url.searchParams.set('query', q);
    url.searchParams.set('include_adult', 'false');
    const response = await fetch(url);
    if (!response.ok) throw new Error('TMDB request failed');
    const data = await response.json();
    res.json({ results: (data.results || []).slice(0, 30).map(x => ({
      id: `${x.media_type || type}-${x.id}`,
      tmdbId: x.id,
      type: x.media_type || type,
      title: x.title || x.name || 'Без названия',
      year: (x.release_date || x.first_air_date || '').slice(0, 4),
      overview: x.overview || '',
      poster: x.poster_path ? `https://image.tmdb.org/t/p/w500${x.poster_path}` : '',
      rating: x.vote_average ? x.vote_average.toFixed(1) : ''
    })) });
  } catch (e) {
    res.status(502).json({ error: 'Не удалось получить каталог. Попробуй ещё раз.' });
  }
});

const rooms = new Map();
const makeCode = () => {
  let code;
  do { code = Math.random().toString(36).slice(2, 8).toUpperCase(); } while (rooms.has(code));
  return code;
};
const send = (socket, data) => {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
};
function broadcast(room, data, except) {
  for (const client of room.clients) if (client !== except) send(client, data);
}
wss.on('connection', socket => {
  socket.roomCode = null;
  socket.on('message', raw => {
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'create') {
      const code = makeCode();
      const room = { clients: new Set([socket]), state: { playing: false, currentTime: 0, title: '', videoUrl: '' } };
      rooms.set(code, room);
      socket.roomCode = code;
      return send(socket, { type: 'created', code, state: room.state, viewers: 1 });
    }
    if (msg.type === 'join') {
      const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      const room = rooms.get(code);
      if (!room) return send(socket, { type: 'error', message: 'Комната не найдена. Проверь код или создай новую.' });
      if (socket.roomCode && rooms.has(socket.roomCode)) rooms.get(socket.roomCode).clients.delete(socket);
      room.clients.add(socket);
      socket.roomCode = code;
      send(socket, { type: 'joined', code, state: room.state, viewers: room.clients.size });
      broadcast(room, { type: 'viewers', viewers: room.clients.size }, socket);
      return;
    }
    const room = socket.roomCode && rooms.get(socket.roomCode);
    if (!room) return;
    if (msg.type === 'sync') {
      room.state = {
        playing: !!msg.playing,
        currentTime: Math.max(0, Math.min(86400, Number(msg.currentTime) || 0)),
        title: String(msg.title || '').slice(0, 120),
        videoUrl: String(msg.videoUrl || '').slice(0, 1000)
      };
      broadcast(room, { type: 'sync', state: room.state }, socket);
    }
    if (msg.type === 'chat') {
      const text = String(msg.text || '').trim().slice(0, 500);
      if (text) broadcast(room, { type: 'chat', item: {
        name: String(msg.name || 'Гость').slice(0, 30), text, at: Date.now()
      } }, socket);
    }
  });
  socket.on('close', () => {
    const code = socket.roomCode;
    const room = code && rooms.get(code);
    if (!room) return;
    room.clients.delete(socket);
    if (!room.clients.size) rooms.delete(code);
    else broadcast(room, { type: 'viewers', viewers: room.clients.size });
  });
});

server.listen(PORT, () => console.log(`Miuvia is running on port ${PORT}`));