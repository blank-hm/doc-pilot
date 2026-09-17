import type { ApiResponse } from "@knowledge-chat/shared";

const SERVER_URL = process.env.NEXT_PUBLIC_SERVER_URL || "http://localhost:4000";

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<ApiResponse<T>> {
  const res = await fetch(`${SERVER_URL}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...options?.headers,
    },
    ...options,
  });

  if (!res.ok) {
    const error = await res.text();
    throw new Error(error || `Request failed: ${res.status}`);
  }

  return res.json();
}

export const apiClient = {
  // Knowledge Bases
  getKnowledgeBases: () => request("/api/knowledge-bases"),

  createKnowledgeBase: (data: { name: string; description?: string }) =>
    request("/api/knowledge-bases", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  deleteKnowledgeBase: (id: string) =>
    request(`/api/knowledge-bases/${id}`, { method: "DELETE" }),

  // Documents
  getDocuments: (knowledgeBaseId: string) =>
    request(`/api/documents?knowledgeBaseId=${knowledgeBaseId}`),

  uploadDocument: (formData: FormData) =>
    fetch(`${SERVER_URL}/api/documents/upload`, {
      method: "POST",
      body: formData,
    }).then((res) => res.json()),

  deleteDocument: (id: string) =>
    request(`/api/documents/${id}`, { method: "DELETE" }),

  // Conversations
  getConversations: (knowledgeBaseId: string) =>
    request(`/api/chat/conversations?knowledgeBaseId=${knowledgeBaseId}`),

  createConversation: (knowledgeBaseId: string) =>
    request("/api/chat/conversations", {
      method: "POST",
      body: JSON.stringify({ knowledgeBaseId }),
    }),

  deleteConversation: (id: string) =>
    request(`/api/chat/conversations/${id}`, { method: "DELETE" }),

  // Messages
  getMessages: (conversationId: string) =>
    request(`/api/chat/conversations/${conversationId}/messages`),

  sendMessage: async function* (
    conversationId: string,
    message: string
  ): AsyncGenerator<{ type: string; data: string }> {
    const res = await fetch(
      `${SERVER_URL}/api/chat/conversations/${conversationId}/messages`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      }
    );

    if (!res.ok) {
      throw new Error("Failed to send message");
    }

    const reader = res.body?.getReader();
    if (!reader) throw new Error("No response body");

    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("event:")) {
          const eventType = line.slice(6).trim();
          // Next line should be data
          continue;
        }
        if (line.startsWith("data:")) {
          const data = line.slice(5).trim();
          yield { type: "data", data };
        }
      }
    }
  },
};
