import { Box, Button, Checkbox, Input, Text } from "@saleor/macaw-ui-next";
import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";

import { type PersonalTodoCategory, type PersonalTodoItem } from "../types";
import { SectionOverviewStrip } from "./SectionOverviewStrip";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface PersonalTodoPanelProps {
  todos: PersonalTodoItem[];
  onAddTodo: (
    title: string,
    category: PersonalTodoCategory,
    priority: "High" | "Medium" | "Low",
    due: string,
  ) => void;
  onToggleTodo: (id: string) => void;
  onDeleteTodo: (id: string) => void;
}

type CategoryFilter = "ALL" | PersonalTodoCategory;

export const PersonalTodoPanel = ({
  todos,
  onAddTodo,
  onToggleTodo,
  onDeleteTodo,
}: PersonalTodoPanelProps) => {
  const [filter, setFilter] = useState<CategoryFilter>("ALL");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<PersonalTodoCategory>("Dev");
  const [priority, setPriority] = useState<"High" | "Medium" | "Low">("Medium");
  const [due, setDue] = useState("");

  const filtered = filter === "ALL" ? todos : todos.filter(t => t.category === filter);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    if (!title.trim()) {
      return;
    }

    onAddTodo(title.trim(), category, priority, due);
    setTitle("");
    setDue("");
  };

  return (
    <Box display="flex" flexDirection="column" gap={4}>
      <SectionOverviewStrip
        metrics={[
          { label: "Total Todos", value: todos.length },
          {
            label: "Open Dev / Personal",
            value: todos.filter(t => !t.done).length,
            tone: "warning",
          },
          {
            label: "Completed",
            value: todos.filter(t => t.done).length,
            tone: "success",
          },
        ]}
      />
      <div className={styles.controlsGroup}>
        {(["ALL", "Dev", "Personal", "Bug", "Idea"] as CategoryFilter[]).map(cat => (
          <Button
            key={cat}
            size="small"
            variant={filter === cat ? "primary" : "secondary"}
            onClick={() => setFilter(cat)}
          >
            {cat === "ALL" ? "All" : cat}
          </Button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className={styles.personalForm}>
        <Input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Add personal or dev todo (e.g. Fix Razorpay webhook / Call CA)..."
          required
        />
        <select
          className={styles.nativeSelect}
          value={category}
          onChange={e => setCategory(e.target.value as PersonalTodoCategory)}
        >
          <option value="Dev">Dev</option>
          <option value="Personal">Personal</option>
          <option value="Bug">Bug</option>
          <option value="Idea">Idea</option>
        </select>
        <select
          className={styles.nativeSelect}
          value={priority}
          onChange={e => setPriority(e.target.value as "High" | "Medium" | "Low")}
        >
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>
        <input
          type="date"
          className={styles.nativeSelect}
          value={due}
          onChange={e => setDue(e.target.value)}
        />
        <Button type="submit" variant="primary" size="small">
          <Plus size={14} />
          Add Todo
        </Button>
      </form>

      <div className={styles.tableWrapper} style={{ maxHeight: 500, overflowY: "auto" }}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Done</th>
              <th>Todo</th>
              <th>Category</th>
              <th>Priority</th>
              <th>Due</th>
              <th>Delete</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <Text size={2} color="default2">
                    No todos yet. Add your development or personal tasks above.
                  </Text>
                </td>
              </tr>
            ) : (
              filtered.map(todo => (
                <tr key={todo.id}>
                  <td>
                    <Checkbox checked={todo.done} onCheckedChange={() => onToggleTodo(todo.id)} />
                  </td>
                  <td>
                    <Text
                      size={3}
                      color={todo.done ? "default2" : "default1"}
                      style={{ textDecoration: todo.done ? "line-through" : "none" }}
                    >
                      {todo.title}
                    </Text>
                  </td>
                  <td>
                    <StatusBadge label={todo.category} variant="info" />
                  </td>
                  <td>
                    <StatusBadge
                      label={todo.priority}
                      variant={todo.priority === "High" ? "danger" : "warning"}
                    />
                  </td>
                  <td>
                    <Text size={2} color="default2">
                      {todo.due || "-"}
                    </Text>
                  </td>
                  <td>
                    <Button size="small" variant="tertiary" onClick={() => onDeleteTodo(todo.id)}>
                      <Trash2 size={14} />
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Box>
  );
};
