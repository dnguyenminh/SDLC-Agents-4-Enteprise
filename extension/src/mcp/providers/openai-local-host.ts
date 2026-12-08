/**
 * SA4E-445 Vòng 6.2 (TA fix F3) — the LOCAL-ONLY predicate of the LLM host.
 *
 * THE DEFECT IT FIXES: the reasoning-off flag (`chat_template_kwargs`) was
 * attached whenever the base URL was NOT the default OpenAI one ⇒ EVERY cloud
 * with its own base URL (Groq, OpenRouter, DeepSeek, Azure) received a field
 * it does not know — a cloud request with an unknown field can be rejected
 * with 400 (and the HM0 doc says the flag is local-only).
 *
 * THE PREDICATE (a LOCAL LLM):
 *   - a LOOPBACK host (the shared `isLoopbackHost` of `config/backend-url.ts`);
 *   - an IPv4 address of the RFC1918 private ranges (10/8, 172.16–31/12,
 *     192.168/16) — a LM Studio / llama.cpp running on another machine of the
 *     LAN is a REAL case;
 *   - a `*.local` host (mDNS);
 *   - a host name WITHOUT a dot (the name of a machine of the LAN).
 *
 * A CLOUD host (a FQDN with a dot) NEVER matches ⇒ the flag never leaves the
 * machine.
 */
import { isLoopbackHost } from '../../config/backend-url';

/** True for an IPv4 address of the RFC1918 private ranges. */
function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.').map((p) => Number(p));
  if (parts.length !== 4) return false;
  if (parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  return a === 172 && b >= 16 && b <= 31;
}

/**
 * True when the host of the LLM base URL is a LOCAL server.
 *
 * @param hostname - The hostname of the base URL (no scheme, no port).
 */
export function isLocalLlmHost(hostname: string): boolean {
  const host = (hostname ?? '').trim().toLowerCase();
  if (!host) return false;
  if (isLoopbackHost(host)) return true;
  if (isPrivateIpv4(host)) return true;
  if (host.endsWith('.local')) return true;
  return !host.includes('.');
}

/**
 * True when the LLM base URL points to a LOCAL server (fail-closed).
 *
 * @param apiBase - The base URL of the provider (e.g. `http://127.0.0.1:1234/v1`).
 */
export function isLocalLlmBase(apiBase: string): boolean {
  try {
    return isLocalLlmHost(new URL(apiBase).hostname);
  } catch {
    return false;
  }
}
