import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { StatusBadge } from './StatusBadge';
import { AlertBanner } from './AlertBanner';
import { ConfirmDialog } from './ConfirmDialog';
import { ContentPreviewModal } from './ContentPreviewModal';

describe('Design System & Accessibility Components', () => {
  test('StatusBadge formats workflow and key statuses in sentence case', () => {
    expect(renderToStaticMarkup(createElement(StatusBadge, { status: 'in_review' }))).toContain(
      'In review'
    );
    expect(renderToStaticMarkup(createElement(StatusBadge, { status: 'published' }))).toContain(
      'Published'
    );
  });

  test('AlertBanner uses role="alert" for errors and role="status" for success', () => {
    const errHtml = renderToStaticMarkup(
      createElement(AlertBanner, {
        notice: { type: 'error', text: 'Slug conflict' },
        onDismiss: () => {},
      })
    );
    expect(errHtml).toContain('role="alert"');
    expect(errHtml).toContain('Slug conflict');

    const okHtml = renderToStaticMarkup(
      createElement(AlertBanner, {
        notice: { type: 'success', text: 'Saved revision 2' },
        onDismiss: () => {},
      })
    );
    expect(okHtml).toContain('role="status"');
    expect(okHtml).toContain('Saved revision 2');
  });

  test('ConfirmDialog renders alertdialog semantics when open', () => {
    const html = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        open: true,
        title: 'Delete content item?',
        description: 'This action cannot be undone.',
        confirmLabel: 'Delete content',
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('Delete content item?');
  });

  test('ContentPreviewModal safely renders structured blocks without raw JSON', () => {
    const html = renderToStaticMarkup(
      createElement(ContentPreviewModal, {
        preview: {
          title: 'Welcome Article',
          slug: 'welcome',
          locale: 'en-US',
          document: {
            schemaVersion: 1,
            blocks: [
              { id: '1', type: 'heading', data: { text: 'Section Title', level: 2 } },
              { id: '2', type: 'paragraph', data: { text: 'Body copy here.' } },
            ],
          },
        },
        onClose: () => {},
      })
    );
    expect(html).toContain('>Section Title</h2>');
    expect(html).toContain('>Body copy here.</p>');
  });
});
