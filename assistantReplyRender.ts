/** Presentation helpers for assistant replies. Pure, so they can be tested without React. */

/** Splits a reply line into plain and bold parts, keeping every character of the words. */
export function inlineParts(text: string): string[] {
  return text.split(/(\*\*[^*]+\*\*)/g).filter((p) => p !== '');
}

/** The visible text of one line: bold markers removed, every other character kept. */
export function inlineVisibleText(text: string): string {
  return inlineParts(text)
    .map((part) => (part.startsWith('**') && part.endsWith('**') && part.length > 4 ? part.slice(2, -2) : part))
    .join('');
}
