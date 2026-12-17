import { Box, Button, Text } from "@saleor/macaw-ui-next";
import { useMemo, useState } from "react";
import { FormattedMessage } from "react-intl";

import { type OpsOrder, type RevenueSummary } from "../types";
import { StatusBadge } from "./StatusBadge";
import styles from "./StatusHubPage.module.css";

interface RevenueAnalyticsProps {
  orders: OpsOrder[];
  summary: RevenueSummary;
}

type ChartGranularity = "DAY" | "MONTH";

interface BucketData {
  key: string;
  label: string;
  paid: number;
  cod: number;
  pending: number;
  ordersCount: number;
  sortKey: number;
}

export const RevenueAnalytics = ({ orders, summary }: RevenueAnalyticsProps) => {
  const [granularity, setGranularity] = useState<ChartGranularity>("DAY");
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const buckets: BucketData[] = useMemo(() => {
    const map: Record<string, BucketData> = {};

    orders.forEach(order => {
      if (order.opsStage === "Issue / RTO") {
        return;
      }

      const dt = new Date(order.created);
      const key =
        granularity === "DAY"
          ? order.created.slice(0, 10)
          : `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      const label =
        granularity === "DAY"
          ? dt.toLocaleDateString("en-US", { day: "2-digit", month: "short" })
          : dt.toLocaleDateString("en-US", { month: "short", year: "2-digit" });

      if (!map[key]) {
        map[key] = {
          key,
          label,
          paid: 0,
          cod: 0,
          pending: 0,
          ordersCount: 0,
          sortKey: new Date(key).getTime(),
        };
      }

      map[key].ordersCount += 1;

      if (!order.isCod && order.paymentVerified) {
        map[key].paid += order.amount;
      } else {
        const collected =
          order.codRemittance === "Settled in Bank" ? order.amount : order.advancePaid;

        map[key].cod += collected;
        map[key].pending += Math.max(0, order.amount - collected);
      }
    });

    return Object.values(map).sort((a, b) => a.sortKey - b.sortKey);
  }, [orders, granularity]);

  const maxBucketTotal = useMemo(
    () => Math.max(1, ...buckets.map(b => b.paid + b.cod + b.pending)),
    [buckets],
  );

  const activeBucket = buckets.find(b => b.key === hoveredKey) ?? buckets[buckets.length - 1] ?? null;

  const activeOrders = orders.filter(o => o.opsStage !== "Issue / RTO");
  const prepaidOrders = activeOrders.filter(o => !o.isCod);
  const codOrders = activeOrders.filter(o => o.isCod);
  const rtoOrders = orders.filter(o => o.opsStage === "Issue / RTO");
  const totalOrderValue = Math.round((summary.grossValue + summary.rtoLoss) * 100) / 100;

  return (
    <Box display="flex" flexDirection="column" gap={4}>
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            <FormattedMessage defaultMessage="Total Order Value" id="qbOFp9" />
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold">
              {summary.currency} {totalOrderValue.toLocaleString()}
            </Text>
          </Box>
          <Text size={1} color="default2">
            {orders.length} total orders (Active + RTO/Cancelled)
          </Text>
        </div>

        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            <FormattedMessage defaultMessage="Gross Order Value" id="SQBtmK" />
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold">
              {summary.currency} {summary.grossValue.toLocaleString()}
            </Text>
          </Box>
          <Text size={1} color="default2">
            {activeOrders.length} active orders
          </Text>
        </div>

        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            <FormattedMessage defaultMessage="Total Payment Collected" id="sl+n5i" />
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold" color="success1">
              {summary.currency} {summary.totalCollected.toLocaleString()}
            </Text>
          </Box>
          <Text size={1} color="default2">
            {summary.collectionPct}% collected (Prepaid + COD settled)
          </Text>
        </div>

        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            <FormattedMessage defaultMessage="Pending Collection" id="5hKvwu" />
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold" color="warning1">
              {summary.currency} {summary.pendingCollection.toLocaleString()}
            </Text>
          </Box>
          <Text size={1} color="default2">
            Unverified + COD pending settlement
          </Text>
        </div>

        <div className={styles.kpiCard}>
          <Text size={2} color="default2">
            <FormattedMessage defaultMessage="RTO / Cancelled Value" id="TCzuqI" />
          </Text>
          <Box marginTop={1}>
            <Text size={6} fontWeight="bold" color="critical1">
              {summary.currency} {summary.rtoLoss.toLocaleString()}
            </Text>
          </Box>
          <Text size={1} color="default2">
            {rtoOrders.length} cancelled/RTO orders
          </Text>
        </div>
      </div>

      <div className={styles.revenueGrid}>
        <div className={styles.panelCard}>
          <Box
            display="flex"
            justifyContent="space-between"
            alignItems="center"
            flexWrap="wrap"
            gap={2}
          >
            <Text size={4} fontWeight="bold">
              <FormattedMessage defaultMessage="Revenue & Collection Graph" id="2fitb9" />
            </Text>

            <div className={styles.controlsGroup}>
              <Button
                size="small"
                variant={granularity === "DAY" ? "primary" : "secondary"}
                onClick={() => setGranularity("DAY")}
              >
                By Day
              </Button>
              <Button
                size="small"
                variant={granularity === "MONTH" ? "primary" : "secondary"}
                onClick={() => setGranularity("MONTH")}
              >
                By Month
              </Button>
            </div>
          </Box>

          <Box display="flex" gap={2} marginY={3} flexWrap="wrap" alignItems="center">
            <StatusBadge label="Prepaid Collected" variant="success" />
            <StatusBadge label="COD Settled" variant="purple" />
            <StatusBadge label="Pending Collection" variant="warning" />
          </Box>

          {activeBucket && (
            <Box
              padding={2}
              marginBottom={2}
              borderRadius={2}
              backgroundColor="default2"
              display="flex"
              justifyContent="space-between"
              flexWrap="wrap"
              gap={2}
            >
              <Text size={2} fontWeight="bold">
                {activeBucket.label} ({activeBucket.ordersCount} orders)
              </Text>
              <Text size={2}>
                Collected: {summary.currency}{" "}
                {(activeBucket.paid + activeBucket.cod).toLocaleString()} • Pending:{" "}
                {summary.currency} {activeBucket.pending.toLocaleString()}
              </Text>
            </Box>
          )}

          {buckets.length === 0 ? (
            <Text size={2} color="default2">
              No orders in selected timeframe.
            </Text>
          ) : (
            <div className={styles.chartScroll}>
              <div className={styles.chartBarsRow}>
                {buckets.map(b => {
                  const total = b.paid + b.cod + b.pending;
                  const paidPct = (b.paid / maxBucketTotal) * 100;
                  const codPct = (b.cod / maxBucketTotal) * 100;
                  const pendingPct = (b.pending / maxBucketTotal) * 100;

                  return (
                    <div
                      key={b.key}
                      className={styles.chartCol}
                      onMouseEnter={() => setHoveredKey(b.key)}
                      onClick={() => setHoveredKey(b.key)}
                      title={`${b.label}: ${summary.currency} ${total.toLocaleString()}`}
                    >
                      <Text size={1} color="default2">
                        {total >= 1000 ? `${(total / 1000).toFixed(1)}k` : total}
                      </Text>
                      <div className={styles.chartColStack}>
                        <div className={styles.chartSegPaid} style={{ height: `${paidPct}%` }} />
                        <div className={styles.chartSegCod} style={{ height: `${codPct}%` }} />
                        <div
                          className={styles.chartSegPending}
                          style={{ height: `${pendingPct}%` }}
                        />
                      </div>
                      <Text size={1} fontWeight={activeBucket?.key === b.key ? "bold" : "regular"}>
                        {b.label}
                      </Text>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className={styles.panelCard}>
          <Text size={4} fontWeight="bold">
            <FormattedMessage defaultMessage="Payment Mode Split" id="ZqMTmv" />
          </Text>
          <Box marginTop={3} className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Mode</th>
                  <th>Orders</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Prepaid</td>
                  <td>{prepaidOrders.length}</td>
                  <td>
                    <strong>
                      {summary.currency}{" "}
                      {prepaidOrders.reduce((s, o) => s + o.amount, 0).toLocaleString()}
                    </strong>
                  </td>
                </tr>
                <tr>
                  <td>COD / Partial</td>
                  <td>{codOrders.length}</td>
                  <td>
                    <strong>
                      {summary.currency}{" "}
                      {codOrders.reduce((s, o) => s + o.amount, 0).toLocaleString()}
                    </strong>
                  </td>
                </tr>
                <tr>
                  <td>RTO / Cancelled</td>
                  <td>{rtoOrders.length}</td>
                  <td>
                    <strong>
                      {summary.currency} {summary.rtoLoss.toLocaleString()}
                    </strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </Box>
        </div>
      </div>
    </Box>
  );
};
