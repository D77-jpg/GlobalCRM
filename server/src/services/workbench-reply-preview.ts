/** Read only the top-level reply string. Never expose sibling analysis or unfinished escapes. */
export function createReplyPreview(onSentence: (text: string) => void) {
  let depth = 0;
  let expectKey = false;
  let key = '';
  let token: 'key' | 'reply' | 'skip' | undefined;
  let raw = '';
  let escaped = false;
  let started = false;
  let stopped = false;
  let emitted = 0;
  let inspected = 0;

  function publish(complete: boolean) {
    let text: string;
    try { text = JSON.parse('"' + raw + '"') as string; } catch { return; }
    const end = Math.max(text.lastIndexOf('\n') + 1,
      ...Array.from(text.matchAll(/[.!?。！？](?=\s)/g), m => m.index + 1),
      complete && /[.!?。！？]$/.test(text) ? text.length : 0);
    if (end > emitted && end <= 3000) {
      emitted = end;
      onSentence(text.slice(0, end));
    }
  }

  return (delta: string) => {
    let hasBoundary = false;
    for (const ch of delta) {
      if (stopped || ++inspected > 24_000) return;
      if (token) {
        if (!escaped && ch === '"') {
          if (token === 'key') key = raw;
          if (token === 'reply') { publish(true); stopped = true; return; }
          token = undefined;
          raw = '';
        } else {
          if (token !== 'skip') raw += ch;
          if (token === 'reply' && (/\s/u.test(ch) || (escaped && ch === 'n'))) hasBoundary = true;
          escaped = !escaped && ch === '\\';
        }
      } else if (!started) {
        if (/\s/.test(ch)) continue;
        if (ch !== '{') { stopped = true; return; }
        started = true; depth = 1; expectKey = true;
      } else if (ch === '"') {
        token = depth === 1 && expectKey ? 'key' : depth === 1 && key === 'reply' ? 'reply' : 'skip';
        expectKey = false;
        raw = '';
      } else if (ch === '{' || ch === '[') {
        depth++;
      } else if (ch === '}' || ch === ']') {
        if (--depth === 0) { stopped = true; return; }
      } else if (ch === ',' && depth === 1) {
        expectKey = true; key = '';
      }
    }
    if (hasBoundary && !escaped && token === 'reply') publish(false);
  };
}
