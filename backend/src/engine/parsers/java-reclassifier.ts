/**
 * Java symbol re-classification from Spring annotations.
 * Split out of tree-sitter-indexer.ts so every module stays within the repo
 * size gate (≤ 200 lines/file, ≤ 20 logical SLOC per function).
 */

import type { ExtractedSymbol, ParseResult } from './types.js';

/** Class-level Spring annotations → symbol kind. */
const CLASS_ANNOTATION_MAP: Record<string, string[]> = {
  rest_controller: ['@RestController'], controller_advice: ['@ControllerAdvice'], controller: ['@Controller'],
  service: ['@Service'], repository: ['@Repository'], component: ['@Component'],
  configuration: ['@Configuration'], entity: ['@Entity', '@Table'],
};

/** Method-level Spring annotations → symbol kind. */
const METHOD_ANNOTATION_MAP: Record<string, string[]> = {
  transactional: ['@Transactional'], http_get: ['@GetMapping', '@RequestMapping'],
  http_post: ['@PostMapping'], http_put: ['@PutMapping'], http_delete: ['@DeleteMapping'],
  http_patch: ['@PatchMapping'], security: ['@PreAuthorize', '@Secured', '@RolesAllowed', '@PostAuthorize'],
};

/** Re-assign the kind of the symbols whose surrounding snippet has an annotation. */
function reclassify(
  syms: ExtractedSymbol[], map: Record<string, string[]>, snippetSize: number, source: string,
): void {
  for (const sym of syms) {
    const idx = source.indexOf(sym.name);
    if (idx === -1) continue;
    const snippet = source.substring(Math.max(0, idx - snippetSize), idx);
    for (const [kind, anns] of Object.entries(map)) {
      if (anns.some(a => snippet.includes(a))) { sym.kind = kind as any; break; }
    }
  }
}

/** Re-classify Java class/method symbols using their Spring annotations. */
export function reclassifyJavaSymbols(source: string, result: ParseResult): ParseResult {
  reclassify(result.symbols.filter(s => s.kind === 'class'), CLASS_ANNOTATION_MAP, 600, source);
  reclassify(result.symbols.filter(s => s.kind === 'method'), METHOD_ANNOTATION_MAP, 400, source);
  return result;
}
