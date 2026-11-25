import { buildElements } from './ImpactGraph';
import { nodeName } from './shared';
import { VizGraph } from '../api';

const base = { module: 'inv', file: null, line: null, stereotype: null, score: null, untested: 0, url: null } as const;

describe('impact graph elements', () => {
  const g: VizGraph = {
    nodes: [
      { ...base, id: 'module:inv', label: 'inv', kind: 'module', status: 'modified', stage: 'impact', level: 'HIGH' },
      { ...base, id: 'class:inv/A', label: 'ProductService', kind: 'class', status: 'modified', stage: 'scope', level: 'HIGH', parent: 'module:inv', untested: 2 },
      { ...base, id: 'new:pause', label: 'pauseProduct', kind: 'new-method', status: 'new', stage: 'plan', level: null, parent: 'module:inv' },
      { ...base, id: 'class:inv/T', label: 'ProductServiceTest', kind: 'test', status: 'test', stage: 'test_plan', level: null, test_action: 'update' },
    ],
    edges: [
      { id: 'a', source: 'class:inv/A', target: 'new:pause', kind: 'CONTAINS', stage: 'plan', count: 1, planned: true },
      { id: 'b', source: 'class:inv/T', target: 'class:inv/A', kind: 'TESTS', stage: 'test_plan', count: 3 },
      { id: 'c', source: 'class:inv/T', target: 'missing', kind: 'TESTS', stage: 'test_plan', count: 1 },
    ],
  };
  const els = buildElements(g);
  const byId = Object.fromEntries(els.map(e => [e.data.id, e]));

  it('encodes status, level and test gaps as classes', () => {
    expect(byId['class:inv/A'].classes).toContain('st-modified');
    expect(byId['class:inv/A'].classes).toContain('untested');
    expect(byId['class:inv/A'].data.label).toContain('⚠ 2 untested');
    expect(byId['new:pause'].data.label).toBe('+ pauseProduct');
    expect(byId['class:inv/T'].classes).toContain('t-update');
  });

  it('nests nodes in their service and drops dangling edges', () => {
    expect(byId['class:inv/A'].data.parent).toBe('module:inv');
    expect(byId.a.classes).toContain('planned');
    expect(byId.b.data.label).toBe('TESTS ×3');
    expect(byId.c).toBeUndefined();
  });

  it('names node ids readably', () => {
    expect(nodeName('method:inv/com.x.ProductService#pause(String)')).toBe('ProductService.pause(String)');
    expect(nodeName('endpoint:inv:POST /a/{}')).toBe('POST /a/{}');
    expect(nodeName('new:pause')).toBe('+ pause');
  });
});
