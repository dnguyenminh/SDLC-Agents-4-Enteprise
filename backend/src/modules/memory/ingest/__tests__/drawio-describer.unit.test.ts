/**
 * SA4E-473 AC-G.2 (T-ACG.2-drawio-repo-files) — DrawioDescriber: node labels + edge relations + groups from the XML
 * alone, on inline fixtures (plain / compressed / object wrappers / HTML labels) AND on real repo .drawio files.
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { deflateRawSync } from 'zlib';
import { describeDrawio, extractPages } from '../multimodal/DrawioDescriber.js';
import { REPO_ROOT } from './multimodal.fixtures.js';

const MODEL = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
  <mxCell id="g1" value="Backend" style="swimlane" vertex="1" parent="1"><mxGeometry/></mxCell>
  <mxCell id="a" value="API&lt;br&gt;Gateway" vertex="1" parent="g1"><mxGeometry/></mxCell>
  <mxCell id="b" value="&lt;b&gt;Database&lt;/b&gt;" vertex="1" parent="g1"><mxGeometry/></mxCell>
  <mxCell id="c" value="Client" vertex="1" parent="1"><mxGeometry/></mxCell>
  <mxCell id="e1" value="reads" edge="1" parent="1" source="a" target="b"><mxGeometry relative="1"/></mxCell>
  <mxCell id="e2" value="calls" edge="1" parent="1" source="c" target="a"><mxGeometry relative="1"/></mxCell>
</root></mxGraphModel>`;

const compress = (xml: string): string => deflateRawSync(Buffer.from(encodeURIComponent(xml), 'utf8')).toString('base64');

describe('DrawioDescriber (inline fixtures)', () => {
  it('describes labels (HTML stripped), edge relations with labels and groups', () => {
    const text = describeDrawio(MODEL);
    expect(text).toContain('- API Gateway (in group: Backend)');
    expect(text).toContain('- Database (in group: Backend)');
    expect(text).toContain('- Backend contains: API Gateway, Database');
    expect(text).toContain('- API Gateway --> Database (reads)');
    expect(text).toContain('- Client --> API Gateway (calls)');
  });

  it('handles an <mxfile> with plain and compressed pages', () => {
    const file = `<mxfile><diagram name="Plain">${MODEL}</diagram><diagram name="Packed">${compress(MODEL)}</diagram></mxfile>`;
    expect(extractPages(file).map((p) => p.name)).toEqual(['Plain', 'Packed']);
    const text = describeDrawio(file);
    expect(text.match(/# Diagram:/g)).toHaveLength(2);
    expect(text.match(/API Gateway --> Database \(reads\)/g)).toHaveLength(2);
  });

  it('reads labels of <object>/<UserObject> wrappers and names a dangling edge end explicitly', () => {
    const xml = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>
      <object id="n1" label="Wrapped node"><mxCell vertex="1" parent="1"/></object>
      <mxCell id="e" edge="1" parent="1" source="n1"><mxGeometry relative="1"/></mxCell></root></mxGraphModel>`;
    const text = describeDrawio(xml);
    expect(text).toContain('- Wrapped node');
    expect(text).toContain('Wrapped node --> (unconnected)');
  });

  it('rejects non-diagram input and an empty diagram with a readable error', () => {
    expect(() => describeDrawio('<html>not a diagram</html>')).toThrow(/no <mxGraphModel>/);
    expect(() => describeDrawio('<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel>')).toThrow(/no labelled/);
  });
});

/** Real repo diagrams (documents/<ticket>/diagrams): a sample of at least 20 files, every one described. */
function repoDiagrams(limit: number): string[] {
  const docs = path.join(REPO_ROOT, 'documents');
  const files: string[] = [];
  for (const ticket of fs.readdirSync(docs)) {
    const dir = path.join(docs, ticket, 'diagrams');
    if (!fs.existsSync(dir)) continue;
    files.push(...fs.readdirSync(dir).filter((f) => f.endsWith('.drawio')).map((f) => path.join(dir, f)));
    if (files.length >= limit) break;
  }
  return files.slice(0, limit);
}

describe('DrawioDescriber (real repo .drawio files)', () => {
  const files = repoDiagrams(60);

  it('finds real diagrams in the repo', () => { expect(files.length).toBeGreaterThanOrEqual(20); });

  it('every described real file lists node labels and, when it has edges, edge relations', () => {
    let withEdges = 0;
    let described = 0;
    for (const file of files) {
      const xml = fs.readFileSync(file, 'utf8');
      let text: string;
      try { text = describeDrawio(xml); } catch (err) { expect((err as Error).message).toMatch(/no labelled|no <mxGraphModel>/); continue; }
      described++;
      expect(text).toContain('## Nodes');
      if (/<mxCell[^>]*edge="1"[^>]*source="/.test(xml)) { withEdges++; expect(text).toMatch(/--> /); }
    }
    expect(described).toBeGreaterThanOrEqual(15);
    expect(withEdges).toBeGreaterThanOrEqual(5);
  });
});
