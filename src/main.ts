import { Game } from './game/Game';
import { createDebugAPI } from './debug/DebugAPI';

// Initialize game
const game = new Game();

// Expose debug API
createDebugAPI(game);

// Start the game
game.start();
