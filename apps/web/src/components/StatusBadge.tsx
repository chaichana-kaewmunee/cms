interface StatusBadgeProps {
  status: string;
}

const STATUS_META: Record<string, { label: string; variant: string }> = {
  draft: { label: 'Draft', variant: 'cms-badge-neutral' },
  in_review: { label: 'In review', variant: 'cms-badge-warning' },
  changes_requested: { label: 'Changes requested', variant: 'cms-badge-danger' },
  approved: { label: 'Approved', variant: 'cms-badge-info' },
  published: { label: 'Published', variant: 'cms-badge-success' },
  active: { label: 'Active', variant: 'cms-badge-success' },
  revoked: { label: 'Revoked', variant: 'cms-badge-danger' },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const key = status.toLowerCase();
  const meta = STATUS_META[key] ?? { label: status, variant: 'cms-badge-neutral' };
  return <span className={`cms-badge ${meta.variant}`}>{meta.label}</span>;
}
