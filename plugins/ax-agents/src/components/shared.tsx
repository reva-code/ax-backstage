import { useState } from 'react';
import {
  Box,
  Button,
  Chip,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
  makeStyles,
} from '@material-ui/core';
import {
  StatusAborted,
  StatusError,
  StatusOK,
  StatusPending,
  StatusRunning,
  StatusWarning,
  Link,
} from '@backstage/core-components';
import {
  Agent,
  AuditEntry,
  ClusterState,
  ROLE_LABEL,
  Tone,
  actionsOf,
  fmtDuration,
  isAsleepWaiting,
  isFinished,
  mb,
  statusOf,
} from '../api';

const useStyles = makeStyles(theme => ({
  mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 },
  activity: { color: theme.palette.text.secondary, fontSize: 12, maxWidth: 420 },
  buttons: { display: 'flex', gap: 6, flexWrap: 'wrap' },
  node: {
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: 8,
    padding: theme.spacing(1.5),
    height: '100%',
  },
  pod: { marginTop: theme.spacing(1.25) },
  chips: { display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4, minHeight: 24 },
  diff: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12,
    whiteSpace: 'pre-wrap',
    margin: 0,
    maxHeight: 280,
    overflow: 'auto',
  },
  add: { color: theme.palette.success.main },
  del: { color: theme.palette.error.main },
}));

export const StatusBadge = ({ agent }: { agent: Agent }) => {
  const { label, tone } = statusOf(agent);
  const C: Record<Tone, any> = {
    run: StatusRunning,
    sleep: StatusPending,
    pause: StatusWarning,
    wake: StatusRunning,
    done: StatusOK,
    error: StatusError,
  };
  const Comp = C[tone] ?? StatusAborted;
  return <Comp>{label}</Comp>;
};

export const RoleChip = ({ agent }: { agent: Agent }) => (
  <Chip
    size="small"
    variant="outlined"
    label={`${ROLE_LABEL[agent.role] ?? agent.role}${agent.kind === 'sim' && agent.role !== 'sim' ? ' · sim' : ''}`}
  />
);

function stepText(a: Agent) {
  if (a.done) return `✓ ${a.result ?? 'done'}`;
  if (a.failed) return `✗ ${a.failed}`;
  if (a.phase === 'queued') return 'waiting for a free slot';
  if (isAsleepWaiting(a)) {
    const since = a.reviewing ? a.reviewSince : a.waitFor?.since;
    const label = a.reviewing ? 'waiting for review' : a.waitFor?.label;
    return `asleep · ${label}${since ? ` · ${fmtDuration(Date.now() / 1000 - since)}` : ''}`;
  }
  if (!a.steps?.length) return '';
  const i = Math.min(a.step, a.steps.length - 1);
  return `step ${i + 1}/${a.steps.length}: ${a.steps[i]}`;
}

