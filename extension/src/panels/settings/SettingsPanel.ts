/**
 * SettingsPanel — WebviewPanel creation and message routing.
 * Thin shell that delegates business logic to SettingsMessageHandler.
 *
 * SA4E-454 dot 8.3 Muc 2: the LLM tab is the SA4E-390 Multi-Provider Table
 * (restored from b5440b68 — the c1072210 merge had overwritten it with the
 * old single dropdown). The HTML lives in settings-panel-html.ts (≤200 lines);
 * the Server tab KEEPS `#peer-depth-section` (SA4E-445). The globalState is
 * passed to SettingsMessageHandler so profiles persist in the Memento.
 */
import * as vscode from "vscode";
import { getNonce } from "../../mcp-server-manager";
import { SettingsMessageHandler } from "./SettingsMessageHandler";
import { settingsPageHtml } from "./settings-panel-html";

export class SettingsPanel {
  public static readonly viewType = "sdlcAgentsSettingsPanel";
  public static instance: SettingsPanel | undefined;

  private readonly panel: vscode.WebviewPanel;
  private readonly messageHandler: SettingsMessageHandler;
  private disposables: vscode.Disposable[] = [];

  private constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly secrets: vscode.SecretStorage,
    private readonly globalState?: vscode.Memento
  ) {
    this.panel = this.createPanel();
    this.panel.iconPath = new vscode.ThemeIcon("gear");
    this.panel.webview.html = this.getHtml(this.panel.webview);

    this.messageHandler = new SettingsMessageHandler(
      this.secrets,
      (msg) => this.panel.webview.postMessage(msg),
      this.globalState
    );
    this.wirePanelEvents();
  }

  /** Message + dispose wiring (dot 8.3 split ≤20 SLOC). */
  private wirePanelEvents(): void {
    this.panel.webview.onDidReceiveMessage(
      (msg) => this.messageHandler.handle(msg), undefined, this.disposables,
    );
    this.panel.onDidDispose(
      () => { SettingsPanel.instance = undefined; this.disposeInternal(); },
      null, this.disposables,
    );
  }

  /** The webview panel (scripts enabled, state retained while hidden). */
  private createPanel(): vscode.WebviewPanel {
    return vscode.window.createWebviewPanel(
      SettingsPanel.viewType,
      "SDLC Pipeline Settings",
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "webview-assets")],
      }
    );
  }

  /** Open or reveal the settings panel (singleton). */
  public static open(extensionUri: vscode.Uri, secrets: vscode.SecretStorage, globalState?: vscode.Memento): void {
    if (SettingsPanel.instance) {
      SettingsPanel.instance.panel.reveal();
      return;
    }
    SettingsPanel.instance = new SettingsPanel(extensionUri, secrets, globalState);
  }

  public dispose(): void {
    this.panel.dispose();
  }

  private disposeInternal(): void {
    this.disposables.forEach(d => d.dispose());
    this.disposables = [];
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = getNonce();
    const cspSource = webview.cspSource;
    const cssUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, "webview-assets", "settings", "settings.css")
    );
    // Load order matters (plain browser JS, no bundler — order IS the
    // dependency graph). SA4E-454 dot 8.3: the single-provider UI modules
    // (settings-provider.js, settings-inputs.js) are replaced by the
    // multi-provider table trio; edit-provider-modal.js loads before
    // provider-table.js so SS.editProviderModal exists when a row fires.
    const scripts = [
      "settings-core.js",
      "edit-provider-modal.js", "provider-table.js", "save-all-controller.js",
      "settings-connections.js", "settings-apply.js", "settings-messages.js",
      "proxy-tab.js", "proxy-tab-handlers.js",
    ];
    return settingsPageHtml({ nonce, cspSource, cssUri, scriptTags: this.buildScriptTags(webview, nonce, scripts) });
  }

  /** The <script> tags of the webview assets (load order = dependency graph). */
  private buildScriptTags(webview: vscode.Webview, nonce: string, scripts: string[]): string {
    return scripts
      .map((f) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "webview-assets", "settings", f)))
      .map((uri) => `<script nonce="${nonce}" src="${uri}"></script>`)
      .join("\n    ");
  }
}
