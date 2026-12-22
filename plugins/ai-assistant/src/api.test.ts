import { historyOf, loadConversation, saveConversation, Turn } from './api';

describe('conversation', () => {
  it('sends the last turns without link targets and without failed answers', () => {
    const turns: Turn[] = [
      { role: 'user', content: 'q1', at: 1 },
      { role: 'assistant', content: 'see [ProductService](https://github.com/x/y.java#L3)', at: 2 },
      { role: 'user', content: 'q2', at: 3 },
      { role: 'assistant', content: '', at: 4, failed: 'engine down' },
    ];
    expect(historyOf(turns)).toEqual([
      { role: 'user', content: 'q1' }, { role: 'assistant', content: 'see [ProductService]' }, { role: 'user', content: 'q2' }]);
    expect(historyOf(turns, 1)).toEqual([{ role: 'user', content: 'q2' }]);
  });

  it('is kept in this tab only', () => {
    sessionStorage.clear();
    const fresh = loadConversation();
    expect(fresh.turns).toEqual([]);
    saveConversation({ id: fresh.id, turns: [{ role: 'user', content: 'hi', at: 1 }] });
    expect(loadConversation()).toEqual({ id: fresh.id, turns: [{ role: 'user', content: 'hi', at: 1 }] });
    sessionStorage.setItem('ai-assistant:conversation', '{broken');
    expect(loadConversation().turns).toEqual([]);
  });
});
