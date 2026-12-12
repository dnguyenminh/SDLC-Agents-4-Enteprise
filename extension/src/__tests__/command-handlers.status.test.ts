/**
 * Unit tests for status-handler.handleStatus (sdlcAgents.status).
 * BUG-SA4E-431: the handler awaited the status dialog, so the command promise
 * stayed pending until the user dismissed the window — blocking
 * ide_current_executeCommand (and any automation) for as long as the dialog
 * was open. The handler must return immediately and wire follow-up actions
 * via .then() instead.
 */

import { describe, it, beforeEach, afterEach } from "vitest";
import * as assert from "assert";
import * as sinon from "sinon";
import * as mockVscode from "../test/mocks/vscode";
import { handleStatus } from "../commands/status-handler";

describe("handleStatus (sdlcAgents.status)", () => {
  let sandbox: sinon.SinonSandbox;

  beforeEach(() => {
    sandbox = sinon.createSandbox();
  });

  afterEach(() => {
    sandbox.restore();
  });

  it("BUG-SA4E-431: resolves while the status dialog is still open (does not await dismissal)", async () => {
    // Simulate the Kiro status window: stays open until the user answers.
    let resolveDialog!: (value: string | undefined) => void;
    const dialog = new Promise<string | undefined>((resolve) => {
      resolveDialog = resolve;
    });
    const showInfo = sandbox
      .stub(mockVscode.window, "showInformationMessage")
      .returns(dialog);

    let dialogDismissed = false;
    void dialog.then(() => {
      dialogDismissed = true;
    });

    const done = handleStatus({ extensionPath: "/ext" } as never);

    // The command promise must resolve while the dialog is still open.
    await done;
    assert.strictEqual(
      dialogDismissed,
      false,
      "handler must not await the status dialog before resolving"
    );
    assert.strictEqual(showInfo.callCount, 1);

    // Cleanup: answer the dialog like a user would.
    resolveDialog("Close");
    await dialog;
  });

  it("BUG-SA4E-431: follow-up action still runs after dismissal (Show File Versions)", async () => {
    let resolveDialog!: (value: string | undefined) => void;
    const dialog = new Promise<string | undefined>((resolve) => {
      resolveDialog = resolve;
    });
    sandbox.stub(mockVscode.window, "showInformationMessage").returns(dialog);

    const outputChannels: string[] = [];
    const createOutputChannel = sandbox.stub(
      mockVscode.window,
      "createOutputChannel"
    );
    createOutputChannel.callsFake((name?: string) => {
      outputChannels.push(String(name));
      return {
        appendLine: () => {},
        append: () => {},
        show: () => {},
        dispose: () => {},
      };
    });

    handleStatus({ extensionPath: "/ext" } as never);

    // User picks the follow-up action after the command already resolved.
    resolveDialog("Show File Versions");
    await dialog;
    // Give the .then() continuation a microtask turn.
    await Promise.resolve();
    await Promise.resolve();

    assert.ok(
      outputChannels.includes("SDLC File Versions"),
      "dismissal action must still be wired after the command resolved"
    );
  });
});
