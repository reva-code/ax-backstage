import { useState } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
  makeStyles,
} from '@material-ui/core';
import { InfoCard, Link, Progress, StatusError, StatusOK, WarningPanel } from '@backstage/core-components';
import { configApiRef, useApi } from '@backstage/frontend-plugin-api';
import { ACTIVE, ago, agentCatalogPath, useOverview, useTaskActions } from '../api';
import { TaskDetail, TaskStatus } from './TaskDetail';

export const ASK_TEMPLATE_PATH = '/create/templates/default/ask-agent-factory';

const EXAMPLES = [
  'Translate this product description into Hindi: "Fast, reliable 5G for every home."',
  'Research the main benefits of gVisor sandboxes, then write a short summary and review it.',
  'Write a Python function that validates an Indian PIN code, with tests, and run them.',
];

const useStyles = makeStyles(theme => ({
  root: { padding: theme.spacing(3) },
  row: { cursor: 'pointer' },
  selected: { background: theme.palette.action.selected },
  mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 12 },
}));

export const AgentFactoryPage = () => {
  const classes = useStyles();
  const uiUrl = (useApi(configApiRef).getOptionalString('agentFactory.uiUrl') ?? 'http://localhost:5173').replace(/\/$/, '');
  const { tasks, agents, settings, audit, error, refresh } = useOverview();
  const { submit } = useTaskActions(refresh);
  const [requirement, setRequirement] = useState('');
  const [approveFirst, setApproveFirst] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  if (!tasks && !error) return <Progress />;
  if (!tasks) {
    return (
      <Box className={classes.root}>
        <WarningPanel severity="error" title="Agent Factory is not reachable" message={error?.message} />
      </Box>
    );
  }

  const current = selected ?? tasks[0]?.id ?? null;
  const waiting = tasks.filter(t => t.status === 'awaiting_approval').length;
  const running = tasks.filter(t => ACTIVE.includes(t.status) && t.status !== 'awaiting_approval').length;
  const auto = (agents ?? []).filter(a => a.created_by === 'super_agent').length;

  const send = async () => {
    setSending(true);
    const task = await submit(requirement.trim(), approveFirst);
    setSending(false);
    if (task?.id) {
      setRequirement('');
      setSelected(task.id);
    }
  };

  return (
    <Box className={classes.root}>
      {error && <WarningPanel severity="warning" title="Lost contact with Agent Factory; showing the last known state" message={error.message} />}
      <Box display="flex" justifyContent="space-between" alignItems="center" flexWrap="wrap" mb={2} style={{ gap: 12 }}>
        <Typography variant="body1" color="textSecondary">
          Describe what you need. The Super Agent splits it into parts, reuses the best agent for each part or creates a new
          specialist, runs them as a team and writes the final answer. New agents are added to the catalog automatically.
        </Typography>
        <Box display="flex" style={{ gap: 8 }}>
          <Button variant="outlined" color="primary" href={ASK_TEMPLATE_PATH}>
            Ask via template
          </Button>
          <Button href={uiUrl} target="_blank" rel="noopener">
            Open Agent Factory ↗
          </Button>
        </Box>
      </Box>

      <Grid container spacing={2}>
        {[
          { v: (agents ?? []).length, l: `agents in the registry · ${auto} created by the Super Agent` },
          { v: running, l: 'tasks running now' },
          { v: waiting, l: 'plans waiting for your approval' },
          { v: tasks.filter(t => t.status === 'completed').length, l: 'tasks completed' },
        ].map(k => (
          <Grid item xs={12} sm={6} md={3} key={k.l}>
            <InfoCard>
              <Typography style={{ fontSize: 32, fontWeight: 700, lineHeight: 1.1 }}>{k.v}</Typography>
              <Typography variant="body2" color="textSecondary">
                {k.l}
              </Typography>
            </InfoCard>
          </Grid>
        ))}

        <Grid item xs={12} md={7}>
          <InfoCard title="Ask the Super Agent">
            <TextField
              fullWidth
              multiline
              minRows={3}
              variant="outlined"
              placeholder="e.g. Research X, then write a short report and review it"
              value={requirement}
              onChange={e => setRequirement(e.target.value)}
            />
            <Box display="flex" alignItems="center" justifyContent="space-between" flexWrap="wrap" mt={1}>
              <FormControlLabel
                control={<Checkbox checked={approveFirst} onChange={e => setApproveFirst(e.target.checked)} color="primary" />}
                label="Approve the plan before any agent runs"
              />
              <Button variant="contained" color="primary" disabled={sending || requirement.trim().length < 3} onClick={send}>
                {sending ? 'Sending…' : 'Send'}
              </Button>
            </Box>
            <Box mt={1} display="flex" flexWrap="wrap" style={{ gap: 6 }}>
              {EXAMPLES.map(e => (
                <Chip key={e} size="small" variant="outlined" label={e.length > 60 ? `${e.slice(0, 57)}…` : e} onClick={() => setRequirement(e)} />
              ))}
            </Box>
            {settings && (
              <Typography variant="caption" color="textSecondary" display="block" style={{ marginTop: 8 }}>
                Models: {settings.orchestratorModel} (Super Agent) · {settings.defaultModel} (agents) · reuse when the match
                score ≥ {settings.matchThreshold}
              </Typography>
            )}
          </InfoCard>
        </Grid>

        <Grid item xs={12} md={5}>
          <InfoCard title="Agent registry" subheader="Every agent is also in the Backstage catalog">
            <Table size="small">
              <TableBody>
                {(agents ?? []).map(a => (
                  <TableRow key={a.id}>
                    <TableCell>
                      <Link to={agentCatalogPath(a.id)}>{a.name}</Link>
                      <Typography variant="caption" display="block" color="textSecondary">
                        {a.role.length > 70 ? `${a.role.slice(0, 67)}…` : a.role}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        size="small"
                        variant={a.created_by === 'super_agent' ? 'default' : 'outlined'}
                        color={a.created_by === 'super_agent' ? 'secondary' : 'default'}
                        label={a.created_by === 'super_agent' ? 'auto-created' : 'hand-made'}
                      />
                    </TableCell>
                    <TableCell>
                      used {a.usage_count}×
                      {a.success_rate !== null && ` · ${Math.round(a.success_rate * 100)}% ok`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </InfoCard>
        </Grid>

        <Grid item xs={12}>
          <InfoCard title="Tasks" subheader="Click one to see its decisions, plan and answer">
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Request</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Agents</TableCell>
                  <TableCell>When</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {tasks.slice(0, 15).map(t => (
                  <TableRow
                    key={t.id}
                    hover
                    className={`${classes.row} ${t.id === current ? classes.selected : ''}`}
                    onClick={() => setSelected(t.id)}
                  >
                    <TableCell>
                      {t.requirement.length > 70 ? `${t.requirement.slice(0, 67)}…` : t.requirement}
                    </TableCell>
                    <TableCell>
                      <TaskStatus status={t.status} />
                    </TableCell>
                    <TableCell>{t.agent_ids.length}</TableCell>
                    <TableCell>{ago(t.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </InfoCard>
        </Grid>

        <Grid item xs={12}>
          {current ? (
            <TaskDetail key={current} taskId={current} uiUrl={uiUrl} onChanged={refresh} />
          ) : (
            <InfoCard title="No tasks yet">
              <Typography color="textSecondary">Ask the Super Agent something to get started.</Typography>
            </InfoCard>
          )}
        </Grid>

        <Grid item xs={12}>
          <InfoCard title="Audit trail" subheader="Every request, approval and cancellation made through Backstage, with who made it">
            {audit.length ? (
              <Table size="small">
                <TableBody>
                  {audit.slice(0, 20).map((e, i) => (
                    <TableRow key={i}>
                      <TableCell className={classes.mono}>{new Date(e.at).toLocaleTimeString()}</TableCell>
                      <TableCell className={classes.mono}>{e.user.replace(/^user:/, '')}</TableCell>
                      <TableCell>{e.action}</TableCell>
                      <TableCell>{e.target}</TableCell>
                      <TableCell>{e.ok ? <StatusOK>ok</StatusOK> : <StatusError>{e.detail}</StatusError>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Typography color="textSecondary">Nothing yet. Requests and approvals made here are recorded with your name.</Typography>
            )}
          </InfoCard>
        </Grid>
      </Grid>
    </Box>
  );
};
