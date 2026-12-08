import { Box, Button, Text } from "@saleor/macaw-ui-next";
import { IndianRupee, MessageSquare } from "lucide-react";

import { type CodConfirmationStatus, type CodRemittanceStatus, type OpsOrder } from "../types";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface CodControlTableProps {
  orders: OpsOrder[];
  onSelectOrder: (orderId: string) => void;
  onUpdateCodStatus: (order: OpsOrder, status: CodConfirmationStatus) => void;
  onUpdateCodRemittance: (order: OpsOrder, remittance: CodRemittanceStatus) => void;
  onRecordTokenAdvance: (order: OpsOrder, amount: number) => void;
  onSendPrepaidLink: (order: OpsOrder) => void;
}

const COD_CONFIRM_OPTIONS: CodConfirmationStatus[] = [
  "Unconfirmed",
  "Call Confirmed",
  "WhatsApp Confirmed",
  "Rejected / Fake",
];

const COD_REMITTANCE_OPTIONS: CodRemittanceStatus[] = [
  "Not Collected",
  "Pending Delivery",
  "With Courier (Settlement Pending)",
  "Settled in Bank",
  "RTO (No Cash)",
];

export const CodControlTable = ({
  orders,
  onSelectOrder,
  onUpdateCodStatus,
  onUpdateCodRemittance,
  onRecordTokenAdvance,
  onSendPrepaidLink,
}: CodControlTableProps) => {
  const codOrders = orders.filter(o => o.isCod);
  const currency = orders[0]?.currency ?? "INR";

  const unconfirmedCount = codOrders.filter(o => o.codStatus === "Unconfirmed").length;
  const withCourierAmount = codOrders
    .filter(o => o.codRemittance === "With Courier (Settlement Pending)")
    .reduce((sum, o) => sum + Math.max(0, o.amount - o.advancePaid), 0);
  const settledAmount = codOrders
    .filter(o => o.codRemittance === "Settled in Bank")
    .reduce((sum, o) => sum + o.amount, 0);
  const activeBalance = codOrders
    .filter(o => o.opsStage !== "Issue / RTO")
    .reduce((sum, o) => sum + Math.max(0, o.amount - o.advancePaid), 0);

  return (
    <Box display="flex" flexDirection="column" gap={4}>
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            COD Orders
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold">
              {codOrders.length}
            </Text>
          </Box>
          <Text size={1} color="default2">
            Active COD Balance: {currency} {activeBalance.toLocaleString()}
          </Text>
        </div>

        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            Unconfirmed COD
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold" color="critical1">
              {unconfirmedCount}
            </Text>
          </Box>
          <Text size={1} color="default2">
            Call / WhatsApp confirmation pending
          </Text>
        </div>

        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            Cash with Courier
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold" color="warning1">
              {currency} {withCourierAmount.toLocaleString()}
            </Text>
          </Box>
          <Text size={1} color="default2">
            Delivered, bank settlement pending
          </Text>
        </div>

        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            Settled in Bank
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold" color="success1">
              {currency} {settledAmount.toLocaleString()}
            </Text>
          </Box>
          <Text size={1} color="default2">
            Remitted by courier
          </Text>
        </div>
      </div>

      <div className={styles.tableWrapper}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Order #</th>
              <th>Customer</th>
              <th>COD Balance</th>
              <th>Risk</th>
              <th>Confirmation</th>
              <th>Courier Cash Remittance</th>
              <th>COD Actions</th>
            </tr>
          </thead>
          <tbody>
            {codOrders.length === 0 ? (
              <tr>
                <td colSpan={7}>
                  <Text size={2} color="default2">
                    No COD orders in selected timeframe.
                  </Text>
                </td>
              </tr>
            ) : (
              codOrders.map(order => {
                const balance =
                  order.codRemittance === "Settled in Bank"
                    ? 0
                    : Math.max(0, order.amount - order.advancePaid);
                const isHighRisk = order.codRisk.toLowerCase().includes("high");

                return (
                  <tr key={order.id}>
                    <td>
                      <Button
                        variant="tertiary"
                        size="small"
                        onClick={() => onSelectOrder(order.id)}
                      >
                        #{order.number}
                      </Button>
                    </td>
                    <td>
                      <Text fontWeight="bold" size={3}>
                        {order.customerName}
                      </Text>
                      <div>
                        <Text size={1} color="default2">
                          {order.customerPhone !== "-" ? order.customerPhone : order.customerEmail}
                        </Text>
                      </div>
                    </td>
                    <td>
                      <strong>
                        {order.currency} {balance.toLocaleString()}
                      </strong>
                      <div>
                        <Text size={1} color="default2">
                          Adv: {order.advancePaid}
                        </Text>
                      </div>
                    </td>
                    <td>
                      <StatusBadge
                        label={order.codRisk}
                        variant={isHighRisk ? "danger" : "success"}
                      />
                    </td>
                    <td>
                      <select
                        className={styles.nativeSelect}
                        value={order.codStatus}
                        onChange={e =>
                          onUpdateCodStatus(order, e.target.value as CodConfirmationStatus)
                        }
                      >
                        {COD_CONFIRM_OPTIONS.map(opt => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        className={styles.nativeSelect}
                        value={order.codRemittance}
                        onChange={e =>
                          onUpdateCodRemittance(order, e.target.value as CodRemittanceStatus)
                        }
                      >
                        {COD_REMITTANCE_OPTIONS.map(opt => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <div className={styles.controlsGroup}>
                        {order.advancePaid === 0 && (
                          <Button
                            size="small"
                            variant="secondary"
                            onClick={() => onRecordTokenAdvance(order, 200)}
                          >
                            <IndianRupee size={12} />
                            200 Token
                          </Button>
                        )}
                        <Button
                          size="small"
                          variant="secondary"
                          onClick={() => onSendPrepaidLink(order)}
                        >
                          <MessageSquare size={12} />
                          Prepaid Link
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </Box>
  );
};
