/**
 * Game UI state machine
 *
 * Decouples game-UI state from document.pointerLockElement.
 * pointerlockchange events must NOT close UI overlays — only
 * explicit player input (E/Escape) or button clicks may do that.
 */
export enum GameState {
  /** Title screen shown, game not yet started */
  Title = 0,
  /** Normal gameplay, pointer is locked, camera/input active */
  PlayingLocked = 1,
  /** UI overlay open (inventory/trade), pointer NOT locked, cursor visible */
  UiOpen = 2,
  /** No UI, pointer not locked, waiting for a click on canvas to resume */
  AwaitingResume = 3,
}
