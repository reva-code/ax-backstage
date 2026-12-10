import { useState } from 'react';
import { Box, Button, Chip, Paper, Tab, Tabs, TextField, Typography } from '@material-ui/core';
import { MarkdownContent } from '@backstage/core-components';
import { Run, useAction } from '../api';
import { Warn, useStyles } from './shared';
import { RunBudgetPanel } from './CostPanels';

const DOC_ORDER = ['ticket', 'validation', 'functional-spec', 'technical-design', 'test-strategy', 'code-review', 'test-report'];
const ROLE: Record<string, string> = {
  ticket: 'Azure DevOps', validation: 'Validation agent', 'functional-spec': 'Analyst', 'technical-design': 'Architect',
  'test-strategy': 'QA', 'code-review': 'Code Reviewer', 'test-report': 'Debug loop',
};
const STATUS_COLORS: Record<string, string> = {
  approved: '#1f883d', received: '#0969da', rejected: '#cf222e', 'open-issues': '#cf222e', draft: '#8c959f', waiting: '#bf8700',
};

export function DocStatus({ status }: { status?: string }) {
  if (!status) return null;
  return <Chip size="small" label={status} style={{ height: 18, color: '#fff', background: STATUS_COLORS[status] ?? '#8c959f' }} />;
}

/** Shown while the Validation agent waits for the requester's answers. */
export function QuestionsPanel({ run, onDone }: { run: Run; onDone: () => void }) {
  const c = useStyles();
  const { run: act, busy } = useAction();
  const qs = run.validation?.questions ?? [];
  const [answers, setAnswers] = useState<Record<string, string>>({});
  if (run.state !== 'awaiting_answers') return null;
  const required = new Set(run.pause_for_answers ?? []);
  const ready = [...required].every(id => (answers[id] ?? '').trim());
  return (
    <Paper variant="outlined" style={{ padding: 16, marginBottom: 16, borderColor: '#bf8700' }}>
      <Typography variant="h6">The Validation agent has questions before it can continue</Typography>
      <Typography variant="body2" className={c.muted}>
        Answer the blocking ones (the others are optional). The same agent session resumes with your answers.
      </Typography>
      {qs.map(q => (
        <Box key={q.id} mt={2}>
          <Box className={c.row}>
            <Typography variant="subtitle2">{q.id}. {q.question}</Typography>
            {q.blocking && <Chip size="small" label="blocking" style={{ height: 18, background: '#bf8700', color: '#fff' }} />}
          </Box>
          <TextField fullWidth multiline minRows={1} variant="outlined" size="small" style={{ marginTop: 6 }}
            value={answers[q.id] ?? ''} onChange={e => setAnswers({ ...answers, [q.id]: e.target.value })} />
        </Box>
      ))}
      {(run.validation?.assumptions ?? []).length > 0 && (
        <Box mt={2}>
          <Typography variant="overline">Assumptions it will build on</Typography>
          {run.validation!.assumptions.map(a => <Typography key={a} variant="body2">• {a}</Typography>)}
        </Box>
      )}
      <Button variant="contained" color="primary" style={{ marginTop: 12 }} disabled={busy || !ready}
        onClick={async () => {
          const filled = Object.fromEntries(Object.entries(answers).filter(([, v]) => v.trim()));
          if (await act(`/runs/${run.id}/answers`, { answers: filled }, 'Answers sent; the agent continues')) onDone();
        }}>
        Send answers and continue
      </Button>
    </Paper>
  );
}

/** Shown when the run stopped at the Claude usage limit: everything so far is kept; resume continues the session. */
export function LimitPanel({ run, onDone }: { run: Run; onDone: () => void }) {
  const c = useStyles();
  const { run: act, busy } = useAction();
  if (run.state !== 'paused_limit') return null;
  const budget = run.limit_kind === 'budget';
  return (
    <Paper variant="outlined" style={{ padding: 16, marginBottom: 16, borderColor: '#bf8700' }}>
      <Typography variant="h6">{budget ? "Paused: this run's LiteLLM budget is used up" : 'Paused: Claude usage limit reached'}</Typography>
      <Typography variant="body2">{run.limit_message}</Typography>
      {budget && <Box style={{ marginTop: 12 }}><RunBudgetPanel runId={run.id} /></Box>}
      <Typography variant="body2" className={c.muted} style={{ marginTop: 4 }}>
        {budget
          ? 'Everything recorded so far is kept. Raise the limit on this run\'s key in LiteLLM, wait about a minute, then resume: the same agent session continues from the first unfinished step.'
          : 'Everything recorded so far is kept. After the limit resets, resume: the same agent session continues from the first unfinished step.'}
      </Typography>
      <Button variant="contained" color="primary" style={{ marginTop: 12 }} disabled={busy}
        onClick={async () => { if (await act(`/runs/${run.id}/resume`, {}, 'Resumed')) onDone(); }}>
        Resume analysis
      </Button>
    </Paper>
  );
}

/** The BMAD hand-off documents with their review rounds. */
export function DocumentsPanel({ run }: { run: Run }) {
  const c = useStyles();
  const docs = DOC_ORDER.map(n => run.artifacts?.[n]).filter(Boolean) as NonNullable<Run['artifacts']>[string][];
  const [sel, setSel] = useState(0);
  if (!docs.length) return <Typography className={c.muted}>No documents yet. They appear as each agent hands over its work.</Typography>;
  const doc = docs[Math.min(sel, docs.length - 1)];
  return (
    <Box display="flex" style={{ gap: 16 }}>
      <Tabs orientation="vertical" value={Math.min(sel, docs.length - 1)} onChange={(_, v) => setSel(v)} style={{ minWidth: 220 }}>
        {docs.map(d => (
          <Tab key={d.name} style={{ alignItems: 'flex-start', textAlign: 'left' }} label={
            <Box>
              <Typography variant="body2" style={{ fontWeight: 600 }}>{d.title}</Typography>
              <Box className={c.row}><Typography variant="caption" className={c.muted}>{ROLE[d.name]}</Typography><DocStatus status={d.status} /></Box>
            </Box>} />
        ))}
      </Tabs>
      <Box flex={1} minWidth={0}>
        <MarkdownContent content={doc.content} />
        {doc.reviews.length > 0 && (
          <Paper variant="outlined" style={{ padding: 12, marginTop: 12 }}>
            <Typography variant="overline">Adversarial review</Typography>
            {doc.reviews.map(r => (
              <Box key={r.round} mt={0.5}>
                <Box className={c.row}>
                  <Typography variant="body2" style={{ fontWeight: 600 }}>Round {r.round}</Typography>
                  <DocStatus status={r.verdict === 'APPROVED' ? 'approved' : 'rejected'} />
                </Box>
                {r.issues.map(i => <Warn key={i}>{i}</Warn>)}
              </Box>
            ))}
            {doc.status === 'open-issues' && <Typography variant="caption" className={c.muted}>Rejected twice: these issues go to the human approver.</Typography>}
          </Paper>
        )}
      </Box>
    </Box>
  );
}
