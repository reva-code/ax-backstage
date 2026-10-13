import { Box, Button, Grid, Typography } from '@material-ui/core';
import { InfoCard, Progress, WarningPanel } from '@backstage/core-components';
import { useEntity } from '@backstage/plugin-catalog-react';
import { useAgentActions, useClusterState, isFinished } from '../api';
import { AgentsTable, ResultsTable } from './shared';
import { RUN_TEMPLATE_PATH } from './AgentsPage';

/** Annotation naming the GitHub repo (owner/name) whose AI agents a component shows. */
export const AX_REPO_ANNOTATION = 'ax-agents/repo';

/** The "AI Agents" tab on a catalog entity: agents working on this repo. */
export const EntityAgentsContent = () => {
  const { entity } = useEntity();
  const slug = entity.metadata.annotations?.[AX_REPO_ANNOTATION] ?? '';
  const { state, error, refresh } = useClusterState();
  const { act, approveAll } = useAgentActions(refresh);

  if (!state && !error) return <Progress />;
  if (!state) {
    return <WarningPanel severity="error" title="AX Agent Control is not reachable" message={error?.message} />;
  }

  const matches = !!slug && state.repoUrl.toLowerCase().endsWith(`/${slug.toLowerCase()}`);
  if (!matches) {
    return (
      <InfoCard title="AI Agents">
        <Typography color="textSecondary">
          No AI agents work on this repository. Agents currently target {state.repoUrl}.
        </Typography>
      </InfoCard>
    );
  }

  const active = state.agents.filter(a => !isFinished(a));
  const finished = state.agents.filter(a => a.batch && isFinished(a));
  const waiting = active.filter(a => a.reviewing && !a.approved && a.state !== 'RUNNING').length;
  const nodes = state.nodes.map(n => n.name);

  return (
    <Grid container spacing={2}>
      <Grid item xs={12}>
        <Box display="flex" justifyContent="space-between" alignItems="center" flexWrap="wrap" style={{ gap: 8 }}>
          <Typography color="textSecondary">
            AI agents working on <b>{slug}</b>: {active.length} active · {waiting} waiting for your review ·{' '}
            {finished.length} finished
          </Typography>
          <Box display="flex" style={{ gap: 8 }}>
            <Button variant="contained" color="primary" href={RUN_TEMPLATE_PATH}>
              Run AI agents
            </Button>
            <Button variant="outlined" color="primary" disabled={!waiting} onClick={approveAll}>
              Approve all waiting ({waiting})
            </Button>
            <Button href="/ax-agents">Open AI Agents page</Button>
          </Box>
        </Box>
      </Grid>
      <Grid item xs={12}>
        <InfoCard title="Active agents">
          <AgentsTable agents={active} nodes={nodes} onAction={act} />
        </InfoCard>
      </Grid>
      <Grid item xs={12}>
        <InfoCard title="Results: changes made to this repo">
          <ResultsTable agents={finished} repoUrl={state.repoUrl} />
        </InfoCard>
      </Grid>
    </Grid>
  );
};
