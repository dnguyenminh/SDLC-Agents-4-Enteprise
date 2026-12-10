/**
 * Shared errors for the indexer HTTP client and its orchestration consumers.
 * Keeping a single constructor preserves `instanceof` checks across modules.
 */

/** Raised when backend index polling exceeds the configured wait time. */
export class IndexPollTimeoutError extends Error {
    constructor(message = 'Index polling timed out') {
        super(message);
        this.name = 'IndexPollTimeoutError';
    }
}
