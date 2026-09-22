import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { analyseJson, prettyPrint } from '../utils/json';
import type { Source } from '../types';

const SAMPLE = `[
  { "name": "Ada Lovelace", "role": "Mathematician", "born": 1815, "tags": ["analytical engine"] },
  { "name": "Grace Hopper", "role": "Computer scientist", "born": 1906, "tags": ["COBOL", "compilers"] },
  { "name": "Margaret Hamilton", "role": "Software engineer", "born": 1936, "tags": ["Apollo"] }
]`;

const MAX_FILE_BYTES = 2 * 1024 * 1024;

interface Props {
  submitting: boolean;
  onSubmit: (data: unknown, meta: { source: Source; filename?: string }) => Promise<boolean>;
}

export function JsonInput({ submitting, onSubmit }: Props) {
  const [text, setText] = useState('');
  const [filename, setFilename] = useState<string | undefined>();
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const analysis = useMemo(() => analyseJson(text), [text]);

  const loadFile = (file: File) => {
    setFileError(null);
    if (file.size > MAX_FILE_BYTES) {
      setFileError(`"${file.name}" is ${(file.size / 1024 / 1024).toFixed(1)} MB. Files must be under 2 MB.`);
      return;
    }
    if (!/\.(json|txt)$/i.test(file.name) && file.type && !file.type.includes('json') && !file.type.startsWith('text/')) {
      setFileError(`"${file.name}" does not look like a JSON file.`);
      return;
    }
    file
      .text()
      .then((content) => {
        setText(content);
        setFilename(file.name);
      })
      .catch(() => setFileError(`Could not read "${file.name}".`));
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadFile(file);
    e.target.value = '';
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
  };

  const handleSubmit = async () => {
    if (!analysis.ok || submitting) return;
    const ok = await onSubmit(analysis.value, filename ? { source: 'upload', filename } : { source: 'paste' });
    if (ok) {
      setText('');
      setFilename(undefined);
    }
  };

  const format = () => {
    if (!analysis.ok) return;
    setText(prettyPrint(text));
  };

  const clear = () => {
    setText('');
    setFilename(undefined);
    setFileError(null);
  };

  return (
    <section className="card">
      <header className="card__header">
        <div>
          <h2>Import JSON</h2>
          <p className="muted">Paste a JSON object or an array of objects, or drop a <code>.json</code> file.</p>
        </div>
        <div className="toolbar">
          <button type="button" className="btn btn--ghost" onClick={() => setText(SAMPLE)} disabled={submitting}>
            Load sample
          </button>
          <button type="button" className="btn btn--ghost" onClick={format} disabled={!analysis.ok || submitting}>
            Format
          </button>
          <button type="button" className="btn btn--ghost" onClick={clear} disabled={!text || submitting}>
            Clear
          </button>
        </div>
      </header>

      <div
        className={`dropzone ${dragging ? 'dropzone--active' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <textarea
          className={`editor ${text && !analysis.ok ? 'editor--invalid' : ''} ${analysis.ok ? 'editor--valid' : ''}`}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (filename) setFilename(undefined);
          }}
          placeholder={'{\n  "key": "value"\n}'}
          spellCheck={false}
          rows={14}
          aria-label="JSON input"
          aria-invalid={Boolean(text) && !analysis.ok}
          disabled={submitting}
        />
        {dragging && <div className="dropzone__overlay">Drop file to load</div>}
      </div>

      <div className="input-footer">
        <div className="input-status">
          {fileError ? (
            <span className="status status--error">{fileError}</span>
          ) : !text ? (
            <span className="muted">{analysis.ok ? '' : analysis.message}</span>
          ) : analysis.ok ? (
            <span className="status status--ok">
              ✓ Valid JSON · {analysis.recordCount} record{analysis.recordCount === 1 ? '' : 's'} ready
              {filename && <> · from <strong>{filename}</strong></>}
            </span>
          ) : (
            <span className="status status--error">
              ✕ {analysis.message}
              {analysis.line !== undefined && ` (line ${analysis.line}, column ${analysis.column})`}
            </span>
          )}
        </div>

        <div className="toolbar">
          <input ref={fileRef} type="file" accept=".json,application/json,text/plain" hidden onChange={onFileChange} />
          <button type="button" className="btn btn--secondary" onClick={() => fileRef.current?.click()} disabled={submitting}>
            Upload file…
          </button>
          <button type="button" className="btn btn--primary" onClick={handleSubmit} disabled={!analysis.ok || submitting}>
            {submitting ? 'Saving…' : `Save to database`}
          </button>
        </div>
      </div>
    </section>
  );
}
