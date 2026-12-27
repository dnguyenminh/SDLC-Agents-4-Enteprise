/**
 * SA4E-482 — Webview markup & asset registration for Mid-Turn Steer and FIFO Queue.
 * Keeps ChatHtmlBuilder.ts ≤ 200 lines.
 */

export const QUEUE_STYLES = ["chat-queue.css"] as const;

/** Scripts loaded BEFORE chat-inbox.js so handlers exist when messages arrive. */
export const QUEUE_SCRIPTS = ["chat-turn-steer.js", "chat-queue.js"] as const;

/** Stylesheet <link> tags for SA4E-482 assets. */
export function queueStylesHtml(toUri: (file: string) => { toString(): string }): string {
  return QUEUE_STYLES.map((f) => `<link rel="stylesheet" href="${toUri(f)}">`).join("\n    ");
}

/** #queue-panel tray docked directly above #chat-input-area (hidden when empty). */
export function queuePanelHtml(): string {
  return `<section id="queue-panel" class="queue-panel hidden" aria-label="Message queue">
  <div class="queue-header">
    <button type="button" id="queue-toggle" class="queue-toggle" aria-expanded="true" aria-controls="queue-list">
      <span class="queue-chevron" id="queue-chevron">&#x25BE;</span>
      <span id="queue-count">Queue (0)</span>
    </button>
    <span id="queue-status-pill" class="queue-status-pill queue-status-active">Waiting</span>
    <span id="queue-inline-notice" class="queue-inline-notice hidden" role="status" aria-live="polite"></span>
    <div class="queue-header-actions">
      <button type="button" id="queue-resume-btn" class="queue-resume-btn hidden" title="Resume queued messages">Resume</button>
      <button type="button" id="queue-clear-btn" class="queue-clear-btn" title="Clear queued messages">Clear</button>
    </div>
  </div>
  <div id="queue-paused-banner" class="queue-paused-banner hidden" role="status" aria-live="polite"></div>
  <div id="queue-list" class="queue-list" role="list"></div>
</section>`;
}

/** #steer-btn and #queue-btn shown alongside #stop-btn when a normal tab is running. */
export function composerSteerQueueBtnsHtml(): string {
  return `<button type="button" id="steer-btn" class="composer-steer-btn hidden" title="Steer current turn (Ctrl+Enter)" aria-label="Steer current turn (Ctrl+Enter)"><span>Steer</span><span class="composer-hint">Ctrl+&#x21B5;</span></button><button type="button" id="queue-btn" class="composer-queue-btn hidden" title="Add to message queue (Enter)" aria-label="Add to message queue (Enter)"><span>Queue</span><span class="composer-hint">&#x21B5;</span></button>`;
}
