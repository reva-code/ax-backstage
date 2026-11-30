import { Fragment, useState } from 'react';
import {
  Box, Button, Chip, Grid, IconButton, Link, Paper, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography,
} from '@material-ui/core';
import OpenInNewIcon from '@material-ui/icons/OpenInNew';
import KeyboardArrowDownIcon from '@material-ui/icons/KeyboardArrowDown';
import KeyboardArrowRightIcon from '@material-ui/icons/KeyboardArrowRight';
import ArrowBackIcon from '@material-ui/icons/ArrowBack';
import { Progress, WarningPanel } from '@backstage/core-components';
import { LfOverview, LfSession, LfStatus, LfTrace, LfTraceRow, fmtTime, useResource } from '../api';
import { Tile, useStyles } from './shared';

// Every number on these panels is Langfuse's own (session, trace and agent totals); Backstage only displays them.

export const usd = (v?: number | null) => (v == null ? '–' : v > 0 && v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(2)}`);
const tokens = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const dur = (s?: number | null) => (s == null ? '' : s >= 3600 ? `${(s / 3600).toFixed(1)} h` : s >= 60 ? `${Math.round(s / 60)} min` : `${Math.max(0, Math.round(s))} s`);
const STATUS: Record<LfStatus, { color: string; label: string }> = {
  completed: { color: '#1f883d', label: 'completed' }, failed: { color: '#cf222e', label: 'failed' },
  paused: { color: '#bf8700', label: 'paused' }, running: { color: '#0969da', label: 'running' }, waiting: { color: '#8c959f', label: 'waiting' },
};
const KIND: Record<string, string> = { 'agent-session': 'agent session', 'cli-call': 'claude CLI call' };

function StatusChip({ status, reason }: { status: LfStatus; reason?: string | null }) {
  const s = STATUS[status] ?? STATUS.completed;
  const chip = <Chip size="small" label={s.label} style={{ height: 20, color: '#fff', background: s.color }} />;
  return reason ? <Tooltip title={reason}>{chip}</Tooltip> : chip;
}

function LangfuseLink({ href, label }: { href?: string | null; label: string }) {
  if (!href) return null;
  return (
    <Button size="small" variant="outlined" color="primary" href={href} target="_blank" rel="noopener" endIcon={<OpenInNewIcon fontSize="small" />}>
      {label}
    </Button>
  );
}

const Source = ({ basis }: { basis: string }) => (
  <Tooltip title="Langfuse adds these up from every model call it recorded. Runs use your Claude subscription; the dollars are what the same work would cost on the API.">
    <Typography variant="caption" style={{ opacity: 0.75, cursor: 'help' }}>Totals by Langfuse · {basis}</Typography>
  </Tooltip>
);

const models = (m: Record<string, number>) => Object.entries(m).filter(([k, v]) => v > 0 && k !== '<synthetic>');

function LangfuseError({ error }: { error: Error }) {
  return <WarningPanel severity="warning" title="Could not get the numbers from Langfuse"
    message={`${error.message}. Is Langfuse running (http://localhost:3100, needs Docker / colima)?`} />;
}

