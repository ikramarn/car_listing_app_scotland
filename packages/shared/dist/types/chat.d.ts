/**
 * ChatThread entity — stored in chat_db
 */
export interface ChatThread {
    /** UUID primary key */
    id: string;
    /** UUID of the listing this thread is scoped to */
    listingId: string;
    /** UUID of the buyer who initiated the thread */
    buyerId: string;
    status: 'open' | 'closed';
    createdAt: Date;
    updatedAt: Date;
}
/**
 * Message entity — stored in chat_db
 */
export interface Message {
    /** UUID primary key */
    id: string;
    /** UUID of the parent chat thread */
    threadId: string;
    /** UUID of the user who sent the message */
    senderId: string;
    /** Message body, max 2000 characters */
    body: string;
    createdAt: Date;
}
/**
 * DTO for sending a message (inbound from client).
 */
export interface SendMessageDto {
    body: string;
}
/**
 * Paginated thread list response.
 */
export interface ThreadListResponse {
    threads: ChatThread[];
    total: number;
    page: number;
    pageSize: number;
}
/**
 * Paginated message list response.
 */
export interface MessageListResponse {
    messages: Message[];
    total: number;
    page: number;
    pageSize: number;
}
//# sourceMappingURL=chat.d.ts.map