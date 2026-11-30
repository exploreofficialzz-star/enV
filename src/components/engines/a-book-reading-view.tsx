import { Fragment, useMemo, type ReactNode } from "react";
import { parseBlocks, type Block, type Inline } from "@/lib/a-book/reading";

function renderInline(nodes: Inline[]): ReactNode {
  return nodes.map((node, index) => {
    switch (node.t) {
      case "text": return <Fragment key={index}>{node.v}</Fragment>;
      case "bold": return <strong key={index}>{renderInline(node.c)}</strong>;
      case "italic": return <em key={index}>{renderInline(node.c)}</em>;
      case "mark": return <mark key={index} className="abook-mark">{renderInline(node.c)}</mark>;
      case "code": return <code key={index} className="abook-code">{node.v}</code>;
      case "link": return <a key={index} href={node.href} target="_blank" rel="noopener noreferrer">{renderInline(node.c)}</a>;
    }
  });
}

function renderBlocks(blocks: Block[]): ReactNode {
  return blocks.map((block, index) => {
    switch (block.t) {
      case "heading": {
        const Tag = ("h" + Math.min(6, block.level + 1)) as "h2" | "h3" | "h4" | "h5" | "h6";
        return <Tag key={index} className="abook-h">{renderInline(block.c)}</Tag>;
      }
      case "p": return <p key={index}>{renderInline(block.c)}</p>;
      case "hr": return <hr key={index} className="abook-hr" />;
      case "code": return <pre key={index} className="abook-pre"><code>{block.v}</code></pre>;
      case "quote": return <blockquote key={index} className="abook-quote">{renderBlocks(block.c)}</blockquote>;
      case "ul":
      case "ol": {
        const List = block.t;
        return (
          <List key={index} className={block.t === "ul" ? "abook-list abook-list-ul" : "abook-list abook-list-ol"}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex} className={item.checked === undefined ? undefined : "abook-task"}>
                {item.checked === undefined ? null : <span aria-hidden="true" className="abook-task-box">{item.checked ? "☑" : "☐"}</span>}
                {item.checked === undefined ? null : <span className="sr-only">{item.checked ? "Done: " : "To do: "}</span>}
                {renderInline(item.c)}
              </li>
            ))}
          </List>
        );
      }
    }
  });
}

export function ABookReadingView({ body }: { body: string }) {
  const blocks = useMemo(() => parseBlocks(body.length > 400_000 ? body.slice(0, 400_000) : body), [body]);
  if (!blocks.length) {
    return <p className="abook-reading-empty">Nothing to read yet. Switch to Write to start this page.</p>;
  }
  return (
    <article className="abook-reading" aria-label="Note, reading view" tabIndex={0}>
      {renderBlocks(blocks)}
      {body.length > 400_000 ? <p className="abook-reading-empty">Showing the first 400,000 characters. Switch to Write to see the rest.</p> : null}
    </article>
  );
}
