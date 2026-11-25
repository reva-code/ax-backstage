import { Box, Button, Divider, Link, Typography } from '@material-ui/core';
import { Progress } from '@backstage/core-components';
import { NodeDetail, VizNode, useResource } from '../api';
import { COVERAGE_COLORS, FileLink, LevelChip, Warn, useStyles } from './shared';

const EDGE_TITLES: Record<string, string> = {
  CALLS: 'Calls', TESTS: 'Tested by', MOCKS: 'Mocked by', INJECTS: 'Injects', HTTP_CALLS: 'HTTP calls',
  EXPOSES: 'Exposes', USES_TYPE: 'Uses type', PERSISTS: 'Persists', MAPS_TO: 'Maps to table', PUBLISHES: 'Publishes',
  RETURNS: 'Returns', ACCEPTS: 'Accepts', IMPLEMENTS: 'Implements', EXTENDS: 'Extends', IMPORTS: 'Imports',
  RELATES_TO: 'JPA relation', READS_CONFIG: 'Reads config', INTEGRATES_WITH: 'Integrates with',
  LISTENS_TO: 'Listens to', DELIVERED_TO: 'Delivered to', DEPENDS_ON: 'Depends on', CALLS_SERVICE: 'Calls service',
  POINTS_TO: 'Points to', DEFINES: 'Defines', ALTERS: 'Alters',
};

function Relations({ title, groups }: { title: string; groups: NodeDetail['outgoing'] }) {
  const c = useStyles();
  const keys = Object.keys(groups).filter(k => k !== 'IMPORTS');
  if (!keys.length) return null;
  return (
    <Box mt={1.5}>
      <Typography variant="overline">{title}</Typography>
      {keys.map(k => (
        <Box key={k} mb={0.75}>
          <Typography variant="caption" className={c.muted}>{EDGE_TITLES[k] ?? k} ({groups[k].length})</Typography>
          {groups[k].slice(0, 8).map(r => (
            <Typography key={r.id} variant="body2" className={c.mono} title={`${r.derivation} · confidence ${r.confidence}`}>
              {r.name}{r.derivation === 'name-heuristic' || r.confidence < 0.7 ? ' ?' : ''}
            </Typography>
          ))}
          {groups[k].length > 8 && <Typography variant="caption" className={c.muted}>+{groups[k].length - 8} more</Typography>}
        </Box>
      ))}
    </Box>
  );
}

export function NodeDetails({ node, onExpand }: { node: VizNode; onExpand?: (id: string) => void }) {
  const c = useStyles();
  const real = !node.id.startsWith('new:') && !node.id.startsWith('ticket:');
  const { value: d, loading, error } = useResource<NodeDetail>(real ? `/graph/node?id=${encodeURIComponent(node.id)}` : null);
  return (
    <Box p={2} width={380}>
      <Typography variant="overline" className={c.muted}>{node.kind}{node.stereotype ? ` · ${node.stereotype}` : ''}</Typography>
      <Typography variant="h6" style={{ wordBreak: 'break-word' }}>{node.label}</Typography>
      <Box className={c.row} mt={0.5}>
        {node.status === 'modified' && <LevelChip level="HIGH" label={`changes (${node.change ?? 'modify'})`} />}
        {node.status === 'new' && <LevelChip level="LOW" label="new" />}
        {node.status === 'impacted' && <LevelChip level={node.level} label={`${node.level} impact`} />}
        {node.module && <Typography variant="caption" className={c.muted}>{node.module}</Typography>}
      </Box>
      {node.file && <Box mt={1}><FileLink url={d?.url ?? node.url} file={node.file} line={node.line} /></Box>}
      {node.explanation && (
        <Box mt={1.5}>
          <Typography variant="overline">Why it is here</Typography>
          <Typography variant="body2">{node.explanation}</Typography>
        </Box>
      )}
      {node.seed_reasons?.map(r => <Typography key={r} variant="body2" style={{ marginTop: 4 }}>• {r}</Typography>)}
      {node.signature && <Typography className={c.mono} style={{ marginTop: 8 }}>{node.signature}</Typography>}
      {!!node.untested && (
        <Box mt={1.5}>
          <Warn>{node.untested} affected method(s) without a direct test</Warn>
          {node.untested_methods?.map(m => <Typography key={m} className={c.mono}>{m}</Typography>)}
        </Box>
      )}
      {loading && real && <Progress />}
      {error && <Typography color="error" variant="body2">{error.message}</Typography>}
      {d && (
        <>
          {d.coverage && (
            <Box mt={1.5}>
              <Typography variant="overline">Test coverage</Typography>
              <Typography variant="body2" style={{ color: COVERAGE_COLORS[d.coverage.status] }}>{d.coverage.status}</Typography>
              {d.coverage.tests.slice(0, 5).map(t => <Typography key={t} className={c.mono}>{t.split('#').pop()}</Typography>)}
            </Box>
          )}
          {d.children.filter(ch => ch.kind === 'method').length > 0 && (
            <Box mt={1.5}>
              <Typography variant="overline">Methods</Typography>
              {d.children.filter(ch => ch.kind === 'method').slice(0, 25).map(ch => (
                <Box key={ch.id} display="flex" justifyContent="space-between">
                  <Typography className={c.mono}>{ch.name.split('.').pop()}</Typography>
                  <Typography variant="caption" style={{ color: COVERAGE_COLORS[ch.coverage ?? 'none'] }}>{ch.coverage}</Typography>
                </Box>
              ))}
            </Box>
          )}
          <Relations title="Depends on" groups={d.outgoing} />
          <Relations title="Dependents" groups={d.incoming} />
          {d.commits.length > 0 && (
            <Box mt={1.5}>
              <Typography variant="overline">Recent commits</Typography>
              {d.commits.slice(0, 4).map(cm => (
                <Typography key={cm.id} variant="body2"><Link href={cm.url} target="_blank" rel="noopener">{cm.name}</Link></Typography>
              ))}
            </Box>
          )}
          {onExpand && (
            <>
              <Divider style={{ margin: '12px 0' }} />
              <Button size="small" variant="outlined" onClick={() => onExpand(node.id)}>Expand neighbours in graph</Button>
            </>
          )}
        </>
      )}
    </Box>
  );
}
