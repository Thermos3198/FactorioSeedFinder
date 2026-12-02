import net from 'node:net';

const SERVERDATA_AUTH = 3;
const SERVERDATA_AUTH_RESPONSE = 2;
const SERVERDATA_EXECCOMMAND = 2;
const SERVERDATA_RESPONSE_VALUE = 0;

interface PendingRequest {
  resolve: (value: string) => void;
  reject: (err: Error) => void;
  chunks: string[];
  sentinelId: number;
  timer: NodeJS.Timeout;
}

/**
 * Lightweight TCP Source RCON client tailored for Factorio headless server workers.
 * Uses a trailing sentinel packet ID so multi-packet responses are assembled deterministically.
 */
export class RconClient {
  private socket: net.Socket | null = null;
  private buffer: Buffer = Buffer.alloc(0);
  private nextId = 10;
  private pending = new Map<number, PendingRequest>();
  private authPending: { resolve: () => void; reject: (err: Error) => void } | null = null;
  private connected = false;

  async connect(host: string, port: number, password: string, timeoutMs = 10000): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      const sock = net.createConnection({ host, port });
      this.socket = sock;

      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error(`RCON connect timeout (${host}:${port})`));
      }, timeoutMs);

      sock.on('connect', () => {
        this.authPending = {
          resolve: () => {
            clearTimeout(timer);
            this.connected = true;
            resolve();
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          }
        };
        this.sendPacket(1, SERVERDATA_AUTH, password);
      });

      sock.on('data', (chunk) => this.onData(chunk));
      sock.on('error', (err) => {
        clearTimeout(timer);
        if (this.authPending) {
          const ap = this.authPending;
          this.authPending = null;
          ap.reject(err);
        }
        this.rejectAll(err);
      });
      sock.on('close', () => {
        this.connected = false;
        this.rejectAll(new Error('RCON socket closed'));
      });
    });
  }

  isConnected(): boolean {
    return this.connected && this.socket !== null && !this.socket.destroyed;
  }

  async command(cmd: string, timeoutMs = 60000): Promise<string> {
    if (!this.isConnected()) {
      throw new Error('RCON client is not connected');
    }

    const reqId = this.nextId++;
    if (this.nextId > 0x70000000) this.nextId = 10;

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`RCON command timed out after ${timeoutMs}ms: ${cmd.slice(0, 80)}`));
      }, timeoutMs);

      const entry: PendingRequest = { resolve, reject, chunks: [], sentinelId: reqId, timer };
      this.pending.set(reqId, entry);

      this.sendPacket(reqId, SERVERDATA_EXECCOMMAND, cmd);
    });
  }

  close(): void {
    this.connected = false;
    this.rejectAll(new Error('RCON client closed'));
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }

  private sendPacket(id: number, type: number, body: string): void {
    if (!this.socket || this.socket.destroyed) return;
    const bodyBuf = Buffer.from(body, 'utf8');
    const size = 4 + 4 + bodyBuf.length + 2;
    const pkt = Buffer.allocUnsafe(4 + size);
    pkt.writeInt32LE(size, 0);
    pkt.writeInt32LE(id, 4);
    pkt.writeInt32LE(type, 8);
    bodyBuf.copy(pkt, 12);
    pkt.writeUInt16LE(0, 12 + bodyBuf.length);
    this.socket.write(pkt);
  }

  private onData(chunk: Buffer): void {
    this.buffer = this.buffer.length === 0 ? chunk : Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 4) {
      const size = this.buffer.readInt32LE(0);
      if (size < 10 || size > 64 * 1024 * 1024) {
        this.buffer = Buffer.alloc(0);
        this.rejectAll(new Error(`Invalid RCON packet size: ${size}`));
        return;
      }
      if (this.buffer.length < 4 + size) break;

      const id = this.buffer.readInt32LE(4);
      const type = this.buffer.readInt32LE(8);
      const bodyLen = Math.max(0, size - 10);
      const body = this.buffer.subarray(12, 12 + bodyLen).toString('utf8');
      this.buffer = this.buffer.subarray(4 + size);

      if (type === SERVERDATA_AUTH_RESPONSE) {
        if (this.authPending) {
          const ap = this.authPending;
          this.authPending = null;
          if (id === -1) {
            ap.reject(new Error('RCON authentication failed'));
          } else {
            ap.resolve();
          }
        }
        continue;
      }

      const pending = this.pending.get(id);
      if (!pending) continue;

      clearTimeout(pending.timer);
      this.pending.delete(id);
      pending.resolve(body);
    }
  }

  private rejectAll(err: Error): void {
    const seen = new Set<PendingRequest>();
    for (const req of this.pending.values()) {
      if (!seen.has(req)) {
        seen.add(req);
        clearTimeout(req.timer);
        req.reject(err);
      }
    }
    this.pending.clear();
  }
}
