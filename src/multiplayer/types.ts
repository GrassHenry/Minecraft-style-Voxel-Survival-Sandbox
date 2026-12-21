/** Shared message types for LAN multiplayer WebSocket protocol */

export const PROTOCOL_VERSION = 1;

export interface PlayerStateMsg {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  /** Display name sent at join */
  name: string;
  health: number;
}

export interface BlockEditMsg {
  wx: number;
  wy: number;
  wz: number;
  blockId: number;
}

export interface PlayerJoinMsg {
  name: string;
  /** Host sends their world seed so all players share the same world */
  seed?: number;
  protocolVersion?: number;
}

export interface PlayerJoinAckMsg {
  id: number;
  players: PlayerStateMsg[];
  seed: number;
  protocolVersion: number;
}

export interface PlayerLeaveMsg {
  id: number;
}

export interface ChatMessageMsg {
  fromId: number;
  text: string;
}

export interface PingMsg {
  t: number;
}

export type DisconnectReason =
  | 'server_full'
  | 'timeout'
  | 'connection_refused'
  | 'invalid_address'
  | 'protocol_mismatch'
  | 'unknown';

export type ClientMessage =
  | { type: 'join'; data: PlayerJoinMsg }
  | { type: 'state_update'; data: PlayerStateMsg }
  | { type: 'block_edit'; data: BlockEditMsg }
  | { type: 'chat_message'; data: ChatMessageMsg }
  | { type: 'ping'; data: PingMsg };

export type ServerMessage =
  | { type: 'join_ack'; data: PlayerJoinAckMsg }
  | { type: 'player_join'; data: PlayerJoinMsg & { id: number } }
  | { type: 'player_leave'; data: PlayerLeaveMsg }
  | { type: 'state_update'; data: PlayerStateMsg }
  | { type: 'block_edit'; data: BlockEditMsg }
  | { type: 'chat_message'; data: ChatMessageMsg }
  | { type: 'pong'; data: PingMsg };
