import { Box, Button, Checkbox, Text } from "@saleor/macaw-ui-next";
import { ArrowRight, CheckCircle2, Clock, Kanban, Table as TableIcon } from "lucide-react";
import { useState } from "react";
import { FormattedMessage } from "react-intl";

import { type OpsOrder, type OpsStage } from "../types";
import { DELIVERY_STEPS, OPS_STAGES } from "../utils";
import { SectionOverviewStrip } from "./SectionOverviewStrip";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface WorkflowBoardProps {
  orders: OpsOrder[];
  delayedOnly: boolean;
  onToggleDelayed: () => void;
  onSelectOrder: (orderId: string) => void;
  onMoveNextStage: (order: OpsOrder) => void;
  onBulkMoveStage: (orderIds: string[], stage: OpsStage) => void;
}

export const WorkflowBoard = ({
  orders,
  delayedOnly,
  onToggleDelayed,
  onSelectOrder,
  onMoveNextStage,
  onBulkMoveStage,
}: WorkflowBoardProps) => {
  const [viewMode, setViewMode] = useState<"kanban" | "table">("kanban");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const toggleSelect = (orderId: string) => {
    setSelectedIds(prev =>
      prev.includes(orderId) ? prev.filter(id => id !== orderId) : [...prev, orderId],
    );
  };

  const renderPaymentBadge = (order: OpsOrder) => {
    if (!order.isCod && order.paymentVerified) {
      return <StatusBadge label="Paid & Verified" variant="success" />;
    }

    if (order.isCod) {
      const bal = Math.max(0, order.amount - order.advancePaid);

      return (
        <StatusBadge
          label={order.advancePaid > 0 ? `Token ${order.advancePaid} • COD ${bal}` : `COD ${bal}`}
          variant="purple"
        />
      );
    }

    return <StatusBadge label="Verify Payment" variant="warning" />;
  };

  return (
    <Box display="flex" flexDirection="column" gap={3}>
      <SectionOverviewStrip
        metrics={[
          { label: "Total in Workflow", value: orders.length },
          {
            label: "Ready to Pack",
            value: orders.filter(o => o.opsStage === "Ready to Pack").length,
            tone: "success",
          },
          {
            label: "In Transit / OFD",
            value: orders.filter(
              o => o.opsStage === "In Transit" || o.opsStage === "Out for Delivery",
            ).length,
          },
          {
            label: "Delayed / SLA",
            value: orders.filter(o => o.delayed).length,
            tone: "danger",
          },
        ]}
      />
      <div className={styles.controlsRow}>
        <div className={styles.controlsGroup}>
          <Button
            variant={delayedOnly ? "primary" : "secondary"}
            size="small"
            onClick={onToggleDelayed}
          >
            <Clock size={14} />
            <FormattedMessage
              defaultMessage="Delayed / Attention Only"
              id="Cce0AR"
            />
          </Button>
        </div>

        <div className={styles.controlsGroup}>
          <Button
            variant={viewMode === "kanban" ? "primary" : "secondary"}
            size="small"
            onClick={() => setViewMode("kanban")}
          >
            <Kanban size={14} />
            <FormattedMessage defaultMessage="Kanban" id="FNmcvB" />
          </Button>
          <Button
            variant={viewMode === "table" ? "primary" : "secondary"}
            size="small"
            onClick={() => setViewMode("table")}
          >
            <TableIcon size={14} />
            <FormattedMessage defaultMessage="Table (Bulk)" id="DbIJtM" />
          </Button>
        </div>
      </div>

      {viewMode === "table" && selectedIds.length > 0 && (
        <Box
          padding={3}
          borderRadius={3}
          borderWidth={1}
          borderStyle="solid"
          borderColor="default1"
          backgroundColor="default2"
          display="flex"
          justifyContent="space-between"
          alignItems="center"
          flexWrap="wrap"
          gap={2}
        >
          <Text size={3} fontWeight="bold">
            {selectedIds.length} orders selected
          </Text>
          <div className={styles.controlsGroup}>
            <Button
              size="small"
              variant="primary"
              onClick={() => {
                onBulkMoveStage(selectedIds, "Ready to Pack");
                setSelectedIds([]);
              }}
            >
              Bulk: Ready to Pack
            </Button>
            <Button size="small" variant="secondary" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
          </div>
        </Box>
      )}

      {viewMode === "kanban" ? (
        <div className={styles.kanbanBoard}>
          {OPS_STAGES.map(stage => {
            const colOrders = orders.filter(o => o.opsStage === stage);
            const isIssue = stage === "Issue / RTO";

            return (
              <div
                key={stage}
                className={`${styles.kanbanCol} ${isIssue ? styles.kanbanColIssue : ""}`}
              >
                <div className={styles.kanbanColHead}>
                  <Text size={3} fontWeight="bold">
                    {stage}
                  </Text>
                  <StatusBadge
                    label={String(colOrders.length)}
                    variant={isIssue ? "danger" : "info"}
                  />
                </div>

                {colOrders.length === 0 ? (
                  <Box padding={3}>
                    <Text size={2} color="default2">
                      No orders
                    </Text>
                  </Box>
                ) : (
                  colOrders.map(order => (
                    <div
                      key={order.id}
                      className={`${styles.orderCard} ${order.delayed ? styles.orderCardDelayed : ""}`}
                      onClick={() => onSelectOrder(order.id)}
                    >
                      <Box display="flex" justifyContent="space-between" alignItems="center">
                        <Text size={3} fontWeight="bold">
                          #{order.number}
                        </Text>
                        <Text size={3} fontWeight="bold">
                          {order.currency} {order.amount.toLocaleString()}
                        </Text>
                      </Box>

                      <Text size={2}>{order.customerName}</Text>

                      <Box display="flex" gap={1} flexWrap="wrap">
                        {renderPaymentBadge(order)}
                        {order.delayed && <StatusBadge label="SLA!" variant="danger" />}
                      </Box>

                      {order.isCod && (
                        <Text size={1} color="default2">
                          COD: {order.codStatus}
                        </Text>
                      )}

                      <Box
                        display="flex"
                        justifyContent="space-between"
                        alignItems="center"
                        marginTop={1}
                      >
                        <Button
                          size="small"
                          variant="secondary"
                          onClick={e => {
                            e.stopPropagation();
                            onSelectOrder(order.id);
                          }}
                        >
                          Details
                        </Button>
                        {stage !== "Delivered" && stage !== "Issue / RTO" ? (
                          <Button
                            size="small"
                            variant="primary"
                            onClick={e => {
                              e.stopPropagation();
                              onMoveNextStage(order);
                            }}
                          >
                            Next <ArrowRight size={12} />
                          </Button>
                        ) : (
                          <CheckCircle2 size={16} color={isIssue ? "#dc2626" : "#16a34a"} />
                        )}
                      </Box>
                    </div>
                  ))
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className={styles.tableWrapper}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th />
                <th>Order #</th>
                <th>Customer</th>
                <th>Total</th>
                <th>Payment</th>
                <th>Stage</th>
                <th>Delivery</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {orders.map(order => (
                <tr
                  key={order.id}
                  onClick={() => onSelectOrder(order.id)}
                  style={{ cursor: "pointer" }}
                >
                  <td onClick={e => e.stopPropagation()}>
                    <Checkbox
                      checked={selectedIds.includes(order.id)}
                      onCheckedChange={() => toggleSelect(order.id)}
                    />
                  </td>
                  <td>
                    <strong>#{order.number}</strong>{" "}
                    {order.delayed && <StatusBadge label="SLA" variant="danger" />}
                  </td>
                  <td>
                    {order.customerName}
                    <div>
                      <Text size={1} color="default2">
                        {order.created.slice(0, 10)}
                      </Text>
                    </div>
                  </td>
                  <td>
                    {order.currency} {order.amount.toLocaleString()}
                  </td>
                  <td>{renderPaymentBadge(order)}</td>
                  <td>
                    <StatusBadge label={order.opsStage} variant="info" />
                  </td>
                  <td>
                    {order.courier} ({DELIVERY_STEPS[order.deliveryStep] ?? "Packed"})
                  </td>
                  <td onClick={e => e.stopPropagation()}>
                    <Button size="small" variant="secondary" onClick={() => onMoveNextStage(order)}>
                      Next Stage <ArrowRight size={12} />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Box>
  );
};
