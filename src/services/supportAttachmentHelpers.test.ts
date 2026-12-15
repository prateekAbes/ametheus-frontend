import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SAFE_INLINE_PREVIEW_IMAGE_MIMES,
  assertAttachmentOpenAllowed,
  getAttachmentStatusInfo,
  getThreadAttachmentsSignature,
  sanitizeEffectivePreviewMime,
} from './supportAttachmentCore.ts'

test('getAttachmentStatusInfo maps all scan statuses cleanly', () => {
  assert.deepEqual(getAttachmentStatusInfo('pending_scan'), {
    canOpen: false,
    label: 'Scanning...',
    badgeClass: 'text-dim border-white/15 bg-white/5',
  })
  assert.equal(getAttachmentStatusInfo('scanning').canOpen, false)
  assert.equal(getAttachmentStatusInfo('scanning').label, 'Scanning...')

  const clean = getAttachmentStatusInfo('clean')
  assert.equal(clean.canOpen, true)
  assert.equal(clean.label, 'Open Attachment')

  const blocked = getAttachmentStatusInfo('blocked')
  assert.equal(blocked.canOpen, false)
  assert.equal(blocked.label, 'Blocked — Unsafe Attachment')

  const failed = getAttachmentStatusInfo('failed')
  assert.equal(failed.canOpen, false)
  assert.equal(failed.label, 'Scan Failed — Unavailable')
})

test('getThreadAttachmentsSignature detects scan_status transitions on existing messages', () => {
  const before = getThreadAttachmentsSignature([
    {
      attachments: [{ id: 'a1', filename: 'p.png', content_type: 'image/png', size: 123, scan_status: 'pending_scan' }],
    },
  ])
  const after = getThreadAttachmentsSignature([
    {
      attachments: [{ id: 'a1', filename: 'p.png', content_type: 'image/png', size: 123, scan_status: 'clean' }],
    },
  ])
  assert.notEqual(before, after)
})

test('assertAttachmentOpenAllowed fails closed before fetching non-clean attachments', () => {
  for (const status of ['pending_scan', 'scanning', 'blocked', 'failed']) {
    assert.throws(
      () =>
        assertAttachmentOpenAllowed({
          id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
          filename: 'proof.png',
          content_type: 'image/png',
          size: 100,
          scan_status: status,
        }),
      /Attachment cannot be opened/
    )
  }
  assert.equal(
    assertAttachmentOpenAllowed({
      id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      filename: 'proof.png',
      content_type: 'image/png',
      size: 100,
      scan_status: 'clean',
    }),
    '/api/v1/support/attachments/9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d'
  )
})

test('SAFE_INLINE_PREVIEW_IMAGE_MIMES and sanitizeEffectivePreviewMime neutralize HTML and SVG', () => {
  assert.equal(SAFE_INLINE_PREVIEW_IMAGE_MIMES.has('image/png'), true)
  assert.equal(SAFE_INLINE_PREVIEW_IMAGE_MIMES.has('image/jpeg'), true)
  assert.equal(SAFE_INLINE_PREVIEW_IMAGE_MIMES.has('image/svg+xml'), false)
  assert.equal(SAFE_INLINE_PREVIEW_IMAGE_MIMES.has('text/html'), false)
  assert.equal(sanitizeEffectivePreviewMime('image/svg+xml'), 'application/octet-stream')
  assert.equal(sanitizeEffectivePreviewMime('text/html; charset=utf-8'), 'application/octet-stream')
  assert.equal(sanitizeEffectivePreviewMime('image/png'), 'image/png')
})
