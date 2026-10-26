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
  Typography,
  makeStyles,
} from '@material-ui/core';
import {
  InfoCard,
  Link,
  Progress,
  StatusAborted,
  StatusError,
  StatusOK,
  StatusPending,
  StatusRunning,
  StatusWarning,
  WarningPanel,
} from '@backstage/core-components';
import { AfTask, STATUS_LABEL, agentCatalogPath, sandboxLabel, useSandboxes, useTask, useTaskActions, useTraceUrl } from '../api';

const useStyles = makeStyles(theme => ({
  output: {
    whiteSpace: 'pre-wrap',
    fontSize: 14,
    lineHeight: 1.5,
    margin: 0,
    maxHeight: 420,
    overflow: 'auto',
    padding: theme.spacing(1.5),
    background: theme.palette.background.default,
    borderRadius: 6,
  },
  approval: {
    border: `2px solid ${theme.palette.warning.main}`,
    borderRadius: 8,
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
  },
  reason: { color: theme.palette.text.secondary, fontSize: 12.5 },
  buttons: { display: 'flex', gap: 8, flexWrap: 'wrap' },
}));

export const TaskStatus = ({ status }: { status: string }) => {
  const label = STATUS_LABEL[status] ?? status;
  if (status === 'completed') return <StatusOK>{label}</StatusOK>;
  if (status === 'failed') return <StatusError>{label}</StatusError>;
  if (status === 'blocked') return <StatusError>{label}</StatusError>;
  if (status === 'awaiting_approval') return <StatusWarning>{label}</StatusWarning>;
  if (status === 'rejected' || status === 'cancelled') return <StatusAborted>{label}</StatusAborted>;
  if (status === 'pending') return <StatusPending>{label}</StatusPending>;
  return <StatusRunning>{label}</StatusRunning>;
};

const AgentLink = ({ id, name }: { id: string; name?: string }) => <Link to={agentCatalogPath(id)}>{name ?? id}</Link>;

