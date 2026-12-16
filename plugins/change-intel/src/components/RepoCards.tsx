import { useEffect, useState } from 'react';
import { Avatar, Box, Chip, Grid, Link, List, ListItem, ListItemText, Typography } from '@material-ui/core';
import { InfoCard, Progress, WarningPanel } from '@backstage/core-components';
import { useApi } from '@backstage/frontend-plugin-api';
import { Entity, stringifyEntityRef } from '@backstage/catalog-model';
import { EntityRefLink, catalogApiRef, useEntity } from '@backstage/plugin-catalog-react';
import { RepoOverview, Run, useAccess, useResource } from '../api';
import { StateChip, Tile, useStyles } from './shared';

export const GITHUB_SLUG = 'github.com/project-slug';
export const CHANGE_INTEL_ROLE = 'change-intel/role';

/** Shape of GET /github/repos/:owner/:repo on the change-intel backend. */
type RepoSummary = {
  slug: string; fetchedAt: string;
  repo: { name: string; description: string | null; url: string; private: boolean; defaultBranch: string;
    language: string | null; stars: number; forks: number; openIssues: number; pushedAt: string; sizeKb: number };
  languages: { name: string; percent: number }[] | null;
  commits: { sha: string; message: string; author: string; date: string; url: string }[] | null;
  pulls: { number: number; title: string; author: string; createdAt: string; draft: boolean; url: string }[] | null;
  ci: { total: number; runs: { name: string; branch: string; status: string; conclusion: string | null; createdAt: string; url: string }[] } | null;
  access: { login: string; role: string; url: string }[] | null;
  unavailable: Record<string, string>;
  rateLimitRemaining: number | null;
};

