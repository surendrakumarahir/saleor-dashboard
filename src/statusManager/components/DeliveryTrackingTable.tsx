import { Box, Button } from "@saleor/macaw-ui-next";

import { type OpsOrder } from "../types";
import { DELIVERY_STEPS } from "../utils";
import { SectionOverviewStrip } from "./SectionOverviewStrip";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface DeliveryTrackingTableProps {
  orders: OpsOrder[];
  onSelectOrder: (orderId: string) => void;
  onUpdateDeliveryStep: (order: OpsOrder, stepIndex: number) => void;
}

export const DeliveryTrackingTable = ({
  orders,
  onSelectOrder,
  onUpdateDeliveryStep,
}: DeliveryTrackingTableProps) => (
  <Box display="flex" flexDirection="column" gap={3}>
    <SectionOverviewStrip
      metrics={[
        {
          label: "Packing / Pickup",
          value: orders.filter(o => o.deliveryStep <= 1).length,
        },
        {
          label: "In Transit / OFD",
          value: orders.filter(o => o.deliveryStep === 2 || o.deliveryStep === 3).length,
          tone: "warning",
        },
        {
          label: "Delivered",
          value: orders.filter(o => o.deliveryStep === 4).length,
          tone: "success",
        },
        {
          label: "RTO / Failed",
          value: orders.filter(o => o.deliveryStep === 5).length,
          tone: "danger",
        },
      ]}
    />
    <div className={styles.tableWrapper}>
    <table className={styles.table}>
      <thead>
        <tr>
          <th>Order #</th>
          <th>Customer</th>
          <th>Courier</th>
          <th>Tracking ID</th>
          <th>Delivery Stage</th>
          <th>Update Delivery Stage</th>
        </tr>
      </thead>
      <tbody>
        {orders.map(order => (
          <tr key={order.id}>
            <td>
              <Button variant="tertiary" size="small" onClick={() => onSelectOrder(order.id)}>
                #{order.number}
              </Button>
            </td>
            <td>{order.customerName}</td>
            <td>{order.courier}</td>
            <td>
              <code>{order.trackingId}</code>
            </td>
            <td>
              <StatusBadge
                label={DELIVERY_STEPS[order.deliveryStep] ?? "Order Packed"}
                variant={order.deliveryStep === 5 ? "danger" : "info"}
              />
            </td>
            <td>
              <select
                className={styles.nativeSelect}
                value={order.deliveryStep}
                onChange={e => onUpdateDeliveryStep(order, Number(e.target.value))}
              >
                {DELIVERY_STEPS.map((step, idx) => (
                  <option key={step} value={idx}>
                    {step}
                  </option>
                ))}
              </select>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
  </Box>
);
