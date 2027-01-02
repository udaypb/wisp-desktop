import { escapeHtml, sanitizeHexColor, sanitizeUrl } from './security.js'
import {
  DocumentBlock,
  InlineDatabase,
  InlineRun,
  InsyncDocumentIR,
  ListItemNode,
  TextAlign,
  formatDatabaseCellDisplay,
} from './types.js'

const WORD_PREVIEW_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:;"

function renderRunsHtml(runs: ReadonlyArray<InlineRun>): string {
  return runs
    .map((run) => {
      let inner = escapeHtml(run.text).replace(/\n/g, '<br/>')
      if (run.code) inner = `<code class="word-inline-code">${inner}</code>`
      if (run.bold) inner = `<strong>${inner}</strong>`
      if (run.italic) inner = `<em>${inner}</em>`
      if (run.underline) inner = `<u>${inner}</u>`
      if (run.strike) inner = `<s>${inner}</s>`
      if (run.subscript) inner = `<sub>${inner}</sub>`
      else if (run.superscript) inner = `<sup>${inner}</sup>`

      const styles: string[] = []
      const colorHex = sanitizeHexColor(run.color)
      if (colorHex) styles.push(`color:#${colorHex}`)
      const bgHex = sanitizeHexColor(run.highlight)
      if (bgHex) styles.push(`background-color:#${bgHex}`)

      if (styles.length > 0) {
        inner = `<span style="${styles.join(';')}">${inner}</span>`
      }

      if (run.link) {
        const safeHref = sanitizeUrl(run.link, { allowDataImage: false })
        if (safeHref) {
          inner = `<a class="word-link" href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${inner}</a>`
        }
      }
      return inner
    })
    .join('')
}

function alignAttr(align?: TextAlign): string {
  if (align === 'left' || align === 'center' || align === 'right' || align === 'justify') {
    return ` style="text-align:${align}"`
  }
  return ''
}

function renderListHtml(
  items: ReadonlyArray<ListItemNode>,
  kind: 'bullet' | 'ordered' | 'task',
  start = 1,
): string {
  const tag = kind === 'ordered' ? 'ol' : 'ul'
  const startAttr = kind === 'ordered' && start !== 1 ? ` start="${Math.max(1, Math.floor(start))}"` : ''
  const cls = kind === 'task' ? ' class="word-task-list"' : ' class="word-list"'
  const lis = items
    .map((item) => {
      const box =
        kind === 'task'
          ? `<span class="word-checkbox${item.checked ? ' checked' : ''}">${item.checked ? '☑' : '☐'}</span> `
          : ''
      const childrenHtml = item.children?.length ? renderListHtml(item.children, kind) : ''
      return `<li>${box}${renderRunsHtml(item.runs)}${childrenHtml}</li>`
    })
    .join('')
  return `<${tag}${cls}${startAttr}>${lis}</${tag}>`
}

function renderInlineDatabaseHtml(db: InlineDatabase): string {
  const visible = db.columns.filter((c) => !c.hidden)
  const cols = visible.length ? visible : db.columns
  const ths = cols.map((c) => `<th>${escapeHtml(c.name)}</th>`).join('')
  const trs = db.rows
    .map((row) => {
      const tds = cols
        .map((c) => `<td>${escapeHtml(formatDatabaseCellDisplay(c, row[c.id]))}</td>`)
        .join('')
      return `<tr>${tds}</tr>`
    })
    .join('')
  return [
    '<div class="word-db-card">',
    `  <div class="word-db-title"><span class="word-db-badge">DB</span> ${escapeHtml(db.title || 'Inline Database')}</div>`,
    '  <table class="word-table">',
    `    <thead><tr>${ths}</tr></thead>`,
    `    <tbody>${trs}</tbody>`,
    '  </table>',
    '</div>',
  ].join('\n')
}

/**
 * Renders an InsyncDocumentIR into a self-contained, CSP-locked, zero-script
 * Microsoft Word Print-Layout HTML page safe for <iframe sandbox="">.
 */
