import { useEffect, useMemo, useRef } from 'react';
import cytoscape, { Core, ElementDefinition } from 'cytoscape';
// @ts-ignore no types published
import dagre from 'cytoscape-dagre';
import { useTheme } from '@material-ui/core';
import { VizGraph, VizNode } from '../api';

let registered = false;
if (!registered) {
  cytoscape.use(dagre);
  registered = true;
}

export const STAGE_SEQUENCE = ['ticket', 'requirements', 'retrieval', 'scope', 'impact', 'plan', 'test_plan', 'risk', 'approval',
  'branch', 'baseline', 'implementation', 'testing', 'repair', 'graph_update', 'pull_request', 'ticket_update'];

export type GraphFilters = Record<'modified' | 'new' | 'impacted' | 'test' | 'considered' | 'context' | 'low', boolean>;
export const DEFAULT_FILTERS: GraphFilters = {
  modified: true, new: true, impacted: true, test: true, considered: false, context: true, low: true,
};

export type Palette = ReturnType<typeof usePalette>;

export function usePalette() {
  const theme = useTheme();
  const dark = theme.palette.type === 'dark';
  return {
    dark,
    bg: dark ? '#1b1f24' : '#ffffff',
    text: dark ? '#e6e6e6' : '#1f2328',
    muted: dark ? '#7d8590' : '#8c959f',
    module: dark ? 'rgba(110,118,129,0.10)' : 'rgba(208,215,222,0.25)',
    moduleBorder: dark ? '#3d444d' : '#d0d7de',
    ticket: '#8250df',
    modified: '#e8590c',
    new: '#2da44e',
    high: dark ? '#f85149' : '#cf222e',
    medium: dark ? '#d29922' : '#bf8700',
    low: dark ? '#6e7781' : '#8c959f',
    test: '#1f883d',
    testRerun: dark ? '#3fb950' : '#4ac26b',
    untested: dark ? '#ff7b72' : '#cf222e',
    edge: dark ? '#57606a' : '#afb8c1',
    path: dark ? '#c9d1d9' : '#57606a',
    select: '#0969da',
  };
}

function kindLabel(n: VizNode): string {
  if (n.kind === 'endpoint') return n.label;
  if (n.kind.startsWith('new-')) return `+ ${n.label}`;
  if (n.kind === 'module') return n.label;
  const short = n.label.length > 42 ? `${n.label.slice(0, 40)}…` : n.label;
  return n.untested ? `${short}\n⚠ ${n.untested} untested` : short;
}

function classes(n: VizNode): string {
  const c = [`st-${n.status}`, `k-${n.kind.replace(/[^\w-]/g, '')}`];
  if (n.level) c.push(`lv-${n.level}`);
  if (n.untested) c.push('untested');
  if (n.test_action) c.push(`t-${n.test_action}`);
  return c.join(' ');
}

export function buildElements(g: VizGraph): ElementDefinition[] {
  const ids = new Set(g.nodes.map(n => n.id));
  const nodes: ElementDefinition[] = g.nodes.map(n => ({
    group: 'nodes',
    data: { id: n.id, label: kindLabel(n), parent: n.parent && ids.has(n.parent) ? n.parent : undefined, raw: n },
    classes: classes(n),
  }));
  const edges: ElementDefinition[] = g.edges
    .filter(e => ids.has(e.source) && ids.has(e.target))
    .map(e => ({
      group: 'edges',
      data: { id: e.id, source: e.source, target: e.target, label: e.count > 1 ? `${e.kind} ×${e.count}` : e.kind, raw: e },
      classes: [`e-${e.kind}`, e.on_path ? 'onpath' : '', e.planned ? 'planned' : ''].join(' '),
    }));
  return [...nodes, ...edges];
}

