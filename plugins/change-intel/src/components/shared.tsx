import { ReactNode } from 'react';
import { Box, Chip, Link, Paper, Tooltip, Typography, makeStyles } from '@material-ui/core';
import WarningIcon from '@material-ui/icons/Warning';
import { Alert } from '@material-ui/lab';
import { Level, useAccess } from '../api';

export const useStyles = makeStyles(theme => ({
  tile: { padding: theme.spacing(1.5, 2), height: '100%' },
  tileValue: { fontSize: 26, fontWeight: 600, lineHeight: 1.2 },
  tileLabel: { color: theme.palette.text.secondary, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.4 },
  mono: { fontFamily: 'monospace', fontSize: 12 },
  section: { marginTop: theme.spacing(2) },
  muted: { color: theme.palette.text.secondary },
  row: { display: 'flex', alignItems: 'center', gap: theme.spacing(1), flexWrap: 'wrap' },
  why: { color: theme.palette.text.secondary, fontSize: 12, marginTop: 2 },
}));

const LEVEL_COLORS: Record<string, string> = { HIGH: '#cf222e', MEDIUM: '#bf8700', LOW: '#6e7781' };

export function LevelChip({ level, label }: { level?: Level | null; label?: string }) {
  if (!level) return null;
  return (
    <Chip size="small" label={label ?? level}
      style={{ backgroundColor: LEVEL_COLORS[level], color: '#fff', fontWeight: 600, height: 20, fontSize: 11 }} />
  );
}

const STATE_COLORS: Record<string, string> = {
  running: '#0969da', awaiting_approval: '#8250df', approved: '#1f883d', rejected: '#6e7781', failed: '#cf222e',
  done: '#1f883d', pending: '#8c959f', phase2: '#8c959f', locked: '#8c959f',
  implementing: '#0969da', testing: '#0969da', repairing: '#bf8700', needs_review: '#bf3989', pr_created: '#1f883d',
  ready: '#8250df', started: '#0969da', awaiting_answers: '#bf8700', paused_limit: '#bf8700',
  approved_doc: '#1f883d', draft: '#8c959f', waiting: '#bf8700', 'open-issues': '#cf222e',
};
export function StateChip({ state }: { state: string }) {
  const label = state === 'phase2' ? 'phase 2' : state.replace(/_/g, ' ');
  return <Chip size="small" label={label} style={{ backgroundColor: STATE_COLORS[state] ?? '#8c959f', color: '#fff', height: 20, fontSize: 11 }} />;
}

export function Tile({ label, value, hint, color, children }: { label: string; value: ReactNode; hint?: string; color?: string; children?: ReactNode }) {
  const c = useStyles();
  return (
    <Paper variant="outlined" className={c.tile}>
      <Typography className={c.tileLabel}>{label}</Typography>
      <Typography className={c.tileValue} style={color ? { color } : undefined}>{value}</Typography>
      {hint && <Typography variant="caption" className={c.muted}>{hint}</Typography>}
      {children}
    </Paper>
  );
}

export function FileLink({ url, file, line }: { url?: string | null; file?: string | null; line?: number | null }) {
  const c = useStyles();
  if (!file) return null;
  const label = `${file.split('/').slice(-1)[0]}${line ? `:${line}` : ''}`;
  return url ? (
    <Tooltip title={file}><Link href={url} target="_blank" rel="noopener" className={c.mono}>{label}</Link></Tooltip>
  ) : <span className={c.mono}>{label}</span>;
}

export function Warn({ children }: { children: ReactNode }) {
  return (
    <Box display="flex" alignItems="flex-start" style={{ gap: 6 }} my={0.5}>
      <WarningIcon style={{ fontSize: 16, color: '#bf8700', marginTop: 2 }} />
      <Typography variant="body2">{children}</Typography>
    </Box>
  );
}

export function blobUrl(repoUrl: string | undefined, commit: string | undefined, file: string, line?: number | null) {
  if (!repoUrl) return null;
  return `${repoUrl}/blob/${commit ?? 'main'}/${file}${line ? `#L${line}` : ''}`;
}

/** Display name for a node id when only the id is known. */
export function nodeName(id: string) {
  if (id.startsWith('new:')) return `+ ${id.slice(4)}`;
  const m = id.match(/#(.+)$/);
  if (m) return `${id.split('#')[0].split('.').pop()}.${m[1]}`;
  if (id.startsWith('endpoint:')) return id.split(':').slice(2).join(':');
  return id.split(/[/:]/).pop()!.split('.').pop()!;
}

export const COVERAGE_COLORS: Record<string, string> = {
  direct: '#1f883d', 'via-endpoint': '#4ac26b', indirect: '#a2d9a7', 'mocked-only': '#bf8700', none: '#cf222e',
};

export function CoverageBar({ coverage }: { coverage: Record<string, number> }) {
  const order = ['direct', 'via-endpoint', 'indirect', 'mocked-only', 'none'];
  const total = order.reduce((s, k) => s + (coverage[k] ?? 0), 0);
  if (!total) return <Typography variant="caption" color="textSecondary">no testable methods</Typography>;
  return (
    <Tooltip title={order.filter(k => coverage[k]).map(k => `${k}: ${coverage[k]}`).join(' · ')}>
      <Box display="flex" height={8} width={140} borderRadius={4} overflow="hidden">
        {order.map(k => coverage[k] ? <Box key={k} style={{ width: `${(100 * coverage[k]) / total}%`, background: COVERAGE_COLORS[k] }} /> : null)}
      </Box>
    </Tooltip>
  );
}

/** Who you are and why you cannot act, shown when access is enforced and you lack write access. */
export function AccessBanner() {
  const access = useAccess();
  if (!access || access.canAct || !access.enforced) return null;
  return (
    <Box mb={2}>
      <Alert severity="info">
        <strong>Read-only.</strong> {access.reason}{' '}
        {!access.githubLogin && <>Sign out (Settings) and sign in with GitHub.</>}
      </Alert>
    </Box>
  );
}
