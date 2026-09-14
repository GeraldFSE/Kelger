/** Find the unfinished mention immediately before the caret, not an email address. */
export function activeNodeMention(text: string, caret: number) {
  const prefix = text.slice(0, caret);
  const match = /(?:^|\s)@([^@\n]*)$/.exec(prefix);
  return match ? { start: prefix.lastIndexOf("@"), end: caret, query: match[1] } : null;
}
