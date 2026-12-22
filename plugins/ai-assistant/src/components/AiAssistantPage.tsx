import { KeyboardEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Content, Header, Link, MarkdownContent, Page } from '@backstage/core-components';
import {
  Accordion, AccordionDetails, AccordionSummary, Box, Button, Chip, CircularProgress, makeStyles, Paper, TextField,
  Tooltip, Typography,
} from '@material-ui/core';
import { Alert } from '@material-ui/lab';
import ExpandMoreIcon from '@material-ui/icons/ExpandMore';
import SendIcon from '@material-ui/icons/Send';
import AddCommentIcon from '@material-ui/icons/AddComment';
import {
  Answer, historyOf, loadConversation, Me, newConversationId, saveConversation, Status, Turn, useAssistantFetch,
} from '../api';

const EXAMPLES = [
  'Where is the code that pauses a product, and is it tested?',
  'What was planned for ticket 14?',
  'Which team owns the product inventory service?',
  'What breaks if I change how a product is paused?',
];

const SOURCE_LABEL: Record<string, string> = { code: 'Code', run: 'Ticket run', catalog: 'Catalog', doc: 'TechDocs' };

const useStyles = makeStyles(theme => ({
  thread: { display: 'flex', flexDirection: 'column', gap: theme.spacing(2), marginBottom: theme.spacing(2) },
  user: {
    alignSelf: 'flex-end', maxWidth: '75%', padding: theme.spacing(1.5, 2), whiteSpace: 'pre-wrap',
    background: theme.palette.primary.main, color: theme.palette.primary.contrastText, borderRadius: 12,
  },
  assistant: { alignSelf: 'stretch', padding: theme.spacing(2), borderRadius: 12 },
  sources: { display: 'flex', flexWrap: 'wrap', gap: theme.spacing(1), marginTop: theme.spacing(1.5) },
  meta: { color: theme.palette.text.secondary, marginTop: theme.spacing(1) },
  composer: { display: 'flex', gap: theme.spacing(1), alignItems: 'flex-end' },
  step: { fontFamily: 'monospace', fontSize: '0.8rem', wordBreak: 'break-all' },
}));

export function AiAssistantPage() {
  const classes = useStyles();
  const call = useAssistantFetch();
  const [conv, setConv] = useState(loadConversation);
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState(false);
  const [me, setMe] = useState<Me | undefined>();
  const [status, setStatus] = useState<Status | undefined>();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    call<Me>('/me').then(setMe, () => setMe(undefined));
    call<Status>('/status').then(setStatus, () => setStatus(undefined));
  }, [call]);
  useEffect(() => {
    saveConversation(conv);
  }, [conv]);
  // Braces matter: an effect must return nothing or a cleanup function. Newer browsers make scrollIntoView return a
  // value, and React then fails as the page closes ("destroy is not a function"), so you could not leave the page.
  useEffect(() => {
    end.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [conv.turns.length, pending]);

  const ask = useCallback(async (text: string) => {
    const q = text.trim();
    if (!q || pending) return;
    const history = historyOf(conv.turns);
    const turns: Turn[] = [...conv.turns, { role: 'user', content: q, at: Date.now() }];
    setConv({ ...conv, turns });
    setQuestion('');
    setPending(true);
    try {
      const a = await call<Answer>('/ask', {
        method: 'POST', body: JSON.stringify({ question: q, history, conversation: conv.id }),
      });
      setConv(c => ({ ...c, turns: [...c.turns, { role: 'assistant', content: a.answer, at: Date.now(), answer: a,
        failed: a.answer ? undefined : a.error ?? 'No answer.' }] }));
    } catch (e) {
      setConv(c => ({ ...c, turns: [...c.turns, { role: 'assistant', content: '', at: Date.now(), failed: (e as Error).message }] }));
    } finally {
      setPending(false);
    }
  }, [call, conv, pending]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      ask(question);
    }
  };
  const canAsk = me?.canAsk !== false;

  return (
    <Page themeId="tool">
      <Header title="AI Assistant" subtitle="Ask about the code, ticket runs, the catalog and TechDocs. Every answer links to its sources." />
      <Content>
        {me && !me.canAsk && <Alert severity="info" style={{ marginBottom: 16 }}>{me.reason}</Alert>}
        {status?.error && <Alert severity="warning" style={{ marginBottom: 16 }}>Search index: {status.error}</Alert>}

        <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
          <Typography variant="body2" color="textSecondary">
            {status ? <IndexSummary status={status} /> : 'Search index: unknown'}
          </Typography>
          <Button size="small" startIcon={<AddCommentIcon />} disabled={pending || !conv.turns.length}
            onClick={() => setConv({ id: newConversationId(), turns: [] })}>
            New conversation
          </Button>
        </Box>

        <div className={classes.thread} aria-live="polite">
          {!conv.turns.length && (
            <Box>
              <Typography variant="body1" gutterBottom>Try one of these:</Typography>
              <Box display="flex" flexWrap="wrap" style={{ gap: 8 }}>
                {EXAMPLES.map(x => (
                  <Chip key={x} label={x} variant="outlined" clickable disabled={!canAsk} onClick={() => ask(x)} />
                ))}
              </Box>
            </Box>
          )}
          {conv.turns.map((t, i) => t.role === 'user'
            ? <div key={i} className={classes.user}>{t.content}</div>
            : <AssistantTurn key={i} turn={t} />)}
          {pending && (
            <Paper variant="outlined" className={classes.assistant}>
              <Box display="flex" alignItems="center" style={{ gap: 12 }}>
                <CircularProgress size={20} />
                <Typography variant="body2" color="textSecondary">Searching and reading the sources…</Typography>
              </Box>
            </Paper>
          )}
          <div ref={end} />
        </div>

        <div className={classes.composer}>
          <TextField fullWidth multiline maxRows={6} variant="outlined" value={question} disabled={!canAsk}
            placeholder={conv.turns.length ? 'Ask a follow-up question' : 'Ask a question'}
            inputProps={{ maxLength: 2000, 'aria-label': 'Question' }}
            onChange={e => setQuestion(e.target.value)} onKeyDown={onKey} />
          <Button variant="contained" color="primary" endIcon={<SendIcon />}
            disabled={!canAsk || pending || !question.trim()} onClick={() => ask(question)}>
            Ask
          </Button>
        </div>
        <Typography variant="caption" color="textSecondary">
          Read-only: the assistant can look things up but cannot change anything. The conversation is kept in this tab only.
        </Typography>
      </Content>
    </Page>
  );
}

