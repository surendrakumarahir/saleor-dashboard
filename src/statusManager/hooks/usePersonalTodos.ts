import { useUser } from "@dashboard/auth/useUser";
import {
  useStatusHubPersonalTodosQuery,
  useUpdatePrivateMetadataMutation,
} from "@dashboard/graphql";
import { useNotifier } from "@dashboard/hooks/useNotifier";
import { useCallback, useEffect, useRef, useState } from "react";

import { type PersonalTodoCategory, type PersonalTodoItem } from "../types";
import { PERSONAL_TODO_METADATA_KEY } from "../utils";

function getStorageKey(userId?: string): string {
  return `saleor_status_hub_personal_todos_v1_${userId ?? "default"}`;
}

function loadLocalTodos(userId?: string): PersonalTodoItem[] {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));

    if (raw) {
      return JSON.parse(raw) as PersonalTodoItem[];
    }
  } catch {
    // Ignore storage error
  }

  return [];
}

function saveLocalTodos(userId: string | undefined, items: PersonalTodoItem[]): void {
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(items));
  } catch {
    // Ignore storage quota error
  }
}

export const usePersonalTodos = () => {
  const { user } = useUser();
  const notify = useNotifier();
  const [todos, setTodos] = useState<PersonalTodoItem[]>(() => loadLocalTodos(user?.id));
  const [saving, setSaving] = useState(false);
  const migratedRef = useRef(false);

  const { data, loading, refetch } = useStatusHubPersonalTodosQuery({
    fetchPolicy: "cache-and-network",
    skip: !user?.id,
  });

  const [updatePrivateMetadata] = useUpdatePrivateMetadataMutation();
  const meId = data?.me?.id ?? user?.id;

  const syncToServer = useCallback(
    async (
      next: PersonalTodoItem[],
      previous: PersonalTodoItem[],
      successMessage?: string,
    ): Promise<boolean> => {
      if (!meId) {
        notify({ status: "error", text: "User session not loaded. Please refresh and try again." });
        setTodos(previous);

        return false;
      }

      setSaving(true);

      try {
        const res = await updatePrivateMetadata({
          variables: {
            id: meId,
            input: [{ key: PERSONAL_TODO_METADATA_KEY, value: JSON.stringify(next) }],
            keysToDelete: [],
          },
        });
        const errors = res.data?.updatePrivateMetadata?.errors ?? [];

        if (errors.length > 0) {
          setTodos(previous);
          saveLocalTodos(meId, previous);
          notify({
            status: "error",
            text: errors[0].message ?? "Could not save todo to server.",
          });

          return false;
        }

        saveLocalTodos(meId, next);

        if (successMessage) {
          notify({ status: "success", text: successMessage });
        }

        return true;
      } catch {
        setTodos(previous);
        saveLocalTodos(meId, previous);
        notify({
          status: "error",
          text: "Network/permission error: could not save todo to server.",
        });

        return false;
      } finally {
        setSaving(false);
      }
    },
    [meId, notify, updatePrivateMetadata],
  );

  // Sync from server privateMetadata whenever loaded
  useEffect(() => {
    const me = data?.me;

    if (!me) {
      return;
    }

    const entry = me.privateMetadata?.find(m => m.key === PERSONAL_TODO_METADATA_KEY);

    if (entry?.value) {
      try {
        const parsed = JSON.parse(entry.value) as PersonalTodoItem[];

        if (Array.isArray(parsed)) {
          setTodos(parsed);
          saveLocalTodos(me.id, parsed);

          return;
        }
      } catch {
        // Ignore malformed server payload
      }
    }

    // One-time migration: if server has no todos yet but localStorage does, push them to server
    if (!migratedRef.current) {
      migratedRef.current = true;

      const localItems = loadLocalTodos(me.id);

      if (localItems.length > 0) {
        setTodos(localItems);
        void syncToServer(localItems, []);
      } else {
        setTodos([]);
      }
    }
  }, [data, syncToServer]);

  const addTodo = useCallback(
    async (
      title: string,
      category: PersonalTodoCategory,
      priority: "High" | "Medium" | "Low",
      due: string,
    ) => {
      const item: PersonalTodoItem = {
        id: `pt_${Date.now()}`,
        title,
        category,
        priority,
        due,
        done: false,
      };
      const previous = todos;
      const next = [item, ...previous];

      setTodos(next);
      await syncToServer(next, previous, "Personal / Dev todo saved");
    },
    [syncToServer, todos],
  );

  const toggleTodo = useCallback(
    async (id: string) => {
      const previous = todos;
      const next = previous.map(t => (t.id === id ? { ...t, done: !t.done } : t));

      setTodos(next);
      await syncToServer(next, previous);
    },
    [syncToServer, todos],
  );

  const deleteTodo = useCallback(
    async (id: string) => {
      const previous = todos;
      const next = previous.filter(t => t.id !== id);

      setTodos(next);
      await syncToServer(next, previous, "Todo removed");
    },
    [syncToServer, todos],
  );

  return {
    todos,
    loading,
    saving,
    refetchTodos: refetch,
    addTodo,
    toggleTodo,
    deleteTodo,
  };
};