/** Agents with the same actions as the main dashboard. */
export const AgentsTable = ({
  agents,
  nodes,
  onAction,
}: {
  agents: Agent[];
  nodes: string[];
  onAction: (name: string, action: string, node?: string) => void;
}) => {
  const classes = useStyles();
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  if (!agents.length) {
    return <Typography color="textSecondary">No active agents. Start some with “Run AI agents”.</Typography>;
  }
  const run = (name: string, action: string, node?: string) => {
    if (action === 'dismiss' && !window.confirm(`Stop ${name}? Its sandbox is deleted and unpushed work is lost.`)) {
      return;
    }
    setBusy(b => ({ ...b, [name]: true }));
    Promise.resolve(onAction(name, action, node)).finally(() =>
      setTimeout(() => setBusy(b => ({ ...b, [name]: false })), 800),
    );
  };
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Agent</TableCell>
          <TableCell>State</TableCell>
          <TableCell>Doing</TableCell>
          <TableCell>Where</TableCell>
          <TableCell>Actions</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {agents.map(a => {
          const can = actionsOf(a, nodes.length);
          const last = a.history?.[a.history.length - 1]?.node;
          const disabled = !!a.pending || busy[a.name];
          return (
            <TableRow key={a.name}>
              <TableCell>
                <div className={classes.mono}>{a.name}</div>
                <RoleChip agent={a} />
              </TableCell>
              <TableCell>
                <StatusBadge agent={a} />
                {a.verdict && (
                  <Tooltip title={a.verdict}>
                    <Typography variant="caption" display="block" color={/^approve/i.test(a.verdict) ? 'primary' : 'error'}>
                      AI review: {a.verdict.split(':')[0]}
                    </Typography>
                  </Tooltip>
                )}
              </TableCell>
              <TableCell>
                <Typography variant="body2">{stepText(a)}</Typography>
                {a.state === 'RUNNING' && a.activity && !isFinished(a) && (
                  <div className={classes.activity}>{a.activity}</div>
                )}
              </TableCell>
              <TableCell className={classes.mono}>
                {a.worker ? `${a.worker.node} · ${a.worker.pod.slice(-5)}` : a.phase === 'archived' ? 'sandbox deleted' : 'snapshot storage'}
              </TableCell>
              <TableCell>
                <div className={classes.buttons}>
                  {can.approve && (
                    <Button size="small" variant="contained" color="primary" disabled={disabled} onClick={() => run(a.name, 'approve')}>
                      Approve
                    </Button>
                  )}
                  {can.pause && (
                    <Button size="small" variant="outlined" disabled={disabled} onClick={() => run(a.name, 'pause')}>
                      Pause
                    </Button>
                  )}
                  {can.suspend && (
                    <Button size="small" variant="outlined" disabled={disabled} onClick={() => run(a.name, 'suspend')}>
                      Suspend
                    </Button>
                  )}
                  {can.resume && (
                    <Button size="small" variant="outlined" color="primary" disabled={disabled} onClick={() => run(a.name, 'resume')}>
                      Resume
                    </Button>
                  )}
                  {can.resumeOn &&
                    nodes.map(n => (
                      <Button
                        key={n}
                        size="small"
                        variant={n === last ? 'outlined' : 'contained'}
                        color="primary"
                        disabled={disabled}
                        onClick={() => run(a.name, 'resume', n)}
                      >
                        Resume on {n}
                      </Button>
                    ))}
                  {can.dismiss && (
                    <Button size="small" disabled={disabled} onClick={() => run(a.name, 'dismiss')}>
                      {isFinished(a) ? 'Dismiss' : 'Stop'}
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
};

/** Nodes → worker pods, with booked memory and the agents on each pod. */
export const ClusterView = ({ state }: { state: ClusterState }) => {
  const classes = useStyles();
  const byPod: Record<string, Agent[]> = {};
  for (const a of state.agents) {
    if (a.worker && !isFinished(a)) (byPod[a.worker.pod] ??= []).push(a);
  }
  return (
    <Box display="grid" gridGap={12} style={{ gridTemplateColumns: `repeat(${Math.max(1, state.nodes.length)}, minmax(0, 1fr))` }}>
      {state.nodes.map(n => (
        <div key={n.name} className={classes.node}>
          <Typography variant="subtitle2">{n.name}</Typography>
          {n.workers.map(pod => {
            const b = state.usage.booked?.[pod];
            const pct = b && b.capMemMi ? Math.min(100, (100 * b.bookedMemMi) / b.capMemMi) : 0;
            return (
              <div key={pod} className={classes.pod}>
                <Box display="flex" justifyContent="space-between">
                  <span className={classes.mono}>{pod.slice(-5)}</span>
                  <Typography variant="caption" color="textSecondary">
                    booked {b ? `${b.bookedMemMi} / ${b.capMemMi} MB` : '–'}
                  </Typography>
                </Box>
                <LinearProgress variant="determinate" value={pct} />
                <div className={classes.chips}>
                  {(byPod[pod] ?? []).map(a => (
                    <Chip key={a.name} size="small" label={a.name} color={a.state === 'RUNNING' ? 'primary' : 'default'} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </Box>
  );
};

/** Finished agents: outcome, AI review, where they ran, time asleep, diff and links. */
export const ResultsTable = ({ agents, repoUrl }: { agents: Agent[]; repoUrl: string }) => {
  const classes = useStyles();
  const [open, setOpen] = useState<string | null>(null);
  if (!agents.length) {
    return <Typography color="textSecondary">Results appear here as agents finish.</Typography>;
  }
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Agent</TableCell>
          <TableCell>Task</TableCell>
          <TableCell>Outcome</TableCell>
          <TableCell>AI review</TableCell>
          <TableCell>Ran on</TableCell>
          <TableCell>Asleep while waiting</TableCell>
          <TableCell />
        </TableRow>
      </TableHead>
      <TableBody>
        {agents.map(a => {
          const nodesRun = [...new Set((a.history ?? []).map(h => h.node))].join(' → ');
          const asleep = (a.waits ?? []).filter(w => w.asleep);
          return [
            <TableRow key={a.name}>
              <TableCell>
                <div className={classes.mono}>{a.name}</div>
                <RoleChip agent={a} />
              </TableCell>
              <TableCell style={{ maxWidth: 360 }}>{a.prompt}</TableCell>
              <TableCell>{a.done ? <StatusOK>{a.result}</StatusOK> : <StatusError>{a.failed ?? 'failed'}</StatusError>}</TableCell>
              <TableCell>{a.verdict ?? '–'}</TableCell>
              <TableCell className={classes.mono}>{nodesRun || '–'}</TableCell>
              <TableCell>
                {asleep.length ? asleep.map(w => `${w.label.replace(/^waiting for /, '')} ${fmtDuration(w.asleep)}`).join(' · ') : '–'}
              </TableCell>
              <TableCell>
                <div className={classes.buttons}>
                  {!!a.diff?.length && (
                    <Button size="small" onClick={() => setOpen(open === a.name ? null : a.name)}>
                      {open === a.name ? 'Hide diff' : 'View diff'}
                    </Button>
                  )}
                  {a.pushed && repoUrl && (
                    <>
                      <Link to={`${repoUrl}/tree/${a.pushed.branch}`}>Branch</Link>
                      <Link to={`${repoUrl}/compare/master...${a.pushed.branch}?expand=1`}>Open PR</Link>
                    </>
                  )}
                </div>
              </TableCell>
            </TableRow>,
            open === a.name && (
              <TableRow key={`${a.name}-diff`}>
                <TableCell colSpan={7}>
                  <pre className={classes.diff}>
                    {a.diff.map((line, i) => (
                      <span
                        key={i}
                        className={line.startsWith('+') && !line.startsWith('+++') ? classes.add : line.startsWith('-') && !line.startsWith('---') ? classes.del : undefined}
                      >
                        {line}
                        {'\n'}
                      </span>
                    ))}
                  </pre>
                </TableCell>
              </TableRow>
            ),
          ];
        })}
      </TableBody>
    </Table>
  );
};

/** Who did what through Backstage. */
export const AuditList = ({ entries }: { entries: AuditEntry[] }) => {
  const classes = useStyles();
  if (!entries.length) {
    return <Typography color="textSecondary">Actions taken in Backstage (runs, approvals, pauses…) are recorded here with the user who took them.</Typography>;
  }
  return (
    <Table size="small">
      <TableBody>
        {entries.slice(0, 25).map((e, i) => (
          <TableRow key={i}>
            <TableCell className={classes.mono}>{new Date(e.at).toLocaleTimeString()}</TableCell>
            <TableCell className={classes.mono}>{e.user.replace(/^user:/, '')}</TableCell>
            <TableCell>{e.action}</TableCell>
            <TableCell className={classes.mono}>{e.target}</TableCell>
            <TableCell>{e.ok ? <StatusOK>ok</StatusOK> : <StatusError>{e.detail}</StatusError>}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
};

export { mb };
