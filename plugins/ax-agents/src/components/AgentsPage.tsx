import { Box, Button, Grid, Typography, makeStyles } from '@material-ui/core';
import { InfoCard, Progress, WarningPanel } from '@backstage/core-components';
import { configApiRef, useApi } from '@backstage/frontend-plugin-api';
import { useAgentActions, useClusterState, isAsleepWaiting, isFinished, waitKind, mb, fmtDuration, awakeAfActors, afStatus } from '../api';
import { AuditList, ResultsTable } from './shared';
import { Board } from './Board';

export const RUN_TEMPLATE_PATH = '/create/templates/default/run-ax-agents';

const useStyles = makeStyles(theme => ({
  root: { padding: theme.spacing(3) },
  kpi: { fontSize: 32, fontWeight: 700, lineHeight: 1.1 },
  events: { margin: 0, paddingLeft: 18, fontSize: 13, maxHeight: 320, overflow: 'auto' },
}));

const WAIT_WORD: Record<string, string> = {
  review: 'for review', ratelimit: 'on a rate limit', agent: 'for another agent',
};

export const AgentsPage = () => {
  const classes = useStyles();
  const config = useApi(configApiRef);
  const dashboardUrl = config.getOptionalString('axAgents.dashboardUrl') ?? 'http://localhost:8787';
  const { state, audit, error, refresh } = useClusterState();
  const { act, approveAll, clearFinished } = useAgentActions(refresh);

  if (!state && !error) return <Progress />;
  if (!state) {
    return (
      <Box className={classes.root}>
        <WarningPanel severity="error" title="AX Agent Control is not reachable" message={error?.message} />
      </Box>
    );
  }

  const agents = state.agents;
  const active = agents.filter(a => !isFinished(a));
  const finished = agents.filter(a => a.batch && isFinished(a));
  const working = active.filter(a => a.state === 'RUNNING' && a.worker).length;
  const queued = active.filter(a => a.phase === 'queued').length;
  const asleep = active.filter(isAsleepWaiting);
  const byWait = Object.keys(WAIT_WORD)
    .map(k => [asleep.filter(a => waitKind(a) === k).length, WAIT_WORD[k]] as const)
    .filter(([n]) => n);
  // Waits of a kind this page doesn't know yet are still counted.
  const otherWaits = asleep.filter(a => !(waitKind(a)! in WAIT_WORD)).length;
  if (otherWaits) byWait.push([otherWaits, 'for something else'] as const);
  const waitingReview = asleep.filter(a => waitKind(a) === 'review').length;
  const slept = agents.reduce((s, a) => s + (a.waits ?? []).reduce((t, w) => t + (w.asleep || 0), 0), 0);
  const nodes = state.nodes.map(n => n.name);
  const u = state.usage;

  // Agent Factory agents count while their sandbox is awake (working or just finishing).
  const af = awakeAfActors(state);
  const afWorking = af.filter(a => afStatus(a).working).length;
  const kpis = [
    { value: agents.length + af.length, label: `agents${af.length ? ` · ${af.length} Agent Factory` : ''}` },
    {
      value: working + afWorking,
      label: `working now${queued ? ` · ${queued} queued` : ''}${afWorking ? ` · ${afWorking} Agent Factory` : ''}`,
    },
    {
      value: asleep.length,
      label: `asleep, waiting${byWait.length ? ` · ${byWait.map(([n, w]) => `${n} ${w}`).join(' · ')}` : ''} · no CPU or RAM`,
    },
    { value: state.stats.completed, label: 'tasks completed' },
  ];

  return (
    <Box className={classes.root}>
      {error && <WarningPanel severity="warning" title="Lost contact with AX Agent Control; showing the last known state" message={error.message} />}
      <Box display="flex" alignItems="center" justifyContent="space-between" flexWrap="wrap" mb={2} style={{ gap: 12 }}>
        <Typography variant="body1" color="textSecondary">
          AI coding agents on Google AX + Agent Substrate. Each agent runs in its own gVisor sandbox and sleeps in
          snapshot storage, using no CPU or RAM, whenever it is waiting.
        </Typography>
        <Box display="flex" style={{ gap: 8 }}>
          <Button variant="contained" color="primary" href={RUN_TEMPLATE_PATH}>
            Run AI agents
          </Button>
          <Button variant="outlined" color="primary" disabled={!waitingReview} onClick={approveAll}>
            Approve all waiting ({waitingReview})
          </Button>
          <Button variant="outlined" disabled={!finished.length} onClick={clearFinished}>
            Clear finished
          </Button>
          <Button href={dashboardUrl} target="_blank" rel="noopener">
            Live dashboard ↗
          </Button>
        </Box>
      </Box>

      <Grid container spacing={2}>
        {kpis.map(k => (
          <Grid item xs={12} sm={6} md={3} key={k.label}>
            <InfoCard>
              <div className={classes.kpi}>{k.value}</div>
              <Typography variant="body2" color="textSecondary">
                {k.label}
              </Typography>
            </InfoCard>
          </Grid>
        ))}

        {af.length > 0 && (
          <Grid item xs={12}>
            <InfoCard
              title="Agent Factory agents"
              subheader={`${af.length} awake · ${afWorking} working · ${af.length - afWorking} idle (going back to sleep) · each in its own AX sandbox`}
              deepLink={state.agentFactory?.appUrl ? { title: 'Open Agent Factory', link: state.agentFactory.appUrl } : undefined}
            >
              <Box display="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
                {af.map(a => {
                  const st = afStatus(a);
                  return (
                    <Box key={a.actor} border={1} borderColor="divider" borderRadius={8} p={1.5}>
                      <Typography variant="subtitle2">{a.role === 'super_agent' ? 'Super Agent' : a.label}</Typography>
                      <Typography variant="caption" style={{ fontWeight: 700, color: st.working ? '#1a7f37' : '#0969da' }}>
                        {st.label}
                      </Typography>
                      <Typography variant="body2" color={st.working ? 'textPrimary' : 'textSecondary'}>{st.doing}</Typography>
                      <Typography variant="caption" color="textSecondary" style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>
                        {[a.actor, a.node].filter(Boolean).join(' · ')}
                      </Typography>
                    </Box>
                  );
                })}
              </Box>
            </InfoCard>
          </Grid>
        )}

        <Grid item xs={12}>
          <InfoCard
            title="Live board"
            subheader="Agents on their node and worker pod; suspended and queued agents in snapshot storage; finished agents below."
          >
            <Board state={state} onAction={act} onClearFinished={clearFinished} />
            <Box mt={2}>
              <Typography variant="body2">
                RAM in use now <b>{mb(u.totalMemMi)}</b> · peak <b>{mb(u.peakMemMi)}</b> with at most {u.peakAwake} awake
                {asleep.length && u.perAgentMemMi ? (
                  <>
                    {' '}· {asleep.length} sleeping agents hold <b>0 MB</b> (≈ {mb(asleep.length * u.perAgentMemMi)} if kept running)
                  </>
                ) : null}
                {slept ? <> · time asleep instead of holding a pod <b>{fmtDuration(slept)}</b></> : null}
              </Typography>
            </Box>
          </InfoCard>
        </Grid>

        <Grid item xs={12}>
          <InfoCard title="Activity" subheader="What the scheduler and agents just did">
            <ul className={classes.events}>
              {[...state.events].reverse().slice(0, 40).map(e => (
                <li key={e.id}>
                  <b>{e.agent}</b>: {e.msg}
                </li>
              ))}
            </ul>
          </InfoCard>
        </Grid>

        <Grid item xs={12}>
          <InfoCard title={`Results (${finished.length})`}>
            <ResultsTable agents={finished} repoUrl={state.repoUrl} />
          </InfoCard>
        </Grid>
        <Grid item xs={12}>
          <InfoCard title="Audit trail" subheader="Every action taken through Backstage, with who took it">
            <AuditList entries={audit} />
          </InfoCard>
        </Grid>
      </Grid>
    </Box>
  );
};
