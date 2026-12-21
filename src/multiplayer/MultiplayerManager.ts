import { ClientMessage, ServerMessage, PlayerStateMsg, PROTOCOL_VERSION } from './types';
import { RemotePlayer } from './RemotePlayer';
import * as THREE from 'three';

/** Callbacks so Game.ts can relay state/block edits without coupling */
export interface MultiplayerCallbacks {
  onRemotePlayerJoin: (player: RemotePlayer) => void;
  onRemotePlayerLeave: (id: number) => void;
  onRemoteBlockEdit: (wx: number, wy: number, wz: number, blockId: number) => void;
  onChatMessage: (fromId: number, text: string) => void;
}

export type MultiplayerRole = 'none' | 'host' | 'client';

export enum ConnectionState {
  Idle = 'idle',
  Connecting = 'connecting',
  Connected = 'connected',
  Failed = 'failed',
}

const STATE_INTERVAL = 0.05; // 20 Hz state updates
const PING_INTERVAL = 3.0;
const CONNECT_TIMEOUT_MS = 6000;

/**
 * Normalize a raw server address string to a valid ws:// URL.
 * Returns null if the address is unusable.
 */
export function normalizeServerAddress(raw: string): string | null {
  const trimmed = raw.trim();
  // Default for empty input
  if (!trimmed) return 'ws://localhost:3001';
  // Reject HTML placeholder or literal angle brackets
  if (trimmed.includes('<host-ip>') || trimmed.includes('<') || trimmed.includes('>')) return null;
  // Strip ws:// or wss:// prefix, then re-add
  let cleaned = trimmed;
  if (cleaned.startsWith('wss://')) cleaned = cleaned.slice(6);
  else if (cleaned.startsWith('ws://')) cleaned = cleaned.slice(5);
  // Add default port if missing
  if (!cleaned.includes(':')) cleaned += ':3001';
  return `ws://${cleaned}`;
}

export class MultiplayerManager {
  public role: MultiplayerRole = 'none';
  public localId: number = -1;
  public seed: number = 0;
  public remotePlayers: Map<number, RemotePlayer> = new Map();
  public connected: boolean = false;
  public connectionState: ConnectionState = ConnectionState.Idle;
  public lastError: string = '';

  /** Called when connection state changes */
  public onConnectionChange?: (state: ConnectionState, error: string) => void;

  /**
   * Local world seed to send to the server on join.
   * Set by Game.ts before calling hostGame() so the host's seed propagates.
   */
  public _localSeed?: number;

  private ws: WebSocket | null = null;
  private serverProcess: any = null;
  private callbacks: MultiplayerCallbacks;
  private stateTimer: number = 0;
  private pingTimer: number = 0;
  private connectTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  hostGame(serverUrl: string = 'ws://localhost:3001', localName: string = 'Host'): void {
    if (this.connectionState !== ConnectionState.Idle) return;
    this.role = 'host';
    this.connect(serverUrl, localName);
  }

  joinGame(serverUrl: string, localName: string = 'Player'): void {
    if (this.connectionState !== ConnectionState.Idle) return;
    this.role = 'client';
    this.connect(serverUrl, localName);
  }

  private connect(url: string, name: string): void {
    this.connectionState = ConnectionState.Connecting;
    this.connected = false;
    this.lastError = '';

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      this.connectionState = ConnectionState.Failed;
      this.lastError = 'Invalid server address: ' + (e instanceof Error ? e.message : String(e));
      this.notifyChange();
      return;
    }
    this.ws = ws;

    // Connection timeout: transition to Failed if no join_ack received
    this.connectTimeout = setTimeout(() => {
      if (this.connectionState === ConnectionState.Connecting) {
        this.lastError = 'Connection timed out. Is the server running?';
        this.connectionState = ConnectionState.Failed;
        this.disconnectWs();
        this.notifyChange();
      }
    }, CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      this.connected = true;
      // Send join with seed and protocol version
      const joinData: { name: string; seed?: number; protocolVersion: number } = {
        name,
        protocolVersion: PROTOCOL_VERSION,
      };
      if (this._localSeed !== undefined) {
        joinData.seed = this._localSeed;
      }
      this.sendRaw({ type: 'join', data: joinData });
    };

    ws.onmessage = (event: MessageEvent) => {
      try {
        const msg: ServerMessage = JSON.parse(event.data);
        this.handleMessage(msg);
      } catch (e) {
        console.error('Invalid message from server:', e);
      }
    };

    ws.onclose = () => {
      this.disconnectFinalize();
    };

