import { useState } from 'react';

interface Props {
  value: unknown;
  collapsedLength?: number;
}

/** Shows a one-line JSON preview that expands to a pretty-printed block on click. */
export function JsonViewer({ value, collapsedLength = 120 }: Props) {
  const [open, setOpen] = useState(false);
  const compact = JSON.stringify(value);
  const needsToggle = compact.length > collapsedLength;

  if (open) {
    return (
      <div className="json-viewer">
        <pre className="json-viewer__pre">{JSON.stringify(value, null, 2)}</pre>
        <button type="button" className="link" onClick={() => setOpen(false)}>
          Collapse
        </button>
      </div>
    );
  }

  return (
    <div className="json-viewer">
      <code className="json-viewer__inline" title={needsToggle ? 'Click Expand to view all' : undefined}>
        {needsToggle ? `${compact.slice(0, collapsedLength)}…` : compact}
      </code>
      <button type="button" className="link" onClick={() => setOpen(true)}>
        Expand
      </button>
    </div>
  );
}
