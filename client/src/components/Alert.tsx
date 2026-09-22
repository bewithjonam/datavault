import type { ErrorDetail } from '../types';

interface Props {
  kind: 'success' | 'error' | 'info';
  title: string;
  details?: ErrorDetail[];
  onDismiss?: () => void;
}

export function Alert({ kind, title, details, onDismiss }: Props) {
  return (
    <div className={`alert alert--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <div className="alert__body">
        <p className="alert__title">{title}</p>
        {details && details.length > 0 && (
          <ul className="alert__details">
            {details.map((d, i) => (
              <li key={`${d.path}-${i}`}>
                <code>{d.path}</code> {d.message}
              </li>
            ))}
          </ul>
        )}
      </div>
      {onDismiss && (
        <button type="button" className="alert__close" onClick={onDismiss} aria-label="Dismiss">
          ×
        </button>
      )}
    </div>
  );
}
