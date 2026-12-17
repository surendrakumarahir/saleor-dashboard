import { Box, Button, Checkbox, Input, Text } from "@saleor/macaw-ui-next";
import { Plus, Trash2 } from "lucide-react";
import { type FormEvent, useState } from "react";

import { type OpsOrder } from "../types";
import { SectionOverviewStrip } from "./SectionOverviewStrip";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface OrderTasksPanelProps {
  orders: OpsOrder[];
  staffOptions: Array<{ id: string; label: string }>;
  onSelectOrder: (orderId: string) => void;
  onAddOrderTask: (
    orderId: string,
    title: string,
    assignee: string,
    priority: "High" | "Medium" | "Low",
  ) => void;
  onToggleOrderTask: (orderId: string, taskId: string) => void;
  onDeleteOrderTask?: (orderId: string, taskId: string) => void;
}

export const OrderTasksPanel = ({
  orders,
  staffOptions,
  onSelectOrder,
  onAddOrderTask,
  onToggleOrderTask,
  onDeleteOrderTask,
}: OrderTasksPanelProps) => {
  const [title, setTitle] = useState("");
  const [selectedOrderId, setSelectedOrderId] = useState(orders[0]?.id ?? "");
  const [assignee, setAssignee] = useState(staffOptions[0]?.label ?? "Admin");
  const [priority, setPriority] = useState<"High" | "Medium" | "Low">("Medium");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "OPEN" | "DONE">("ALL");

  const allTasks = orders.flatMap(order =>
    order.tasks.map(task => ({
      ...task,
      orderId: order.id,
      orderNumber: order.number,
    })),
  );
  const filteredTasks = allTasks.filter(task => {
    if (statusFilter === "OPEN") return !task.done;

    if (statusFilter === "DONE") return task.done;

    return true;
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    const targetOrderId = selectedOrderId || orders[0]?.id;

    if (!title.trim() || !targetOrderId) {
      return;
    }

    onAddOrderTask(targetOrderId, title.trim(), assignee, priority);
    setTitle("");
  };

  return (
    <Box display="flex" flexDirection="column" gap={4}>
      <SectionOverviewStrip
        metrics={[
          { label: "Total Order Tasks", value: allTasks.length },
          {
            label: "Open Tasks",
            value: allTasks.filter(t => !t.done).length,
            tone: "warning",
          },
          {
            label: "Completed",
            value: allTasks.filter(t => t.done).length,
            tone: "success",
          },
        ]}
      />
      <form onSubmit={handleSubmit} className={styles.personalForm}>
        <Input
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="Add order task (e.g. Call customer for COD confirmation)..."
          required
        />
        <select
          className={styles.nativeSelect}
          value={selectedOrderId || orders[0]?.id || ""}
          onChange={e => setSelectedOrderId(e.target.value)}
        >
          {orders.map(o => (
            <option key={o.id} value={o.id}>
              #{o.number} — {o.customerName}
            </option>
          ))}
        </select>
        <select
          className={styles.nativeSelect}
          value={assignee}
          onChange={e => setAssignee(e.target.value)}
        >
          {staffOptions.length > 0 ? (
            staffOptions.map(s => (
              <option key={s.id} value={s.label}>
                {s.label}
              </option>
            ))
          ) : (
            <option value="Admin">Admin</option>
          )}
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
        <Button type="submit" variant="primary" size="small" disabled={orders.length === 0}>
          <Plus size={14} />
          Add Task
        </Button>
      </form>

      <div className={styles.controlsGroup}>
        {(["ALL", "OPEN", "DONE"] as const).map(f => (
          <Button
            key={f}
            size="small"
            variant={statusFilter === f ? "primary" : "secondary"}
            onClick={() => setStatusFilter(f)}
          >
            {f === "ALL" ? "All" : f === "OPEN" ? "Open" : "Completed"}
          </Button>
        ))}
      </div>

      <div className={styles.tableWrapper} style={{ maxHeight: 500, overflowY: "auto" }}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Done</th>
              <th>Task</th>
              <th>Order #</th>
              <th>Assigned To</th>
              <th>Priority</th>
              {onDeleteOrderTask && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {filteredTasks.length === 0 ? (
              <tr>
                <td colSpan={onDeleteOrderTask ? 6 : 5}>
                  <Text size={2} color="default2">
                    No order tasks yet. Add one above or inside any Order Drawer.
                  </Text>
                </td>
              </tr>
            ) : (
              filteredTasks.map(task => (
                <tr key={task.id}>
                  <td>
                    <Checkbox
                      checked={task.done}
                      onCheckedChange={() => onToggleOrderTask(task.orderId, task.id)}
                    />
                  </td>
                  <td>
                    <Text
                      size={3}
                      color={task.done ? "default2" : "default1"}
                      style={{ textDecoration: task.done ? "line-through" : "none" }}
                    >
                      {task.title}
                    </Text>
                  </td>
                  <td>
                    <Button
                      variant="tertiary"
                      size="small"
                      onClick={() => onSelectOrder(task.orderId)}
                    >
                      #{task.orderNumber}
                    </Button>
                  </td>
                  <td>{task.assignee}</td>
                  <td>
                    <StatusBadge
                      label={task.priority}
                      variant={task.priority === "High" ? "danger" : "info"}
                    />
                  </td>
                  {onDeleteOrderTask && (
                    <td>
                      <Button
                        variant="tertiary"
                        size="small"
                        onClick={() => onDeleteOrderTask(task.orderId, task.id)}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Box>
  );
};
