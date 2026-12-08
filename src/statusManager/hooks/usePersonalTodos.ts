import { useUser } from "@dashboard/auth/useUser";
import { useNotifier } from "@dashboard/hooks/useNotifier";
import { useCallback, useEffect, useState } from "react";

import { type PersonalTodoCategory, type PersonalTodoItem } from "../types";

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

export const usePersonalTodos = () => {
  const { user } = useUser();
  const notify = useNotifier();
  const [todos, setTodos] = useState<PersonalTodoItem[]>(() => loadLocalTodos(user?.id));

  useEffect(() => {
    setTodos(loadLocalTodos(user?.id));
  }, [user?.id]);

  const persistTodos = useCallback(
    (next: PersonalTodoItem[]) => {
      setTodos(next);
      localStorage.setItem(getStorageKey(user?.id), JSON.stringify(next));
    },
    [user?.id],
  );

  const addTodo = useCallback(
    (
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

      persistTodos([item, ...todos]);
      notify({ status: "success", text: "Personal / Dev todo added" });
    },
    [notify, persistTodos, todos],
  );

  const toggleTodo = useCallback(
    (id: string) => {
      persistTodos(todos.map(t => (t.id === id ? { ...t, done: !t.done } : t)));
    },
    [persistTodos, todos],
  );

  const deleteTodo = useCallback(
    (id: string) => {
      persistTodos(todos.filter(t => t.id !== id));
      notify({ status: "info", text: "Todo removed" });
    },
    [notify, persistTodos, todos],
  );

  return {
    todos,
    addTodo,
    toggleTodo,
    deleteTodo,
  };
};
