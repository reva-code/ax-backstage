import {
  Box, Button, Chip, Grid, Link, Paper, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography,
} from '@material-ui/core';
import OpenInNewIcon from '@material-ui/icons/OpenInNew';
import { Progress, WarningPanel } from '@backstage/core-components';
import { CostOverview, RunCosts, fmtTime, useResource } from '../api';
import { Tile, useStyles } from './shared';

export const usd = (v?: number | null) => (v == null ? '–' : v < 0.01 && v > 0 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`);
const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const dur = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(1)} h` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.max(0, Math.round(s))} s`);
const KIND_COLORS: Record<string, string> = { agent: '#8250df', human: '#0969da', gate: '#bf8700', engine: '#8c959f' };

function LangfuseButton({ href, label }: { href?: string | null; label: string }) {
  if (!href) return null;
  return (
    <Button size="small" variant="outlined" color="primary" href={href} target="_blank" rel="noopener" endIcon={<OpenInNewIcon fontSize="small" />}>
      {label}
    </Button>
  );
}

const Basis = ({ text }: { text: string }) => (
  <Tooltip title="Runs use your Claude subscription; this is what the same work would cost on the API, as Claude Code reports it.">
    <Typography variant="caption" style={{ opacity: 0.7, cursor: 'help' }}>{text}</Typography>
  </Tooltip>
);

/** One run: what each agent did and cost, every step in order, and links to the full traces in Langfuse. */
export function RunCostPanel({ runId, active }: { runId: string; active: boolean }) {
  const c = useStyles();
  const { value, error, loading } = useResource<RunCosts>(`/runs/${runId}/costs`, { pollMs: 8000, poll: () => active });
  if (error) return <WarningPanel title="Could not load the cost breakdown" message={error.message} />;
  if (loading || !value) return <Progress />;
  const v = value;
  const top = Math.max(...v.agents.map(a => a.cost_usd), 0.000001);
  return (
    <Box>
      <Box className={c.row} style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        <LangfuseButton href={v.langfuse?.session_url} label={`All of #${v.ticket_id} in Langfuse`} />
        {v.phases.map(p => <LangfuseButton key={p.phase} href={p.trace_url} label={`${p.phase} trace`} />)}
        {!v.langfuse && <Typography variant="caption" className={c.muted}>Langfuse is not configured; the numbers below come from the engine.</Typography>}
      </Box>
      <Grid container spacing={2}>
        <Grid item xs={6} md={3}><Tile label="This run" value={usd(v.total_usd)} hint={v.cost_basis.split(' (')[0]} /></Grid>
        {v.phases.map(p => (
          <Grid key={p.phase} item xs={6} md={3}>
            <Tile label={p.phase === 'analysis' ? 'Analysis' : 'Implementation'} value={usd(p.cost_usd)}
              hint={p.start && p.end ? `${fmtTime(p.start)} – ${fmtTime(p.end)}` : undefined} />
          </Grid>
        ))}
        <Grid item xs={12} md={3}>
          <Tile label="By model" value={Object.keys(v.by_model).length || '–'}
            hint={Object.entries(v.by_model).map(([m, x]) => `${m} ${usd(x)}`).join(' · ')} />
        </Grid>
      </Grid>

      <Typography variant="h6" style={{ marginTop: 20 }}>Agents</Typography>
      <Paper variant="outlined">
        <Table size="small">
          <TableHead><TableRow>
            <TableCell>Phase</TableCell><TableCell>Agent</TableCell><TableCell>Model</TableCell>
            <TableCell align="right">Runs</TableCell><TableCell align="right">Model turns</TableCell><TableCell align="right">Tool calls</TableCell>
            <TableCell align="right">Tokens in / out</TableCell><TableCell align="right">Cache read</TableCell><TableCell>Cost</TableCell>
          </TableRow></TableHead>
          <TableBody>
            {v.agents.map(a => (
              <TableRow key={`${a.phase}-${a.agent}`}>
                <TableCell><Typography variant="caption">{a.phase}</Typography></TableCell>
                <TableCell><b>{a.agent}</b></TableCell>
                <TableCell><Typography variant="caption">{a.model}</Typography></TableCell>
                <TableCell align="right">{a.runs || ''}</TableCell>
                <TableCell align="right">{a.turns || ''}</TableCell>
                <TableCell align="right">{a.tool_calls || ''}</TableCell>
                <TableCell align="right">{a.input_tokens + a.output_tokens ? `${tokens(a.input_tokens)} / ${tokens(a.output_tokens)}` : ''}</TableCell>
                <TableCell align="right">{a.cache_read_tokens ? tokens(a.cache_read_tokens) : ''}</TableCell>
                <TableCell style={{ minWidth: 160 }}>
                  <Box className={c.row}>
                    <Box style={{ height: 8, width: `${Math.max(2, (a.cost_usd / top) * 90)}px`, background: '#8250df', borderRadius: 2 }} />
                    <Typography variant="body2">{usd(a.cost_usd)}</Typography>
                  </Box>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>

      <Typography variant="h6" style={{ marginTop: 20 }}>Steps</Typography>
      <Typography variant="caption" className={c.muted}>
        In order. Agent rows are one agent at work (its own turns; subagents are listed separately). Open the trace in
        Langfuse for every prompt, reply and tool call.
      </Typography>
      <Paper variant="outlined" style={{ marginTop: 6 }}>
        <Table size="small">
          <TableHead><TableRow>
            <TableCell>Time</TableCell><TableCell>Kind</TableCell><TableCell>Step</TableCell><TableCell>Took</TableCell><TableCell align="right">Cost</TableCell>
          </TableRow></TableHead>
          <TableBody>
            {v.steps.map((s, i) => (
              <TableRow key={i}>
                <TableCell><Typography variant="caption">{fmtTime(s.start)}</Typography></TableCell>
                <TableCell><Chip size="small" label={s.kind} style={{ height: 18, color: '#fff', background: KIND_COLORS[s.kind] ?? '#8c959f' }} /></TableCell>
                <TableCell>
                  <Typography variant="body2" style={{ fontWeight: s.kind === 'agent' ? 600 : undefined }}>
                    {s.name}{s.model ? <Typography component="span" variant="caption" className={c.muted}>  {s.model}</Typography> : null}
                  </Typography>
                  {s.detail && <Typography variant="caption" className={c.muted}>{s.detail}</Typography>}
                  {s.turns != null && <Typography variant="caption" className={c.muted}>{`  · ${s.turns} turns, ${s.tool_calls ?? 0} tool calls`}</Typography>}
                </TableCell>
                <TableCell><Typography variant="caption">{s.end > s.start ? dur(s.end - s.start) : ''}</Typography></TableCell>
                <TableCell align="right">{s.cost_usd ? usd(s.cost_usd) : ''}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
      <Box mt={1}><Basis text={v.cost_basis} /></Box>
    </Box>
  );
}

/** Spending across everything, and per ticket. */
export function SpendingPanel({ onOpen }: { onOpen: (runId: string) => void }) {
  const c = useStyles();
  const { value, error, loading } = useResource<CostOverview>('/costs');
  if (error) return <WarningPanel title="Could not load spending" message={error.message} />;
  if (loading || !value) return <Progress />;
  const v = value;
  const top = Math.max(...v.tickets.map(t => t.cost_usd), 0.000001);
  return (
    <Box>
      <Box className={c.row} style={{ marginBottom: 12 }}>
        <LangfuseButton href={v.langfuse?.url} label="Open Langfuse" />
        <Basis text={v.cost_basis} />
      </Box>
      <Grid container spacing={2}>
        <Grid item xs={6} md={3}><Tile label="Total" value={usd(v.total_usd)} hint={`${v.runs} runs over ${v.tickets.length} tickets`} /></Grid>
        {Object.entries(v.by_model).map(([m, x]) => (
          <Grid key={m} item xs={6} md={3}><Tile label={m[0].toUpperCase() + m.slice(1)} value={usd(x)} hint={`${Math.round((x / (v.total_usd || 1)) * 100)}% of the total`} /></Grid>
        ))}
      </Grid>
      <Paper variant="outlined" style={{ marginTop: 16 }}>
        <Table size="small">
          <TableHead><TableRow>
            <TableCell>Ticket</TableCell><TableCell align="right">Runs</TableCell><TableCell align="right">Analysis</TableCell>
            <TableCell align="right">Implementation</TableCell><TableCell>Total</TableCell><TableCell>Latest run</TableCell><TableCell />
          </TableRow></TableHead>
          <TableBody>
            {v.tickets.map(t => (
              <TableRow key={t.ticket_id}>
                <TableCell><Typography variant="body2"><b>#{t.ticket_id}</b> {t.title}</Typography></TableCell>
                <TableCell align="right">{t.runs}</TableCell>
                <TableCell align="right">{usd(t.analysis_usd)}</TableCell>
                <TableCell align="right">{t.implementation_usd ? usd(t.implementation_usd) : '–'}</TableCell>
                <TableCell style={{ minWidth: 170 }}>
                  <Box className={c.row}>
                    <Box style={{ height: 8, width: `${Math.max(2, (t.cost_usd / top) * 100)}px`, background: '#8250df', borderRadius: 2 }} />
                    <Typography variant="body2"><b>{usd(t.cost_usd)}</b></Typography>
                  </Box>
                </TableCell>
                <TableCell>{t.last_run && <Link component="button" onClick={() => onOpen(t.last_run!)}>{t.last_state ?? t.last_run}</Link>}</TableCell>
                <TableCell>{t.session_url && <Link href={t.session_url} target="_blank" rel="noopener">Langfuse</Link>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
    </Box>
  );
}