export function ago(iso: string | number | undefined): string {
  if (!iso) return '';
  const t = typeof iso === 'number' ? iso * 1000 : Date.parse(iso);
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

const CI_COLORS: Record<string, string> = { success: '#1f883d', failure: '#cf222e', cancelled: '#6e7781', skipped: '#8c959f' };

function CiChip({ status, conclusion }: { status: string; conclusion: string | null }) {
  const label = status === 'completed' ? conclusion ?? 'done' : status.replace(/_/g, ' ');
  return <Chip size="small" label={label} style={{ backgroundColor: CI_COLORS[label] ?? '#0969da', color: '#fff', height: 20, fontSize: 11 }} />;
}

function Unavailable({ why }: { why?: string }) {
  const c = useStyles();
  return <Typography variant="body2" className={c.muted}>Not available: {why ?? 'unknown'}</Typography>;
}

/** The signed-in user's own access, when Change Intelligence checks access against this repository. */
function YourAccess({ slug }: { slug: string }) {
  const c = useStyles();
  const access = useAccess();
  if (!access?.enforced || access.repo?.toLowerCase() !== slug.toLowerCase()) return null;
  return (
    <Typography variant="body2" style={{ marginTop: 8 }}>
      <strong>You:</strong> {access.githubLogin ?? 'guest (not signed in with GitHub)'}
      {access.permission && <> · {access.permission}</>}
      {' · '}<span className={c.muted}>{access.canAct ? 'can start runs and approve in Change Intelligence' : 'read-only in Change Intelligence'}</span>
    </Typography>
  );
}

/** Live GitHub facts for a repository entity: activity, open pull requests, CI and who has access. */
export function GitHubRepoCard() {
  const c = useStyles();
  const { entity } = useEntity();
  const slug = entity.metadata.annotations?.[GITHUB_SLUG] ?? '';
  const { value: s, error, loading } = useResource<RepoSummary>(slug ? `/github/repos/${slug}` : null, { pollMs: 60_000 });
  if (error) return <WarningPanel title="GitHub data unavailable" message={error.message} />;
  if (loading || !s) return <InfoCard title="GitHub (live)"><Progress /></InfoCard>;
  const r = s.repo;
  return (
    <InfoCard title="GitHub (live)" subheader={`${r.name} · ${r.private ? 'private' : 'public'} · updated ${ago(s.fetchedAt)}`}
      deepLink={{ title: 'Open on GitHub', link: r.url }}>
      <Grid container spacing={2}>
        <Grid item xs={6} md={3}><Tile label="Last push" value={ago(r.pushedAt)} hint={`to ${r.defaultBranch} or a branch`} /></Grid>
        <Grid item xs={6} md={3}><Tile label="Open pull requests" value={s.pulls ? s.pulls.length : '–'} /></Grid>
        <Grid item xs={6} md={3}><Tile label="CI runs" value={s.ci ? s.ci.total : '–'} hint={s.ci?.total === 0 ? 'no GitHub Actions workflows' : undefined} /></Grid>
        <Grid item xs={6} md={3}><Tile label="Languages" value={r.language ?? '–'}
          hint={s.languages?.slice(0, 3).map(l => `${l.name} ${l.percent}%`).join(' · ')} /></Grid>
      </Grid>

      <Grid container spacing={2} className={c.section}>
        <Grid item xs={12} md={6}>
          <Typography variant="overline">Recent commits</Typography>
          {s.commits ? (
            <List dense disablePadding>
              {s.commits.map(cm => (
                <ListItem key={cm.sha} disableGutters>
                  <ListItemText primary={<Link href={cm.url} target="_blank" rel="noopener">{cm.message}</Link>}
                    secondary={<><span className={c.mono}>{cm.sha}</span> · {cm.author} · {ago(cm.date)}</>} />
                </ListItem>
              ))}
            </List>
          ) : <Unavailable why={s.unavailable.commits} />}
        </Grid>
        <Grid item xs={12} md={6}>
          <Typography variant="overline">Open pull requests</Typography>
          {s.pulls ? (s.pulls.length ? (
            <List dense disablePadding>
              {s.pulls.map(p => (
                <ListItem key={p.number} disableGutters>
                  <ListItemText primary={<Link href={p.url} target="_blank" rel="noopener">#{p.number} {p.title}</Link>}
                    secondary={`${p.author} · opened ${ago(p.createdAt)}${p.draft ? ' · draft' : ''}`} />
                </ListItem>
              ))}
            </List>
          ) : <Typography variant="body2" className={c.muted}>none</Typography>) : <Unavailable why={s.unavailable.pulls} />}
        </Grid>
        <Grid item xs={12} md={6}>
          <Typography variant="overline">Latest CI runs</Typography>
          {s.ci ? (s.ci.runs.length ? (
            <List dense disablePadding>
              {s.ci.runs.map(w => (
                <ListItem key={w.url} disableGutters>
                  <ListItemText
                    primary={<Box className={c.row}><CiChip status={w.status} conclusion={w.conclusion} />
                      <Link href={w.url} target="_blank" rel="noopener">{w.name}</Link></Box>}
                    secondary={`${w.branch} · ${ago(w.createdAt)}`} />
                </ListItem>
              ))}
            </List>
          ) : <Typography variant="body2" className={c.muted}>no workflow runs</Typography>) : <Unavailable why={s.unavailable.ci} />}
        </Grid>
        <Grid item xs={12} md={6}>
          <Typography variant="overline">Who has access</Typography>
          {s.access ? (
            <Box className={c.row} mt={0.5}>
              {s.access.map(u => (
                <Chip key={u.login} size="small" variant="outlined" component="a" href={u.url} target="_blank" clickable
                  avatar={<Avatar alt={u.login} src={`https://github.com/${u.login}.png?size=40`} />}
                  label={`${u.login} · ${u.role}`} />
              ))}
            </Box>
          ) : <Unavailable why={s.unavailable.access} />}
          <YourAccess slug={slug} />
          <Typography variant="caption" component="div" className={c.muted} style={{ marginTop: 8 }}>
            People who can push here can also edit this page: its description, owner and links come from the
            repository's <span className={c.mono}>catalog-info.yaml</span> (Edit button above).
          </Typography>
        </Grid>
      </Grid>
    </InfoCard>
  );
}

/** Change Intelligence for a repository: what the engine knows about the indexed repository, or the engine's
 * own status on the engine's repository. */
export function ChangeIntelRepoCard() {
  const c = useStyles();
  const { entity } = useEntity();
  const role = entity.metadata.annotations?.[CHANGE_INTEL_ROLE];
  const { value: runs, error: runsError } = useResource<Run[]>('/runs', { pollMs: 30_000 });
  const { value: repo, error } = useResource<RepoOverview>('/repo', { pollMs: 60_000 });
  const recent = (runs ?? []).slice(0, 5);
  const runList = (
    <>
      <Typography variant="overline">Latest ticket runs</Typography>
      {runsError ? <Typography variant="body2" className={c.muted}>{runsError.message}</Typography> : recent.length ? (
        <List dense disablePadding>
          {recent.map(r => (
            <ListItem key={r.id} disableGutters>
              <ListItemText
                primary={<Box className={c.row}><StateChip state={r.state} />
                  <Link href={`/change-intel?run=${r.id}`}>#{r.ticket_id} {r.title ?? ''}</Link></Box>}
                secondary={`run ${r.id} · ${ago(r.created_at)}`} />
            </ListItem>
          ))}
        </List>
      ) : <Typography variant="body2" className={c.muted}>no runs yet</Typography>}
    </>
  );

  if (role === 'engine') {
    return (
      <InfoCard title="Change Intelligence engine" subheader="This repository is the engine"
        deepLink={{ title: 'Open Change Intelligence', link: '/change-intel' }}>
        <Grid container spacing={2}>
          <Grid item xs={6} md={4}><Tile label="Engine" value={error && !repo ? 'unreachable' : repo ? 'up' : '…'}
            color={error && !repo ? '#cf222e' : '#1f883d'} hint={error && !repo ? error.message : 'http://localhost:8790'} /></Grid>
          <Grid item xs={6} md={4}><Tile label="Indexes" value={repo?.slug.split('/').pop() ?? '–'} hint={repo ? `graph @ ${repo.snapshot.commit_sha.slice(0, 8)}` : undefined} /></Grid>
          <Grid item xs={6} md={4}><Tile label="Runs" value={runs ? runs.length : '–'} hint="most recent 50" /></Grid>
        </Grid>
        <Box className={c.section}>{runList}</Box>
      </InfoCard>
    );
  }

  if (error) return <WarningPanel title="Change Intelligence unavailable" message={error.message} />;
  if (!repo) return <InfoCard title="Change Intelligence"><Progress /></InfoCard>;
  // a method counts as tested when a test reaches it directly, through its endpoint, or indirectly (not mocked-only)
  const TESTED = ['direct', 'via-endpoint', 'indirect'];
  const covered = repo.modules.reduce((a, m) => a + TESTED.reduce((x, k) => x + (m.coverage[k] ?? 0), 0), 0);
  const methods = repo.modules.reduce((a, m) => a + Object.values(m.coverage).reduce((x, y) => x + y, 0), 0);
  return (
    <InfoCard title="Change Intelligence" subheader={`Code graph of ${repo.slug}`}
      deepLink={{ title: 'Open Change Intelligence', link: '/change-intel' }}>
      <Grid container spacing={2}>
        <Grid item xs={6} md={3}><Tile label="Indexed commit" value={<span className={c.mono}>{repo.snapshot.commit_sha.slice(0, 8)}</span>}
          hint={`indexed ${ago(repo.snapshot.created_at)}`} /></Grid>
        <Grid item xs={6} md={3}><Tile label="Graph" value={repo.stats.nodes} hint={`nodes · ${repo.stats.edges} edges`} /></Grid>
        <Grid item xs={6} md={3}><Tile label="Modules" value={repo.modules.length} hint={`${repo.contract_warnings.length} contract warnings`} /></Grid>
        <Grid item xs={6} md={3}><Tile label="Methods with tests" value={methods ? `${Math.round((covered / methods) * 100)}%` : '–'}
          hint={`${covered} of ${methods} public methods`} /></Grid>
      </Grid>
      <Box className={c.section}>{runList}</Box>
    </InfoCard>
  );
}

/** The catalog entities that point to this repository with dependsOn: what is built from it. */
export function BuiltFromRepoCard() {
  const c = useStyles();
  const { entity } = useEntity();
  const catalogApi = useApi(catalogApiRef);
  const [items, setItems] = useState<Entity[] | undefined>();
  const [error, setError] = useState<Error | undefined>();
  const ref = stringifyEntityRef(entity);
  useEffect(() => {
    catalogApi.getEntities({ filter: { 'relations.dependsOn': ref } })
      .then(r => setItems(r.items.sort((a, b) => a.metadata.name.localeCompare(b.metadata.name))), setError);
  }, [catalogApi, ref]);
  if (error) return <WarningPanel title="Could not read the catalog" message={error.message} />;
  return (
    <InfoCard title="Built from this repository" subheader={items ? `${items.length} catalog entities` : undefined}>
      {!items ? <Progress /> : items.length ? (
        <List dense disablePadding>
          {items.map(e => (
            <ListItem key={stringifyEntityRef(e)} disableGutters>
              <ListItemText primary={<EntityRefLink entityRef={e} />}
                secondary={[e.spec?.type, e.spec?.lifecycle, e.metadata.description].filter(Boolean).join(' · ')} />
            </ListItem>
          ))}
        </List>
      ) : <Typography variant="body2" className={c.muted}>Nothing in the catalog points to this repository yet.</Typography>}
    </InfoCard>
  );
}
