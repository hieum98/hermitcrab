export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** ISO 8601 in UTC, or null when the export has no usable time. */
  createdAt: string | null;
}

export interface Chat {
  id: string;
  title: string;
  createdAt: string | null;
  updatedAt: string | null;
  messages: ChatMessage[];
}

export interface SavedMemory {
  text: string;
  chatId: string | null;
  date: string | null;
}

export interface ChatExport {
  chats: Chat[];
  /** Memory writes found inside the chats. */
  savedMemories: SavedMemory[];
  /** Custom instructions: what the user said about themselves, and how they want answers. */
  instructions: { about: string[]; answers: string[] };
  /** Chats that couldn't be read. */
  skipped: number;
  /** Chats that came back without their start, or with a very long message cut. */
  shortened: string[];
}

export class ExportError extends Error {
  readonly code: "bad_export" | "corrupt_zip" | "too_large";
  constructor(code: ExportError["code"], message: string) {
    super(message);
    this.name = "ExportError";
    this.code = code;
  }
}
