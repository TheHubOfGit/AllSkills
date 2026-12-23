import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

const PLUGINS = [remarkGfm]

/** Raw HTML is never rendered, and images are named instead of loaded. */
export default function Markdown({ content, onOpenFile }: { content: string; onOpenFile?: (path: string) => void }) {
  const body = content.replace(/^\uFEFF?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/, '')
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={PLUGINS} components={{
        a: ({ href = '', children }) => {
          if (/^https?:/i.test(href)) return <a href={href} target="_blank" rel="noreferrer">{children}</a>
          if (!href || href.startsWith('#') || !onOpenFile) return <span>{children}</span>
          return <button type="button" className="text-link" onClick={() => {
            let path = href.split(/[?#]/)[0]
            try { path = decodeURIComponent(path) } catch { /* Use the literal path. */ }
            onOpenFile(path.replace(/^\.\//, ''))
          }}>{children}</button>
        },
        img: ({ alt, src }) => <span className="tag-chip">Image: {alt || String(src || '')}</span>
      }}>{body}</ReactMarkdown>
      {!body.trim() && <p>This file has no instructions below its frontmatter.</p>}
    </div>
  )
}
