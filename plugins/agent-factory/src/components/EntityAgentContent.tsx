import { Box, Chip, Grid, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@material-ui/core';
import { InfoCard, Link, Progress, WarningPanel } from '@backstage/core-components';
import { configApiRef, useApi } from '@backstage/frontend-plugin-api';
import { useEntity } from '@backstage/plugin-catalog-react';
import { ago, useOverview } from '../api';
import { TaskStatus } from './TaskDetail';

export const AF_AGENT_ID_ANNOTATION = 'agent-factory/agent-id';

/** The "Agent Factory" tab on an AI agent's catalog page: what it is and the work it has done. */
export const EntityAgentContent = () => {
  const { entity } = useEntity();
  const agentId = entity.metadata.annotations?.[AF_AGENT_ID_ANNOTATION] ?? '';
  const uiUrl = (useApi(configApiRef).getOptionalString('agentFactory.uiUrl') ?? 'http://localhost:5173').replace(/\/$/, '');
  const { tasks, agents, error } = useOverview();

  if (!tasks && !error) return <Progress />;
  if (!tasks) return <WarningPanel severity="error" title="Agent Factory is not reachable" message={error?.message} />;
  const agent = agents?.find(a => a.id === agentId);
  if (!agent) {
    return <WarningPanel severity="warning" title="This agent is no longer in Agent Factory" message={`Agent id: ${agentId}`} />;
  }
  const used = tasks.filter(t => t.agent_ids.includes(agentId));

  return (
    <Grid container spacing={2}>
      <Grid item xs={12} md={5}>
        <InfoCard title={agent.name} subheader={agent.role}>
          <Box display="flex" flexWrap="wrap" style={{ gap: 6 }} mb={2}>
            <Chip
              size="small"
              color={agent.created_by === 'super_agent' ? 'secondary' : 'default'}
              label={agent.created_by === 'super_agent' ? 'Created by the Super Agent' : 'Created by a person'}
            />
            <Chip size="small" variant="outlined" label={`model: ${agent.model ?? 'default'}`} />
            {agent.tags.map(t => (
              <Chip key={t} size="small" variant="outlined" label={t} />
            ))}
          </Box>
          <Typography variant="body2">
            Used {agent.usage_count}×
            {agent.success_rate !== null && ` · ${Math.round(agent.success_rate * 100)}% of its steps succeeded`} · created{' '}
            {ago(agent.created_at)}
          </Typography>
          <Box mt={2}>
            <Typography variant="subtitle2">Skills</Typography>
            {agent.skills.map(s => (
              <Typography key={s.skill_id} variant="body2">
                • {s.name} <span style={{ opacity: 0.6 }}>(v{s.version})</span>
              </Typography>
            ))}
          </Box>
          <Box mt={2}>
            <Link to={`${uiUrl}/agents/${agent.id}`}>Open in Agent Factory ↗</Link>
          </Box>
        </InfoCard>
      </Grid>
      <Grid item xs={12} md={7}>
        <InfoCard title={`Tasks this agent worked on (${used.length})`}>
          {used.length ? (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Request</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>When</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {used.slice(0, 20).map(t => (
                  <TableRow key={t.id}>
                    <TableCell>
                      <Link to={`${uiUrl}/tasks/${t.id}`}>{t.requirement.length > 90 ? `${t.requirement.slice(0, 87)}…` : t.requirement}</Link>
                    </TableCell>
                    <TableCell style={{ whiteSpace: 'nowrap' }}>
                      <TaskStatus status={t.status} />
                    </TableCell>
                    <TableCell style={{ whiteSpace: 'nowrap' }}>{ago(t.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Typography color="textSecondary">No tasks yet.</Typography>
          )}
        </InfoCard>
      </Grid>
    </Grid>
  );
};
