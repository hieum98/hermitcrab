export interface ChatMessage { id: string; role: "user" | "assistant"; text: string; createdAt: string | null }
export interface Chat { id: string; title: string; createdAt: string | null; updatedAt: string | null; messages: ChatMessage[] }
export interface SavedMemory { text: string; chatId: string | null; date: string | null }
export interface ChatExport { chats: Chat[]; savedMemories: SavedMemory[]; instructions: { about: string[]; answers: string[] }; skipped: number }
export class ExportError extends Error { readonly code: string = "" }

export function readChatGPTExport(_input: Uint8Array | string, _options: { maxBytes?: number } = {}): ChatExport {
  return { chats: [], savedMemories: [], instructions: { about: [], answers: [] }, skipped: 0 };
}
