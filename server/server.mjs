/**
 * LAN multi-player WebSocket server for Voxel Survival.
 *
 * Relays state updates and block edits between up to MAX_PLAYERS
 * connected clients.  Minimal — no authoritative simulation.
 *
 * Usage:
 *   node server/server.mjs [port]
 *
 * The game client expects the server to relay:
 *   - join_ack       → new player receives their ID + current world seed + existing players
 *   - player_join    → all existing players learn about the new arrival
 *   - state_update   → broadcast position/velocity/yaw of every player
 *   - block_edit     → broadcast block changes to all players
 *   - player_leave   → notify remaining players when someone disconnects
 *   - pong           → respond to client pings (unused currently)
 */

import { WebSocketServer } from 'ws';

const MAX_PLAYERS = 3;
const DEFAULT_PORT = 3001;

const portArg = process.argv[2];
let port = DEFAULT_PORT;
if (portArg) {
  port = parseInt(portArg, 10);
  if (isNaN(port) || port < 1 || port > 65535) {
    console.error(`[Voxel Survival Server] Invalid port: "${portArg}". Using default port ${DEFAULT_PORT}.`);
    port = DEFAULT_PORT;
  }
}

let nextId = 1;
const players = new Map();
let worldSeed = Math.floor(Math.random() * 1000000);

function broadcast(msg, excludeId) {
  const data = JSON.stringify(msg);
  for (const [id, p] of players) {
    if (id === excludeId) continue;
    if (p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(data);
    }
  }
}

function sendTo(player, msg) {
  if (player.ws.readyState === WebSocket.OPEN) {
    player.ws.send(JSON.stringify(msg));
  }
}

function buildPlayerStateMsg(p) {
  return {
    id: p.id,
    x: p.x, y: p.y, z: p.z,
    vx: p.vx, vy: p.vy, vz: p.vz,
    yaw: p.yaw, pitch: p.pitch,
    grounded: p.grounded,
    name: p.name,
    health: p.health,
  };
}

const PROTOCOL_VERSION = 1;

let wss;
try {
  wss = new WebSocketServer({ port, host: '0.0.0.0' });
} catch (err) {
  if (err.code === 'EADDRINUSE') {
    console.error(`[Voxel Survival Server] Port ${port} is already in use. Close the other process or pick a different port.`);
    process.exit(1);
  }
  console.error(`[Voxel Survival Server] Failed to start: ${err.message}`);
  process.exit(1);
}

wss.on('connection', (ws) => {
  if (players.size >= MAX_PLAYERS) {
    ws.close(4001, 'Server full');
    return;
  }

  let player = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case 'join': {
        const name = (msg.data?.name || 'Anonymous').slice(0, 24);

        // Accept seed from the first player (host) to use as shared world seed
        if (msg.data?.seed !== undefined && msg.data.seed !== null) {
          worldSeed = msg.data.seed;
        }

        const id = nextId++;
        player = {
          id, ws, name,
          x: 0.5, y: 64, z: 0.5,
          vx: 0, vy: 0, vz: 0,
          yaw: 0, pitch: 0,
          grounded: false,
          health: 20,
        };
        players.set(id, player);

        // Send ack with existing players
        const existingPlayers = Array.from(players.values())
          .filter(p => p.id !== id)
          .map(buildPlayerStateMsg);

        sendTo(player, {
          type: 'join_ack',
          data: {
            id,
            players: existingPlayers,
            seed: worldSeed,
            protocolVersion: PROTOCOL_VERSION,
          },
        });

        // Broadcast new player to everyone else
        broadcast({
          type: 'player_join',
          data: { id, name },
        }, id);

        console.log(`[Voxel Survival Server] ${name} (id=${id}) joined. ${players.size}/${MAX_PLAYERS} players.`);
        break;
      }

      case 'state_update': {
        if (!player) return;
        const d = msg.data;
        if (d) {
          player.x = d.x ?? player.x;
          player.y = d.y ?? player.y;
          player.z = d.z ?? player.z;
          player.vx = d.vx ?? player.vx;
          player.vy = d.vy ?? player.vy;
          player.vz = d.vz ?? player.vz;
          player.yaw = d.yaw ?? player.yaw;
          player.pitch = d.pitch ?? player.pitch;
          player.grounded = d.grounded ?? player.grounded;
          player.health = d.health ?? player.health;
          player.name = d.name ?? player.name;
        }
        // Relay to all other clients
        broadcast({
          type: 'state_update',
          data: buildPlayerStateMsg(player),
        }, player.id);
        break;
      }

      case 'block_edit': {
        if (!player) return;
        // Relay block edit to all other clients
        broadcast({
          type: 'block_edit',
          data: msg.data,
        }, player.id);
        break;
      }

      case 'chat_message': {
        if (!player) return;
        broadcast({
          type: 'chat_message',
          data: { fromId: player.id, text: msg.data?.text || '' },
        });
        break;
      }

      case 'ping': {
        if (!player) return;
        sendTo(player, { type: 'pong', data: { t: msg.data?.t } });
        break;
      }
    }
  });

  ws.on('close', () => {
    if (player) {
      const name = player.name;
      const id = player.id;
      players.delete(id);
      broadcast({ type: 'player_leave', data: { id } });
      console.log(`[Voxel Survival Server] ${name} (id=${id}) disconnected. ${players.size}/${MAX_PLAYERS} players.`);
    }
  });

  ws.on('error', (err) => {
    console.error(`[Voxel Survival Server] WebSocket error:`, err.message);
    if (player) {
      const id = player.id;
      players.delete(id);
      broadcast({ type: 'player_leave', data: { id } });
    }
  });
});

wss.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[Voxel Survival Server] Port ${port} is already in use. Close the other process or pick a different port.`);
  } else {
    console.error(`[Voxel Survival Server] Server error:`, err.message);
  }
});

console.log(`[Voxel Survival Server] Listening on 0.0.0.0:${port}, max ${MAX_PLAYERS} players`);
