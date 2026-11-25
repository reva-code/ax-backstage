import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box, Button, Chip, Drawer, Grid, Link, MenuItem, Paper, Select, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs,
  TextField, Tooltip, Typography,
} from '@material-ui/core';
import { Content, Header, Page, Progress, WarningPanel } from '@backstage/core-components';
import cytoscape from 'cytoscape';
import {
  Impact, RepoOverview, Ticket, VizGraph, VizNode, fmtTime, useAction, useCiFetch, useResource,
} from '../api';
import { DEFAULT_FILTERS, ImpactGraph, STAGE_SEQUENCE, usePalette } from './ImpactGraph';
import { NodeDetails } from './NodeDetails';
import { RunView } from './RunView';
import { CoverageBar, LevelChip, StateChip, Tile, Warn, useStyles } from './shared';

export function ChangeIntelPage() {
  const [params, setParams] = useSearchParams();
  const runId = params.get('run');
  const tab = Number(params.get('tab') ?? 0);
  const { value: repo, error, loading, reload } = useResource<RepoOverview>('/repo');
  const go = (p: Record<string, string>) => setParams(p);

  return (
    <Page themeId="tool">
      <Header title="Change Intelligence" subtitle="What happens to the system if I change this?">
        {repo && (
          <Box textAlign="right">
            <Typography variant="body2"><Link href={repo.url} target="_blank" rel="noopener" style={{ color: 'inherit' }}>{repo.slug}</Link></Typography>
            <Typography variant="caption">graph @ {repo.snapshot.commit_sha.slice(0, 8)} · {repo.stats.nodes} nodes · {repo.stats.edges} edges</Typography>
          </Box>
        )}
      </Header>
      <Content>
        {error && <WarningPanel title="Change Intelligence service unavailable" message={error.message} />}
        {loading && !repo && <Progress />}
        {runId ? (
          <RunView runId={runId} repoUrl={repo?.url} onBack={() => go({ tab: '1' })} />
        ) : (
          <>
            <Tabs value={tab} onChange={(_, v) => go({ tab: String(v) })} indicatorColor="primary" style={{ marginBottom: 16 }}>
              <Tab label="Repository" /><Tab label="Tickets" /><Tab label="What if I change…" />
            </Tabs>
            {tab === 0 && repo && <Overview repo={repo} onReindexed={reload} />}
            {tab === 1 && <Tickets onOpen={id => go({ run: id })} />}
            {tab === 2 && <Explore />}
          </>
        )}
      </Content>
    </Page>
  );
}

// ── repository overview ─────────────────────────────────────────────────
const TEAM_COLORS: Record<string, string> = { Atlas: '#0969da', Nova: '#8250df', Apex: '#bf3989' };

function ServiceMap({ repo }: { repo: RepoOverview }) {
  const ref = useRef<HTMLDivElement>(null);
  const p = usePalette();
  useEffect(() => {
    if (!ref.current) return undefined;
    const mods = repo.modules.filter(m => m.attrs.status !== 'missing');
    const els: cytoscape.ElementDefinition[] = mods.map(m => ({
      data: { id: m.id, label: `${m.name}\n${m.attrs.tmf_api ?? ''}${m.attrs.port ? ` :${m.attrs.port}` : ''}`, team: m.attrs.team, status: m.attrs.status },
    }));
    const ids = new Set(mods.map(m => m.id));
    repo.module_edges.filter(e => ids.has(e.src) && ids.has(e.dst)).forEach(e =>
      els.push({ data: { id: `${e.src}|${e.dst}|${e.kind}`, source: e.src, target: e.dst, kind: e.kind } }));
    repo.contract_warnings.forEach(w => {
      const src = `module:${w.src.split(':')[1].split('/')[0]}`;
      if (ids.has(src) && ids.has(w.dst)) els.push({ data: { id: `bad|${w.src}`, source: src, target: w.dst, kind: 'BROKEN', label: 'no matching endpoint' } });
    });
    const cy = cytoscape({
      container: ref.current, elements: els, wheelSensitivity: 0.25,
      layout: { name: 'dagre', rankDir: 'LR', nodeSep: 25, rankSep: 90 } as any,
      style: [
        { selector: 'node', style: { label: 'data(label)', 'text-wrap': 'wrap', 'font-size': 11, color: p.text, shape: 'round-rectangle', width: 'label', height: 'label', padding: '10px', 'text-valign': 'center', 'background-color': p.bg, 'border-width': 2, 'border-color': p.edge } },
        ...Object.entries(TEAM_COLORS).map(([t, col]) => ({ selector: `node[team = "${t}"]`, style: { 'border-color': col } })),
        { selector: 'node[status != "built"]', style: { 'border-style': 'dashed', opacity: 0.5 } },
        { selector: 'edge', style: { 'curve-style': 'bezier', 'target-arrow-shape': 'triangle', width: 1.2, 'line-color': p.edge, 'target-arrow-color': p.edge } },
        { selector: 'edge[kind = "CALLS_SERVICE"]', style: { width: 2.5, 'line-color': p.path, 'target-arrow-color': p.path, label: 'HTTP', 'font-size': 9, color: p.muted } },
        { selector: 'edge[kind = "BROKEN"]', style: { 'line-style': 'dashed', 'line-color': p.high, 'target-arrow-color': p.high, label: 'data(label)', 'font-size': 9, color: p.high, 'text-rotation': 'autorotate' } },
      ] as any,
    });
    return () => cy.destroy();
  }, [repo, p]);
  return <div ref={ref} style={{ height: 380, width: '100%' }} />;
}