    ws.onerror = (e) => {
      console.error('WebSocket error:', e);
      if (this.connectionState === ConnectionState.Connecting) {
        this.lastError = 'Connection refused. Server may not be running.';
        this.connectionState = ConnectionState.Failed;
        this.clearConnectTimeout();
        this.notifyChange();
      }
    };
  }

  private handleMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'join_ack': {
        // Clear timeout — we got a response
        this.clearConnectTimeout();

        // Protocol version check
        if (msg.data.protocolVersion !== PROTOCOL_VERSION) {
          this.lastError = 'Protocol version mismatch. Update the game.';
          this.connectionState = ConnectionState.Failed;
          this.disconnectWs();
          this.notifyChange();
          return;
        }

        this.localId = msg.data.id;
        this.seed = msg.data.seed;
        this.connectionState = ConnectionState.Connected;

        // Spawn existing players
        for (const p of msg.data.players) {
          if (p.id !== this.localId) {
            const rp = new RemotePlayer(p.id, p.name);
            rp.teleportTo(p);
            this.remotePlayers.set(p.id, rp);
            this.callbacks.onRemotePlayerJoin(rp);
          }
        }
        this.notifyChange();
        break;
      }
      case 'player_join': {
        if (msg.data.id === this.localId) break;
        const rp = new RemotePlayer(msg.data.id, msg.data.name);
        this.remotePlayers.set(msg.data.id, rp);
        this.callbacks.onRemotePlayerJoin(rp);
        break;
      }
      case 'player_leave': {
        const rp = this.remotePlayers.get(msg.data.id);
        if (rp) {
          this.remotePlayers.delete(msg.data.id);
          this.callbacks.onRemotePlayerLeave(msg.data.id);
        }
        break;
      }
      case 'state_update': {
        if (msg.data.id === this.localId) break;
        const rp2 = this.remotePlayers.get(msg.data.id);
        if (rp2) {
          rp2.applyState(msg.data);
        }
        break;
      }
      case 'block_edit': {
        this.callbacks.onRemoteBlockEdit(msg.data.wx, msg.data.wy, msg.data.wz, msg.data.blockId);
        break;
      }
      case 'chat_message': {
        this.callbacks.onChatMessage(msg.data.fromId, msg.data.text);
        break;
      }
      case 'pong': {
        break;
      }
    }
  }

  sendLocalState(pos: THREE.Vector3, vel: THREE.Vector3, yaw: number, pitch: number, grounded: boolean, name: string, health: number): void {
    if (this.connectionState !== ConnectionState.Connected || !this.ws || this.localId < 0) return;
    this.stateTimer += 0.016;
    if (this.stateTimer < STATE_INTERVAL) return;
    this.stateTimer = 0;

    const msg: PlayerStateMsg = {
      id: this.localId,
      x: pos.x, y: pos.y, z: pos.z,
      vx: vel.x, vy: vel.y, vz: vel.z,
      yaw, pitch, grounded, name, health,
    };
    this.sendRaw({ type: 'state_update', data: msg });

    this.pingTimer += STATE_INTERVAL;
    if (this.pingTimer >= PING_INTERVAL) {
      this.pingTimer = 0;
      this.sendRaw({ type: 'ping', data: { t: Date.now() } });
    }
  }

  sendBlockEdit(wx: number, wy: number, wz: number, blockId: number): void {
    if (this.connectionState !== ConnectionState.Connected) return;
    this.sendRaw({ type: 'block_edit', data: { wx, wy, wz, blockId } });
  }

  sendChatMessage(text: string): void {
    if (this.connectionState !== ConnectionState.Connected) return;
    this.sendRaw({ type: 'chat_message', data: { fromId: this.localId, text } });
  }

  /** Send a raw message without the JSON double-encode (avoids ClientMessage TS issues) */
  private sendRaw(msg: Record<string, any>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  private disconnectWs(): void {
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
  }

  private clearConnectTimeout(): void {
    if (this.connectTimeout) {
      clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
  }

  private disconnectFinalize(): void {
    this.clearConnectTimeout();
    this.connected = false;
    this.ws = null;
    // Cleanup remote players
    for (const [id, rp] of this.remotePlayers) {
      this.callbacks.onRemotePlayerLeave(id);
    }
    this.remotePlayers.clear();
  }

  disconnect(): void {
    this.clearConnectTimeout();
    this.connectionState = ConnectionState.Idle;
    this.connected = false;
    this.role = 'none';
    this.localId = -1;
    this.seed = 0;
    this.lastError = '';

    this.disconnectWs();

    for (const [id, rp] of this.remotePlayers) {
      this.callbacks.onRemotePlayerLeave(id);
    }
    this.remotePlayers.clear();

    this.notifyChange();
  }

  private notifyChange(): void {
    this.onConnectionChange?.(this.connectionState, this.lastError);
  }

  update(dt: number): void {
    for (const rp of this.remotePlayers.values()) {
      rp.update(dt);
    }
  }
}
