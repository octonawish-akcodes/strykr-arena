import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';

export class Net {
  private ws: WebSocket;
  private queue: string[] = [];
  open = false;

  constructor(onMessage: (m: ServerMsg) => void, onClose: () => void) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws.onopen = () => {
      this.open = true;
      for (const q of this.queue) this.ws.send(q);
      this.queue = [];
    };
    this.ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    this.ws.onclose = () => { this.open = false; onClose(); };
  }

  send(m: ClientMsg) {
    const data = JSON.stringify(m);
    if (this.open) this.ws.send(data);
    else this.queue.push(data);
  }
}
