import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box, Button, Checkbox, Chip, Drawer, FormControlLabel, Grid, IconButton, Link, Paper, Step, StepLabel, Stepper,
  Tab, Tabs, TextField, Tooltip, Typography,
} from '@material-ui/core';
import { ToggleButton, ToggleButtonGroup } from '@material-ui/lab';
import ReplayIcon from '@material-ui/icons/Replay';
import ZoomOutMapIcon from '@material-ui/icons/ZoomOutMap';
import ArrowBackIcon from '@material-ui/icons/ArrowBack';
import { Progress, WarningPanel } from '@backstage/core-components';
import type { Core } from 'cytoscape';
import { Run, RunEvent, VizGraph, VizNode, fmtTime, useAction, useCiFetch, useResource, useRunEvents } from '../api';
import { DEFAULT_FILTERS, GraphFilters, ImpactGraph, STAGE_SEQUENCE } from './ImpactGraph';
import { NodeDetails } from './NodeDetails';
import { ImplementationPanel } from './ImplementationPanel';
import { Expandable } from './Fullscreen';
import { DocumentsPanel, LimitPanel, QuestionsPanel } from './BmadPanels';
import { RunBudgetPanel, TicketCosts } from './CostPanels';
import { FileLink, LevelChip, StateChip, Tile, Warn, blobUrl, nodeName, useStyles } from './shared';

const PRIORITY_COLORS: Record<string, string> = { P1: '#cf222e', P2: '#bf8700', P3: '#8c959f' };

const LIFECYCLE = [
  { label: 'AI analysis', stages: ['ticket', 'requirements', 'retrieval', 'scope', 'impact', 'plan', 'test_plan', 'risk'] },
  { label: 'Human approval', stages: ['approval'] },
  { label: 'Implementation', stages: ['branch', 'baseline', 'implementation'] },
  { label: 'Testing', stages: ['testing', 'repair'] },
  { label: 'Pull request', stages: ['graph_update', 'pull_request', 'ticket_update'] },
];
const STAGE_TITLES: Record<string, string> = {
  branch: 'Creating branch', baseline: 'Capturing test baseline', implementation: 'Implementing', testing: 'Running tests',
  repair: 'Repairing', graph_update: 'Comparing plan and result', pull_request: 'Opening pull request', ticket_update: 'Updating work item',
  ticket: 'Ticket received', requirements: 'Analyzing ticket', retrieval: 'Searching the code graph', scope: 'Choosing what changes',
  impact: 'Impact analysis', plan: 'Implementation plan', test_plan: 'Test plan', risk: 'Risk assessment', approval: 'Waiting for approval',
};
const FILTER_LABELS: [keyof GraphFilters, string][] = [
  ['modified', 'changed'], ['new', 'new'], ['impacted', 'impacted'], ['low', 'low impact'], ['test', 'tests'],
  ['considered', 'considered'], ['context', 'context'],
];

function lifecycleStep(run: Run): number {
  if (run.state === 'awaiting_answers') return 0;
  if (run.state === 'awaiting_approval') return 1;
  if (run.state === 'approved' || run.state === 'implementing') return 2;
  if (run.state === 'testing' || run.state === 'repairing') return 3;
  if (run.state === 'pr_created') return 5;
  if (run.state === 'needs_review') {
    const s = run.stages;
    return s.pull_request?.status === 'done' ? 4 : s.testing?.status ? 3 : 2;
  }
  return 0;
}

function revealFor(run: Run): number {
  if (!['running', 'implementing', 'testing', 'repairing', 'publishing'].includes(run.state)) return STAGE_SEQUENCE.length - 1;
  return STAGE_SEQUENCE.indexOf(run.stage) - 1 + (run.stages[run.stage]?.status === 'done' ? 1 : 0);
}

/** The recorded events of one stage, for the replay caption (tool calls summarised, not listed). */
function stageEvents(events: RunEvent[], stage: string): RunEvent[] {
  return events.filter(e => e.stage === stage && e.type !== 'tool').slice(-3);
}

function eventNodes(e: RunEvent): string[] {
  const d = e.data ?? {};
  return [...(d.lit ?? []), ...(d.highlight ?? []), ...(d.seeds ?? []), ...(d.tests ?? []), ...(d.untested ?? []), ...(d.new ?? [])]
    .filter((x: unknown) => typeof x === 'string');
}

