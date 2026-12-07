/**
 * SA4E-445 — the CONTEXT of ONE peer turn: the resolved session host, the
 * watchdog activity, the thinking forwarder and the live event handlers.
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerBus } from './bus.js';
import type { PeerRegistryEntry, PeerSessionTurnExecutor, PeerTask } from './types.js';
import type { ThinkingForwarder } from './thinking-forwarder.js';
import type { WatchdogActivity } from './worker-watchdog.js';

/** The resolved state of ONE peer turn (the whole §6.2 turn pipeline). */
export interface TurnContext {
  bus: PeerBus;
  taskId: string;
  peer: PeerRegistryEntry;
  /** The HYDRATED task text (from claim-check pointer → RAM/disk/KB), never the wire pointer. */
  taskText: string;
  task: PeerTask;
  host: PeerSessionTurnExecutor;
  activity: WatchdogActivity;
  thinking: ThinkingForwarder;
  onThinking: (t: string) => void;
  onToolEvent: (event: ToolLiveEvent) => void;
  ebvVerify: boolean;
  wrapped: string;
}

/** The result of one peer turn (the model reply + its tool trace). */
export type TurnResult = Awaited<ReturnType<PeerSessionTurnExecutor['promptTurn']>>;
