/**
 * chat-state-source — single registration point for the live SDLC Chat
 * state loader. ChatStateManager registers itself on construction so that
 * MCP tools (registered before any chat panel exists) can read the same
 * persisted state without building their own StateManager or guessing paths.
 */
import type { ChatStateLoader, ChatStateSnapshot } from "./models/chat-state-snapshot";

let currentLoader: ChatStateLoader | undefined;

/**
 * Register the loader owned by the active ChatStateManager.
 * @param loader - Loader bound to the chat panel's StateManager
 */
export function registerChatStateSource(loader: ChatStateLoader): void {
  currentLoader = loader;
}

/** Clear the registered loader (chat panel disposed / tests). */
export function clearChatStateSource(): void {
  currentLoader = undefined;
}

/**
 * Load the current chat state snapshot.
 * @returns Snapshot from the registered ChatStateManager
 * @throws Error if the SDLC Chat panel has not been initialized yet
 */
export async function loadChatStateSnapshot(): Promise<ChatStateSnapshot> {
  if (!currentLoader) {
    throw new Error("SDLC Chat panel is not initialized — open the SDLC Chat view first.");
  }
  return currentLoader();
}
