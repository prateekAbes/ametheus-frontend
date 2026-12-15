export type AttachmentScanStatus = 'pending_scan' | 'scanning' | 'clean' | 'blocked' | 'failed'

export interface SupportAttachment {
  id: string
  filename: string
  original_filename?: string | null
  content_type: string
  detected_mime?: string | null
  size: number
  size_bytes?: number
  sha256?: string | null
  url?: string | null
  scan_status?: AttachmentScanStatus | string
  scan_reason_code?: string | null
  scanned_at?: string | null
  updated_at?: string | null
}

export const SAFE_INLINE_PREVIEW_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
])

export function getAttachmentStatusInfo(scanStatus?: string): {
  canOpen: boolean
  label: string
  badgeClass: string
} {
  const status = String(scanStatus || 'pending_scan').trim().toLowerCase()
  if (status === 'clean') {
    return {
      canOpen: true,
      label: 'Open Attachment',
      badgeClass: 'text-cyan border-cyan/30 bg-cyan/10 hover:bg-cyan/20',
    }
  }
  if (status === 'blocked') {
    return {
      canOpen: false,
      label: 'Blocked — Unsafe Attachment',
      badgeClass: 'text-rose-400 border-rose-500/30 bg-rose-500/10',
    }
  }
  if (status === 'failed') {
    return {
      canOpen: false,
      label: 'Scan Failed — Unavailable',
      badgeClass: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
    }
  }
  return {
    canOpen: false,
    label: 'Scanning...',
    badgeClass: 'text-dim border-white/15 bg-white/5',
  }
}

export function getThreadAttachmentsSignature(
  messages?: Array<{ attachments?: SupportAttachment[] }>
): string {
  if (!Array.isArray(messages) || messages.length === 0) return ''
  return messages
    .map((m) =>
      (m.attachments || [])
        .map((a) => `${a.id}:${a.scan_status || 'pending_scan'}:${a.updated_at || ''}`)
        .join(',')
    )
    .join('|')
}

export function sanitizeEffectivePreviewMime(contentType?: string | null): string {
  const effectiveType = String(contentType || 'application/octet-stream')
    .split(';')[0]
    .trim()
    .toLowerCase()
  if (effectiveType === 'text/html' || effectiveType === 'image/svg+xml') {
    return 'application/octet-stream'
  }
  return effectiveType
}

export function assertAttachmentOpenAllowed(att: SupportAttachment): string {
  if (att.scan_status && att.scan_status !== 'clean') {
    const info = getAttachmentStatusInfo(att.scan_status)
    throw new Error(`Attachment cannot be opened (${info.label}).`)
  }
  const target = att.id ? `/api/v1/support/attachments/${att.id}` : att.url || ''
  if (!target) {
    throw new Error('Attachment URL is unavailable.')
  }
  return target
}

export function formatAttachmentSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return 'File'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function getAttachmentTypeLabel(contentType?: string, filename?: string): string {
  const fn = (filename || '').toLowerCase()
  const extMatch = fn.match(/\.([a-z0-9]{1,6})$/)
  if (extMatch) return extMatch[1].toUpperCase()
  const ct = (contentType || '').toLowerCase()
  if (ct.includes('/')) {
    return ct.split('/')[1].split('+')[0].toUpperCase()
  }
  return 'FILE'
}
