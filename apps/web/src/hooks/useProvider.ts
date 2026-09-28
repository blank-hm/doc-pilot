"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api-client";
import type { ProviderConfig } from "@doc-pilot/shared";

export function useProvider() {
  const queryClient = useQueryClient();

  const { data: providerConfig, isLoading } = useQuery({
    queryKey: ["provider-config"],
    queryFn: async () => {
      const res = await apiClient.getProviderConfig();
      return res.data as ProviderConfig;
    },
  });

  const switchMutation = useMutation({
    mutationFn: async (provider: string) => {
      const res = await apiClient.switchProvider(provider);
      return res.data as ProviderConfig;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["provider-config"] });
    },
  });

  return {
    providerConfig,
    isLoading,
    switchProvider: switchMutation.mutate,
    isSwitching: switchMutation.isPending,
  };
}