function IndexSummary({ status }: { status: Status }) {
  const parts = Object.entries(status.by_source ?? {}).map(([k, v]) => `${v} ${SOURCE_LABEL[k] ?? k}`);
  const skipped = Object.keys(status.skipped ?? {});
  return (
    <span>
      Searching {status.docs} items{parts.length ? ` (${parts.join(', ')})` : ''}
      {skipped.length > 0 && (
        <Tooltip title={Object.entries(status.skipped).map(([k, v]) => `${k}: ${v}`).join('; ')}>
          <span> · not searched: {skipped.map(k => SOURCE_LABEL[k] ?? k).join(', ')}</span>
        </Tooltip>
      )}
    </span>
  );
}

function AssistantTurn({ turn }: { turn: Extract<Turn, { role: 'assistant' }> }) {
  const classes = useStyles();
  const a = turn.answer;
  return (
    <Paper variant="outlined" className={classes.assistant}>
      {turn.failed && (
        <Alert severity={a?.budget_exceeded ? 'warning' : 'error'}>
          {a?.budget_exceeded ? `This question reached its budget. ${turn.failed}` : turn.failed}
        </Alert>
      )}
      {turn.content && <MarkdownContent content={turn.content} dialect="gfm" />}
      {a && a.citations.length > 0 && (
        <div className={classes.sources}>
          {a.citations.map(c => (
            <Chip key={c.ref} size="small" variant="outlined" clickable component={Link as any} to={c.url}
              label={`${c.n}. ${SOURCE_LABEL[c.source] ?? c.source}: ${c.title}`} />
          ))}
        </div>
      )}
      {a && (
        <Accordion elevation={0} style={{ marginTop: 8, background: 'transparent' }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography variant="caption" className={classes.meta}>
              How this was answered: {a.search.length} search hits, {a.steps.filter(s => s.status === 'ok').length} tool
              calls · {a.seconds}s · {a.model}
            </Typography>
          </AccordionSummary>
          <AccordionDetails style={{ display: 'block' }}>
            {a.search.length > 0 && (
              <>
                <Typography variant="subtitle2">Semantic search</Typography>
                <ul>
                  {a.search.map(h => (
                    <li key={h.ref}>
                      {h.url ? <Link to={h.url}>{h.title}</Link> : h.title}{' '}
                      <Typography variant="caption" color="textSecondary">
                        {SOURCE_LABEL[h.source] ?? h.source} · {h.kind} · {h.score.toFixed(2)}
                      </Typography>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {a.steps.length > 0 && (
              <>
                <Typography variant="subtitle2">Tools</Typography>
                <ol>
                  {a.steps.map((s, i) => (
                    <li key={i} className={classes.step}>
                      {s.tool}({JSON.stringify(s.input)}) · {s.status}{s.error ? `: ${s.error}` : ''} · {s.ms} ms
                    </li>
                  ))}
                </ol>
              </>
            )}
          </AccordionDetails>
        </Accordion>
      )}
    </Paper>
  );
}