function Overview({ repo, onReindexed }: { repo: RepoOverview; onReindexed: () => void }) {
  const c = useStyles();
  const { run: act, busy } = useAction();
  const r = repo.repository.attrs;
  const snap = repo.snapshot;
  const kinds = repo.stats.node_kinds;
  const reindex = async () => {
    const res: any = await act('/index', { forceFull: false });
    if (res) onReindexed();
  };
  return (
    <Box>
      <Grid container spacing={2}>
        <Grid item xs={6} md={2}><Tile label="Services" value={repo.modules.filter(m => m.attrs.is_service && m.attrs.status === 'built').length} hint={`${repo.modules.filter(m => m.attrs.status === 'disabled').length} disabled in pom.xml`} /></Grid>
        <Grid item xs={6} md={2}><Tile label="API endpoints" value={kinds.endpoint ?? 0} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Classes / methods" value={`${kinds.class ?? 0} / ${kinds.method ?? 0}`} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Tables" value={kinds.table ?? 0} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Test classes" value={kinds.test ?? 0} hint={`${kinds.test_method ?? 0} test methods`} /></Grid>
        <Grid item xs={6} md={2}>
          <Tile label="Graph snapshot" value={snap.kind} hint={`${fmtTime(snap.created_at)} · parsed ${snap.stats.parsed}, cached ${snap.stats.cached} · ${snap.stats.duration_s}s`}>
            <Button size="small" disabled={busy} onClick={reindex}>Update from GitHub</Button>
          </Tile>
        </Grid>
      </Grid>

      {(r.tests_skipped_by_default || repo.contract_warnings.length > 0) && (
        <Paper variant="outlined" className={c.section} style={{ padding: 12 }}>
          {r.tests_skipped_by_default && <Warn>The root pom.xml sets skipTests and maven.test.skip, so <b>CI never runs the tests</b> ({repo.ci.map(x => x.name).join(', ')}).</Warn>}
          {repo.contract_warnings.map(w => (
            <Warn key={w.src}><Link href={w.url} target="_blank" rel="noopener">{w.src_name.split('(')[0]}</Link> calls <span className={c.mono}>{w.path.join(', ')}</span> on {w.dst_name} (via <span className={c.mono}>{w.config_key.join(', ')}</span>), but that service exposes no matching endpoint.</Warn>
          ))}
        </Paper>
      )}

      <Grid container spacing={2} className={c.section}>
        <Grid item xs={12} md={7}>
          <Paper variant="outlined"><Box p={1.5}><Typography variant="overline">Architecture: modules, Maven dependencies, HTTP calls</Typography>
            <Box className={c.row}>{Object.entries(TEAM_COLORS).map(([t, col]) => <Chip key={t} size="small" variant="outlined" label={`Team ${t}`} style={{ borderColor: col }} />)}<Chip size="small" variant="outlined" label="dashed: not built" /></Box>
          </Box><ServiceMap repo={repo} /></Paper>
        </Grid>
        <Grid item xs={12} md={5}>
          <Paper variant="outlined" style={{ padding: 12, height: '100%' }}>
            <Typography variant="overline">Recent changes</Typography>
            {repo.recent_commits.slice(0, 12).map(cm => (
              <Box key={cm.id} display="flex" style={{ gap: 8 }}>
                <Typography className={c.mono} style={{ minWidth: 64 }}><Link href={cm.attrs.url} target="_blank" rel="noopener">{cm.attrs.sha.slice(0, 7)}</Link></Typography>
                <Typography variant="body2" noWrap title={cm.name}>{cm.name}</Typography>
              </Box>
            ))}
            <Typography variant="overline" component="div" style={{ marginTop: 12 }}>Graph history (incremental updates)</Typography>
            {repo.snapshots.slice(0, 5).map(s => (
              <Typography key={s.id} variant="caption" component="div" className={c.mono}>
                #{s.id} {s.kind} {s.commit_sha.slice(0, 7)} · +{s.stats.delta?.nodes_added ?? 0}/-{s.stats.delta?.nodes_removed ?? 0}/~{s.stats.delta?.nodes_modified ?? 0} nodes · parsed {s.stats.parsed}
              </Typography>
            ))}
          </Paper>
        </Grid>
      </Grid>

      <Paper variant="outlined" className={c.section}>
        <Table size="small">
          <TableHead><TableRow>
            <TableCell>Module</TableCell><TableCell>TMF API</TableCell><TableCell>Team</TableCell><TableCell>Build</TableCell><TableCell>Port</TableCell>
            <TableCell align="right">Endpoints</TableCell><TableCell align="right">Classes</TableCell><TableCell align="right">Test classes</TableCell>
            <TableCell>Method test coverage</TableCell><TableCell>Baseline</TableCell>
          </TableRow></TableHead>
          <TableBody>
            {repo.modules.filter(m => m.attrs.status !== 'missing').map(m => (
              <TableRow key={m.id}>
                <TableCell><Link href={m.url} target="_blank" rel="noopener">{m.name}</Link></TableCell>
                <TableCell>{m.attrs.tmf_api}</TableCell><TableCell>{m.attrs.team}</TableCell>
                <TableCell><StateChip state={m.attrs.status === 'built' ? 'done' : 'pending'} /> {m.attrs.status !== 'built' && <Typography variant="caption">{m.attrs.status}</Typography>}</TableCell>
                <TableCell>{m.attrs.port}</TableCell>
                <TableCell align="right">{m.attrs.endpoints}</TableCell><TableCell align="right">{m.attrs.classes}</TableCell>
                <TableCell align="right" style={{ color: m.attrs.test_classes === 0 ? '#cf222e' : undefined }}>{m.attrs.test_classes}</TableCell>
                <TableCell><CoverageBar coverage={m.coverage} /></TableCell>
                <TableCell>{m.baseline ? (m.baseline.total === 0 ? <Typography variant="caption" style={{ color: '#cf222e' }}>no tests ran</Typography> :
                  <Typography variant="caption" style={{ color: m.baseline.failed + m.baseline.errors ? '#cf222e' : '#1f883d' }}>{m.baseline.passed}/{m.baseline.total} pass</Typography>) : <Typography variant="caption" className={c.muted}>not run</Typography>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
    </Box>
  );
}

// ── tickets ─────────────────────────────────────────────────────────────
function Tickets({ onOpen }: { onOpen: (runId: string) => void }) {
  const c = useStyles();
  const { value, error, loading } = useResource<Ticket[]>('/tickets');
  const { run: act, busy } = useAction();
  const analyze = async (id: number, fresh = false) => {
    const r: any = await act(`/tickets/${id}/runs`, { fresh });
    if (r?.id) onOpen(r.id);
  };
  if (error) return <WarningPanel title="Could not read Azure DevOps work items" message={error.message} />;
  if (loading) return <Progress />;
  return (
    <Paper variant="outlined">
      <Table size="small">
        <TableHead><TableRow><TableCell>ID</TableCell><TableCell>Work item</TableCell><TableCell>State</TableCell><TableCell>Priority</TableCell><TableCell>Analyses</TableCell><TableCell /></TableRow></TableHead>
        <TableBody>
          {(value ?? []).map(t => (
            <TableRow key={t.id}>
              <TableCell>{t.url ? <Link href={t.url} target="_blank" rel="noopener">#{t.id}</Link> : `#${t.id}`}</TableCell>
              <TableCell><Typography variant="body2">{t.title}</Typography><Box className={c.row}>{t.type && <Typography variant="caption" className={c.muted}>{t.type}</Typography>}{t.tags.map(tag => <Chip key={tag} size="small" variant="outlined" label={tag} style={{ height: 18 }} />)}</Box></TableCell>
              <TableCell>{t.state}</TableCell><TableCell>{t.priority ?? ''}</TableCell>
              <TableCell>{(t.runs ?? []).map(r => (
                <Box key={r.id} className={c.row}><Link component="button" onClick={() => onOpen(r.id)}>{fmtTime(r.created_at)}</Link><StateChip state={r.state} /></Box>
              ))}</TableCell>
              <TableCell>
                <Button size="small" variant="outlined" color="primary" disabled={busy} onClick={() => analyze(t.id)}>Analyze</Button>
                {(t.runs ?? []).length > 0 && (
                  <Tooltip title="Re-run every stage; do not reuse requirements and scope from an earlier analysis of the same work item and graph">
                    <Button size="small" disabled={busy} onClick={() => analyze(t.id, true)}>From scratch</Button>
                  </Tooltip>
                )}
              </TableCell>
            </TableRow>
          ))}
          {value?.length === 0 && <TableRow><TableCell colSpan={6}>No work items in this Azure DevOps project.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </Paper>
  );
}

// ── what if ─────────────────────────────────────────────────────────────
function Explore() {
  const c = useStyles();
  const ciFetch = useCiFetch();
  const [q, setQ] = useState('ProductService');
  const [hits, setHits] = useState<{ id: string; kind: string; name: string; module: string }[]>([]);
  const [change, setChange] = useState('behavior');
  const [res, setRes] = useState<{ impact: Impact; graph: VizGraph } | null>(null);
  const [selected, setSelected] = useState<VizNode | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      if (q.trim().length > 1) ciFetch<any[]>(`/graph/search?q=${encodeURIComponent(q)}&kinds=class,method,endpoint,table,event`).then(setHits).catch(() => setHits([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, ciFetch]);
  const runImpact = async (id: string) => {
    setErr(null);
    try {
      setRes(await ciFetch('/impact', { method: 'POST', body: JSON.stringify({ seeds: [{ node_id: id, change }] }) }));
    } catch (e) { setErr((e as Error).message); }
  };
  const filters = useMemo(() => ({ ...DEFAULT_FILTERS }), []);
  return (
    <Grid container spacing={2}>
      <Grid item xs={12} md={3}>
        <Paper variant="outlined" style={{ padding: 12 }}>
          <Typography variant="overline">If I change…</Typography>
          <TextField fullWidth size="small" variant="outlined" value={q} onChange={e => setQ(e.target.value)} placeholder="class, method, endpoint" />
          <Select fullWidth value={change} onChange={e => setChange(e.target.value as string)} style={{ marginTop: 8 }}>
            <MenuItem value="behavior">its behaviour (same signature)</MenuItem>
            <MenuItem value="signature">its signature / contract</MenuItem>
            <MenuItem value="schema">its data shape (fields)</MenuItem>
            <MenuItem value="remove">remove it</MenuItem>
          </Select>
          <Box mt={1} maxHeight={480} overflow="auto">
            {hits.map(h => (
              <Box key={h.id} py={0.5} style={{ cursor: 'pointer' }} onClick={() => runImpact(h.id)}>
                <Typography variant="body2" className={c.mono}>{h.name}</Typography>
                <Typography variant="caption" className={c.muted}>{h.kind} · {h.module}</Typography>
              </Box>
            ))}
          </Box>
        </Paper>
      </Grid>
      <Grid item xs={12} md={9}>
        {err && <WarningPanel title="Impact query failed" message={err} />}
        {!res && <Typography className={c.muted}>Pick a node to see what is affected, why, and which tests cover it.</Typography>}
        {res && (
          <>
            <Grid container spacing={2}>
              <Grid item xs={3}><Tile label="Components" value={res.impact.counts.components} hint={`${res.impact.counts.high} high · ${res.impact.counts.medium} medium`} /></Grid>
              <Grid item xs={3}><Tile label="Services" value={res.impact.counts.services} hint={`${res.impact.counts.cross_service} downstream`} /></Grid>
              <Grid item xs={3}><Tile label="Tests to run" value={res.impact.counts.tests_to_update + res.impact.counts.tests_to_rerun} /></Grid>
              <Grid item xs={3}><Tile label="Missing tests" value={res.impact.counts.missing_tests} color={res.impact.counts.missing_tests ? '#cf222e' : undefined} /></Grid>
            </Grid>
            <Paper variant="outlined" className={c.section}>
              <ImpactGraph graph={res.graph} reveal={STAGE_SEQUENCE.length} mode="after" filters={filters} search="" onSelect={setSelected} height={460} />
            </Paper>
            <Paper variant="outlined" className={c.section} style={{ padding: 12 }}>
              {res.impact.components.slice(0, 30).map(x => (
                <Box key={x.id} mb={0.75}>
                  <Box className={c.row}><LevelChip level={x.level} /><Typography variant="body2">{x.name}</Typography><Typography variant="caption" className={c.muted}>{x.module}</Typography></Box>
                  <Typography className={c.why}>{x.explanation}</Typography>
                </Box>
              ))}
              {res.impact.tests.missing.map(m => <Warn key={m.id}>{m.name} has no direct test{m.coverage === 'mocked-only' ? ' (it is only mocked)' : ''}</Warn>)}
            </Paper>
          </>
        )}
      </Grid>
      <Drawer anchor="right" open={!!selected} onClose={() => setSelected(null)}>{selected && <NodeDetails node={selected} />}</Drawer>
    </Grid>
  );
}

