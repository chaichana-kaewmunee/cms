export interface NoticeMessage {
  type: 'success' | 'error' | 'info';
  text: string;
}

interface AlertBannerProps {
  notice: NoticeMessage | null;
  onDismiss: () => void;
}

export function AlertBanner({ notice, onDismiss }: AlertBannerProps) {
  if (!notice) return null;

  const isError = notice.type === 'error';
  const variantClass =
    notice.type === 'success'
      ? 'cms-alert-success'
      : isError
        ? 'cms-alert-error'
        : 'cms-alert-info';

  return (
    <div
      className={`cms-alert ${variantClass}`}
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
    >
      <span>{notice.text}</span>
      <button
        type="button"
        className="cms-btn cms-btn-sm"
        onClick={onDismiss}
        aria-label="Dismiss notification"
      >
        Dismiss
      </button>
    </div>
  );
}
