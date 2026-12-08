import { Box, Button, Text } from "@saleor/macaw-ui-next";
import { ArrowRight } from "lucide-react";

import {
  type OpsOrder,
  type PersonalTodoItem,
  type RevenueSummary,
} from "../types";
import { type StatusHubTab } from "../urls";
import { OPS_STAGES } from "../utils";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface OverviewPanelProps {
  orders: OpsOrder[];
  revenueSummary: RevenueSummary;
  personalTodos: PersonalTodoItem[];
  onNavigateTab: (tab: StatusHubTab) => void;
  onSelectOrder: (orderId: string) => void;
}

export const OverviewPanel = ({
  orders,
  revenueSummary,
  personalTodos,
  onNavigateTab,
  onSelectOrder,
}: OverviewPanelProps) => {
  const delayedOrders = orders.filter(o => o.delayed);
  const pendingVerify = orders.filter(o => !o.isCod && !o.paymentVerified);
  const codOrders = orders.filter(o => o.isCod);
  const unconfirmedCod = codOrders.filter(o => o.codStatus === "Unconfirmed");
  const inTransitCount = orders.filter(
    o => o.opsStage === "In Transit" || o.opsStage === "Out for Delivery",
  ).length;
  const openOrderTasks = orders.flatMap(o => o.tasks).filter(t => !t.done).length;
  const openPersonalTodos = personalTodos.filter(t => !t.done).length;

  return (
    <Box display="flex" flexDirection="column" gap={4}>
      <div className={styles.revenueGrid}>
        {/* Operations & Order Workflow Overview */}
        <div className={styles.panelCard}>
          <Box display="flex" justifyContent="space-between" alignItems="center" marginBottom={3}>
            <Text size={4} fontWeight="bold">
              Order Workflow Overview
            </Text>
            <Button size="small" variant="tertiary" onClick={() => onNavigateTab("workflow")}>
              Open Board <ArrowRight size={12} />
            </Button>
          </Box>
          <Box display="flex" gap={2} flexWrap="wrap">
            {OPS_STAGES.map(stage => {
              const count = orders.filter(o => o.opsStage === stage).length;

              return (
                <Box
                  key={stage}
                  padding={2}
                  borderRadius={2}
                  borderWidth={1}
                  borderStyle="solid"
                  borderColor="default1"
                  style={{ minWidth: 110 }}
                >
                  <Text size={1} color="default2">
                    {stage}
                  </Text>
                  <div>
                    <Text size={4} fontWeight="bold">
                      {count}
                    </Text>
                  </div>
                </Box>
              );
            })}
          </Box>
        </div>

        {/* Revenue & Payment Overview */}
        <div className={styles.panelCard}>
          <Box display="flex" justifyContent="space-between" alignItems="center" marginBottom={3}>
            <Text size={4} fontWeight="bold">
              Revenue &amp; Payment Overview
            </Text>
            <Button size="small" variant="tertiary" onClick={() => onNavigateTab("revenue")}>
              Analytics <ArrowRight size={12} />
            </Button>
          </Box>
          <Box display="flex" flexDirection="column" gap={2}>
            <Box display="flex" justifyContent="space-between">
              <Text size={2} color="default2">
                Gross Value
              </Text>
              <Text size={3} fontWeight="bold">
                {revenueSummary.currency} {revenueSummary.grossValue.toLocaleString()}
              </Text>
            </Box>
            <Box display="flex" justifyContent="space-between">
              <Text size={2} color="default2">
                Collected ({revenueSummary.collectionPct}%)
              </Text>
              <Text size={3} fontWeight="bold" color="success1">
                {revenueSummary.currency} {revenueSummary.totalCollected.toLocaleString()}
              </Text>
            </Box>
            <Box display="flex" justifyContent="space-between">
              <Text size={2} color="default2">
                Pending Collection
              </Text>
              <Text size={3} fontWeight="bold" color="warning1">
                {revenueSummary.currency} {revenueSummary.pendingCollection.toLocaleString()}
              </Text>
            </Box>
            <Box display="flex" justifyContent="space-between">
              <Text size={2} color="default2">
                Pending Verify / Unconfirmed COD
              </Text>
              <StatusBadge
                label={`${pendingVerify.length} Verify • ${unconfirmedCod.length} COD`}
                variant={pendingVerify.length + unconfirmedCod.length > 0 ? "warning" : "success"}
              />
            </Box>
          </Box>
        </div>
      </div>

      <div className={styles.revenueGrid}>
        {/* Attention Needed / Delayed Orders */}
        <div className={styles.panelCard}>
          <Box display="flex" justifyContent="space-between" alignItems="center" marginBottom={3}>
            <Text size={4} fontWeight="bold">
              Attention Needed ({delayedOrders.length})
            </Text>
            <Button size="small" variant="tertiary" onClick={() => onNavigateTab("payments")}>
              Verify Payments <ArrowRight size={12} />
            </Button>
          </Box>
          {delayedOrders.length === 0 ? (
            <Text size={2} color="default2">
              All orders are on track!
            </Text>
          ) : (
            <Box display="flex" flexDirection="column" gap={2}>
              {delayedOrders.slice(0, 5).map(order => (
                <Box
                  key={order.id}
                  display="flex"
                  justifyContent="space-between"
                  alignItems="center"
                  padding={2}
                  borderRadius={2}
                  borderWidth={1}
                  borderStyle="solid"
                  borderColor="default1"
                  style={{ cursor: "pointer" }}
                  onClick={() => onSelectOrder(order.id)}
                >
                  <Box>
                    <Text size={3} fontWeight="bold">
                      #{order.number} — {order.customerName}
                    </Text>
                    <div>
                      <Text size={1} color="default2">
                        {order.opsStage} • {order.currency} {order.amount.toLocaleString()}
                      </Text>
                    </div>
                  </Box>
                  <StatusBadge label="SLA Alert" variant="danger" />
                </Box>
              ))}
            </Box>
          )}
        </div>

        {/* COD, Delivery & Workspace Summary */}
        <div className={styles.panelCard}>
          <Text size={4} fontWeight="bold">
            Delivery, COD &amp; Tasks Summary
          </Text>
          <Box display="flex" flexDirection="column" gap={3} marginTop={3}>
            <Box display="flex" justifyContent="space-between" alignItems="center">
              <Text size={2}>COD Control ({codOrders.length} orders)</Text>
              <Button size="small" variant="secondary" onClick={() => onNavigateTab("cod")}>
                Manage COD
              </Button>
            </Box>
            <Box display="flex" justifyContent="space-between" alignItems="center">
              <Text size={2}>In Transit / Out for Delivery ({inTransitCount})</Text>
              <Button size="small" variant="secondary" onClick={() => onNavigateTab("delivery")}>
                Track Delivery
              </Button>
            </Box>
            <Box display="flex" justifyContent="space-between" alignItems="center">
              <Text size={2}>Open Order Team Tasks ({openOrderTasks})</Text>
              <Button size="small" variant="secondary" onClick={() => onNavigateTab("tasks")}>
                Order Tasks
              </Button>
            </Box>
            <Box display="flex" justifyContent="space-between" alignItems="center">
              <Text size={2}>My Dev &amp; Personal Todo ({openPersonalTodos})</Text>
              <Button
                size="small"
                variant="secondary"
                onClick={() => onNavigateTab("personalTodo")}
              >
                My Workspace
              </Button>
            </Box>
          </Box>
        </div>
      </div>
    </Box>
  );
};
