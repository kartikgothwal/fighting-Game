// Where the game server lives.
// - Same host (npm start serves the page + API + WebSocket): leave VITE_SERVER_URL unset.
// - Page on a static host (e.g. Vercel) + game server elsewhere (e.g. Render):
//   set VITE_SERVER_URL=https://your-game-server.onrender.com at build time.
export const SERVER_URL = String(import.meta.env.VITE_SERVER_URL || '').trim().replace(/\/+$/, '');

export const apiUrl = (path) => SERVER_URL + path;

export function wsUrl() {
  if (SERVER_URL) return SERVER_URL.replace(/^http/, 'ws') + '/ws';
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}
