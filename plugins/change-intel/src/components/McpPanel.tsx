import { useState } from 'react';
import {
  Box, Button, Chip, Grid, IconButton, Link, Paper, Table, TableBody, TableCell, TableHead, TableRow, Tooltip, Typography,
} from '@material-ui/core';
import FileCopyOutlinedIcon from '@material-ui/icons/FileCopyOutlined';
import OpenInNewIcon from '@material-ui/icons/OpenInNew';
import { Progress, WarningPanel } from '@backstage/core-components';
import { McpInfo, McpInput, McpUsage, useResource } from '../api';
import { Tile, Warn, useStyles } from './shared';

// The read-only MCP server developers add to their own Claude Code. What it offers comes from the server itself;
// how it is used comes from Langfuse, where every tool call is traced.

export function McpPanel() {
  const c = useStyles();
  const { value, error, loading } = useResource<McpInfo>('/mcp');
  if (error) return <WarningPanel title="Could not load the MCP server description" message={error.message} />;
  if (loading || !value) return <Progress />;
  const usage = value.usage;
  const byTool = Object.fromEntries((usage?.tools ?? []).map(t => [t.name, t]));
  return (
    <Box>
      <Paper variant="outlined" style={{ padding: 16, marginBottom: 16 }}>
        <Box className={c.row} style={{ justifyContent: 'space-between' }}>
          <Typography variant="h6">Change Intelligence in your Claude Code (MCP)</Typography>
          <Box className={c.row}>
            {value.read_only && <Chip size="small" label="read-only" style={{ background: '#1f883d', color: '#fff' }} />}
            <Chip size="small" variant="outlined" label={`${value.tools.length} tools`} />
            <Chip size="small" variant="outlined" label={value.transport} />
          </Box>
        </Box>
        <Typography variant="body2" className={c.muted} style={{ margin: '6px 0 12px' }}>
          Ask Claude Code about the subscription-engine code in plain words: what breaks if you change something, which
          tests cover it, what was planned for a ticket. Claude picks the tool. Nothing here can start runs, approve or
          change code.
        </Typography>
        <Typography variant="subtitle2">Connect (once, in a terminal)</Typography>
        <CommandBox command={value.connect} />
        <Typography variant="caption" className={c.muted}>
          Check it with <code>{value.check}</code>, or type <code>/mcp</code> inside Claude Code. It asks the engine at{' '}
          <code>{value.engine}</code>, so the engine must be running.
        </Typography>
      </Paper>

      <UsageTiles usage={value.usage} error={value.usage_error} />

      <Paper variant="outlined" style={{ marginTop: 16 }}>
        <Box p={2} pb={0}><Typography variant="h6">Tools</Typography></Box>
        <Table size="small">
          <TableHead><TableRow>
            <TableCell>Tool</TableCell><TableCell>What it does</TableCell><TableCell>Takes</TableCell>
            <TableCell>Ask it like</TableCell><TableCell align="right">Calls</TableCell><TableCell align="right">Avg time</TableCell>
          </TableRow></TableHead>
          <TableBody>
            {value.tools.map(t => {
              const u = byTool[t.name];
              return (
                <TableRow key={t.name}>
                  <TableCell className={c.mono} style={{ whiteSpace: 'nowrap' }}><b>{t.name}</b></TableCell>
                  <TableCell style={{ maxWidth: 420 }}><Typography variant="body2">{t.description}</Typography></TableCell>
                  <TableCell style={{ maxWidth: 260 }}>
                    {t.inputs.length ? t.inputs.map(i => <InputChip key={i.name} input={i} />)
                      : <Typography variant="caption" className={c.muted}>nothing</Typography>}
                  </TableCell>
                  <TableCell style={{ maxWidth: 260 }}><Typography variant="body2"><i>“{t.example}”</i></Typography></TableCell>
                  <TableCell align="right">
                    {u ? <>{u.calls}{u.errors > 0 && <Typography variant="caption" style={{ color: '#cf222e', whiteSpace: 'nowrap' }} component="div">{u.errors} failed</Typography>}</> : 0}
                  </TableCell>
                  <TableCell align="right">{u ? ms(u.avg_ms) : '–'}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Paper>

      {usage && <RecentCalls usage={usage} />}
    </Box>
  );
}

function CommandBox({ command }: { command: string }) {
  const c = useStyles();
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(command).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  return (
    <Box display="flex" alignItems="flex-start" style={{ gap: 8, background: '#f6f8fa', border: '1px solid #d0d7de', borderRadius: 6, padding: '8px 12px', margin: '6px 0' }}>
      <Typography className={c.mono} style={{ flex: 1, wordBreak: 'break-all', color: '#1f2328' }}>{command}</Typography>
      <Tooltip title={copied ? 'Copied' : 'Copy'}>
        <IconButton size="small" onClick={copy} aria-label="copy command"><FileCopyOutlinedIcon fontSize="small" /></IconButton>
      </Tooltip>
    </Box>
  );
}

function InputChip({ input: i }: { input: McpInput }) {
  const title = [
    i.required ? 'required' : 'optional',
    i.default !== null && i.default !== undefined ? `default ${JSON.stringify(i.default)}` : null,
    i.options ? `one of: ${i.options.join(', ')}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <Tooltip title={title}>
      <Chip size="small" variant={i.required ? 'default' : 'outlined'} style={{ margin: 2, height: 20, fontSize: 11 }}
        label={`${i.name}${i.required ? '' : '?'}: ${i.options ? i.options.slice(0, 3).join('|') + (i.options.length > 3 ? '|…' : '') : i.type}`} />
    </Tooltip>
  );
}

function UsageTiles({ usage, error }: { usage: McpUsage | null; error: string | null }) {
  const c = useStyles();
  if (!usage) {
    return <Paper variant="outlined" style={{ padding: 12 }}><Warn>Usage is not available: {error ?? 'Langfuse is not configured'}. The tools still work.</Warn></Paper>;
  }
  return (
    <>
      <Grid container spacing={2}>
        <Grid item xs={6} md={3}><Tile label="Tool calls" value={usage.calls} hint="every call is a Langfuse trace" /></Grid>
        <Grid item xs={6} md={3}><Tile label="Claude Code sessions" value={usage.sessions} /></Grid>
        <Grid item xs={6} md={3}><Tile label="Developers" value={usage.users} /></Grid>
        <Grid item xs={6} md={3}>
          <Tile label="Failed" value={usage.errors} color={usage.errors ? '#cf222e' : undefined}
            hint={usage.calls ? `${Math.round((usage.errors / usage.calls) * 100)}% of calls` : undefined} />
        </Grid>
      </Grid>
      <Box className={c.row} style={{ marginTop: 12 }}>
        <Button size="small" variant="outlined" color="primary" href={`${usage.url}/traces`} target="_blank" rel="noopener"
          endIcon={<OpenInNewIcon fontSize="small" />}>Open traces in Langfuse</Button>
        <Typography variant="caption" className={c.muted}>
          Environment <code>{usage.environment}</code>, tag <code>mcp</code>. Each Claude Code session is one Langfuse session.
        </Typography>
      </Box>
    </>
  );
}

function RecentCalls({ usage }: { usage: McpUsage }) {
  const c = useStyles();
  if (!usage.recent.length) return null;
  return (
    <Paper variant="outlined" style={{ marginTop: 16 }}>
      <Box p={2} pb={0}><Typography variant="h6">Latest calls</Typography></Box>
      <Table size="small">
        <TableHead><TableRow>
          <TableCell>When</TableCell><TableCell>Tool</TableCell><TableCell>Asked</TableCell><TableCell>Who</TableCell>
          <TableCell align="right">Time</TableCell><TableCell>Result</TableCell><TableCell />
        </TableRow></TableHead>
        <TableBody>
          {usage.recent.map((r, i) => (
            <TableRow key={`${r.at}-${i}`}>
              <TableCell style={{ whiteSpace: 'nowrap' }}>{new Date(r.at).toLocaleString()}</TableCell>
              <TableCell className={c.mono}>{r.tool}</TableCell>
              <TableCell className={c.mono} style={{ maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {asked(r.input)}
              </TableCell>
              <TableCell>{r.user ?? ''}</TableCell>
              <TableCell align="right">{ms(r.ms)}</TableCell>
              <TableCell>
                {r.ok ? <Chip size="small" label="ok" style={{ background: '#1f883d', color: '#fff', height: 20 }} />
                  : <Tooltip title={r.error ?? ''}><Chip size="small" label="failed" style={{ background: '#cf222e', color: '#fff', height: 20 }} /></Tooltip>}
              </TableCell>
              <TableCell>{r.url && <Link href={r.url} target="_blank" rel="noopener">trace</Link>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Paper>
  );
}

const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);

function asked(input: unknown): string {
  let v = input;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return v as string; }
  }
  if (v && typeof v === 'object') {
    return Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== null && x !== undefined)
      .map(([k, x]) => `${k}=${typeof x === 'string' ? x : JSON.stringify(x)}`).join('  ');
  }
  return String(v ?? '');
}
