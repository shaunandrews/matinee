import { marked } from 'marked'

// Drop any raw HTML tokens so web-search snippets can't inject markup;
// keep normal markdown formatting and single-newline line breaks.
marked.use({ breaks: true, renderer: { html: () => '' } })

// Neutralize dangerous URL schemes that markdown link/image syntax can still emit
// (e.g. `[x](javascript:…)`), since the result is rendered via v-html.
function sanitizeUrls(html: string): string {
  return html.replace(/(href|src)="\s*(?:javascript|data|vbscript):[^"]*"/gi, '$1="#"')
}

export function renderMarkdown(text: string): string {
  return sanitizeUrls(marked.parse(text) as string)
}