export function graphStyle(p: Palette): any[] {
  return [
    { selector: 'node', style: {
      label: 'data(label)', 'font-size': 11, color: p.text, 'text-wrap': 'wrap', 'text-max-width': '170px',
      'text-valign': 'center', 'text-halign': 'center', shape: 'round-rectangle', width: 'label', height: 'label',
      padding: '9px', 'background-color': p.bg, 'border-width': 1.5, 'border-color': p.edge,
      'transition-property': 'opacity, border-width, background-color, border-color', 'transition-duration': 350,
    } },
    { selector: ':parent', style: {
      'background-color': p.module, 'border-color': p.moduleBorder, 'border-width': 1, 'text-valign': 'top',
      'text-halign': 'center', 'font-size': 12, 'font-weight': 600, color: p.muted, padding: '14px', shape: 'round-rectangle',
    } },
    { selector: '.k-module.lv-HIGH:parent', style: { 'border-color': p.modified, 'border-width': 1.5 } },
    { selector: '.st-ticket', style: { 'background-color': p.ticket, color: '#fff', 'border-width': 0, 'font-weight': 600, shape: 'tag', padding: '12px' } },
    { selector: '.st-modified', style: { 'border-color': p.modified, 'border-width': 3.5, 'font-weight': 600 } },
    { selector: '.st-new', style: { 'border-color': p.new, 'border-style': 'dashed', 'border-width': 2.5, color: p.new, 'font-weight': 600 } },
    { selector: '.st-impacted.lv-HIGH', style: { 'border-color': p.high, 'border-width': 2.5 } },
    { selector: '.st-impacted.lv-MEDIUM', style: { 'border-color': p.medium, 'border-width': 2 } },
    { selector: '.st-impacted.lv-LOW', style: { 'border-color': p.low, 'border-style': 'dotted' } },
    { selector: '.st-test', style: { shape: 'cut-rectangle', 'border-color': p.test, color: p.test } },
    { selector: '.st-test.t-rerun', style: { 'border-color': p.testRerun, 'border-style': 'dotted' } },
    { selector: '.st-considered', style: { opacity: 0.55, 'border-style': 'dotted', color: p.muted } },
    { selector: '.st-context', style: { opacity: 0.8, color: p.muted } },
    { selector: '.k-endpoint', style: { shape: 'round-tag', 'font-family': 'monospace', 'font-size': 10 } },
    { selector: '.k-table', style: { shape: 'barrel' } },
    { selector: '.k-event', style: { shape: 'hexagon', 'text-max-width': '120px' } },
    { selector: '.k-external', style: { shape: 'octagon' } },
    { selector: '.untested', style: { 'underlay-color': p.untested, 'underlay-opacity': 0.18, 'underlay-padding': 4 } },
    { selector: 'edge', style: {
      width: 1.2, 'line-color': p.edge, 'target-arrow-color': p.edge, 'target-arrow-shape': 'triangle',
      'curve-style': 'bezier', 'arrow-scale': 0.8, 'font-size': 9, color: p.muted, 'text-rotation': 'autorotate',
      'text-background-color': p.bg, 'text-background-opacity': 0.85, 'text-background-padding': '2px', label: '',
      'transition-property': 'opacity, line-color, width', 'transition-duration': 350,
    } },
    { selector: 'edge.onpath', style: { width: 2, 'line-color': p.path, 'target-arrow-color': p.path } },
    { selector: 'edge.e-AFFECTS', style: { 'line-color': p.ticket, 'target-arrow-color': p.ticket, width: 2.2 } },
    { selector: 'edge.e-TESTS', style: { 'line-color': p.test, 'target-arrow-color': p.test, 'line-style': 'dotted' } },
    { selector: 'edge.e-HTTP_CALLS', style: { 'line-color': p.high, 'target-arrow-color': p.high, width: 2.4 } },
    { selector: 'edge.planned', style: { 'line-color': p.new, 'target-arrow-color': p.new, 'line-style': 'dashed', width: 2 } },
    { selector: 'edge.e-VIOLATES', style: { 'line-color': p.high, 'target-arrow-color': p.high, 'line-style': 'dashed', width: 2.5, label: 'boundary violation', color: p.high, 'font-size': 9 } },
    { selector: 'edge:selected, edge.hover', style: { label: 'data(label)' } },
    { selector: 'node:selected', style: { 'overlay-color': p.select, 'overlay-opacity': 0.15, 'overlay-padding': 6 } },
    { selector: '.match', style: { 'overlay-color': p.select, 'overlay-opacity': 0.25, 'overlay-padding': 8 } },
    { selector: '.faded', style: { opacity: 0.12 } },
    { selector: '.hidden', style: { display: 'none' } },
    { selector: '.unrevealed', style: { opacity: 0, events: 'no' } },
    { selector: '.pulse', style: { 'border-width': 6 } },
  ];
}

