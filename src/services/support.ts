import { API_BASE_URL, apiClient, fetchAuthorizedBlob } from './apiClient'

export interface SupportAttachment {
  id: string
  filename: string
  content_type: string
  size: number
  url?: string | null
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

export async function uploadSupportAttachment(file: File): Promise<SupportAttachment> {
  const form = new FormData()
  form.append('file', file)
  return apiClient<SupportAttachment>('/support/attachments', {
    method: 'POST',
    body: form,
  })
}

export function getSupportWebSocketUrl(): string {
  const wsBase = API_BASE_URL.replace(/^http(s?):/, 'ws$1:')
  return `${wsBase}/api/v1/ws/ticker`
}

export async function openSupportAttachmentOnDemand(att: SupportAttachment): Promise<{
  objectUrl: string
  contentType: string
  textPreview?: string
  revoke: () => void
}> {
  const target = att.url || (att.id ? `/api/v1/support/attachments/${att.id}` : '')
  if (!target) {
    throw new Error('Attachment URL is unavailable.')
  }
  // External non-API URLs (e.g. inbound provider links) open directly without attaching backend credentials
  const isExternalUrl =
    (target.startsWith('http://') || target.startsWith('https://')) &&
    !target.startsWith(API_BASE_URL)
  if (isExternalUrl) {
    return {
      objectUrl: target,
      contentType: att.content_type || 'application/octet-stream',
      revoke: () => {},
    }
  }
  const { blob, contentType } = await fetchAuthorizedBlob(target)
  const effectiveType = contentType || att.content_type || 'application/octet-stream'
  const objectUrl = URL.createObjectURL(blob)
  let textPreview: string | undefined
  if (
    effectiveType.startsWith('text/') ||
    effectiveType === 'application/json' ||
    /\.(txt|log|csv|json|md)$/i.test(att.filename || '')
  ) {
    try {
      const fullText = await blob.text()
      textPreview = fullText.length > 50000 ? `${fullText.slice(0, 50000)}\n\n... [truncated for preview]` : fullText
    } catch {}
  }
  return {
    objectUrl,
    contentType: effectiveType,
    textPreview,
    revoke: () => URL.revokeObjectURL(objectUrl),
  }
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
