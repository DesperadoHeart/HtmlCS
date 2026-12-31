(function (root) {
  'use strict';

  class NetClient {
    constructor(handlers) {
      this.handlers = handlers || {};
      this.ws = null;
      this.connected = false;
      this.myId = null;
      this.reconnectTimer = null;
    }

    connect() {
      if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
        return;
      }
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${location.host}`;
      this.ws = new WebSocket(url);

      this.ws.onopen = () => {
        this.connected = true;
        if (this.handlers.onConnect) this.handlers.onConnect();
      };

      this.ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        if (msg.type === 'welcome') {
          this.myId = msg.id;
        }
        if (this.handlers.onMessage) this.handlers.onMessage(msg);
      };

      this.ws.onclose = () => {
        this.connected = false;
        if (this.handlers.onDisconnect) this.handlers.onDisconnect();
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this.connect(), 2000);
      };
    }

    send(obj) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(obj));
      }
    }
  }

  root.NetClient = NetClient;
})(window);
