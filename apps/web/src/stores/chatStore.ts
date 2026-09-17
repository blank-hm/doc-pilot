import { create } from "zustand";
import type { KnowledgeBase, Conversation, Message, MessageSource } from "@knowledge-chat/shared";

interface ChatState {
  // Current selections
  currentKnowledgeBase: KnowledgeBase | null;
  currentConversation: Conversation | null;

  // Messages
  messages: Message[];
  streamingContent: string;
  isStreaming: boolean;
  streamingSources: MessageSource[];

  // Actions
  setCurrentKnowledgeBase: (kb: KnowledgeBase | null) => void;
  setCurrentConversation: (conv: Conversation | null) => void;
  setMessages: (messages: Message[]) => void;
  addMessage: (message: Message) => void;
  setStreamingContent: (content: string) => void;
  appendStreamingContent: (token: string) => void;
  setIsStreaming: (streaming: boolean) => void;
  setStreamingSources: (sources: MessageSource[]) => void;
  resetChat: () => void;
}

export const useChatStore = create<ChatState>((set) => ({
  currentKnowledgeBase: null,
  currentConversation: null,
  messages: [],
  streamingContent: "",
  isStreaming: false,
  streamingSources: [],

  setCurrentKnowledgeBase: (kb) => set({ currentKnowledgeBase: kb }),
  setCurrentConversation: (conv) => set({ currentConversation: conv }),
  setMessages: (messages) => set({ messages }),
  addMessage: (message) =>
    set((state) => ({ messages: [...state.messages, message] })),
  setStreamingContent: (content) => set({ streamingContent: content }),
  appendStreamingContent: (token) =>
    set((state) => ({ streamingContent: state.streamingContent + token })),
  setIsStreaming: (streaming) => set({ isStreaming: streaming }),
  setStreamingSources: (sources) => set({ streamingSources: sources }),
  resetChat: () =>
    set({
      messages: [],
      streamingContent: "",
      isStreaming: false,
      streamingSources: [],
    }),
}));
