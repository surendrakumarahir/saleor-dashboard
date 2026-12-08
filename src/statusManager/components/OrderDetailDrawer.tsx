import useNavigator from "@dashboard/hooks/useNavigator";
import { orderUrl } from "@dashboard/orders/urls";
import { Box, Button, Checkbox, Input, Text } from "@saleor/macaw-ui-next";
import { Check, ExternalLink, MessageSquare, RefreshCw, X } from "lucide-react";
import { type FormEvent, useState } from "react";

import { type OpsOrder } from "../types";
import { DELIVERY_STEPS } from "../utils";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface OrderDetailDrawerProps {
  order: OpsOrder | null;
  staffOptions: Array<{ id: string; label: string }>;
  onClose: () => void;
  onCheckLivePayment: (order: OpsOrder) => void;
  onMarkPaymentVerified: (order: OpsOrder) => void;
  onSendReminder: (order: OpsOrder) => void;
  onAddOrderTask: (
    orderId: string,
    title: string,
    assignee: string,
    priority: "High" | "Medium" | "Low",
  ) => void;
  onToggleOrderTask: (orderId: string, taskId: string) => void;
}

export const OrderDetailDrawer = ({
  order,
  staffOptions,
  onClose,
  onCheckLivePayment,
  onMarkPaymentVerified,
  onSendReminder,
  onAddOrderTask,
  onToggleOrderTask,
}: OrderDetailDrawerProps) => {
  const navigate = useNavigator();
  const [taskTitle, setTaskTitle] = useState("");

  if (!order) {
    return null;
  }

  const handleAddTask = (e: FormEvent) => {
    e.preventDefault();

    if (!taskTitle.trim()) {
      return;
    }

    onAddOrderTask(order.id, taskTitle.trim(), staffOptions[0]?.label ?? "Admin", "Medium");
    setTaskTitle("");
  };

  return (
    <>
      <div className={styles.drawerBackdrop} onClick={onClose} />
      <aside className={styles.drawerPanel}>
        <Box
          padding={4}
          borderBottomWidth={1}
          borderBottomStyle="solid"
          borderColor="default1"
          display="flex"
          justifyContent="space-between"
          alignItems="center"
        >
          <Box>
            <Text size={5} fontWeight="bold">
              Order #{order.number} — {order.currency} {order.amount.toLocaleString()}
            </Text>
            <div>
              <Text size={2} color="default2">
                {order.customerName} (
                {order.customerPhone !== "-" ? order.customerPhone : order.customerEmail}) •{" "}
                {order.opsStage}
              </Text>
            </div>
          </Box>
          <Button size="small" variant="secondary" onClick={onClose}>
            <X size={14} />
          </Button>
        </Box>

        <div className={styles.drawerBody}>
          <Box display="flex" justifyContent="flex-end">
            <Button size="small" variant="secondary" onClick={() => navigate(orderUrl(order.id))}>
              <ExternalLink size={12} />
              Open Full Saleor Order
            </Button>
          </Box>

          <div className={styles.panelCard}>
            <Text size={2} fontWeight="bold" color="default2">
              PAYMENT &amp; COD STATUS
            </Text>
            <Box display="flex" justifyContent="space-between" alignItems="center" marginY={2}>
              <Text size={3}>{order.isCod ? "COD / Partial" : "Prepaid"}</Text>
              {order.paymentVerified && !order.isCod ? (
                <StatusBadge label="Paid & Verified" variant="success" />
              ) : order.isCod ? (
                <StatusBadge label={`COD (${order.codStatus})`} variant="purple" />
              ) : (
                <StatusBadge label="Verify Payment" variant="warning" />
              )}
            </Box>
            <Text size={2} color="default2">
              Ref: {order.utrRef}
            </Text>
            {order.isCod && (
              <Box marginTop={1}>
                <Text size={2} color="default2">
                  Remittance: {order.codRemittance}
                </Text>
              </Box>
            )}
            <Box display="flex" gap={2} marginTop={3} flexWrap="wrap">
              <Button size="small" variant="secondary" onClick={() => onCheckLivePayment(order)}>
                <RefreshCw size={12} />
                Check Live
              </Button>
              {!order.paymentVerified && (
                <>
                  <Button
                    size="small"
                    variant="primary"
                    onClick={() => onMarkPaymentVerified(order)}
                  >
                    <Check size={12} />
                    Mark Paid
                  </Button>
                  <Button size="small" variant="secondary" onClick={() => onSendReminder(order)}>
                    <MessageSquare size={12} />
                    Remind
                  </Button>
                </>
              )}
            </Box>
          </div>

          <div className={styles.panelCard}>
            <Text size={2} fontWeight="bold" color="default2">
              DELIVERY TIMELINE ({order.courier} • {order.trackingId})
            </Text>
            <Box display="flex" flexDirection="column" gap={2} marginTop={2}>
              {DELIVERY_STEPS.slice(0, 5).map((step, idx) => {
                const done = idx <= order.deliveryStep && order.deliveryStep !== 5;

                return (
                  <Box key={step} display="flex" alignItems="center" gap={2}>
                    <span
                      className={`${styles.timelineDot} ${done ? styles.timelineDotDone : ""}`}
                    />
                    <Text
                      size={2}
                      fontWeight={done ? "bold" : "regular"}
                      color={done ? "default1" : "default2"}
                    >
                      {step}
                    </Text>
                  </Box>
                );
              })}
            </Box>
          </div>

          <div className={styles.panelCard}>
            <Text size={2} fontWeight="bold" color="default2">
              ORDER TASKS ({order.tasks.length})
            </Text>
            <Box display="flex" flexDirection="column" gap={2} marginY={2}>
              {order.tasks.length === 0 ? (
                <Text size={2} color="default2">
                  No tasks on this order.
                </Text>
              ) : (
                order.tasks.map(t => (
                  <Box key={t.id} display="flex" alignItems="center" gap={2}>
                    <Checkbox
                      checked={t.done}
                      onCheckedChange={() => onToggleOrderTask(order.id, t.id)}
                    />
                    <Text
                      size={2}
                      color={t.done ? "default2" : "default1"}
                      style={{ textDecoration: t.done ? "line-through" : "none" }}
                    >
                      {t.title}
                    </Text>
                  </Box>
                ))
              )}
            </Box>
            <form onSubmit={handleAddTask} style={{ display: "flex", gap: 6 }}>
              <Input
                value={taskTitle}
                onChange={e => setTaskTitle(e.target.value)}
                placeholder="Quick add task..."
              />
              <Button type="submit" size="small" variant="secondary">
                Add
              </Button>
            </form>
          </div>

          <div className={styles.panelCard}>
            <Text size={2} fontWeight="bold" color="default2">
              ACTIVITY AUDIT LOG
            </Text>
            <Box display="flex" flexDirection="column" gap={1} marginTop={2}>
              {order.logs.length === 0 ? (
                <Text size={2} color="default2">
                  No activity logged yet.
                </Text>
              ) : (
                order.logs.map((log, i) => (
                  <Text key={i} size={2} color="default2">
                    {log}
                  </Text>
                ))
              )}
            </Box>
          </div>
        </div>
      </aside>
    </>
  );
};
