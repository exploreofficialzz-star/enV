import { BookMarked, FolderUp } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
  count: number;
  ready: boolean;
  canContinue: boolean;
  onOpen: () => void;
  onContinue: () => void;
  onNew: () => void;
  onRestore: () => void;
  notice?: string;
  warning?: boolean;
};

/** The closed hardcover. Opening it swings the cover away onto the first spread. */
export function ABookCover({ count, ready, canContinue, onOpen, onContinue, onNew, onRestore, notice, warning }: Props) {
  return (
    <div className="abook-shelf">
      <div className="abook-closed">
        <button type="button" className="abook-front" onClick={onOpen} disabled={!ready} aria-label={"Open A book, " + count + (count === 1 ? " page" : " pages")}>
          <BookMarked className="abook-emblem" strokeWidth={1.1} aria-hidden="true" />
          <span className="abook-foil-rule" aria-hidden="true" />
          <span className="abook-foil-count">{count}</span>
        </button>
        {canContinue ? <button type="button" className="abook-closed-ribbon" onClick={onContinue} disabled={!ready} aria-label="Open at the last page" /> : null}
      </div>
      <div className="abook-shelf-actions">
        <Button type="button" size="lg" onClick={onOpen} disabled={!ready} className="min-h-12 min-w-28">Open</Button>
        <Button type="button" size="lg" variant="outline" onClick={onNew} disabled={!ready} className="min-h-12 min-w-28">New page</Button>
        <Button type="button" size="lg" variant="ghost" onClick={onRestore} disabled={!ready} className="min-h-12 px-3" aria-label="Restore a backup" title="Restore a backup"><FolderUp className="size-5" aria-hidden="true" /></Button>
      </div>
      {notice ? <p role="status" className={"max-w-sm text-center text-xs " + (warning ? "text-amber-700 dark:text-amber-300" : "text-muted")}>{notice}</p> : null}
    </div>
  );
}
