// WebSocket client for online rooms, matchmaking and authoritative matches.
export class Net {
  constructor(token) {
    this.token = token;
    this.handlers = new Map();
    this.ws = null;
    this.rtt = 0;
    this.closedByUser = false;
  }
  on(t, fn) { this.handlers.set(t, fn); }
  off(t) { this.handlers.delete(t); }
  emit(t, m) { const h = this.handlers.get(t); if (h) h(m); const any = this.handlers.get('*'); if (any) any(m); }
  connect() {
    return new Promise((resolve, reject) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${location.host}/ws`);
      this.ws = ws;
      let opened = false;
      ws.onopen = () => { opened = true; this.send({ t: 'hello', token: this.token }); };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'welcome') resolve(m);
        if (m.t === 'pong') this.rtt = performance.now() - m.c;
        this.emit(m.t, m);
      };
      ws.onerror = () => { if (!opened) reject(new Error('Could not reach the game server')); };
      ws.onclose = () => {
        this.emit('closed', {});
        if (!this.closedByUser) setTimeout(() => this.reconnect(), 1500);
      };
    });
  }
  async reconnect() {
    if (this.closedByUser) return;
    try { await this.connect(); this.emit('reconnected', {}); } catch { setTimeout(() => this.reconnect(), 3000); }
  }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  ping() { this.send({ t: 'ping', c: performance.now() }); }
  close() { this.closedByUser = true; if (this.ws) this.ws.close(); }
}
