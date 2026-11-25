import { Box, Grid, Link, Paper, Typography } from '@material-ui/core';
import { Progress, WarningPanel } from '@backstage/core-components';
import { useEntity } from '@backstage/plugin-catalog-react';
import { RepoOverview, useResource } from '../api';
import { CoverageBar, Tile, Warn, useStyles } from './shared';

/** Module card on a catalog component: structure, coverage, baseline, contract warnings. */
export function EntityChangeIntelContent() {
  const c = useStyles();
  const { entity } = useEntity();
  const module = entity.metadata.annotations?.['change-intel/module'];
  const { value: repo, error, loading } = useResource<RepoOverview>('/repo');
  if (error) return <WarningPanel title="Change Intelligence unavailable" message={error.message} />;
  if (loading || !repo) return <Progress />;
  const m = repo.modules.find(x => x.name === module);
  if (!m) return <WarningPanel title={`Module ${module} is not in the graph`} />;
  const deps = repo.module_edges.filter(e => e.src === m.id && e.kind === 'CALLS_SERVICE');
  const callers = repo.module_edges.filter(e => e.dst === m.id && e.kind === 'CALLS_SERVICE');
  const warnings = repo.contract_warnings.filter(w => w.src.includes(`:${module}/`) || w.dst === m.id);
  return (
    <Box>
      <Grid container spacing={2}>
        <Grid item xs={6} md={2}><Tile label="Endpoints" value={m.attrs.endpoints} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Classes" value={m.attrs.classes} /></Grid>
        <Grid item xs={6} md={2}><Tile label="Test classes" value={m.attrs.test_classes} color={m.attrs.test_classes ? undefined : '#cf222e'} /></Grid>
        <Grid item xs={6} md={3}><Tile label="Method coverage" value=""><CoverageBar coverage={m.coverage} /></Tile></Grid>
        <Grid item xs={6} md={3}><Tile label="Baseline" value={m.baseline ? `${m.baseline.passed}/${m.baseline.total}` : 'not run'} hint={m.baseline ? 'tests passing at the indexed commit' : undefined} /></Grid>
      </Grid>
      <Paper variant="outlined" className={c.section} style={{ padding: 12 }}>
        <Typography variant="overline">Calls over HTTP</Typography>
        {deps.length ? deps.map(d => <Typography key={d.dst} variant="body2">{d.dst.replace('module:', '')} <span className={c.muted}>{(d.attrs.paths ?? []).join(', ')}</span></Typography>) : <Typography variant="body2" className={c.muted}>none</Typography>}
        <Typography variant="overline" component="div" style={{ marginTop: 8 }}>Called by</Typography>
        {callers.length ? callers.map(d => <Typography key={d.src} variant="body2">{d.src.replace('module:', '')}</Typography>) : <Typography variant="body2" className={c.muted}>none</Typography>}
        {warnings.map(w => <Warn key={w.src}>{w.src_name} calls {w.path.join(', ')} with no matching endpoint on {w.dst_name}</Warn>)}
        <Box mt={1}><Link href="/change-intel?tab=2">Open "What if I change…" for this module</Link></Box>
      </Paper>
    </Box>
  );
}
