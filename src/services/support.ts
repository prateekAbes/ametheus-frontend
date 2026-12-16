import { apiClient, fetchAuthorizedBlob, getWebSocketTickerUrl } from './apiClient'
import {
  SAFE_INLINE_PREVIEW_IMAGE_MIMES,
  getAttachmentStatusInfo,
  getThreadAttachmentsSignature,
  sanitizeEffectivePreviewMime,
  assertAttachmentOpenAllowed,
  formatAttachmentSize,
  getAttachmentTypeLabel,
  type AttachmentScanStatus,
  type SupportAttachment,
} from './supportAttachmentCore'

export {
  SAFE_INLINE_PREVIEW_IMAGE_MIMES,
  getAttachmentStatusInfo,
  getThreadAttachmentsSignature,
  sanitizeEffectivePreviewMime,
  assertAttachmentOpenAllowed,
  formatAttachmentSize,
  getAttachmentTypeLabel,
  type AttachmentScanStatus,
  type SupportAttachment,
}

export interface SupportTicketMessage {
  id?: string
  ticket_id?: string
  thread_id?: string
  sender_id?: string
  sender_name: string
  sender_email?: string
  recipient_email?: string
  subject?: string
  body_text?: string
  body_html?: string
  message: string
  message_id?: string
  in_reply_to?: string
  references?: string[]
  direction?: 'inbound' | 'outbound' | string
  message_type?: 'USER' | 'ADMIN' | 'SYSTEM' | string
  sender_role?: 'USER' | 'ADMIN' | 'SYSTEM' | string
  attachments?: SupportAttachment[]
  created_at: string
}

export type SupportTicketStatus = 'OPEN' | 'IN_PROGRESS' | 'WAITING_FOR_USER' | 'RESOLVED' | 'CLOSED'

export const SUPPORT_TICKET_STATUS_OPTIONS: { value: SupportTicketStatus; label: string; badgeClass: string }[] = [
  { value: 'OPEN', label: 'Open', badgeClass: 'border-cyan text-cyan bg-cyan/10' },
  { value: 'IN_PROGRESS', label: 'In Progress', badgeClass: 'border-amber-400 text-amber-400 bg-amber-400/10' },
  { value: 'WAITING_FOR_USER', label: 'Waiting for User', badgeClass: 'border-warn text-warn bg-warn/10' },
  { value: 'RESOLVED', label: 'Resolved', badgeClass: 'border-ok text-ok bg-ok/10' },
  { value: 'CLOSED', label: 'Closed', badgeClass: 'border-dim text-dim bg-white/5' },
]

export function formatTicketStatus(status?: string): { label: string; badgeClass: string; value: SupportTicketStatus } {
  const norm = (status || 'OPEN').toUpperCase().replace(/\s+/g, '_')
  if (norm === 'WAITING_FOR_ADMIN') {
    return { label: 'Waiting for Admin', badgeClass: 'border-amber-400 text-amber-400 bg-amber-400/10', value: 'IN_PROGRESS' }
  }
  if (norm === 'IN_PROGRESS' || norm === 'INPROGRESS' || norm === 'ON_HOLD') {
    return { label: 'In Progress', badgeClass: 'border-amber-400 text-amber-400 bg-amber-400/10', value: 'IN_PROGRESS' }
  }
  if (norm === 'WAITING_FOR_USER' || norm === 'WAITINGFORUSER') {
    return { label: 'Waiting for User', badgeClass: 'border-warn text-warn bg-warn/10', value: 'WAITING_FOR_USER' }
  }
  if (norm === 'RESOLVED') {
    return { label: 'Resolved', badgeClass: 'border-ok text-ok bg-ok/10', value: 'RESOLVED' }
  }
  if (norm === 'CLOSED' || norm === 'ARCHIVED') {
    return { label: 'Closed', badgeClass: 'border-dim text-dim bg-white/5', value: 'CLOSED' }
  }
  // Default to Open (guarantees tournament/legacy statuses never leak)
  return { label: 'Open', badgeClass: 'border-cyan text-cyan bg-cyan/10', value: 'OPEN' }
}