/** Inside one trace: Langfuse's cost per agent and the agent runs and steps in order. */
function TraceDetail({ traceId }: { traceId: string }) {
  const c = useStyles();
  const { value, error, loading } = useResource<LfTrace>(`/langfuse/traces/${traceId}`);
  if (error) return <LangfuseError error={error} />;
  if (loading || !value) return <Progress />;
  const steps = value.steps.filter(s => s.type !== 'span' || !s.root);
  return (
    <Grid container spacing={2}>
      <Grid item xs={12} md={5}>
        <Typography variant="subtitle2">Cost per agent</Typography>
        <Table size="small">
          <TableHead><TableRow><TableCell>Agent</TableCell><TableCell>Model</TableCell><TableCell align="right">Calls</TableCell><TableCell align="right">Tokens in / out</TableCell><TableCell align="right">Cost</TableCell></TableRow></TableHead>
          <TableBody>
            {value.agents.length === 0 && <TableRow><TableCell colSpan={5}><Typography variant="caption" className={c.muted}>No model calls in this trace (engine steps and human actions only).</Typography></TableCell></TableRow>}
            {value.agents.map(a => (
              <TableRow key={`${a.agent}-${a.model}`}>
                <TableCell><b>{a.agent}</b></TableCell><TableCell><Typography variant="caption">{a.model}</Typography></TableCell>
                <TableCell align="right">{a.model_calls}</TableCell>
                <TableCell align="right">{tokens(a.input_tokens)} / {tokens(a.output_tokens)}</TableCell>
                <TableCell align="right">{usd(a.cost_usd)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Grid>
      <Grid item xs={12} md={7}>
        <Typography variant="subtitle2">Steps</Typography>
        <Box style={{ maxHeight: 360, overflowY: 'auto' }}>
          <Table size="small">
            <TableBody>
              {steps.map(s => (
                <TableRow key={s.id}>
                  <TableCell style={{ width: 70 }}><Typography variant="caption">{s.start ? fmtTime(s.start) : ''}</Typography></TableCell>
                  <TableCell>
                    <Typography variant="body2" style={{ fontWeight: s.type === 'agent' ? 600 : undefined, color: s.level === 'ERROR' ? '#cf222e' : s.level === 'WARNING' ? '#bf8700' : undefined, paddingLeft: s.type === 'tool' ? 16 : 0 }}>
                      {s.human ? '👤 ' : s.type === 'tool' ? '↳ ' : ''}{s.name}
                    </Typography>
                    {(s.model_calls > 0 || s.tool_calls > 0) && <Typography variant="caption" className={c.muted}>{s.model_calls} model calls · {s.tool_calls} tool calls{s.root ? ' (own, without subagents)' : ''}</Typography>}
                  </TableCell>
                  <TableCell style={{ width: 70 }}><Typography variant="caption">{s.duration_s ? dur(s.duration_s) : ''}</Typography></TableCell>
                  <TableCell align="right" style={{ width: 80 }}>{s.cost_usd ? usd(s.cost_usd) : ''}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
        <Box mt={1}><LangfuseLink href={value.url} label="Every prompt, reply and tool call in Langfuse" /></Box>
      </Grid>
    </Grid>
  );
}

/** One ticket = one Langfuse session: its total, and every trace (agent session) with its own total and status. */
export function TicketCosts({ ticketId, runId, active }: { ticketId: string; runId?: string; active?: boolean }) {
  const c = useStyles();
  const path = `/langfuse/tickets/${ticketId}${runId ? `?run=${runId}` : ''}`;
  const { value, error, loading } = useResource<LfSession>(path, { pollMs: 10000, poll: () => !!active });
  const [open, setOpen] = useState<string | null>(null);
  if (error) return <LangfuseError error={error} />;
  if (loading || !value) return <Progress />;
  const v = value;
  const top = Math.max(...v.traces.map(t => t.cost_usd), 0.000001);
  const bad = v.traces.filter(t => t.status === 'failed' || t.status === 'paused').length;
  return (
    <Box>
      <Grid container spacing={2}>
        <Grid item xs={6} md={3}><Tile label={`Ticket #${v.ticket_id} (session)`} value={usd(v.total_usd)} hint={`${v.trace_count} traces · ${tokens(v.tokens)} tokens`} /></Grid>
        {v.run_total && <Grid item xs={6} md={3}><Tile label={`This run${v.traces[0]?.run_no ? ` (run ${v.traces[0].run_no})` : ''}`} value={usd(v.run_total.cost_usd)} hint={`${v.run_total.traces} traces`} /></Grid>}
        <Grid item xs={6} md={3}><Tile label="Failed or paused" value={bad} color={bad ? '#cf222e' : undefined} hint={bad ? 'still counted: they used the subscription' : 'none'} /></Grid>
        <Grid item xs={12} md={runId ? 3 : 6}><Tile label="By model" value={models(v.by_model).length || '–'} hint={models(v.by_model).map(([m, x]) => `${m} ${usd(x)}`).join(' · ')} /></Grid>
      </Grid>
      <Box className={c.row} style={{ margin: '12px 0', flexWrap: 'wrap' }}>
        <LangfuseLink href={v.url} label={`Session ticket-${v.ticket_id} in Langfuse`} />
        <Source basis={v.cost_basis} />
      </Box>
      <Paper variant="outlined">
        <Table size="small">
          <TableHead><TableRow>
            <TableCell padding="checkbox" /><TableCell>Trace</TableCell><TableCell>Status</TableCell><TableCell>Started</TableCell><TableCell>Took</TableCell>
            <TableCell align="right">Model calls</TableCell><TableCell align="right">Tool calls</TableCell><TableCell>Cost</TableCell><TableCell />
          </TableRow></TableHead>
          <TableBody>
            {v.traces.length === 0 && <TableRow><TableCell colSpan={9}><Typography className={c.muted}>Nothing in Langfuse for this yet. Traces appear a few seconds after each step.</Typography></TableCell></TableRow>}
            {v.traces.map((t: LfTraceRow) => (
              <Fragment key={t.trace_id}>
                <TableRow hover style={{ cursor: 'pointer' }} onClick={() => setOpen(open === t.trace_id ? null : t.trace_id)}>
                  <TableCell padding="checkbox"><IconButton size="small" aria-label="details">{open === t.trace_id ? <KeyboardArrowDownIcon /> : <KeyboardArrowRightIcon />}</IconButton></TableCell>
                  <TableCell>
                    <Typography variant="body2">{!runId && t.run_no ? <span>Run {t.run_no} · </span> : null}<b>{t.agent}</b></Typography>
                    <Typography variant="caption" className={c.muted}>{KIND[t.kind] ?? t.kind}{t.subagents > 0 ? ` · ${t.subagents} subagent runs` : ''}</Typography>
                  </TableCell>
                  <TableCell><StatusChip status={t.status} reason={t.reason} /></TableCell>
                  <TableCell><Typography variant="caption">{t.start ? `${new Date(t.start * 1000).toLocaleDateString()} ${fmtTime(t.start)}` : ''}</Typography></TableCell>
                  <TableCell><Typography variant="caption">{dur(t.duration_s)}</Typography></TableCell>
                  <TableCell align="right">{t.model_calls || ''}</TableCell>
                  <TableCell align="right">{t.tool_calls || ''}</TableCell>
                  <TableCell style={{ minWidth: 150 }}>
                    <Box className={c.row}>
                      <Box style={{ height: 8, width: `${Math.max(2, (t.cost_usd / top) * 80)}px`, background: t.status === 'failed' ? '#cf222e' : '#8250df', borderRadius: 2 }} />
                      <Typography variant="body2">{t.cost_usd ? usd(t.cost_usd) : '$0'}</Typography>
                    </Box>
                  </TableCell>
                  <TableCell onClick={e => e.stopPropagation()}><Link href={t.url} target="_blank" rel="noopener">Langfuse</Link></TableCell>
                </TableRow>
                {open === t.trace_id && (
                  <TableRow><TableCell colSpan={9} style={{ background: 'rgba(130,80,223,0.04)' }}><TraceDetail traceId={t.trace_id} /></TableCell></TableRow>
                )}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </Paper>
    </Box>
  );
}

/** The ticket page: one ticket's session from Langfuse. */
export function TicketPage({ ticketId, onBack, onOpenRun }: { ticketId: string; onBack: () => void; onOpenRun?: (runId: string) => void }) {
  const c = useStyles();
  const { value } = useResource<LfSession>(`/langfuse/tickets/${ticketId}`);
  const runs = Array.from(new Map((value?.traces ?? []).filter(t => t.run_id).map(t => [t.run_id, t.run_no] as const)).entries());
  return (
    <Box>
      <Box className={c.row} style={{ marginBottom: 12 }}>
        <IconButton size="small" onClick={onBack} aria-label="back"><ArrowBackIcon /></IconButton>
        <Typography variant="h5">Ticket #{ticketId}{value?.title ? `: ${value.title}` : ''}</Typography>
      </Box>
      {onOpenRun && runs.length > 0 && (
        <Box className={c.row} style={{ marginBottom: 12, flexWrap: 'wrap' }}>
          <Typography variant="caption" className={c.muted}>Open a run:</Typography>
          {runs.map(([id, no]) => <Link key={id} component="button" onClick={() => onOpenRun(id)}>{no ? `Run ${no}` : id}</Link>)}
        </Box>
      )}
      <TicketCosts ticketId={ticketId} />
    </Box>
  );
}

/** Spending across every ticket, as Langfuse totals it. */
export function SpendingPanel({ onOpenTicket }: { onOpenTicket: (ticketId: string) => void }) {
  const c = useStyles();
  const { value, error, loading } = useResource<LfOverview>('/langfuse/overview');
  if (error) return <LangfuseError error={error} />;
  if (loading || !value) return <Progress />;
  const v = value;
  const top = Math.max(...v.sessions.map(t => t.cost_usd), 0.000001);
  return (
    <Box>
      <Grid container spacing={2}>
        <Grid item xs={6} md={3}><Tile label="Total" value={usd(v.total_usd)} hint={`${v.sessions.length} tickets · ${v.traces} traces`} /></Grid>
        {models(v.by_model).map(([m, x]) => (
          <Grid key={m} item xs={6} md={3}><Tile label={m} value={usd(x)} hint={`${Math.round((x / (v.total_usd || 1)) * 100)}% of the total`} /></Grid>
        ))}
      </Grid>
      <Box className={c.row} style={{ margin: '12px 0' }}>
        <LangfuseLink href={v.url} label="Open Langfuse" /><Source basis={v.cost_basis} />
      </Box>
      <Paper variant="outlined">
        <Table size="small">
          <TableHead><TableRow>
            <TableCell>Ticket (session)</TableCell><TableCell align="right">Traces</TableCell><TableCell align="right">Tokens</TableCell>
            <TableCell>By model</TableCell><TableCell>Total</TableCell><TableCell />
          </TableRow></TableHead>
          <TableBody>
            {v.sessions.map(t => (
              <TableRow key={t.session_id} hover style={{ cursor: 'pointer' }} onClick={() => onOpenTicket(t.ticket_id)}>
                <TableCell><Link component="button" onClick={() => onOpenTicket(t.ticket_id)}><b>#{t.ticket_id}</b></Link></TableCell>
                <TableCell align="right">{t.traces}</TableCell>
                <TableCell align="right">{tokens(t.tokens)}</TableCell>
                <TableCell><Typography variant="caption">{models(t.by_model).map(([m, x]) => `${m} ${usd(x)}`).join(' · ')}</Typography></TableCell>
                <TableCell style={{ minWidth: 170 }}>
                  <Box className={c.row}>
                    <Box style={{ height: 8, width: `${Math.max(2, (t.cost_usd / top) * 100)}px`, background: '#8250df', borderRadius: 2 }} />
                    <Typography variant="body2"><b>{usd(t.cost_usd)}</b></Typography>
                  </Box>
                </TableCell>
                <TableCell onClick={e => e.stopPropagation()}><Link href={t.url} target="_blank" rel="noopener">Langfuse</Link></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
    </Box>
  );
}
