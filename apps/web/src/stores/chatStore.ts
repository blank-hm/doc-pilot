import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { KnowledgeBase, Conversation, Message, MessageSource } from "@doc-pilot/shared";

interface ChatState {
  // 当前选中项
  currentKnowledgeBase: KnowledgeBase | null;
  currentConversation: Conversation | null;

  // 消息
  messages: Message[];
  streamingContent: string;
  isStreaming: boolean;
  streamingSources: MessageSource[];

  // 操作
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

/** 仅当前选中项会跨刷新持久化；消息会重新拉取。 */
type PersistedChatState = Pick<
  ChatState,
  "currentKnowledgeBase" | "currentConversation"
>;

export const useChatStore = create<ChatState>()(
  persist(
    (set) => ({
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
    }),
    {
      name: "doc-pilot-chat",
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PersistedChatState => ({
        currentKnowledgeBase: state.currentKnowledgeBase,
        currentConversation: state.currentConversation,
      }),
    }
  )
);
