import { useState } from 'react';
import { Box, Button, Typography, makeStyles, useTheme } from '@material-ui/core';
import {
  AfActor,
  Agent,
  ClusterState,
  afStatus,
  awakeAfActors,
  ROLE_LABEL,
  actionsOf,
  fmtDuration,
  isAsleepWaiting,
  isFinished,
  statusOf,
} from '../api';

// Same colours as the AX Agent Control dashboard, light and dark.
const TONES = {
  light: {
    run: ['#1a7f37', '#e6f4ea'], pause: ['#9a6700', '#fff4d6'], sleep: ['#6639ba', '#efe9fb'],
    wake: ['#0969da', '#e3eefc'], done: ['#57606a', '#eef1f4'], error: ['#cf222e', '#ffebe9'],
  },
  dark: {
    run: ['#3fb950', '#12261a'], pause: ['#d29922', '#2a2210'], sleep: ['#a371f7', '#221a33'],
    wake: ['#58a6ff', '#10233d'], done: ['#8c97a6', '#1b212a'], error: ['#f85149', '#2d1214'],
  },
} as const;

const useStyles = makeStyles(theme => {
  const dark = theme.palette.type === 'dark';
  const panel2 = dark ? '#1b212a' : '#f3f5f8';
  return {
    lanes: { display: 'grid', gap: 14 },
    lane: {
      background: panel2,
      border: `1px solid ${theme.palette.divider}`,
      borderRadius: 12,
      padding: 12,
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
      minWidth: 0,
    },
    laneHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' },
    pod: {
      border: `1px solid ${theme.palette.divider}`,
      borderRadius: 10,
      padding: 8,
      background: theme.palette.background.paper,
    },
    podHead: { display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: theme.palette.text.secondary },
    bar: { height: 4, borderRadius: 2, background: theme.palette.divider, margin: '4px 0 8px', overflow: 'hidden' },
    barFill: { height: '100%', background: theme.palette.primary.main, transition: 'width .4s' },
    slot: { display: 'flex', flexDirection: 'column', gap: 8, minHeight: 28 },
    empty: { fontSize: 12, color: theme.palette.text.secondary, opacity: 0.7, padding: '4px 2px' },
    tray: {
      border: `1.5px dashed ${theme.palette.divider}`,
      borderRadius: 12,
      padding: '10px 12px',
      background: panel2,
      marginTop: 14,
    },
    trayHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
    trayGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 10 },
    card: {
      background: theme.palette.background.paper,
      border: `1px solid ${theme.palette.divider}`,
      borderLeftWidth: 4,
      borderRadius: 9,
      padding: '10px 12px',
      display: 'flex',
      flexDirection: 'column',
      gap: 6,
      minWidth: 0,
      boxShadow: dark ? 'none' : '0 1px 2px rgba(16,24,40,.06)',
    },
    head: { display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexWrap: 'wrap' },
    name: {
      fontWeight: 600,
      fontSize: 13,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      flex: '1 1 auto',
      minWidth: 110,
    },
    role: {
      flex: 'none',
      fontSize: 9.5,
      fontWeight: 700,
      letterSpacing: '.05em',
      padding: '0 6px',
      borderRadius: 4,
      border: `1px solid ${theme.palette.divider}`,
      color: theme.palette.text.secondary,
    },
    badge: { flex: 'none', fontSize: 10.5, fontWeight: 700, letterSpacing: '.04em', padding: '1px 8px', borderRadius: 999 },
    task: { fontSize: 12.5, color: theme.palette.text.secondary, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' },
    segs: { display: 'flex', gap: 3 },
    seg: { flex: 1, height: 5, borderRadius: 3, background: theme.palette.divider, overflow: 'hidden' },
    step: { fontSize: 12 },
    activity: { fontSize: 12, color: theme.palette.text.secondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    verdict: { fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
    meta: { display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: theme.palette.text.secondary, gap: 8 },
    mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
    actions: { display: 'flex', gap: 6, flexWrap: 'wrap' },
    btn: { minWidth: 0, padding: '1px 9px', fontSize: 12, textTransform: 'none' },
    dim: { opacity: 0.6 },
  };
});

function stepLabel(a: Agent) {
  if (a.done) return `✓ ${a.result ?? 'done'}`;
  if (a.failed) return `✗ ${a.failed}`;
  if (a.phase === 'queued') return 'waiting for a turn';
  if (a.reviewing && !a.approved && a.state === 'RUNNING') return `step ${a.steps.length - 1}/${a.steps.length}: finishing up`;
  if (isAsleepWaiting(a)) {
    const since = a.reviewing ? a.reviewSince : a.waitFor?.since;
    const label = a.reviewing ? 'diff ready · waiting for your review' : `asleep · ${a.waitFor?.label}`;
    return `${label}${since ? ` ${fmtDuration(Date.now() / 1000 - since)}` : ''}`;
  }
  if (!a.steps?.length) return '';
  const i = Math.min(a.step, a.steps.length - 1);
  return `step ${i + 1}/${a.steps.length}: ${a.steps[i]}`;
}

const AgentCard = ({
  agent: a,
  nodes,
  dark,
  onAction,
}: {
  agent: Agent;
  nodes: string[];
  dark: boolean;
  onAction: (name: string, action: string, node?: string) => void;
}) => {
  const classes = useStyles();
  const [busy, setBusy] = useState(false);
  const { label, tone } = statusOf(a);
  const [fg, bg] = (dark ? TONES.dark : TONES.light)[tone];
  const finished = isFinished(a);
  const can = actionsOf(a, nodes.length);
  const last = a.history?.[a.history.length - 1]?.node;
  const disabled = !!a.pending || busy;
  const frozen = tone === 'pause' || tone === 'sleep';
  const run = (action: string, node?: string) => {
    if (action === 'dismiss' && !finished && !window.confirm(`Stop ${a.name}? Its sandbox is deleted and unpushed work is lost.`)) return;
    setBusy(true);
    Promise.resolve(onAction(a.name, action, node)).finally(() => setTimeout(() => setBusy(false), 800));
  };
  const role = ROLE_LABEL[a.role] ? ({ coder: 'CODER', tester: 'TESTS', docs: 'DOCS', sim: 'SIM' } as Record<string, string>)[a.role] ?? a.role.toUpperCase() : 'AGENT';
  const where = a.worker
    ? `${a.worker.pod.slice(-5)} · ${a.worker.node}`
    : a.phase === 'archived' ? 'sandbox deleted' : 'in storage';
  const idleFor = /^(PAUSED|SUSPENDED)$/.test(a.state) && a.phase === 'live' ? ` · ${a.state.toLowerCase()} ${fmtDuration(a.stateSinceMs / 1000)}` : '';
  const snap = !a.snapshot ? '' : a.snapshot.kind === 'durable' ? `full snapshot in ${a.snapshot.where}` : `snapshot held on ${a.snapshot.where}`;
  const steps = a.steps ?? [];
  const doneSteps = a.done ? steps.length : Math.min(a.step, steps.length);

  return (
    <div className={classes.card} style={{ borderLeftColor: fg }}>
      <div className={classes.head}>
        <span className={classes.name} title={a.name}>{a.name}</span>
        <span className={classes.role}>{a.kind === 'sim' && a.role !== 'sim' ? `${role} · SIM` : role}</span>
        <span className={classes.badge} style={{ color: fg, background: bg }}>{label}</span>
      </div>
      <div className={frozen ? classes.dim : undefined}>
        <div className={classes.task} title={a.prompt}>{a.prompt}</div>
      </div>
      {!!steps.length && (
        <div className={classes.segs}>
          {steps.map((s, i) => (
            <div key={i} className={classes.seg} title={s}>
              <div style={{
                height: '100%',
                width: i < doneSteps ? '100%' : i === doneSteps && !finished ? (frozen ? '50%' : '100%') : 0,
                background: i === doneSteps && !finished && !frozen
                  ? `repeating-linear-gradient(90deg, ${TONES[dark ? 'dark' : 'light'].run[0]} 0 10px, transparent 10px 16px)`
                  : a.failed ? TONES[dark ? 'dark' : 'light'].error[0] : TONES[dark ? 'dark' : 'light'].run[0],
              }} />
            </div>
          ))}
        </div>
      )}
      <div className={classes.step}>{stepLabel(a)}</div>
      {a.state === 'RUNNING' && !finished && a.activity && a.activity !== steps[a.step] && (
        <div className={classes.activity} title={a.activity}>{a.activity}</div>
      )}
      {a.verdict && (
        <div className={classes.verdict} style={{ color: /^approve/i.test(a.verdict) ? TONES.light.run[0] : TONES.light.pause[0] }} title={a.verdict}>
          AI review: {a.verdict}
        </div>
      )}
      <div className={classes.meta}>
        <span className={classes.mono}>{where}</span>
        <span>⏱ {fmtDuration(a.activeMs / 1000)}{idleFor}</span>
      </div>
      {snap && <div className={classes.meta}><span>{snap}</span></div>}
      <div className={classes.actions}>
        {can.approve && <Button className={classes.btn} size="small" variant="contained" color="primary" disabled={disabled} onClick={() => run('approve')}>Approve</Button>}
        {can.pause && <Button className={classes.btn} size="small" variant="outlined" disabled={disabled} onClick={() => run('pause')}>Pause</Button>}
        {can.suspend && <Button className={classes.btn} size="small" variant="outlined" disabled={disabled} onClick={() => run('suspend')}>Suspend</Button>}
        {can.resume && <Button className={classes.btn} size="small" variant="outlined" color="primary" disabled={disabled} onClick={() => run('resume')}>Resume</Button>}
        {can.resumeOn && nodes.map(n => (
          <Button key={n} className={classes.btn} size="small" variant={n === last ? 'outlined' : 'contained'} color="primary" disabled={disabled} onClick={() => run('resume', n)}>
            Resume on {n}
          </Button>
        ))}
        {can.dismiss && <Button className={classes.btn} size="small" disabled={disabled} onClick={() => run('dismiss')}>{finished ? 'Dismiss' : 'Stop'}</Button>}
      </div>
    </div>
  );
};

/** An Agent Factory agent's sandbox while it is awake. No buttons: Agent Factory wakes and suspends it itself. */
const AfCard = ({ actor: a, dark, appUrl }: { actor: AfActor; dark: boolean; appUrl?: string }) => {
  const classes = useStyles();
  const { label, tone, doing, working } = afStatus(a);
  const [fg, bg] = (dark ? TONES.dark : TONES.light)[tone];
  const factoryBlue = dark ? '#58a6ff' : '#0969da';
  return (
    <div
      className={classes.card}
      style={{ borderLeftColor: fg, cursor: appUrl ? 'pointer' : undefined }}
      title="Managed by Agent Factory: woken for each job, suspended as soon as it has no work"
      onClick={() => appUrl && window.open(appUrl, '_blank', 'noopener')}
    >
      <div className={classes.head}>
        <span className={classes.badge} style={{ color: fg, background: bg }}>{label}</span>
        <span className={classes.role} style={{ color: factoryBlue, borderColor: factoryBlue }}>AGENT FACTORY</span>
        <span className={classes.name} style={{ fontFamily: 'inherit' }}>{a.role === 'super_agent' ? 'Super Agent' : a.label}</span>
      </div>
      {a.description && <div className={classes.task}>{a.description}</div>}
      <div className={working ? classes.step : classes.activity} style={working ? undefined : { whiteSpace: 'normal' }}>{doing}</div>
      <div className={classes.meta}>
        <span className={classes.mono}>{[a.actor, a.pod?.slice(-5), a.node].filter(Boolean).join(' · ')}</span>
      </div>
    </div>
  );
};

/** Where a card belongs, mirroring the AX Agent Control dashboard. */
function placeOf(a: Agent, pods: Set<string>): string {
  if (a.phase === 'archived' || ((a.done || a.failed) && !a.worker)) return 'done';
  if (a.worker && pods.has(a.worker.pod)) return a.worker.pod;
  return 'storage';
}

/**
 * The live board: one lane per node with its worker pods and the agents on
 * them, Snapshot storage for suspended and queued agents, and Finished for
 * completed ones (with Dismiss), the same layout as the AX dashboard.
 */
export const Board = ({
  state,
  onAction,
  onClearFinished,
}: {
  state: ClusterState;
  onAction: (name: string, action: string, node?: string) => void;
  onClearFinished: () => void;
}) => {
  const classes = useStyles();
  const isDark = useTheme().palette.type === 'dark';
  const nodes = state.nodes.map(n => n.name);
  const pods = new Set(state.nodes.flatMap(n => n.workers));
  const by: Record<string, Agent[]> = {};
  for (const a of state.agents) (by[placeOf(a, pods)] ??= []).push(a);
  const storage = by.storage ?? [];
  const af = awakeAfActors(state);
  const afBy: Record<string, AfActor[]> = {};
  for (const a of af) (afBy[a.pod && pods.has(a.pod) ? a.pod : 'storage'] ??= []).push(a);
  const afStorage = afBy.storage ?? [];
  const afCard = (a: AfActor) => <AfCard key={a.actor} actor={a} dark={isDark} appUrl={state.agentFactory?.appUrl} />;
  const done = by.done ?? [];
  const card = (a: Agent) => <AgentCard key={a.name} agent={a} nodes={nodes} dark={isDark} onAction={onAction} />;

  return (
    <>
      <div className={classes.lanes} style={{ gridTemplateColumns: `repeat(${Math.max(1, nodes.length)}, minmax(0, 1fr))` }}>
        {state.nodes.map(n => {
          const count = n.workers.reduce((s, p) => s + (by[p]?.length ?? 0) + (afBy[p]?.length ?? 0), 0);
          return (
            <div key={n.name} className={classes.lane}>
              <div className={classes.laneHead}>
                <Typography variant="subtitle2">{n.name}</Typography>
                <Typography variant="caption" color="textSecondary">
                  {count} agent{count === 1 ? '' : 's'} · {n.workers.length} worker pods
                </Typography>
              </div>
              {n.workers.map(pod => {
                const b = state.usage.booked?.[pod];
                const pct = b && b.capMemMi ? Math.min(100, (100 * b.bookedMemMi) / b.capMemMi) : 0;
                return (
                  <div key={pod} className={classes.pod}>
                    <div className={classes.podHead}>
                      <span className={classes.mono}>{pod.slice(-5)}</span>
                      <span>booked {b ? `${b.bookedMemMi} / ${b.capMemMi} MB` : '–'}</span>
                    </div>
                    <div className={classes.bar}><div className={classes.barFill} style={{ width: `${pct}%` }} /></div>
                    <div className={classes.slot}>
                      {(by[pod] ?? []).length + (afBy[pod] ?? []).length ? (
                        <>
                          {(afBy[pod] ?? []).map(afCard)}
                          {(by[pod] ?? []).map(card)}
                        </>
                      ) : (
                        <span className={classes.empty}>idle · warm and ready</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className={classes.tray}>
        <div className={classes.trayHead}>
          <b>Snapshot storage ({storage.length + afStorage.length})</b>
          <Typography variant="caption" color="textSecondary">
            suspended and queued agents use no compute; their complete state is saved here
          </Typography>
        </div>
        {storage.length + afStorage.length ? (
          <div className={classes.trayGrid}>
            {afStorage.map(afCard)}
            {storage.map(card)}
          </div>
        ) : (
          <span className={classes.empty}>No suspended agents</span>
        )}
      </div>

      <div className={classes.tray}>
        <div className={classes.trayHead}>
          <b>Finished ({done.length})</b>
          <Box display="flex" alignItems="center" style={{ gap: 10 }}>
            <Typography variant="caption" color="textSecondary">sandbox deleted, slot freed for the next agent</Typography>
            {!!done.length && (
              <Button size="small" variant="outlined" onClick={onClearFinished}>Dismiss all</Button>
            )}
          </Box>
        </div>
        {done.length ? <div className={classes.trayGrid}>{done.map(card)}</div> : <span className={classes.empty}>Finished agents appear here</span>}
      </div>
    </>
  );
};