export function RunView({ runId, repoUrl, onBack }: { runId: string; repoUrl?: string; onBack: () => void }) {
  const c = useStyles();
  const ACTIVE = ['running', 'implementing', 'testing', 'repairing', 'publishing'];
  const { value: run, error, reload } = useResource<Run>(`/runs/${runId}`, { pollMs: 2000, poll: r => ACTIVE.includes(r.state) });
  const active = !run || ACTIVE.includes(run.state);  // awaiting_answers / awaiting_approval: idle until a human acts
  const events = useRunEvents(runId, active);
  const ciFetch = useCiFetch();
  const [graph, setGraph] = useState<VizGraph | null>(null);
  const [extra, setExtra] = useState<VizGraph>({ nodes: [], edges: [] });
  const [selected, setSelected] = useState<VizNode | null>(null);
  const [mode, setMode] = useState<'before' | 'after'>('after');
  const [filters, setFilters] = useState<GraphFilters>(DEFAULT_FILTERS);
  const [search, setSearch] = useState('');
  const [replay, setReplay] = useState<number | null>(null);
  const [tab, setTab] = useState(0);
  const cyRef = useRef<Core | null>(null);

  // graph follows the run: refetch whenever a stage completes
  const doneCount = run ? Object.values(run.stages).filter(s => s.status === 'done').length : 0;
  useEffect(() => {
    let stop = false;
    ciFetch<VizGraph>(`/runs/${runId}/graph`).then(g => { if (!stop) setGraph(g); }).catch(() => undefined);
    return () => { stop = true; };
  }, [ciFetch, runId, doneCount]);

  // replay: step through stages so every node appears in the order the system discovered it
  useEffect(() => {
    if (replay === null) return undefined;
    // only stages that really happened in this run (recorded events), so the replay never sits on empty steps
    const happened = new Set(events.map(e => e.stage));
    let next = replay + 1;
    while (next < STAGE_SEQUENCE.length && !happened.has(STAGE_SEQUENCE[next])) next++;
    if (next >= STAGE_SEQUENCE.length) {
      const t = setTimeout(() => setReplay(null), 2500);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setReplay(next), replay < 2 ? 900 : 2400);
    return () => clearTimeout(t);
  }, [replay, events]);

  const merged = useMemo<VizGraph | null>(() => {
    if (!graph) return null;
    const ids = new Set(graph.nodes.map(n => n.id));
    return { nodes: [...graph.nodes, ...extra.nodes.filter(n => !ids.has(n.id))], edges: [...graph.edges, ...extra.edges] };
  }, [graph, extra]);

  const expand = async (id: string) => {
    const nb = await ciFetch<{ nodes: any[]; edges: any[] }>(`/graph/neighborhood?id=${encodeURIComponent(id)}`);
    const have = new Set([...(graph?.nodes ?? []), ...extra.nodes].map(n => n.id));
    const nodes: VizNode[] = nb.nodes.filter(n => !have.has(n.id) && !['commit', 'package', 'file'].includes(n.kind)).slice(0, 40).map(n => ({
      id: n.id, label: n.name, kind: n.kind, module: n.module, file: n.file, line: n.line_start, stereotype: n.attrs?.stereotype ?? null,
      status: 'context', stage: 'approval', level: null, score: null, untested: 0, url: n.url,
      parent: n.module && have.has(`module:${n.module}`) ? `module:${n.module}` : null,
    }));
    const all = new Set([...have, ...nodes.map(n => n.id)]);
    const edges = nb.edges.filter(e => all.has(e.src) && all.has(e.dst) && e.kind !== 'CONTAINS').map(e => ({
      id: `${e.src}|${e.dst}|${e.kind}|x`, source: e.src, target: e.dst, kind: e.kind, stage: 'approval', count: 1, derivation: e.derivation,
    }));
    setExtra(x => ({ nodes: [...x.nodes, ...nodes], edges: [...x.edges, ...edges] }));
  };

  const focusEvent = (e: RunEvent) => {
    const cy = cyRef.current;
    const ids = eventNodes(e);
    if (!cy || !ids.length) return;
    const eles = cy.collection();
    ids.forEach(id => { const el = cy.getElementById(id); if (el.nonempty()) eles.merge(el); });
    if (eles.empty()) return;
    cy.elements().addClass('faded');
    eles.closedNeighborhood().union(eles.ancestors()).removeClass('faded');
    eles.addClass('match');
    cy.animate({ fit: { eles, padding: 60 } } as any, { duration: 400 });
    setTimeout(() => cy.elements().removeClass('faded match'), 3500);
  };

  if (error) return <WarningPanel title="Could not load run" message={error.message} />;
  if (!run) return <Progress />;

  const reveal = replay ?? revealFor(run);
  const impact = run.impact;
  const tp = run.test_plan;
  const maxLevel = impact?.components.find(x => x.level === 'HIGH') ? 'HIGH' : impact?.components.find(x => x.level === 'MEDIUM') ? 'MEDIUM' : impact ? 'LOW' : undefined;
  const replayCaption = replay !== null ? STAGE_TITLES[STAGE_SEQUENCE[replay]] : run.state === 'running' ? STAGE_TITLES[run.stage] : null;

  return (
    <Box>
      <Box className={c.row} mb={1}>
        <IconButton size="small" onClick={onBack} aria-label="back"><ArrowBackIcon /></IconButton>
        <Typography variant="h5">
          {run.ticket?.url ? <Link href={run.ticket.url} target="_blank" rel="noopener">#{run.ticket_id}</Link> : `#${run.ticket_id}`}
          {run.run_no ? ` · Run ${run.run_no}` : ''}{' '}
          {run.title ?? 'Loading work item…'}
        </Typography>
        <StateChip state={run.state} />
        {run.snapshot && repoUrl && (
          <Typography variant="caption" className={c.muted}>
            analysed at <Link href={`${repoUrl}/commit/${run.snapshot.commit}`} target="_blank" rel="noopener">{run.snapshot.commit.slice(0, 8)}</Link>
          </Typography>
        )}
      </Box>

      <Stepper activeStep={lifecycleStep(run)} alternativeLabel style={{ padding: '8px 0 16px', background: 'transparent' }}>
        {LIFECYCLE.map((s, i) => (
          <Step key={s.label} completed={i < lifecycleStep(run) || (i === 1 && run.state === 'approved')}>
            <StepLabel error={(run.state === 'failed' && i === lifecycleStep(run)) || (run.state === 'needs_review' && i === lifecycleStep(run))}
              optional={run.state === 'needs_review' && i === lifecycleStep(run) ? <Typography variant="caption">needs review</Typography> : undefined}>
              {s.label}
            </StepLabel>
          </Step>
        ))}
      </Stepper>

      <QuestionsPanel run={run} onDone={reload} />
      <LimitPanel run={run} onDone={reload} />

      {run.state === 'failed' && <WarningPanel severity="error" title={`Failed at ${run.error?.stage}`} message={run.error?.message} />}

      <Grid container spacing={2}>
        <Grid item xs={6} md={2}><Tile label="Impact" value={maxLevel ? <LevelChip level={maxLevel} /> : '…'} hint={impact ? `${impact.counts.services} service(s), ${impact.counts.cross_service} downstream` : undefined} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Affected components" value={impact?.counts.components ?? '…'} hint={impact ? `${impact.counts.high} high · ${impact.counts.medium} med · ${impact.counts.low} low` : undefined} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Affected files" value={impact?.counts.files ?? '…'} hint={run.plan ? `${new Set(run.plan.steps.flatMap(s => s.files)).size} edited · ${new Set(run.plan.steps.flatMap(s => s.new_files)).size} new` : undefined} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Tests required" value={tp ? tp.cases.length : '…'} hint={impact ? `${impact.counts.tests_to_update} to update · ${tp?.rerun.length ?? impact.counts.tests_to_rerun} rerun` : undefined} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Missing tests" value={impact ? (impact.counts.missing_tests_p1 ?? impact.tests.missing.length) : '…'} color={impact?.counts.missing_tests_p1 ? '#cf222e' : undefined} hint={impact ? `on the change path · ${impact.tests.missing.length} affected in total` : undefined} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Risk" value={run.risk ? <LevelChip level={run.risk.level} label={`${run.risk.level} · ${run.risk.score}`} /> : '…'} hint={run.risk?.reasons[0]?.split(':')[0]} /></Grid>
      </Grid>

      <Grid container spacing={2} className={c.section}>
        <Grid item xs={12} lg={9}>
          <Expandable normalHeight={620} reserved={150} cyRef={cyRef}>{(expanded, height, toggle) => (<>
            <Box p={1} className={c.row} justifyContent="space-between">
              <Box className={c.row}>
                {expanded && <Typography variant="h6" style={{ marginRight: 8 }}>#{run.ticket_id} {run.title}</Typography>}
                <TextField size="small" variant="outlined" placeholder="Search nodes" value={search} onChange={e => setSearch(e.target.value)} style={{ width: 200 }} />
                <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
                  <ToggleButton value="before">Before</ToggleButton>
                  <ToggleButton value="after">After</ToggleButton>
                </ToggleButtonGroup>
                {FILTER_LABELS.map(([k, label]) => (
                  <FormControlLabel key={k} style={{ marginRight: 4 }}
                    control={<Checkbox size="small" checked={filters[k]} onChange={e => setFilters({ ...filters, [k]: e.target.checked })} />}
                    label={<Typography variant="caption">{label}</Typography>} />
                ))}
              </Box>
              <Box className={c.row}>
                {replayCaption && <Chip size="small" color="primary" label={replayCaption} />}
                <Tooltip title="Replay how the analysis discovered each node"><span>
                  <IconButton size="small" disabled={!graph || run.state === 'running'} onClick={() => setReplay(0)}><ReplayIcon /></IconButton>
                </span></Tooltip>
                <Tooltip title="Fit"><IconButton size="small" onClick={() => cyRef.current?.fit(undefined, 30)}><ZoomOutMapIcon /></IconButton></Tooltip>
                {toggle}
              </Box>
            </Box>
            <Box position="relative">
              {merged ? (
                <ImpactGraph graph={merged} reveal={reveal} mode={mode} filters={filters} search={search} onSelect={setSelected}
                  cyRef={cyRef} height={height} />
              ) : <Box height={height}><Progress /></Box>}
              {expanded && replayCaption && (
                <Paper elevation={3} style={{ position: 'absolute', top: 16, left: 16, maxWidth: 560, padding: '12px 16px', opacity: 0.95 }}>
                  <Typography variant="overline" color="primary">{replay !== null ? `Replay · step ${replay + 1} of ${STAGE_SEQUENCE.length}` : 'Live'}</Typography>
                  <Typography variant="h6">{replayCaption}</Typography>
                  {stageEvents(events, replay !== null ? STAGE_SEQUENCE[replay] : run.stage).map(e => (
                    <Typography key={e.id} variant="body2" style={{ marginTop: 4 }}>{e.message}</Typography>
                  ))}
                </Paper>
              )}
            </Box>
            <Legend />
          </>)}</Expandable>
        </Grid>
        <Grid item xs={12} lg={3}>
          <Paper variant="outlined" style={{ maxHeight: 712, overflow: 'auto' }}>
            <Box p={1.5}>
              <Typography variant="overline">AI activity</Typography>
              {events.map(e => (
                <Box key={e.id} display="flex" style={{ gap: 8, cursor: eventNodes(e).length ? 'pointer' : 'default' }} py={0.5} onClick={() => focusEvent(e)}>
                  <Typography variant="caption" className={c.mono} style={{ minWidth: 62 }}>{fmtTime(e.ts)}</Typography>
                  <Box>
                    <Typography variant="body2" style={{ color: e.type === 'error' ? '#cf222e'
                      : e.type === 'warning' || e.type === 'validation' || e.type === 'question' ? '#bf8700'
                      : e.type === 'review' ? (e.message.includes('REJECTED') ? '#cf222e' : '#1f883d')
                      : e.type === 'agent' ? '#8250df' : undefined }}>
                      {e.message}
                    </Typography>
                    {e.data?.meta?.duration_s !== undefined && (
                      <Typography variant="caption" className={c.muted}>
                        {e.data.meta.cached ? `reused (saved ${e.data.meta.original_duration_s ?? '?'}s)` : `LLM ${e.data.meta.model} · ${e.data.meta.duration_s}s`}
                      </Typography>
                    )}
                    {e.data?.dropped && <Typography variant="caption" className={c.muted}>{e.data.dropped.join('; ')}</Typography>}
                  </Box>
                </Box>
              ))}
              {active && <Progress />}
            </Box>
          </Paper>
        </Grid>
      </Grid>

      <Paper variant="outlined" className={c.section}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} indicatorColor="primary" variant="scrollable">
          <Tab label="Approval" /><Tab label="Documents" /><Tab label="Implementation" /><Tab label="Requirements" /><Tab label="Impact" /><Tab label="Plan" /><Tab label="Test plan" /><Tab label="Risk" /><Tab label="Cost & steps" />
        </Tabs>
        <Box p={2}>
          {tab === 0 && <ApprovalPanel run={run} onDone={reload} />}
          {tab === 1 && <DocumentsPanel run={run} />}
          {tab === 2 && <ImplementationPanel run={run} repoUrl={repoUrl} onDone={reload} />}
          {tab === 3 && <RequirementsPanel run={run} />}
          {tab === 4 && <ImpactPanel run={run} repoUrl={repoUrl} />}
          {tab === 5 && <PlanPanel run={run} repoUrl={repoUrl} />}
          {tab === 6 && <TestPlanPanel run={run} repoUrl={repoUrl} />}
          {tab === 7 && <RiskPanel run={run} />}
          {tab === 8 && (<>
            <RunBudgetPanel runId={run.id} active={active} />
            <TicketCosts ticketId={String(run.ticket_id)} runId={run.id} active={active} />
          </>)}
        </Box>
      </Paper>

      <Drawer anchor="right" open={!!selected} onClose={() => setSelected(null)}>
        {selected && <NodeDetails node={selected} onExpand={id => { expand(id); setSelected(null); }} />}
      </Drawer>
    </Box>
  );
}

function Legend() {
  const items: [string, React.CSSProperties][] = [
    ['ticket', { background: '#8250df' }], ['changes', { border: '3px solid #e8590c' }], ['new', { border: '2px dashed #2da44e' }],
    ['high impact', { border: '2px solid #cf222e' }], ['medium', { border: '2px solid #bf8700' }], ['low', { border: '1px dotted #8c959f' }],
    ['test (update / rerun)', { border: '1.5px solid #1f883d' }], ['untested', { background: 'rgba(207,34,46,0.25)' }],
  ];
  return (
    <Box display="flex" flexWrap="wrap" px={1.5} pb={1} style={{ gap: 14 }}>
      {items.map(([l, s]) => (
        <Box key={l} display="flex" alignItems="center" style={{ gap: 5 }}>
          <Box width={14} height={10} borderRadius={2} style={s} /><Typography variant="caption">{l}</Typography>
        </Box>
      ))}
      <Typography variant="caption" color="textSecondary">Double-click a service to collapse it. Click a timeline entry to see the nodes it touched.</Typography>
    </Box>
  );
}

function ApprovalPanel({ run, onDone }: { run: Run; onDone: () => void }) {
  const c = useStyles();
  const { run: act, busy } = useAction();
  const [comment, setComment] = useState('');
  const [post, setPost] = useState(false);
  const gate = run.gates.find(g => g.gate === 'analysis');
  const decide = async (decision: 'approved' | 'rejected') => {
    const r = await act(`/runs/${run.id}/decision`, { gate: 'analysis', decision, comment: comment || undefined, postToTicket: post },
      decision === 'approved' ? 'Analysis approved' : 'Analysis rejected');
    if (r) onDone();
  };
  if (run.state === 'running') return <Typography className={c.muted}>The analysis is still running. The approval gate opens when it completes.</Typography>;
  return (
    <Box maxWidth={820}>
      <Typography variant="h6">Gate 1: approve the analysis and plan</Typography>
      <Typography variant="body2" className={c.muted}>
        Nothing in the repository has been changed. Approving records your decision and unlocks implementation (phase 2).
        Review the impact, plan, test plan and risk tabs first.
      </Typography>
      {run.plan_warnings && run.plan_warnings.length > 0 && (
        <Box mt={1}>{run.plan_warnings.map(w => <Warn key={`${w.step}${w.file}`}>Step {w.step} {w.warning}: {w.file}</Warn>)}</Box>
      )}
      {run.plan?.questions_for_reviewer.length ? (
        <Box mt={1.5}>
          <Typography variant="overline">Questions for the reviewer</Typography>
          {run.plan.questions_for_reviewer.map(q => <Typography key={q} variant="body2">• {q}</Typography>)}
        </Box>
      ) : null}
      {gate?.status === 'pending' ? (
        <Box mt={2}>
          <TextField fullWidth multiline minRows={2} variant="outlined" label="Comment (optional)" value={comment} onChange={e => setComment(e.target.value)} />
          <FormControlLabel control={<Checkbox checked={post} onChange={e => setPost(e.target.checked)} />}
            label={`Also post the analysis summary as a comment on work item #${run.ticket_id}`} />
          <Box className={c.row} mt={1}>
            <Button variant="contained" color="primary" disabled={busy} onClick={() => decide('approved')}>Approve analysis</Button>
            <Button variant="outlined" disabled={busy} onClick={() => decide('rejected')}>Reject</Button>
          </Box>
        </Box>
      ) : (
        <Box mt={2}>
          <Typography>
            <StateChip state={gate?.status ?? 'pending'} /> by {gate?.decided_by ?? '?'}{gate?.decided_at ? ` at ${fmtTime(gate.decided_at)}` : ''}
          </Typography>
          {gate?.comment && <Typography variant="body2">“{gate.comment}”</Typography>}
          {(run.state === 'approved' || (run.state === 'needs_review' && !run.implementation?.pr && run.implementation?.stopped_at !== 'verified')) && (
            <Box mt={2}>
              <Typography variant="h6">Gate 2: start implementation</Typography>
              <Typography variant="body2" className={c.muted}>
                Creates branch <span className={c.mono}>change-intel/{run.ticket_id}-…</span> in an isolated worktree from the analysed commit,
                captures the test baseline, then implements the approved plan with a scope-checked agent.
              </Typography>
              <Button variant="contained" color="primary" style={{ marginTop: 8 }} disabled={busy}
                onClick={async () => { if (await act(`/runs/${run.id}/implement`, {}, 'Implementation started')) onDone(); }}>
                {run.state === 'needs_review' ? 'Resume implementation' : 'Start implementation'}
              </Button>
            </Box>
          )}
          {run.implementation?.branch && (
            <Typography variant="body2" style={{ marginTop: 8 }}>
              Branch <span className={c.mono}>{run.implementation.branch}</span> from {run.implementation.base_commit?.slice(0, 8)} · state <StateChip state={run.state} />
            </Typography>
          )}
        </Box>
      )}
    </Box>
  );
}

function RequirementsPanel({ run }: { run: Run }) {
  const c = useStyles();
  const r = run.requirements;
  const t = run.ticket;
  if (!r || !t) return <Progress />;
  return (
    <Grid container spacing={3}>
      <Grid item xs={12} md={5}>
        <Typography variant="overline">Work item</Typography>
        <Box className={c.row}>
          <Chip size="small" label={t.type} /><Chip size="small" label={t.state} />{t.priority && <Chip size="small" label={`P${t.priority}`} />}
          {t.tags.map(tag => <Chip key={tag} size="small" variant="outlined" label={tag} />)}
        </Box>
        <Typography variant="body2" style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{t.description}</Typography>
        <Typography variant="overline" component="div" style={{ marginTop: 8 }}>Acceptance criteria</Typography>
        <Typography variant="body2" style={{ whiteSpace: 'pre-wrap' }}>{t.acceptance_criteria}</Typography>
      </Grid>
      <Grid item xs={12} md={7}>
        <Typography variant="overline">Summary</Typography>
        <Typography variant="body2">{r.summary}</Typography>
        <Typography variant="overline" component="div" style={{ marginTop: 8 }}>Requirements</Typography>
        {r.requirements.map(q => (
          <Box key={q.id} display="flex" style={{ gap: 8 }} mb={0.5}>
            <Typography className={c.mono} style={{ minWidth: 28 }}>{q.id}</Typography>
            <Typography variant="body2">{q.text} <span className={c.muted}>({q.kind}, from {q.source})</span></Typography>
          </Box>
        ))}
        <Typography variant="overline" component="div" style={{ marginTop: 8 }}>Business term → code term</Typography>
        {r.domain_mapping.map(m => (
          <Typography key={m.ticket_term + m.code_term} variant="body2"><b>{m.ticket_term}</b> → <span className={c.mono}>{m.code_term}</span> <span className={c.muted}>{m.rationale}</span></Typography>
        ))}
        {r.assumptions.length > 0 && <><Typography variant="overline" component="div" style={{ marginTop: 8 }}>Assumptions</Typography>{r.assumptions.map(a => <Typography key={a} variant="body2">• {a}</Typography>)}</>}
        {r.open_questions.length > 0 && <><Typography variant="overline" component="div" style={{ marginTop: 8 }}>Open questions</Typography>{r.open_questions.map(a => <Typography key={a} variant="body2">• {a}</Typography>)}</>}
      </Grid>
    </Grid>
  );
}

function ImpactPanel({ run, repoUrl }: { run: Run; repoUrl?: string }) {
  const c = useStyles();
  const i = run.impact;
  if (!i) return <Progress />;
  const commit = run.snapshot?.commit;
  return (
    <Grid container spacing={3}>
      <Grid item xs={12} md={7}>
        {(['HIGH', 'MEDIUM', 'LOW'] as const).map(level => (
          <Box key={level} mb={2}>
            <Box className={c.row}><LevelChip level={level} label={`${level} IMPACT`} /><Typography variant="caption" className={c.muted}>{i.components.filter(x => x.level === level).length}</Typography></Box>
            {i.components.filter(x => x.level === level).slice(0, level === 'LOW' ? 15 : 40).map(x => (
              <Box key={x.id} ml={1} mt={0.75}>
                <Box className={c.row}>
                  <Typography variant="body2" style={{ fontWeight: x.is_seed ? 600 : 400 }}>{x.name}</Typography>
                  <Typography variant="caption" className={c.muted}>{x.kind}{x.stereotype ? ` · ${x.stereotype}` : ''} · {x.module}</Typography>
                  {x.file && <FileLink url={blobUrl(repoUrl, commit, x.file)} file={x.file} />}
                </Box>
                <Typography className={c.why}>{x.explanation}</Typography>
              </Box>
            ))}
          </Box>
        ))}
      </Grid>
      <Grid item xs={12} md={5}>
        <Typography variant="overline">Services</Typography>
        {i.services.map(s => (
          <Box key={s.id} className={c.row}><LevelChip level={s.level} /><Typography variant="body2">{s.module}</Typography>
            {s.cross_service && <Chip size="small" variant="outlined" label="downstream" />}</Box>
        ))}
        <Typography variant="overline" component="div" style={{ marginTop: 12 }}>API endpoints</Typography>
        {i.endpoints.map(e => <Box key={e.id} className={c.row}><LevelChip level={e.level} /><Typography className={c.mono}>{e.name}</Typography></Box>)}
        {i.tables.length > 0 && <><Typography variant="overline" component="div" style={{ marginTop: 12 }}>Database tables</Typography>
          {i.tables.map(e => <Box key={e.id} className={c.row}><LevelChip level={e.level} /><Typography className={c.mono}>{e.name}</Typography></Box>)}</>}
        {i.events.length > 0 && <><Typography variant="overline" component="div" style={{ marginTop: 12 }}>Events</Typography>
          {i.events.map(e => <Box key={e.id} className={c.row}><LevelChip level={e.level} /><Typography className={c.mono}>{e.name}</Typography></Box>)}</>}
        {i.externals.length > 0 && <><Typography variant="overline" component="div" style={{ marginTop: 12 }}>External</Typography>
          {i.externals.map(e => <Box key={e.id} className={c.row}><LevelChip level={e.level} /><Typography variant="body2">{e.name}</Typography></Box>)}</>}
        {(i.new_dependencies ?? []).length > 0 && (
          <Box mt={2}>
            <Typography variant="overline">New cross-service dependencies</Typography>
            {i.new_dependencies!.map(d => (
              <Typography key={d.addition + d.target} variant="body2">
                <span className={c.mono}>+ {d.addition}</span> ({d.from_module}) → <span className={c.mono}>{nodeName(d.target)}</span> in {d.to_module}
              </Typography>
            ))}
          </Box>
        )}
        {(i.boundary_violations ?? []).length > 0 && (
          <Box mt={2}>
            <Typography variant="overline">Service boundary violations</Typography>
            {i.boundary_violations!.map(v => <Warn key={v.addition + v.target}>{v.addition}: {v.why}</Warn>)}
          </Box>
        )}
        {(run.scope?.seeds ?? []).some(s => s.source === 'plan') && (
          <Box mt={2}>
            <Typography variant="overline">Added to the analysis by the plan</Typography>
            {run.scope!.seeds.filter(s => s.source === 'plan').map(s => (
              <Typography key={s.node_id} variant="body2"><span className={c.mono}>{nodeName(s.node_id)}</span> <span className={c.muted}>{s.change} · {s.reason}</span></Typography>
            ))}
          </Box>
        )}
        {i.contract_warnings.length > 0 && (
          <Box mt={2}>
            <Typography variant="overline">Contract warnings</Typography>
            {i.contract_warnings.map(w => <Warn key={w.src}>{nodeName(w.src)} calls <span className={c.mono}>{w.path?.join(', ')}</span> but {nodeName(w.dst)} exposes no matching endpoint</Warn>)}
          </Box>
        )}
      </Grid>
    </Grid>
  );
}

function PlanPanel({ run, repoUrl }: { run: Run; repoUrl?: string }) {
  const c = useStyles();
  const p = run.plan;
  if (!p) return <Progress />;
  const commit = run.snapshot?.commit;
  return (
    <Box>
      <Typography variant="body2">{p.approach}</Typography>
      {run.plan_review && (
        <Typography variant="caption" component="div" className={c.muted} style={{ marginTop: 4 }}>
          Reviewed after the plan widened the impact: {run.plan_review.steps_updated.length} step(s) updated, reviewer questions {run.plan_review.questions_before.length} → {run.plan_review.questions_after.length}, {run.plan_review.risks_added} risk(s) added{run.plan_review.mentioned?.length ? `, ${run.plan_review.confirmed?.length ?? 0} of ${run.plan_review.mentioned.length} classes named in the plan confirmed as edited` : ''}.
        </Typography>
      )}
      {run.scope && run.scope.additions.length > 0 && (
        <Box mt={1.5}>
          <Typography variant="overline">New elements</Typography>
          {run.scope.additions.map(a => (
            <Typography key={a.id} variant="body2"><Chip size="small" label={a.kind} style={{ height: 18, marginRight: 6 }} />
              <span className={c.mono}>{a.signature || a.name}</span> <span className={c.muted}>in {nodeName(a.parent_node_id)} · {a.requirement_ids.join(', ')}</span></Typography>
          ))}
        </Box>
      )}
      {p.steps.map(s => (
        <Paper key={s.n} variant="outlined" style={{ padding: 12, marginTop: 12 }}>
          <Box className={c.row}>
            <Typography variant="subtitle2">Step {s.n}. {s.title}</Typography>
            {s.revised && <Chip size="small" label="revised after re-analysis" style={{ height: 18 }} />}
            {s.requirement_ids.map(r => <Chip key={r} size="small" variant="outlined" label={r} style={{ height: 18 }} />)}
            {s.depends_on.length > 0 && <Typography variant="caption" className={c.muted}>after step {s.depends_on.join(', ')}</Typography>}
          </Box>
          <Typography variant="body2" style={{ marginTop: 4 }}>{s.description}</Typography>
          <Box className={c.row} mt={1}>
            {s.files.map(f => <FileLink key={f} url={blobUrl(repoUrl, commit, f)} file={f} />)}
            {s.new_files.map(f => <Typography key={f} className={c.mono} style={{ color: '#2da44e' }}>+ {f.split('/').pop()}</Typography>)}
            {s.new_endpoints.map(e => <Chip key={e} size="small" label={e} style={{ fontFamily: 'monospace', height: 20 }} />)}
          </Box>
          {s.node_ids.length > 0 && <Typography variant="caption" className={c.muted}>graph nodes: {s.node_ids.map(nodeName).join(', ')}</Typography>}
          {s.verification && <Typography variant="caption" component="div">Verify: {s.verification}</Typography>}
        </Paper>
      ))}
      {p.risks.length > 0 && (
        <Box mt={2}>
          <Typography variant="overline">What could break</Typography>
          {p.risks.map(r => (
            <Box key={r.risk} mb={0.75}>
              <Box className={c.row}><LevelChip level={r.severity.toUpperCase() as any} /><Typography variant="body2">{r.risk}</Typography></Box>
              <Typography className={c.why}>Mitigation: {r.mitigation}</Typography>
            </Box>
          ))}
        </Box>
      )}
      {p.out_of_scope.length > 0 && <Box mt={2}><Typography variant="overline">Out of scope</Typography>{p.out_of_scope.map(o => <Typography key={o} variant="body2">• {o}</Typography>)}</Box>}
    </Box>
  );
}

function TestPlanPanel({ run, repoUrl }: { run: Run; repoUrl?: string }) {
  const c = useStyles();
  const tp = run.test_plan;
  const i = run.impact;
  if (!tp || !i) return <Progress />;
  const commit = run.snapshot?.commit;
  const levels = ['unit', 'integration', 'api', 'regression'];
  return (
    <Grid container spacing={3}>
      <Grid item xs={12} md={7}>
        <Typography variant="body2">{tp.strategy}</Typography>
        {levels.map(l => {
          const cases = tp.cases.filter(x => x.level === l);
          if (!cases.length) return null;
          return (
            <Box key={l} mt={2}>
              <Typography variant="overline">{l} tests ({cases.length})</Typography>
              {cases.map(x => (
                <Box key={x.id} mb={1}>
                  <Box className={c.row}>
                    <Typography variant="body2" style={{ fontWeight: 600 }}>{x.title}</Typography>
                    {x.edge_case && <Chip size="small" label="edge case" style={{ height: 18 }} />}
                    {x.requirement_ids.map(r => <Chip key={r} size="small" variant="outlined" label={r} style={{ height: 18 }} />)}
                  </Box>
                  <Typography className={c.why}>
                    {x.test_class_exists ? 'extends ' : 'new class '}<span className={c.mono}>{nodeName(x.test_class) || x.test_class}</span>
                    {x.redirected_from && <> (moved from proposed new class <span className={c.mono}>{x.redirected_from}</span>)</>}
                    {x.follows_pattern_of && <> · follows <span className={c.mono}>{nodeName(x.follows_pattern_of)}</span></>}
                    {x.target && <> · targets <span className={c.mono}>{nodeName(x.target)}</span></>}
                  </Typography>
                  <Typography variant="caption" component="div">Given {x.given} · when {x.when} · then {x.then}</Typography>
                </Box>
              ))}
            </Box>
          );
        })}
        {tp.not_covered.length > 0 && <Box mt={2}><Typography variant="overline">Not covered by this plan</Typography>{tp.not_covered.map(n => <Warn key={n.what}>{n.what}: {n.why}</Warn>)}</Box>}
      </Grid>
      <Grid item xs={12} md={5}>
        <Typography variant="overline">Missing tests (from the graph)</Typography>
        <Typography variant="caption" component="div" className={c.muted}>P1 on the change path · P2 nearby · P3 in a changed class but not on an impact path</Typography>
        {i.tests.missing.length === 0 && <Typography variant="body2">None</Typography>}
        {(i.tests.missing_groups ?? []).map(gr => (
          <Box key={gr.class} mt={1}>
            <Box className={c.row}>
              <Chip size="small" label={gr.priority} style={{ height: 18, fontWeight: 600, background: PRIORITY_COLORS[gr.priority], color: '#fff' }} />
              <Typography variant="body2" style={{ fontWeight: 600 }}>{gr.name}</Typography>
              <FileLink url={blobUrl(repoUrl, commit, gr.file)} file={gr.file} />
              <Typography variant="caption" className={c.muted}>{gr.methods.length} method(s){gr.mocked_in.length ? ` · only mocked in ${gr.mocked_in.map(nodeName).join(', ')}` : ''}</Typography>
            </Box>
            <Typography className={c.why}>{gr.methods.slice(0, 8).map(m => `${m.name.split('(')[0]} (${m.priority})`).join(' · ')}{gr.methods.length > 8 ? ` +${gr.methods.length - 8}` : ''}</Typography>
          </Box>
        ))}
        <Typography variant="overline" component="div" style={{ marginTop: 12 }}>Existing tests to update</Typography>
        {i.tests.update.map(t => <Box key={t.id}><FileLink url={blobUrl(repoUrl, commit, t.file, t.line)} file={t.file} line={t.line} /> <Typography className={c.why}>{t.name.split('.').pop()}: {t.why}</Typography></Box>)}
        <Typography variant="overline" component="div" style={{ marginTop: 12 }}>Regression set ({i.tests.rerun.length})</Typography>
        {i.tests.rerun.slice(0, 12).map(t => <Typography key={t.id} className={c.mono}>{t.name}</Typography>)}
        {run.test_intel && Object.keys(run.test_intel.baseline).length > 0 && (
          <Box mt={2}>
            <Typography variant="overline">Baseline at this commit</Typography>
            {Object.entries(run.test_intel.baseline).map(([m, s]: [string, any]) => (
              <Typography key={m} variant="body2">{m}: {s.total === 0 ? <b style={{ color: '#cf222e' }}>no tests</b> : <>{s.passed}/{s.total} passing{s.failed + s.errors > 0 && <b style={{ color: '#cf222e' }}> · {s.failed + s.errors} already failing</b>}</>}</Typography>
            ))}
            <Typography variant="caption" className={c.muted}>Pre-existing failures are tracked separately so they are not blamed on this change.</Typography>
          </Box>
        )}
      </Grid>
    </Grid>
  );
}

function RiskPanel({ run }: { run: Run }) {
  const c = useStyles();
  const r = run.risk;
  if (!r) return <Progress />;
  return (
    <Box maxWidth={900}>
      <Box className={c.row}><Typography variant="h4">{r.score}</Typography><Typography className={c.muted}>/ 100</Typography><LevelChip level={r.level} label={`${r.level} RISK`} /></Box>
      <Typography variant="caption" className={c.muted}>Deterministic score; each point is attributed to a factor below.</Typography>
      {r.factors.map(f => (
        <Box key={f.name} mt={1.5}>
          <Box display="flex" justifyContent="space-between"><Typography variant="body2" style={{ fontWeight: 600 }}>{f.name}</Typography><Typography className={c.mono}>{f.points} / {f.max}</Typography></Box>
          <Box height={6} borderRadius={3} bgcolor="action.hover" overflow="hidden"><Box height={6} width={`${(100 * f.points) / f.max}%`} bgcolor={f.points / f.max > 0.6 ? '#cf222e' : f.points / f.max > 0.3 ? '#bf8700' : '#8c959f'} /></Box>
          <Typography className={c.why}>{f.detail}</Typography>
          {f.evidence.length > 0 && <Typography variant="caption" className={c.muted}>{f.evidence.slice(0, 8).join(' · ')}</Typography>}
        </Box>
      ))}
    </Box>
  );
}
