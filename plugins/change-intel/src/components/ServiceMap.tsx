import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Chip, Drawer, FormControlLabel, IconButton, Switch, Tooltip, Typography } from '@material-ui/core';
import { ToggleButton, ToggleButtonGroup } from '@material-ui/lab';
import ZoomOutMapIcon from '@material-ui/icons/ZoomOutMap';
import cytoscape, { Core } from 'cytoscape';
import { RepoOverview, VizNode } from '../api';
import { usePalette } from './ImpactGraph';
import { NodeDetails } from './NodeDetails';
import { Expandable } from './Fullscreen';
import { useStyles } from './shared';

export const TEAM_COLORS: Record<string, string> = { Atlas: '#0969da', Nova: '#8250df', Apex: '#bf3989' };

/** Service-level map of the repository: services grouped by team, Maven dependencies, HTTP calls, broken calls. */
export function ServiceMap({ repo, height: normalHeight = 620, title }: { repo: RepoOverview; height?: number; title?: string }) {
  const c = useStyles();
  const p = usePalette();
  const ref = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const [dir, setDir] = useState<'LR' | 'TB'>('LR');
  const [showUnbuilt, setShowUnbuilt] = useState(false);
  const [showMaven, setShowMaven] = useState(true);
  const [selected, setSelected] = useState<VizNode | null>(null);

  const elements = useMemo(() => {
    const mods = repo.modules.filter(m => m.attrs.status !== 'missing' && m.attrs.status !== 'orphan'
      && (showUnbuilt || m.attrs.status === 'built'));
    const ids = new Set(mods.map(m => m.id));
    const els: cytoscape.ElementDefinition[] = [];
    const teams = new Set<string>();
    for (const m of mods) {
      const team = m.attrs.team ?? 'Shared';
      teams.add(team);
      const tests = m.attrs.test_classes ?? 0;
      const meta = [m.attrs.tmf_api && m.attrs.tmf_api !== 'N/A' ? m.attrs.tmf_api : null, m.attrs.port ? `:${m.attrs.port}` : null]
        .filter(Boolean).join(' · ');
      const counts = `${m.attrs.endpoints ?? 0} endpoints · ${tests} test classes`;
      els.push({
        data: { id: m.id, parent: `team:${team}`, label: `${m.name}\n${meta}${meta ? '\n' : ''}${counts}`, team,
                status: m.attrs.status, notests: m.attrs.is_service && tests === 0 ? 1 : 0, raw: m },
      });
    }
    for (const t of teams) {
      els.push({ data: { id: `team:${t}`, label: t === 'Shared' ? 'Shared libraries' : `Team ${t}`, team: t, isTeam: 1 } });
    }
    for (const e of repo.module_edges) {
      if (!ids.has(e.src) || !ids.has(e.dst)) continue;
      if (e.kind === 'DEPENDS_ON' && !showMaven) continue;
      const paths: string[] = e.attrs?.paths ?? [];
      els.push({ data: { id: `${e.src}|${e.dst}|${e.kind}`, source: e.src, target: e.dst, kind: e.kind,
                         label: e.kind === 'CALLS_SERVICE' ? `HTTP${paths.length ? `  ${paths[0].replace(/^\/tmf-api/, '')}` : ''}` : 'Maven' } });
    }
    for (const w of repo.contract_warnings) {
      const src = `module:${w.src.split(':')[1].split('/')[0]}`;
      if (ids.has(src) && ids.has(w.dst)) {
        els.push({ data: { id: `bad|${w.src}`, source: src, target: w.dst, kind: 'BROKEN',
                           label: `no matching endpoint  ${(w.path?.[0] ?? '').replace(/^\/tmf-api/, '')}` } });
      }
    }
    return els;
  }, [repo, showUnbuilt, showMaven]);

  useEffect(() => {
    if (!ref.current) return undefined;
    const tint = (col: string) => (p.dark ? `${col}22` : `${col}12`);
    const cy = cytoscape({
      container: ref.current, elements, wheelSensitivity: 0.25, minZoom: 0.3, maxZoom: 2.5,
      layout: { name: 'dagre', rankDir: dir, nodeSep: 40, rankSep: 140, edgeSep: 20, padding: 30 } as any,
      style: [
        { selector: 'node', style: {
          label: 'data(label)', 'text-wrap': 'wrap', 'text-max-width': '230px', 'font-size': 14, 'line-height': 1.35,
          color: p.text, shape: 'round-rectangle', width: 250, height: 'label', padding: '14px', 'text-valign': 'center',
          'text-halign': 'center', 'background-color': p.bg, 'border-width': 2.5, 'border-color': p.edge,
          'transition-property': 'opacity', 'transition-duration': 200,
        } },
        ...Object.entries(TEAM_COLORS).map(([t, col]) => ({ selector: `node[team = "${t}"][!isTeam]`, style: { 'border-color': col } })),
        { selector: 'node[?isTeam]', style: {
          'background-color': p.module, 'border-color': p.moduleBorder, 'border-width': 1, label: 'data(label)',
          'text-valign': 'top', 'text-halign': 'center', 'font-size': 16, 'font-weight': 700, color: p.muted, padding: '24px',
        } },
        ...Object.entries(TEAM_COLORS).map(([t, col]) => ({ selector: `node[team = "${t}"][?isTeam]`,
          style: { 'background-color': tint(col), 'border-color': col, color: col } })),
        { selector: 'node[status != "built"][!isTeam]', style: { 'border-style': 'dashed', opacity: 0.55 } },
        { selector: 'node[notests = 1]', style: { 'underlay-color': p.untested, 'underlay-opacity': 0.15, 'underlay-padding': 5 } },
        { selector: 'edge', style: {
          'curve-style': 'bezier', 'target-arrow-shape': 'triangle', 'arrow-scale': 1.1, width: 1.5,
          'line-color': p.edge, 'target-arrow-color': p.edge, 'line-style': 'dotted', opacity: 0.8,
          'font-size': 12, color: p.muted, 'text-rotation': 'autorotate', 'text-background-color': p.bg,
          'text-background-opacity': 0.9, 'text-background-padding': '3px', 'transition-property': 'opacity', 'transition-duration': 200,
        } },
        { selector: 'edge[kind = "CALLS_SERVICE"]', style: {
          width: 3.5, 'line-style': 'solid', 'line-color': p.path, 'target-arrow-color': p.path, label: 'data(label)', color: p.text, opacity: 1,
        } },
        { selector: 'edge[kind = "BROKEN"]', style: {
          width: 3, 'line-style': 'dashed', 'line-color': p.high, 'target-arrow-color': p.high, label: 'data(label)', color: p.high, opacity: 1,
        } },
        { selector: '.faded', style: { opacity: 0.12 } },
        { selector: 'node.focus', style: { 'border-width': 4 } },
        { selector: 'edge.hover-label', style: { label: 'data(label)' } },
      ] as any,
    });
    cy.on('mouseover', 'node[!isTeam]', evt => {
      const n = evt.target;
      cy.elements().addClass('faded');
      n.closedNeighborhood().union(n.closedNeighborhood().parents()).removeClass('faded');
      n.connectedEdges().addClass('hover-label');
      n.addClass('focus');
    });
    cy.on('mouseout', 'node[!isTeam]', () => {
      cy.elements().removeClass('faded focus hover-label');
    });
    cy.on('tap', 'node[!isTeam]', evt => {
      const m = evt.target.data('raw');
      setSelected({ id: m.id, label: m.name, kind: 'module', module: m.name, file: m.file, line: null, stereotype: null,
                    status: 'context', stage: 'impact', level: null, score: null, untested: 0, url: m.url });
    });
    cy.ready(() => cy.fit(undefined, 30));
    cyRef.current = cy;
    return () => { cy.destroy(); cyRef.current = null; };
  }, [elements, dir, p]);

  return (
    <Expandable normalHeight={normalHeight} reserved={140} cyRef={cyRef}>{(expanded, height, toggle) => (
    <Box>
      {title && <Box px={1.5} pt={1.5} display="flex" justifyContent="space-between" alignItems="center">
        <Typography variant={expanded ? 'h6' : 'overline'}>{title}</Typography>{toggle}
      </Box>}
      <Box px={1.5} pb={1} className={c.row} justifyContent="space-between">
        <Box className={c.row}>
          {Object.entries(TEAM_COLORS).map(([t, col]) => <Chip key={t} size="small" variant="outlined" label={`Team ${t}`} style={{ borderColor: col, color: col }} />)}
          <Chip size="small" variant="outlined" label="━ HTTP call" />
          <Chip size="small" variant="outlined" label="┈ Maven dependency" />
          <Chip size="small" variant="outlined" label="╌ broken call" style={{ borderColor: '#cf222e', color: '#cf222e' }} />
          <Chip size="small" variant="outlined" label="red glow: service without tests" />
        </Box>
        <Box className={c.row}>
          <FormControlLabel control={<Switch size="small" checked={showMaven} onChange={e => setShowMaven(e.target.checked)} />}
            label={<Typography variant="caption">Maven deps</Typography>} />
          <FormControlLabel control={<Switch size="small" checked={showUnbuilt} onChange={e => setShowUnbuilt(e.target.checked)} />}
            label={<Typography variant="caption">Not-built modules</Typography>} />
          <ToggleButtonGroup size="small" exclusive value={dir} onChange={(_, v) => v && setDir(v)}>
            <ToggleButton value="LR">Left → right</ToggleButton>
            <ToggleButton value="TB">Top → down</ToggleButton>
          </ToggleButtonGroup>
          <Tooltip title="Fit"><IconButton size="small" onClick={() => cyRef.current?.fit(undefined, 30)}><ZoomOutMapIcon /></IconButton></Tooltip>
          {!title && toggle}
        </Box>
      </Box>
      <div ref={ref} style={{ height, width: '100%' }} data-testid="service-map" />
      <Typography variant="caption" className={c.muted} component="div" style={{ padding: '4px 12px 10px' }}>
        Hover a service to highlight what it talks to · click it for endpoints, callers and coverage · scroll to zoom, drag to pan.
      </Typography>
      <Drawer anchor="right" open={!!selected} onClose={() => setSelected(null)}>
        {selected && <NodeDetails node={selected} />}
      </Drawer>
    </Box>
    )}</Expandable>
  );
}
