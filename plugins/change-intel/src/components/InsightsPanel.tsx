import { useState } from 'react';
import {
  Box, Button, Chip, Grid, Link, Paper, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@material-ui/core';
import { Progress, WarningPanel } from '@backstage/core-components';
import { Insights, Suggestion, useAction, useResource } from '../api';
import { Tile, useStyles } from './shared';
import { usd } from './CostPanels';

const REASON: Record<string, string> = {
  expensive_model: 'expensive model', reads_a_lot: 'reads a lot', writes_a_lot: 'writes a lot', many_calls: 'many calls', waste: 'waste',
};
const FLAG: Record<string, string> = { top3_in_every_ticket: 'top 3 in every ticket', big_share: '≥ 20% of cost' };
const STATUS_COLOR: Record<Suggestion['status'], string> = {
  proposed: '#0969da', approved: '#8250df', applied: '#1f883d', rejected: '#8c959f', kept: '#8c959f',
};
const tok = (n: number) => (n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n)));
const model = (m: string) => m.replace(/^claude-/, '').replace(/-\d.*$/, '');

function SuggestionCard({ s, onDone }: { s: Suggestion; onDone: () => void }) {
  const c = useStyles();
  const { run: act, busy } = useAction();
  const decide = async (decision: 'approved' | 'rejected') => {
    if (await act(`/insights/suggestions/${s.id}`, { decision }, decision === 'approved' ? 'Recorded your yes' : 'Recorded your no')) onDone();
  };
  return (
    <Paper variant="outlined" style={{ padding: 14, borderLeft: `4px solid ${STATUS_COLOR[s.status]}` }}>
      <Box className={c.row} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Typography variant="subtitle1" style={{ fontWeight: 600 }}>{s.title}</Typography>
        <Box className={c.row}>
          {s.reason !== 'waste' && <Chip size="small" variant="outlined" label={REASON[s.reason] ?? s.reason} />}
          <Chip size="small" label={s.status} style={{ color: '#fff', background: STATUS_COLOR[s.status] }} />
        </Box>
      </Box>
      <Typography variant="body2" style={{ marginTop: 6 }}><b>Why:</b> {s.why}</Typography>
      <Typography variant="body2"><b>Change:</b> {s.change}</Typography>
      {s.files.length > 0 && <Typography variant="caption" className={c.muted}>Files: {s.files.join(', ')}</Typography>}
      <Typography variant="body2" style={{ marginTop: 4 }}><b>Expected:</b> {s.effect}</Typography>
      {s.check !== '—' && <Typography variant="caption" className={c.muted}>Check: {s.check}</Typography>}
      <Box className={c.row} style={{ marginTop: 8 }}>
        {s.status === 'proposed' && (<>
          <Button size="small" variant="contained" color="primary" disabled={busy} onClick={() => decide('approved')}>Yes, apply</Button>
          <Button size="small" disabled={busy} onClick={() => decide('rejected')}>No</Button>
        </>)}
        {s.status === 'approved' && <Typography variant="caption">Approved by {s.decided_by}. It gets applied, then #14 and #15 are re-run to measure.</Typography>}
        {s.status === 'applied' && <Typography variant="caption">Applied. Re-run the compared tickets: a new column appears below with the new setup.</Typography>}
        {s.status === 'rejected' && <Typography variant="caption">Rejected by {s.decided_by}.</Typography>}
      </Box>
    </Paper>
  );
}

/** Compare tickets agent by agent (Langfuse numbers), what is consistently expensive and why, and what to change. */
export function InsightsPanel() {
  const c = useStyles();
  const [tickets, setTickets] = useState('14,15,16,17,18');
  const [input, setInput] = useState('14,15,16,17,18');
  const { value, error, loading, reload } = useResource<Insights>(`/insights?tickets=${tickets}`);
  if (error) return <WarningPanel severity="warning" title="Could not build the comparison" message={`${error.message}. Is Langfuse running?`} />;
  if (loading || !value) return <Progress />;
  const v = value;
  const cols = v.columns;
  return (
    <Box>
      <Box className={c.row} style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        <TextField size="small" variant="outlined" label="Compare tickets" value={input} onChange={e => setInput(e.target.value)} style={{ width: 180 }} />
        <Button size="small" variant="outlined" disabled={!/^\d+(,\d+){0,9}$/.test(input)} onClick={() => setTickets(input)}>Compare</Button>
        <Tooltip title="Every cost, token and call count is Langfuse's. Test results come from the engine's test runs.">
          <Typography variant="caption" className={c.muted} style={{ cursor: 'help' }}>Numbers by Langfuse · {v.cost_basis}</Typography>
        </Tooltip>
      </Box>

      <Typography variant="h6">Setups</Typography>
      <Grid container spacing={2} style={{ marginBottom: 8 }}>
        {v.setups.map(su => {
          const sonnet = su.models ? Object.entries(su.models).filter(([, m]) => m !== 'haiku').map(([a]) => a) : null;
          return (
            <Grid item xs={12} sm={6} md={4} key={su.config}>
              <Tile label={`${su.config === 'baseline' ? 'Old setup (before 30 Nov)' : su.config}${su.current ? ' · current' : ''}`}
                value={`${usd(su.avg_run_usd)} per run`}
                hint={`${su.columns.length} run(s) · ${sonnet ? `on Sonnet: ${sonnet.join(', ') || 'none'}` : 'coder, architect and code reviewer on Sonnet'}`} />
            </Grid>
          );
        })}
      </Grid>
      <Typography variant="h6">Runs</Typography>
      <Grid container spacing={2}>
        {cols.map(col => (
          <Grid item xs={12} sm={6} md={3} key={col.key}>
            <Tile label={`${col.key} · ${col.config}`} value={usd(col.cost_usd)}
              hint={col.tests ? `tests: ${col.tests.passed} passed · ${col.tests.new_failures} new failures (${col.tests.label})` : 'no test run'}
              color={col.tests && col.tests.new_failures > 0 ? '#cf222e' : undefined} />
          </Grid>
        ))}
      </Grid>

      <Typography variant="h6" style={{ marginTop: 20 }}>Agent by agent</Typography>
      <Paper variant="outlined">
        <Table size="small">
          <TableHead><TableRow>
            <TableCell>Agent</TableCell><TableCell>Model (measured → now)</TableCell>
            {cols.map(col => <TableCell key={col.key} align="right">{col.key}<br /><Typography variant="caption" className={c.muted}>{col.config}</Typography></TableCell>)}
            <TableCell align="right">Average</TableCell><TableCell align="right">Share</TableCell><TableCell>Why it costs</TableCell>
          </TableRow></TableHead>
          <TableBody>
            {v.agents.map(a => (
              <TableRow key={a.agent} style={a.consistently_high ? { background: 'rgba(207,34,46,0.05)' } : undefined}>
                <TableCell>
                  <Typography variant="body2"><b>{a.agent}</b></Typography>
                  {a.flags.map(f => <Chip key={f} size="small" label={FLAG[f] ?? f} style={{ height: 18, marginRight: 4, background: '#cf222e', color: '#fff' }} />)}
                </TableCell>
                <TableCell><Typography variant="caption">{a.models.map(model).join(', ')}{v.current_models[a.agent] && !a.models.some(m => m.includes(v.current_models[a.agent]!)) ? ` → ${v.current_models[a.agent]}` : ''}</Typography></TableCell>
                {cols.map(col => {
                  const cell = a.cells[col.key];
                  return (
                    <TableCell key={col.key} align="right">
                      {cell ? <><Typography variant="body2">{usd(cell.cost_usd)}</Typography><Typography variant="caption" className={c.muted}>{cell.calls} calls · {tok(cell.input_tokens)} in · {tok(cell.output_tokens)} out</Typography></> : '–'}
                    </TableCell>
                  );
                })}
                <TableCell align="right">{usd(a.avg_cost_usd)}</TableCell>
                <TableCell align="right">{Math.round(a.share * 100)}%</TableCell>
                <TableCell>{a.reasons.map(r => <Tooltip key={r} title={v.rules[r] ?? r}><Chip size="small" variant="outlined" label={REASON[r] ?? r} style={{ height: 18, marginRight: 4 }} /></Tooltip>)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
      <Typography variant="caption" className={c.muted}>
        Average, share, flags and reasons are for the current setup ({v.current_config}: {v.baseline_columns.join(', ')}). Consistently high = {v.rules.top3_in_every_ticket} or {v.rules.big_share}.
      </Typography>

      <Typography variant="h6" style={{ marginTop: 20 }}>Suggestions</Typography>
      <Typography variant="caption" className={c.muted}>
        Nothing changes until you say yes. After a change, #{v.tickets.join(' and #')} are re-run; the change stays only if the cost drops and the tests do not get worse.
      </Typography>
      <Grid container spacing={2} style={{ marginTop: 4 }}>
        {v.suggestions.map(s => <Grid item xs={12} md={6} key={s.id}><SuggestionCard s={s} onDone={reload} /></Grid>)}
      </Grid>
      <Box mt={2}><Link href={v.url} target="_blank" rel="noopener">Open Langfuse</Link></Box>
    </Box>
  );
}
