/**
 * SA4E-445 lane D — barrel for the gateway provider modules.
 *
 * The implementation was split to satisfy the 200-line/20-line size gate:
 * - `pi-gateway-models.ts`         — model mapping (buildGatewayModels, isLocalEndpoint, …)
 * - `pi-gateway-provider-build.ts` — createGatewayProvider (anthropic / openai-completions)
 * - `pi-gateway-local-thinking.ts` — JJ22 local thinking compat
 *
 * ALL previous exports of this module are re-exported unchanged, so every
 * existing `from '…/pi-gateway-provider.js'` import keeps working.
 */
export {
  buildGatewayModels,
  contextWindowOf,
  isLocalEndpoint,
  LOCAL_DEFAULT_CONTEXT_WINDOW,
  GATEWAY_DEFAULT_CONTEXT_WINDOW,
  type GatewayModel,
  type GatewayModelInput,
} from './pi-gateway-models.js';
export { createGatewayProvider } from './pi-gateway-provider-build.js';