export interface SupportTicket {
  id: string
  _id?: string
  ticket_id?: string
  name?: string
  email?: string
  subject?: string
  category: string
  payment_type?: string
  description?: string
  message?: string
  status: SupportTicketStatus | string
  priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' | string
  user_id?: string
  user_handle?: string
  has_new_reply?: boolean
  last_message_at?: string
  last_message_by?: string
  created_at: string
  updated_at?: string
  messages?: SupportTicketMessage[]
  internal_notes?: string
  is_archived?: boolean
  archived_at?: string
  archived_by?: string
  archive_reason?: string
}

export async function getSupportTicketDetails(ticketId: string): Promise<SupportTicket> {
  return apiClient<SupportTicket>(`/support/tickets/${ticketId}`, { cache: 'no-store' })
}

export async function getMySupportTicketDetails(ticketId: string): Promise<SupportTicket> {
  return apiClient<SupportTicket>(`/support/my-tickets/${ticketId}`, { cache: 'no-store' })
}

export async function uploadSupportAttachment(
  file: File,
  idempotencyKey?: string
): Promise<SupportAttachment> {
  const form = new FormData()
  form.append('file', file)
  return apiClient<SupportAttachment>('/support/attachments', {
    method: 'POST',
    body: form,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  })
}

export function getSupportWebSocketUrl(): string {
  return getWebSocketTickerUrl()
}

/**
 * Subscribes to live support ticket updates on the WebSocket ticker with heartbeat keepalive.
 * Callers retain their polling interval so updates continue seamlessly if WebSockets are unavailable.
 */
export function subscribeSupportTicketUpdates(
  ticketId: string,
  onTicketUpdated: () => void,
): () => void {
  let ws: WebSocket | null = null
  let pingTimer: ReturnType<typeof setInterval> | null = null

  try {
    ws = new WebSocket(getSupportWebSocketUrl())
    ws.onopen = () => {
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send('ping')
        }
      }, 25000)
    }
    ws.onmessage = (evt) => {
      if (!evt.data || evt.data === 'pong') return
      try {
        const data = JSON.parse(evt.data)
        if (data?.type === 'SUPPORT_TICKET_UPDATED' && data?.ticket_id === ticketId) {
          onTicketUpdated()
        }
      } catch {
        // Ignore non-JSON frames
      }
    }
    ws.onerror = () => {
      // Silent: caller polling interval remains active as fallback
    }
    ws.onclose = () => {
      if (pingTimer) {
        clearInterval(pingTimer)
        pingTimer = null
      }
    }
  } catch {
    // Silent fallback to caller polling
  }

  return () => {
    if (pingTimer) {
      clearInterval(pingTimer)
      pingTimer = null
    }
    if (ws) {
      try {
        ws.onopen = null
        ws.onmessage = null
        ws.onerror = null
        ws.onclose = null
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close(1000, 'Client unsubscribe')
        }
      } catch {
        // Ignore close errors
      }
      ws = null
    }
  }
}

export async function openSupportAttachmentOnDemand(att: SupportAttachment): Promise<{
  objectUrl: string
  contentType: string
  textPreview?: string
  revoke: () => void
}> {
  const target = assertAttachmentOpenAllowed(att)
  const { blob, contentType } = await fetchAuthorizedBlob(target)
  const safeType = sanitizeEffectivePreviewMime(contentType || att.detected_mime || att.content_type)
  const safeBlob = blob.type === safeType ? blob : new Blob([blob], { type: safeType })

  const objectUrl = URL.createObjectURL(safeBlob)
  let textPreview: string | undefined
  if (
    safeType === 'text/plain' ||
    safeType === 'text/csv' ||
    safeType === 'text/markdown' ||
    safeType === 'application/json' ||
    /\.(txt|log|csv|json|md)$/i.test(att.filename || '')
  ) {
    try {
      const fullText = await safeBlob.text()
      textPreview = fullText.length > 50000 ? `${fullText.slice(0, 50000)}\n\n... [truncated for preview]` : fullText
    } catch {}
  }
  return {
    objectUrl,
    contentType: safeType,
    textPreview,
    revoke: () => URL.revokeObjectURL(objectUrl),
  }
}