export function renderWordPreviewHtml(ir: InsyncDocumentIR): string {
  const renderedDbIds = new Set<string>()

  const renderBlockHtml = (block: DocumentBlock): string => {
    switch (block.type) {
      case 'heading': {
        const lvl = block.level
        return `<h${lvl} class="word-h${lvl}"${alignAttr(block.textAlign)}>${renderRunsHtml(block.runs)}</h${lvl}>`
      }
      case 'paragraph':
        return `<p class="word-p"${alignAttr(block.textAlign)}>${renderRunsHtml(block.runs) || '&nbsp;'}</p>`
      case 'bulletList':
        return renderListHtml(block.items, 'bullet')
      case 'orderedList':
        return renderListHtml(block.items, 'ordered', block.start)
      case 'taskList':
        return renderListHtml(block.items, 'task')
      case 'blockquote':
        if (block.blocks?.length) {
          return `<blockquote class="word-quote">${block.blocks.map(renderBlockHtml).join('\n')}</blockquote>`
        }
        return `<blockquote class="word-quote">${renderRunsHtml(block.runs)}</blockquote>`
      case 'codeBlock':
        return [
          '<div class="word-code-wrap">',
          block.language ? `<div class="word-code-lang">${escapeHtml(block.language)}</div>` : '',
          `<pre class="word-code"><code>${escapeHtml(block.code)}</code></pre>`,
          '</div>',
        ].join('')
      case 'mermaid':
        return [
          '<div class="word-code-wrap">',
          '<div class="word-code-lang">Mermaid Diagram</div>',
          `<pre class="word-code"><code>${escapeHtml(block.code)}</code></pre>`,
          '</div>',
        ].join('')
      case 'table': {
        const borderCls = block.borderStyle ? ` border-${escapeHtml(block.borderStyle)}` : ''
        const rowsHtml = block.rows
          .map((row, idx) => {
            const cellsHtml = row.cells
              .map((cell) => {
                const tag = cell.isHeader || (idx === 0 && row.cells.some((c) => c.isHeader)) ? 'th' : 'td'
                const bg = sanitizeHexColor(cell.backgroundColor)
                const style = bg ? ` style="background-color:#${bg}"` : ''
                return `<${tag}${style}>${renderRunsHtml(cell.runs)}</${tag}>`
              })
              .join('')
            return `<tr>${cellsHtml}</tr>`
          })
          .join('')
        return `<table class="word-table${borderCls}"><tbody>${rowsHtml}</tbody></table>`
      }
      case 'inlineDatabase': {
        renderedDbIds.add(block.databaseId)
        const db = ir.inlineDatabases.find((d) => d.id === block.databaseId)
        if (db) return renderInlineDatabaseHtml(db)
        return `<p class="word-p"><em>[Inline Database: ${escapeHtml(block.title || block.databaseId)}]</em></p>`
      }
      case 'image': {
        const safeSrc = sanitizeUrl(block.src, { allowDataImage: true })
        if (!safeSrc) {
          return `<div class="word-img-blocked">[Blocked unsafe image: ${escapeHtml(block.alt || 'invalid URL')}]</div>`
        }
        const alt = escapeHtml(block.alt || block.title || 'Image')
        const wAttr = block.width && block.width > 0 ? ` width="${Math.min(1200, Math.round(block.width))}"` : ''
        return `<figure class="word-figure"><img src="${escapeHtml(safeSrc)}" alt="${alt}"${wAttr}/>${block.title ? `<figcaption>${escapeHtml(block.title)}</figcaption>` : ''}</figure>`
      }
      case 'horizontalRule':
        return '<hr class="word-hr"/>'
    }
  }

  const bodyHtmlParts = ir.blocks.map(renderBlockHtml)
  for (const db of ir.inlineDatabases) {
    if (!renderedDbIds.has(db.id)) {
      bodyHtmlParts.push(renderInlineDatabaseHtml(db))
    }
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta http-equiv="Content-Security-Policy" content="${WORD_PREVIEW_CSP}"/>
  <title>${escapeHtml(ir.title)} — Word Print Preview</title>
  <style>
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #e9ecef;
      color: #111827;
      font-family: Calibri, "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 11pt;
      line-height: 1.48;
      -webkit-font-smoothing: antialiased;
    }
    .word-viewport {
      padding: 28px 16px 40px;
      display: flex;
      justify-content: center;
    }
    .word-sheet {
      width: 8.5in;
      max-width: 100%;
      min-height: 11in;
      background: #ffffff;
      padding: 0.85in 1in 0.9in;
      box-shadow: 0 4px 20px rgba(17, 24, 39, 0.12), 0 0 0 1px rgba(17, 24, 39, 0.06);
      display: flex;
      flex-direction: column;
    }
    .word-running-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 8.5pt;
      color: #6b7280;
      border-bottom: 1px solid #e5e7eb;
      padding-bottom: 6px;
      margin-bottom: 22px;
    }
    .word-doc-title {
      font-size: 24pt;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin: 0 0 4px;
      color: #111827;
      line-height: 1.18;
    }
    .word-doc-meta {
      font-size: 9.5pt;
      color: #6b7280;
      margin: 0 0 18px;
    }
    .word-content {
      flex: 1;
    }
    .word-h1 { font-size: 17pt; font-weight: 700; margin: 18px 0 6px; color: #111827; }
    .word-h2 { font-size: 14pt; font-weight: 700; margin: 15px 0 5px; color: #1f2937; }
    .word-h3 { font-size: 12pt; font-weight: 700; margin: 12px 0 4px; color: #374151; }
    .word-h4 { font-size: 11pt; font-weight: 700; margin: 10px 0 4px; color: #4b5563; }
    .word-p { margin: 0 0 9px; }
    .word-list, .word-task-list { margin: 0 0 10px; padding-left: 22px; }
    .word-task-list { list-style: none; padding-left: 4px; }
    .word-list li, .word-task-list li { margin: 3px 0; }
    .word-checkbox { font-size: 11pt; color: #0d9488; }
    .word-quote {
      margin: 10px 0;
      padding: 8px 14px;
      border-left: 3px solid #9ca3af;
      background: #f9fafb;
      color: #374151;
    }
    .word-inline-code {
      font-family: ui-monospace, SFMono-Regular, Consolas, Menlo, monospace;
      font-size: 9.5pt;
      background: #f3f4f6;
      padding: 1px 4px;
      border-radius: 3px;
    }
    .word-code-wrap {
      margin: 10px 0 12px;
      border: 1px solid #e5e7eb;
      border-left: 3px solid #9ca3af;
      background: #f3f4f6;
      border-radius: 3px;
      overflow: hidden;
    }
    .word-code-lang {
      font-size: 8.5pt;
      font-weight: 600;
      color: #4b5563;
      padding: 4px 10px;
      border-bottom: 1px solid #e5e7eb;
      background: #e5e7eb55;
    }
    .word-code {
      margin: 0;
      padding: 10px 12px;
      font-family: ui-monospace, SFMono-Regular, Consolas, Menlo, monospace;
      font-size: 9.5pt;
      line-height: 1.45;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .word-table {
      width: 100%;
      border-collapse: collapse;
      margin: 10px 0 14px;
      font-size: 10pt;
    }
    .word-table th, .word-table td {
      border: 1px solid #d1d5db;
      padding: 6px 9px;
      text-align: left;
      vertical-align: top;
    }
    .word-table th {
      background: #f3f4f6;
      font-weight: 700;
      color: #111827;
    }
    .word-table.border-none th, .word-table.border-none td { border-color: transparent; }
    .word-table.border-striped tbody tr:nth-child(even) td { background: #f9fafb; }
    .word-db-card { margin: 12px 0 14px; }
    .word-db-title {
      font-size: 10.5pt;
      font-weight: 700;
      margin-bottom: 4px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .word-db-badge {
      font-size: 8pt;
      font-weight: 700;
      padding: 1px 5px;
      border-radius: 3px;
      background: #0d9488;
      color: #ffffff;
    }
    .word-link { color: #0563c1; text-decoration: underline; }
    .word-hr { border: 0; border-top: 1px solid #d1d5db; margin: 14px 0; }
    .word-figure { margin: 12px 0; text-align: center; }
    .word-figure img { max-width: 100%; height: auto; border-radius: 3px; }
    .word-figure figcaption { font-size: 9pt; color: #6b7280; margin-top: 4px; }
    .word-img-blocked {
      margin: 8px 0;
      padding: 8px 10px;
      border: 1px dashed #d1d5db;
      color: #6b7280;
      font-size: 9.5pt;
    }
    .word-running-footer {
      margin-top: 28px;
      padding-top: 8px;
      border-top: 1px solid #e5e7eb;
      display: flex;
      justify-content: space-between;
      font-size: 8.5pt;
      color: #6b7280;
    }
  </style>
</head>
<body>
  <div class="word-viewport">
    <main class="word-sheet">
      <header class="word-running-header">
        <span>${escapeHtml(ir.title)}</span>
        <span>Word Print Layout</span>
      </header>
      <div class="word-content">
        <h1 class="word-doc-title">${escapeHtml(ir.title)}</h1>
        <p class="word-doc-meta">Document ID: ${escapeHtml(ir.docId)} • Updated ${escapeHtml(ir.updatedAt)}</p>
        ${bodyHtmlParts.join('\n        ')}
      </div>
      <footer class="word-running-footer">
        <span>Wisp InSync Export Preview</span>
        <span>${escapeHtml(ir.docId)}</span>
      </footer>
    </main>
  </div>
</body>
</html>`
}
