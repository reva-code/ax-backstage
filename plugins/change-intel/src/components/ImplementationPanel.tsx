import { useState } from 'react';
import { Box, Button, Chip, Grid, Link, Paper, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@material-ui/core';
import { Run, TestCounts, useAction } from '../api';
import { FileLink, StateChip, Tile, Warn, blobUrl, useStyles } from './shared';

const KIND_COLORS: Record<string, string> = { regression: '#cf222e', new_test: '#cf222e', changed: '#bf8700' };

function CountsRow({ label, c, blocking }: { label: string; c?: TestCounts; blocking?: number }) {
  if (!c) return null;
  return (
    <TableRow>
      <TableCell>{label}</TableCell>
      <TableCell align="right">{c.passed + c.fixed}</TableCell>
      <TableCell align="right" style={{ color: c.regression ? '#cf222e' : undefined }}>{c.regression}</TableCell>
      <TableCell align="right" style={{ color: c.new_test ? '#cf222e' : undefined }}>{c.new_test}</TableCell>
      <TableCell align="right" style={{ color: c.changed ? '#bf8700' : undefined }}>{c.changed}</TableCell>
      <TableCell align="right">{c.preexisting}</TableCell>
      <TableCell align="right" style={{ color: c.inherited ? '#bf8700' : undefined }}>{c.inherited ?? 0}</TableCell>
      <TableCell align="right" style={{ color: c.fixed ? '#1f883d' : undefined }}>{c.fixed}</TableCell>
      <TableCell align="right">{c.environment}</TableCell>
      <TableCell align="right" style={{ fontWeight: 600, color: blocking ? '#cf222e' : '#1f883d' }}>{blocking ?? 0}</TableCell>
    </TableRow>
  );
}

export function ImplementationPanel({ run, repoUrl, onDone }: { run: Run; repoUrl?: string; onDone: () => void }) {
  const c = useStyles();
  const { run: act, busy } = useAction();
  const [instructions, setInstructions] = useState('');
  const im = run.implementation;
  if (!im) {
    return <Typography className={c.muted}>Implementation has not started. It begins after the analysis is approved and a person clicks “Start implementation” on the Approval tab.</Typography>;
  }
  const mod = im.slice?.module;
  const base = mod ? im.baseline?.modules[mod]?.summary : undefined;
  const rounds = im.test_rounds ?? [];
  const pva = im.planned_vs_actual;
  const findings = im.scope_audit?.findings ?? [];
  const canPr = run.state === 'ready_for_pr' || (run.state === 'needs_review' && im.stopped_at === 'verified' && im.verdict?.ok);
  const commitUrl = im.commit && repoUrl ? `${repoUrl}/commit/${im.commit}` : undefined;
  const branchUrl = im.branch && repoUrl ? `${repoUrl}/tree/${im.branch}` : undefined;

  return (
    <Box>
      <Grid container spacing={2}>
        <Grid item xs={12} md={4}>
          <Tile label="Branch" value={<Typography className={c.mono}>{im.branch ?? '…'}</Typography>}
            hint={`from ${im.base_commit?.slice(0, 8) ?? '?'} · started by ${im.started_by ?? '?'}`}>
            {im.commit && <Typography variant="caption" component="div">commit {commitUrl ? <Link href={commitUrl} target="_blank" rel="noopener">{im.commit.slice(0, 8)}</Link> : im.commit.slice(0, 8)}{branchUrl && im.pr ? <> · <Link href={branchUrl} target="_blank" rel="noopener">browse branch</Link></> : null}</Typography>}
          </Tile>
        </Grid>
        <Grid item xs={6} md={2}><Tile label="State" value={<StateChip state={run.state} />} hint={im.stopped_at ? `stopped at ${im.stopped_at}` : undefined} /></Grid>
        <Grid item xs={6} md={2}><Tile label="New failures" value={rounds.length ? rounds[rounds.length - 1].blocking ?? '—' : '…'} color={rounds.length && rounds[rounds.length - 1].blocking ? '#cf222e' : '#1f883d'} hint="vs the baseline" /></Grid>
        <Grid item xs={6} md={2}><Tile label="Repair attempts" value={im.repairs?.length ?? 0} hint="max 2" /></Grid>
        <Grid item xs={6} md={2}><Tile label="AI usage" value={`$${(im.cost_usd ?? 0).toFixed(2)}`} hint="this implementation" /></Grid>
      </Grid>

      {im.pr ? (
        <Paper variant="outlined" className={c.section} style={{ padding: 12 }}>
          <Typography variant="subtitle1">Pull request <Link href={im.pr.url} target="_blank" rel="noopener">#{im.pr.number}</Link> opened by {im.pr.created_by}</Typography>
          <Typography variant="caption" className={c.muted}>Work item update: {run.stages.ticket_update?.status ?? 'pending'}{run.stages.ticket_update?.error ? ` (${run.stages.ticket_update.error})` : ''}</Typography>
        </Paper>
      ) : canPr ? (
        <Paper variant="outlined" className={c.section} style={{ padding: 12 }}>
          <Typography variant="subtitle1">Verified: no new test failures, scope checks passed</Typography>
          <Typography variant="body2" className={c.muted}>Creating the pull request commits the change on {im.branch}, pushes it to GitHub, opens the PR and posts a summary to work item #{run.ticket_id}.</Typography>
          <Button variant="contained" color="primary" style={{ marginTop: 8 }} disabled={busy}
            onClick={async () => { if (await act(`/runs/${run.id}/pull-request`, {}, 'Pull request created')) onDone(); }}>
            Create pull request
          </Button>
        </Paper>
      ) : im.verdict && !im.verdict.ok ? (
        <Box className={c.section}><Warn>Stopped for human review: {im.verdict.reason}. No pull request is created while new failures are unresolved.</Warn></Box>
      ) : null}

      {!im.pr && (run.state === 'needs_review' || run.state === 'ready_for_pr') && (
        <Paper variant="outlined" className={c.section} style={{ padding: 12 }}>
          <Typography variant="subtitle2">Ask the agent to finish or fix something</Typography>
          <Typography variant="caption" className={c.muted}>Runs one more agent pass within the approved scope and the remaining budget, then re-runs the tests, scope audit and planned-vs-actual.</Typography>
          <TextField fullWidth multiline minRows={2} variant="outlined" style={{ marginTop: 8 }} value={instructions}
            placeholder="e.g. Finish step 8 (ProductMapper resumeDate). Point the communication client at port 8088."
            onChange={e => setInstructions(e.target.value)} />
          <Box className={c.row} mt={1}>
            <Button size="small" variant="outlined" disabled={busy || !instructions.trim()}
              onClick={async () => { if (await act(`/runs/${run.id}/continue`, { instructions }, 'Follow-up started')) { setInstructions(''); onDone(); } }}>
              Send to agent
            </Button>
            <Button size="small" disabled={busy}
              onClick={async () => { if (await act(`/runs/${run.id}/recheck`, {}, 'Checks re-run')) onDone(); }}>
              Re-run checks (no AI)
            </Button>
          </Box>
        </Paper>
      )}

      <Grid container spacing={2} className={c.section}>
        <Grid item xs={12} md={7}>
          <Typography variant="overline">Tests: baseline vs after the change ({mod})</Typography>
          <Table size="small">
            <TableHead><TableRow>
              <TableCell /><TableCell align="right">passed</TableCell><TableCell align="right">regression</TableCell><TableCell align="right">new test failing</TableCell>
              <TableCell align="right">changed</TableCell><TableCell align="right">pre-existing</TableCell>
              <TableCell align="right">inherited</TableCell><TableCell align="right">fixed</TableCell>
              <TableCell align="right">environment</TableCell><TableCell align="right">blocking</TableCell>
            </TableRow></TableHead>
            <TableBody>
              {base && (
                <TableRow>
                  <TableCell>Baseline ({im.baseline?.commit.slice(0, 8)})</TableCell>
                  <TableCell align="right">{base.passed}</TableCell><TableCell align="right">—</TableCell><TableCell align="right">—</TableCell>
                  <TableCell align="right">—</TableCell><TableCell align="right">{base.failed + base.errors}</TableCell><TableCell align="right">—</TableCell><TableCell align="right">—</TableCell>
                  <TableCell align="right">{base.environment ?? 0}</TableCell><TableCell align="right">—</TableCell>
                </TableRow>
              )}
              {rounds.map((r, i) => r.compile ? <CountsRow key={i} label={r.label} c={r.counts} blocking={r.blocking} /> : (
                <TableRow key={i}><TableCell>{r.label}</TableCell><TableCell colSpan={9} style={{ color: '#cf222e' }}>compile failed: {r.compile_errors?.[0] ?? ''}</TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
          <Typography variant="caption" className={c.muted}>Pre-existing failures match the baseline by failure fingerprint and are never attributed to this change. “Inherited” = a new test that fails exactly like the already-broken tests in its class (broken setup, not this change); shown, not blocking. Only regressions, other failing new tests and changed failures block a pull request.</Typography>
          {rounds.length > 0 && (rounds[rounds.length - 1].inherited ?? []).map(f => (
            <Warn key={f.class + f.name}>{f.class.split('.').pop()}.{f.name} inherits the broken setup of its test class: {f.message.slice(0, 140)}</Warn>
          ))}
          {rounds.length > 0 && (rounds[rounds.length - 1].failures ?? []).length > 0 && (
            <Box mt={1}>
              {rounds[rounds.length - 1].failures!.map(f => (
                <Typography key={f.class + f.name} variant="body2">
                  <Chip size="small" label={f.kind} style={{ height: 18, color: '#fff', background: KIND_COLORS[f.kind] ?? '#8c959f' }} /> {f.class.split('.').pop()}.{f.name}: <span className={c.muted}>{f.message.slice(0, 160)}</span>
                </Typography>
              ))}
            </Box>
          )}
          {(im.repairs ?? []).length > 0 && (
            <Box mt={2}>
              <Typography variant="overline">AI repair attempts</Typography>
              {im.repairs!.map(r => (
                <Box key={r.attempt} mb={0.5}>
                  <Typography variant="body2"><b>Attempt {r.attempt}</b>: {r.trigger.reason}</Typography>
                  <Typography className={c.why}>{r.result.summary} (${(r.meta?.cost_usd ?? 0).toFixed(2)})</Typography>
                </Box>
              ))}
            </Box>
          )}
          {im.agent && (
            <Box mt={2}>
              <Typography variant="overline">Agent summary</Typography>
              <Typography variant="body2">{im.agent.result.summary}</Typography>
              {im.agent.result.steps_not_done.map(s => <Warn key={s.n}>Step {s.n} not done: {s.why}</Warn>)}
              {im.agent.result.notes.map(n => <Typography key={n} className={c.why}>• {n}</Typography>)}
            </Box>
          )}
        </Grid>
        <Grid item xs={12} md={5}>
          {pva && (
            <>
              <Typography variant="overline">Planned vs actual</Typography>
              <Table size="small">
                <TableHead><TableRow><TableCell /><TableCell align="right">files</TableCell><TableCell align="right">classes</TableCell><TableCell align="right">tests</TableCell></TableRow></TableHead>
                <TableBody>
                  <TableRow><TableCell>Expected</TableCell><TableCell align="right">{pva.expected.files}</TableCell><TableCell align="right">{pva.expected.classes}</TableCell><TableCell align="right">{pva.expected.tests}</TableCell></TableRow>
                  <TableRow><TableCell>Actual</TableCell><TableCell align="right">{pva.actual.files}</TableCell><TableCell align="right">{pva.actual.classes}</TableCell><TableCell align="right">{pva.actual.tests}</TableCell></TableRow>
                </TableBody>
              </Table>
              {pva.unexpected.length > 0 && <Box mt={1}><Typography variant="caption">Outside the plan</Typography>
                {pva.unexpected.map(u => <Box key={u.file}><FileLink url={blobUrl(repoUrl, im.branch, u.file)} file={u.file} /> <Typography component="span" className={c.why}>{u.explanation}</Typography></Box>)}</Box>}
              {pva.not_done.length > 0 && <Box mt={1}><Typography variant="caption">Planned but not done</Typography>
                {pva.not_done.slice(0, 12).map((n, i) => <Typography key={i} className={c.why}>{n.file ? n.file.split('/').pop() : `step ${n.step}`}: {n.explanation}</Typography>)}</Box>}
            </>
          )}
          {findings.length > 0 && (
            <Box mt={2}>
              <Typography variant="overline">Scope guard: needs reviewer attention</Typography>
              {findings.map(f => (
                <Box key={f.path} mb={0.5}>
                  <Chip size="small" label={f.decision} style={{ height: 18, color: '#fff', background: f.decision === 'block' ? '#cf222e' : '#bf8700' }} />{' '}
                  <FileLink url={blobUrl(repoUrl, im.branch, f.path)} file={f.path} />
                  {f.reasons.map(r => <Typography key={r} className={c.why}>{r}</Typography>)}
                </Box>
              ))}
            </Box>
          )}
          {im.slice && im.slice.deferred.length > 0 && (
            <Box mt={2}>
              <Typography variant="overline">Deferred to follow-ups</Typography>
              {im.slice.deferred.map(d => <Typography key={d.n} variant="body2">Step {d.n}: {d.title} <span className={c.muted}>({d.modules.join(', ')})</span></Typography>)}
            </Box>
          )}
        </Grid>
      </Grid>
    </Box>
  );
}
