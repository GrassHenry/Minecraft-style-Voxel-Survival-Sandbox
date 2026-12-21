import { describe, it, expect } from 'vitest';
import { normalizeServerAddress, ConnectionState, MultiplayerManager } from '../src/multiplayer/MultiplayerManager';
import { MultiplayerCallbacks } from '../src/multiplayer/MultiplayerManager';
import { PROTOCOL_VERSION } from '../src/multiplayer/types';

// Null callbacks for tests that don't exercise callbacks
function nullCallbacks(): MultiplayerCallbacks {
  return {
    onRemotePlayerJoin: () => {},
    onRemotePlayerLeave: () => {},
    onRemoteBlockEdit: () => {},
    onChatMessage: () => {},
  };
}

describe('PROTOCOL_VERSION', () => {
  it('should be a positive integer', () => {
    expect(PROTOCOL_VERSION).toBeGreaterThanOrEqual(1);
    expect(Number.isInteger(PROTOCOL_VERSION)).toBe(true);
  });
});

describe('normalizeServerAddress', () => {
  it('returns ws://localhost:3001 for empty input', () => {
    expect(normalizeServerAddress('')).toBe('ws://localhost:3001');
  });

  it('returns ws://localhost:3001 for whitespace-only input', () => {
    expect(normalizeServerAddress('   ')).toBe('ws://localhost:3001');
  });

  it('returns null for HTML placeholder pattern <host-ip>', () => {
    expect(normalizeServerAddress('ws://<host-ip>:3001')).toBeNull();
  });

  it('returns null for literal angle bracket address', () => {
    expect(normalizeServerAddress('<host>')).toBeNull();
    expect(normalizeServerAddress('ws://<something>')).toBeNull();
  });

  it('preserves ws://localhost:3001 as-is', () => {
    expect(normalizeServerAddress('ws://localhost:3001')).toBe('ws://localhost:3001');
  });

  it('normalizes bare localhost:3001', () => {
    expect(normalizeServerAddress('localhost:3001')).toBe('ws://localhost:3001');
  });

  it('normalizes IP:port format', () => {
    expect(normalizeServerAddress('192.168.1.100:3001')).toBe('ws://192.168.1.100:3001');
  });

  it('adds default port when missing', () => {
    expect(normalizeServerAddress('localhost')).toBe('ws://localhost:3001');
  });

  it('strips ws:// prefix and re-adds it', () => {
    expect(normalizeServerAddress('ws://10.0.0.5:4000')).toBe('ws://10.0.0.5:4000');
  });

  it('handles wss:// prefix', () => {
    expect(normalizeServerAddress('wss://secure.example.com:3001')).toBe('ws://secure.example.com:3001');
  });

  it('trims whitespace from input', () => {
    expect(normalizeServerAddress('  192.168.1.1:3001  ')).toBe('ws://192.168.1.1:3001');
  });
});

describe('ConnectionState', () => {
  it('should start as Idle', () => {
    const mp = new MultiplayerManager(nullCallbacks());
    expect(mp.connectionState).toBe(ConnectionState.Idle);
  });

  it('should have expected enum values', () => {
    expect(ConnectionState.Idle).toBe('idle');
    expect(ConnectionState.Connecting).toBe('connecting');
    expect(ConnectionState.Connected).toBe('connected');
    expect(ConnectionState.Failed).toBe('failed');
  });
});

describe('MultiplayerManager initial state', () => {
  it('starts with no role', () => {
    const mp = new MultiplayerManager(nullCallbacks());
    expect(mp.role).toBe('none');
  });

  it('starts with no localId', () => {
    const mp = new MultiplayerManager(nullCallbacks());
    expect(mp.localId).toBe(-1);
  });

  it('starts with empty remotePlayers', () => {
    const mp = new MultiplayerManager(nullCallbacks());
    expect(mp.remotePlayers.size).toBe(0);
  });

  it('starts with no error', () => {
    const mp = new MultiplayerManager(nullCallbacks());
    expect(mp.lastError).toBe('');
  });

  it('starts disconnected', () => {
    const mp = new MultiplayerManager(nullCallbacks());
    expect(mp.connected).toBe(false);
  });
});

describe('MultiplayerManager disconnect', () => {
  it('returns to Idle state', () => {
    const mp = new MultiplayerManager(nullCallbacks());
    mp.disconnect();
    expect(mp.connectionState).toBe(ConnectionState.Idle);
    expect(mp.role).toBe('none');
    expect(mp.localId).toBe(-1);
    expect(mp.connected).toBe(false);
  });
});