export function ImpactGraph({
  graph, reveal, mode, filters, search, onSelect, height = 620, animate = true, cyRef,
}: {
  graph: VizGraph;
  /** index into STAGE_SEQUENCE; nodes from later stages stay hidden */
  reveal: number;
  mode: 'before' | 'after';
  filters: GraphFilters;
  search: string;
  onSelect: (n: VizNode | null) => void;
  height?: number;
  animate?: boolean;
  cyRef?: React.MutableRefObject<Core | null>;
}) {
  const p = usePalette();
  const el = useRef<HTMLDivElement>(null);
  const cy = useRef<Core | null>(null);
  const shown = useRef(-1);
  const elements = useMemo(() => buildElements(graph), [graph]);
  const key = useMemo(() => graph.nodes.map(n => n.id).sort().join('|'), [graph]);

  // build + layout once per node set (stable positions while stages reveal)
  useEffect(() => {
    if (!el.current) return undefined;
    const c = cytoscape({
      container: el.current, elements, style: graphStyle(p), wheelSensitivity: 0.25, minZoom: 0.15, maxZoom: 3,
      layout: { name: 'dagre', rankDir: 'LR', nodeSep: 18, rankSep: 70, edgeSep: 8, padding: 24, animate: false } as any,
    });
    c.on('tap', 'node', evt => onSelect(evt.target.data('raw')));
    c.on('tap', evt => { if (evt.target === c) onSelect(null); });
    c.on('mouseover', 'edge', evt => evt.target.addClass('hover'));
    c.on('mouseout', 'edge', evt => evt.target.removeClass('hover'));
    c.on('dbltap', 'node:parent', evt => {
      const kids = evt.target.children();
      const collapsed = kids.first().hasClass('hidden');
      kids.toggleClass('hidden', !collapsed);
      kids.connectedEdges().toggleClass('hidden', !collapsed);
    });
    cy.current = c;
    if (cyRef) cyRef.current = c;
    shown.current = -1;
    return () => { c.destroy(); cy.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, p.dark]);

  // update data (statuses/levels change while a run progresses) without relayout
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    c.batch(() => {
      for (const def of elements) {
        const ele = c.getElementById(def.data.id as string);
        if (ele.nonempty()) {
          ele.data(def.data);
          ele.classes((def.classes as string) + (ele.hasClass('unrevealed') ? ' unrevealed' : ''));
        }
      }
    });
  }, [elements]);

  // reveal by stage, filters, before/after
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    const stageIdx = (s: string) => { const i = STAGE_SEQUENCE.indexOf(s); return i < 0 ? 0 : i; };
    const visible = (n: VizNode) => {
      if (mode === 'before' && n.status === 'new') return false;
      if (n.kind === 'module' || n.status === 'ticket') return true;
      if (!filters.low && n.level === 'LOW' && n.status === 'impacted') return false;
      return (filters as any)[n.status] ?? true;
    };
    const fresh: cytoscape.NodeSingular[] = [];
    c.batch(() => {
      c.nodes().forEach(node => {
        const n: VizNode = node.data('raw');
        const due = stageIdx(n.stage) <= reveal;
        node.toggleClass('hidden', !visible(n));
        if (due && node.hasClass('unrevealed')) fresh.push(node);
        if (!due) node.addClass('unrevealed');
      });
      c.edges().forEach(edge => {
        const raw = edge.data('raw');
        const hide = (mode === 'before' && raw.planned) || edge.source().hasClass('hidden') || edge.target().hasClass('hidden');
        edge.toggleClass('hidden', hide);
        if (stageIdx(raw.stage) > reveal) edge.addClass('unrevealed');
      });
    });
    // in "before" mode modified nodes show as plain existing structure
    c.nodes('.st-modified').style('border-color', mode === 'before' ? p.edge : p.modified);
    const order = (x: cytoscape.NodeSingular) => -(x.data('raw').score ?? (x.data('raw').status === 'modified' ? 2 : 0));
    fresh.sort((a, b) => order(a) - order(b));
    const step = animate && shown.current >= 0 ? Math.min(90, 1800 / Math.max(fresh.length, 1)) : 0;
    fresh.forEach((node, i) => {
      const show = () => {
        node.removeClass('unrevealed');
        node.connectedEdges().forEach(e => {
          if (stageIdx(e.data('raw').stage) <= reveal && !e.source().hasClass('unrevealed') && !e.target().hasClass('unrevealed')) e.removeClass('unrevealed');
        });
        if (step) {
          node.addClass('pulse');
          setTimeout(() => node.removeClass('pulse'), 380);
        }
      };
      if (step) setTimeout(show, i * step);
      else show();
    });
    if (!step) c.edges().forEach(e => { if (stageIdx(e.data('raw').stage) <= reveal) e.removeClass('unrevealed'); });
    shown.current = reveal;
  }, [reveal, mode, filters, key, animate, p]);

  // search highlight
  useEffect(() => {
    const c = cy.current;
    if (!c) return;
    c.elements().removeClass('match faded');
    const s = search.trim().toLowerCase();
    if (!s) return;
    const hits = c.nodes().filter(n => `${n.data('raw').label} ${n.id()}`.toLowerCase().includes(s));
    if (hits.nonempty()) {
      c.elements().not(hits.closedNeighborhood()).not(hits.ancestors()).addClass('faded');
      hits.addClass('match');
      c.animate({ fit: { eles: hits.closedNeighborhood(), padding: 60 } } as any, { duration: 400 });
    }
  }, [search, key]);

  return <div ref={el} style={{ width: '100%', height, borderRadius: 6 }} data-testid="impact-graph" />;
}