export async function getSupportTickets(options?: {
  isArchived?: boolean
  limit?: number
  skip?: number
}): Promise<SupportTicket[]> {
  try {
    const params = new URLSearchParams()
    if (options?.isArchived !== undefined) params.set('is_archived', String(options.isArchived))
    if (options?.limit !== undefined) params.set('limit', String(options.limit))
    if (options?.skip !== undefined) params.set('skip', String(options.skip))
    const qs = params.toString()
    return await apiClient<SupportTicket[]>(`/support/my-tickets${qs ? `?${qs}` : ''}`, {
      cache: 'no-store',
    })
  } catch {
    return []
  }
}

export async function createSupportTicket(payload: {
  name?: string
  email?: string
  subject?: string
  category: string
  payment_type?: string
  description?: string
  message?: string
  priority?: string
  attachments?: SupportAttachment[]
}): Promise<any> {
  const desc = payload.description || payload.message || payload.subject || 'Support Request'
  const body: any = {
    ...payload,
    name: payload.name || 'Contender',
    email: payload.email || 'support@ametheus.games',
    description: desc,
    message: payload.message || desc,
    subject: payload.subject || desc.slice(0, 50),
    attachments: payload.attachments || [],
  }
  return apiClient('/support/tickets', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

export async function replyToSupportTicket(
  ticketId: string,
  message: string,
  status?: string,
  attachments?: SupportAttachment[]
): Promise<SupportTicket> {
  return apiClient<SupportTicket>(`/support/tickets/${ticketId}/reply`, {
    method: 'POST',
    body: JSON.stringify({ message, status, attachments: attachments || [] }),
  })
}

export async function replyAsUserToSupportTicket(
  ticketId: string,
  message: string,
  attachments?: SupportAttachment[]
): Promise<SupportTicket> {
  return apiClient<SupportTicket>(`/support/my-tickets/${ticketId}/reply`, {
    method: 'POST',
    body: JSON.stringify({ message, attachments: attachments || [] }),
  })
}

export interface UserSupportGroup {
  _id: string
  email?: string
  username?: string
  user_name?: string
  display_name?: string
  user_id?: string
  total_tickets: number
  open_tickets: number
  latest_activity: string
  tickets: SupportTicket[]
}

export async function getUsersWithSupportTickets(search?: string, isArchived: boolean = false): Promise<UserSupportGroup[]> {
  const params = new URLSearchParams()
  if (search) params.set('search', search)
  params.set('is_archived', String(isArchived))
  const qs = params.toString()
  return apiClient<UserSupportGroup[]>(`/support/users-with-tickets${qs ? `?${qs}` : ''}`, {
    cache: 'no-store',
  })
}

export async function archiveSupportTicket(ticketId: string, reason?: string): Promise<SupportTicket> {
  return apiClient<SupportTicket>(`/support/tickets/${ticketId}/archive`, {
    method: 'POST',
    body: reason ? JSON.stringify({ reason }) : undefined,
  })
}

export async function restoreSupportTicket(ticketId: string): Promise<SupportTicket> {
  return apiClient<SupportTicket>(`/support/tickets/${ticketId}/unarchive`, {
    method: 'POST',
  })
}

export async function toggleArchiveSupportTicket(ticketId: string, currentlyArchived?: boolean): Promise<SupportTicket> {
  if (currentlyArchived) {
    return restoreSupportTicket(ticketId)
  }
  return archiveSupportTicket(ticketId)
}