/** Everything about one task: approval, reuse/create decisions, plan, output. */
export const TaskDetail = ({ taskId, uiUrl, onChanged }: { taskId: string; uiUrl: string; onChanged?: () => void }) => {
  const classes = useStyles();
  const { task, error, refresh } = useTask(taskId);
  const { act } = useTaskActions(() => {
    refresh();
    onChanged?.();
  });
  const running = !!task && ['pending', 'analyzing', 'matching', 'planning', 'running'].includes(task.status);
  const sandboxes = useSandboxes(running);
  const trace = useTraceUrl(taskId);
  if (!task && !error) return <Progress />;
  if (!task) return <WarningPanel severity="error" title="Could not load the task" message={error?.message} />;
  const t: AfTask = task;
  const name = (id: string) => t.agents[id]?.name ?? id;
  const steps = t.steps.length ? t.steps : [];
  const planSteps = (t.approval?.payload?.plan ?? t.plan)?.steps ?? [];
  const active = ['pending', 'analyzing', 'matching', 'planning', 'running'].includes(t.status);

  return (
    <InfoCard
      title={t.requirement.length > 110 ? `${t.requirement.slice(0, 107)}…` : t.requirement}
      subheader={
        <Box display="flex" alignItems="center" flexWrap="wrap" style={{ gap: 12 }}>
          <TaskStatus status={t.status} />
          <span>
            {t.tokens_in + t.tokens_out} tokens · ${t.cost_usd.toFixed(3)} equivalent
          </span>
          <Link to={`${uiUrl}/tasks/${t.id}`}>Open live view in Agent Factory ↗</Link>
          {trace && <Link to={trace}>Open trace in Langfuse ↗</Link>}
        </Box>
      }
    >
      {t.status === 'awaiting_approval' && t.approval && (
        <div className={classes.approval}>
          <Typography variant="h6">The Super Agent is waiting for your approval</Typography>
          <Typography variant="body2" gutterBottom>
            {planSteps.length} step(s)
            {t.approval.payload.new_agents?.length
              ? ` · ${t.approval.payload.new_agents.length} new agent(s) will be created and added to the catalog`
              : ' · only existing agents'}
            . Nothing runs and no agent is saved until you approve.
          </Typography>
          {!!t.approval.payload.new_agents?.length && (
            <Box mb={1}>
              {t.approval.payload.new_agents.map((a: any) => (
                <Typography key={a.agent_id} variant="body2">
                  <b>New agent: {a.name}</b>: {a.role}
                  {a.skills?.length ? ` · skills: ${a.skills.map((s: any) => s.skill_id ?? s).join(', ')}` : ''}
                </Typography>
              ))}
            </Box>
          )}
          <div className={classes.buttons}>
            <Button variant="contained" color="primary" onClick={() => act(t.id, 'approve')}>
              Approve plan
            </Button>
            <Button variant="outlined" onClick={() => act(t.id, 'reject')}>
              Reject
            </Button>
          </div>
        </div>
      )}

      {t.status === 'blocked' && (
        <WarningPanel severity="error" title="Blocked by a content guard" message={t.error ?? 'The request was blocked before any agent ran.'} />
      )}
      {t.status === 'failed' && t.error && <WarningPanel severity="error" title="Task failed" message={t.error} />}

      {!!t.decisions.length && (
        <Box mb={2}>
          <Typography variant="subtitle1">Reuse or create: the Super Agent's decisions</Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Part of the job</TableCell>
                <TableCell>Decision</TableCell>
                <TableCell>Agent</TableCell>
                <TableCell style={{ width: 200 }}>Best match vs threshold</TableCell>
                <TableCell>Why</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {t.decisions.map(d => {
                const sub = t.analysis?.subtasks?.find((s: any) => s.id === d.subtask_id);
                const score = d.score ?? 0;
                return (
                  <TableRow key={d.subtask_id}>
                    <TableCell style={{ minWidth: 220, maxWidth: 380 }}>{sub?.description ?? d.subtask_id}</TableCell>
                    <TableCell style={{ whiteSpace: 'nowrap' }}>
                      <Chip
                        size="small"
                        color={d.action === 'reuse' ? 'primary' : 'secondary'}
                        label={d.action === 'reuse' ? 'Reused' : 'Created new'}
                      />
                    </TableCell>
                    <TableCell style={{ whiteSpace: 'nowrap' }}>
                      <AgentLink id={d.agent_id} name={d.agent_name} />
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption">
                        {d.score === null ? 'no candidate' : `${score.toFixed(2)} vs ${d.threshold.toFixed(2)}`}
                      </Typography>
                      <LinearProgress variant="determinate" value={Math.min(100, score * 100)} color={score >= d.threshold ? 'primary' : 'secondary'} />
                    </TableCell>
                    <TableCell className={classes.reason} style={{ minWidth: 260 }}>{d.reasoning}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
      )}

      {(steps.length > 0 || planSteps.length > 0) && (
        <Box mb={2}>
          <Typography variant="subtitle1">
            Plan{t.plan?.strategy ? ` (${t.plan.strategy})` : t.plan?.mode ? ` (${t.plan.mode})` : ''}
          </Typography>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Step</TableCell>
                <TableCell>Agent</TableCell>
                <TableCell>Instruction</TableCell>
                <TableCell>After</TableCell>
                {active && <TableCell>Sandbox (live)</TableCell>}
                <TableCell>Status</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {(steps.length ? steps : planSteps).map((s: any) => (
                <TableRow key={s.step_id ?? s.id}>
                  <TableCell style={{ whiteSpace: 'nowrap' }}>{'↳ '.repeat(s.depth ?? 0)}{s.step_id ?? s.id}</TableCell>
                  <TableCell style={{ whiteSpace: 'nowrap' }}>
                    <AgentLink id={s.agent_id} name={s.agent_name ?? name(s.agent_id)} />
                  </TableCell>
                  <TableCell style={{ maxWidth: 420 }}>{s.instruction}</TableCell>
                  <TableCell>{(s.depends_on ?? []).join(', ') || '–'}</TableCell>
                  {active && <TableCell style={{ whiteSpace: 'nowrap' }}>{sandboxLabel(sandboxes[s.agent_id])}</TableCell>}
                  <TableCell style={{ whiteSpace: 'nowrap' }}>{s.status ? <TaskStatus status={s.status} /> : 'planned'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}

      {active && sandboxes.super_agent && (
        <Typography variant="body2" color="textSecondary" gutterBottom>
          Super Agent sandbox: {sandboxLabel(sandboxes.super_agent)} · every agent runs in its own AX sandbox and goes back to
          sleep as soon as its part is done
        </Typography>
      )}
      {active && !t.output && (
        <Box mb={2}>
          <Typography variant="body2" color="textSecondary">
            Working… this page updates every 2 seconds.
          </Typography>
          <LinearProgress />
        </Box>
      )}

      {t.output && (
        <Box>
          <Typography variant="subtitle1">Final answer</Typography>
          <pre className={classes.output}>{t.output}</pre>
        </Box>
      )}

      <Box mt={2} className={classes.buttons}>
        {active && (
          <Button size="small" variant="outlined" onClick={() => act(t.id, 'cancel')}>
            Cancel task
          </Button>
        )}
        {!active && t.status !== 'awaiting_approval' && (
          <Button size="small" variant="outlined" onClick={() => act(t.id, 'rerun')}>
            Run again
          </Button>
        )}
      </Box>
    </InfoCard>
  );
};
