/**
 * Centralized damage system with structured diagnostics.
 *
 * Every health-reducing event must pass through takeDamage(), which records
 * full context for debugging and prevents unexplained death.
 */

/** Explicit, traceable damage source categories. */
export enum DamageSource {
  Fall = 'fall',
  Lava = 'lava',
  Fire = 'fire',
  Drowning = 'drowning',
  Suffocation = 'suffocation',
  HostileMob = 'hostileMob',
  PlayerMelee = 'playerMelee',
  Projectile = 'projectile',
  Void = 'void',
  Command = 'command',
  Unknown = 'unknown',
}

/** Full diagnostic record for one damage event. */
export interface DamageEvent {
  timestamp: number;
  damage: number;
  healthBefore: number;
  healthAfter: number;
  source: DamageSource;
  sourceEntity: string;
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  grounded: boolean;
  inWater: boolean;
  inLava: boolean;
  fallDistance: number;
  verticalDrop: number;
  suffocating: boolean;
  worldChunk: string;
}

const DAMAGE_HISTORY_LIMIT = 20;

interface DamageContext {
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  grounded: boolean;
  inWater: boolean;
  inLava: boolean;
  fallDistance: number;
  verticalDrop: number;
  suffocating: boolean;
  worldChunk: string;
}

function defaultContext(): DamageContext {
  return {
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    grounded: false,
    inWater: false,
    inLava: false,
    fallDistance: 0,
    verticalDrop: 0,
    suffocating: false,
    worldChunk: 'unknown',
  };
}

export class DamageSystem {
  private history: DamageEvent[] = [];
  private warnOnUnknown: boolean;

  constructor(warnOnUnknown: boolean = true) {
    this.warnOnUnknown = warnOnUnknown;
  }

  /** Apply damage through the central system. Returns the final damage applied. */
  takeDamage(
    health: number,
    amount: number,
    source: DamageSource,
    context: Partial<DamageContext> = {},
  ): { health: number; dead: boolean; event: DamageEvent } {
    if (source === DamageSource.Unknown && this.warnOnUnknown) {
      console.error('[DamageSystem] Unknown damage source applied! Stack:', new Error().stack);
    }
    if (amount <= 0) amount = 0;

    const ctx: DamageContext = { ...defaultContext(), ...context };
    const healthBefore = health;
    const healthAfter = Math.max(0, health - amount);

    const event: DamageEvent = {
      timestamp: performance.now(),
      damage: amount,
      healthBefore,
      healthAfter,
      source,
      sourceEntity: ctx.suffocating ? 'environment' : '',
      position: { ...ctx.position },
      velocity: { ...ctx.velocity },
      grounded: ctx.grounded,
      inWater: ctx.inWater,
      inLava: ctx.inLava,
      fallDistance: ctx.fallDistance,
      verticalDrop: ctx.verticalDrop,
      suffocating: ctx.suffocating,
      worldChunk: ctx.worldChunk,
    };

    this.history.unshift(event);
    if (this.history.length > DAMAGE_HISTORY_LIMIT) this.history.pop();

    return { health: healthAfter, dead: healthAfter <= 0, event };
  }

  get lastEvent(): DamageEvent | null {
    return this.history.length > 0 ? this.history[0] : null;
  }

  get lastDamageAmount(): number {
    return this.lastEvent?.damage ?? 0;
  }

  get lastDamageSource(): string {
    return this.lastEvent?.source ?? '';
  }

  getDamageHistory(): readonly DamageEvent[] {
    return this.history.slice();
  }

  clearHistory(): void {
    this.history = [];
  }
}
