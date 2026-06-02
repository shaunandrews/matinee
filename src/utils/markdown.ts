import { marked } from 'marked'

// Drop any raw HTML tokens so web-search snippets can't inject markup;
// keep normal markdown formatting and single-newline line breaks.
marked.use({ breaks: true, renderer: { html: () => '' } })

export function renderMarkdown(text: string): string {
  return marked.parse(text) as string
}
