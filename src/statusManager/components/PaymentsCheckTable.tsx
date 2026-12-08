import { Box, Button, Text } from "@saleor/macaw-ui-next";
import { Check, MessageSquare, RefreshCw } from "lucide-react";
import { useState } from "react";
import { FormattedMessage } from "react-intl";

import { type OpsOrder } from "../types";
import { SectionOverviewStrip } from "./SectionOverviewStrip";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface PaymentsCheckTableProps {
  orders: OpsOrder[];
  onSelectOrder: (orderId: string) => void;
  onCheckLivePayment: (order: OpsOrder) => void;
  onMarkPaymentVerified: (order: OpsOrder) => void;
  onSendReminder: (order: OpsOrder) => void;
}

type PaymentFilter = "ALL" | "PAID" | "PENDING" | "COD";

export const PaymentsCheckTable = ({
  orders,
  onSelectOrder,
  onCheckLivePayment,
  onMarkPaymentVerified,
  onSendReminder,
}: PaymentsCheckTableProps) => {
  const [filter, setFilter] = useState<PaymentFilter>("ALL");

  const filtered = orders.filter(order => {
    if (filter === "PAID") {
      return !order.isCod && order.paymentVerified;
    }

    if (filter === "PENDING") {
      return !order.isCod && !order.paymentVerified;
    }

    if (filter === "COD") {
      return order.isCod;
    }

    return true;
  });

  return (
    <Box display="flex" flexDirection="column" gap={3}>
      <SectionOverviewStrip
        metrics={[
          {
            label: "Prepaid Verified",
            value: orders.filter(o => !o.isCod && o.paymentVerified).length,
            tone: "success",
          },
          {
            label: "Pending Verify",
            value: orders.filter(o => !o.isCod && !o.paymentVerified).length,
            tone: "warning",
          },
          {
            label: "COD / Partial Orders",
            value: orders.filter(o => o.isCod).length,
          },
        ]}
      />
      <div className={styles.controlsGroup}>
        {(["ALL", "PAID", "PENDING", "COD"] as PaymentFilter[]).map(item => (
          <Button
            key={item}
            size="small"
            variant={filter === item ? "primary" : "secondary"}
            onClick={() => setFilter(item)}
          >
            {item === "ALL"
              ? "All"
              : item === "PAID"
                ? "Paid"
                : item === "PENDING"
                  ? "Pending / Verify"
                  : "COD / Partial"}
          </Button>
        ))}
      </div>

      <div className={styles.tableWrapper}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Person (Customer)</th>
              <th>Order #</th>
              <th>Total / Paid / Balance</th>
              <th>UTR / Ref</th>
              <th>Status</th>
              <th>Payment Checking Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(order => {
              const balance = Math.max(0, order.amount - order.advancePaid);

              return (
                <tr key={order.id}>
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
                    <Button variant="tertiary" size="small" onClick={() => onSelectOrder(order.id)}>
                      #{order.number}
                    </Button>
                    <div>
                      <Text size={1} color="default2">
                        {order.created.slice(0, 10)}
                      </Text>
                    </div>
                  </td>
                  <td>
                    <strong>
                      {order.currency} {order.amount.toLocaleString()}
                    </strong>
                    <div>
                      <Text size={1} color="default2">
                        Paid: {order.advancePaid} • Bal: {balance}
                      </Text>
                    </div>
                  </td>
                  <td>
                    <Text size={2} color="default2">
                      {order.utrRef}
                    </Text>
                  </td>
                  <td>
                    {order.paymentVerified && !order.isCod ? (
                      <StatusBadge label="Paid & Verified" variant="success" />
                    ) : order.isCod ? (
                      <StatusBadge label={`COD (${order.codStatus})`} variant="purple" />
                    ) : (
                      <StatusBadge label="Verify Payment" variant="warning" />
                    )}
                  </td>
                  <td>
                    <div className={styles.controlsGroup}>
                      <Button
                        size="small"
                        variant="secondary"
                        onClick={() => onCheckLivePayment(order)}
                      >
                        <RefreshCw size={12} />
                        <FormattedMessage defaultMessage="Check Live" id="NtKOb8" />
                      </Button>
                      {!order.paymentVerified && (
                        <>
                          <Button
                            size="small"
                            variant="primary"
                            onClick={() => onMarkPaymentVerified(order)}
                          >
                            <Check size={12} />
                            <FormattedMessage defaultMessage="Mark Paid" id="wUUOBL" />
                          </Button>
                          <Button
                            size="small"
                            variant="secondary"
                            onClick={() => onSendReminder(order)}
                          >
                            <MessageSquare size={12} />
                            Remind
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Box>
  );
};
