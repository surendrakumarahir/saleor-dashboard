import {
  type OrderAuthorizeStatusEnum,
  OrderChargeStatusEnum,
  type OrderListQuery,
  OrderStatus,
  PaymentChargeStatusEnum,
} from "@dashboard/graphql";

import {
  type OpsOrder,
  type OpsOrderMetadata,
  type OpsStage,
  type RevenueSummary,
  type TimeframeKey,
} from "./types";

export const OPS_METADATA_KEY = "ops_status_hub";
export const PERSONAL_TODO_METADATA_KEY = "ops_personal_todos";

export const OPS_STAGES: OpsStage[] = [
  "New",
  "Payment Verify",
  "Ready to Pack",
  "In Transit",
  "Out for Delivery",
  "Delivered",
  "Issue / RTO",
];

export const DELIVERY_STEPS = [
  "Order Packed",
  "Picked Up by Courier",
  "In Transit",
  "Out for Delivery",
  "Delivered",
  "RTO / Delivery Failed",
] as const;

export function getTimeframeDateRange(timeframe: TimeframeKey): {
  gte?: string;
  lte?: string;
} {
  if (timeframe === "ALL") {
    return {};
  }

  const now = new Date();
  const lte = now.toISOString();

  if (timeframe === "THIS_MONTH") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);

    return { gte: start.toISOString(), lte };
  }

  if (timeframe === "LAST_MONTH") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);

    return { gte: start.toISOString(), lte: end.toISOString() };
  }

  const daysMap: Record<Exclude<TimeframeKey, "THIS_MONTH" | "LAST_MONTH" | "ALL">, number> = {
    LAST_3_MONTHS: 90,
    LAST_6_MONTHS: 180,
    LAST_YEAR: 365,
  };

  const start = new Date(now);

  start.setDate(start.getDate() - daysMap[timeframe]);

  return { gte: start.toISOString(), lte };
}

export function deriveDefaultStage(
  status: OrderStatus,
  chargeStatus: OrderChargeStatusEnum,
  isPaid?: boolean,
): OpsStage {
  if (status === OrderStatus.CANCELED || status === OrderStatus.RETURNED) {
    return "Issue / RTO";
  }

  if (status === OrderStatus.FULFILLED) {
    return "Delivered";
  }

  if (status === OrderStatus.PARTIALLY_FULFILLED) {
    return "In Transit";
  }

  if (
    isPaid ||
    chargeStatus === OrderChargeStatusEnum.FULL ||
    chargeStatus === OrderChargeStatusEnum.OVERCHARGED
  ) {
    return "Ready to Pack";
  }

  if (status === OrderStatus.UNCONFIRMED) {
    return "New";
  }

  return "Payment Verify";
}

export function isOrderDelayed(createdIso: string, stage: OpsStage): boolean {
  if (stage === "Delivered") {
    return false;
  }

  const ageHours = (Date.now() - new Date(createdIso).getTime()) / (1000 * 60 * 60);

  return ageHours > 24 || stage === "Issue / RTO";
}

export type StatusHubOrderNode = NonNullable<
  OrderListQuery["orders"]
>["edges"][number]["node"] & {
  isPaid?: boolean;
  authorizeStatus?: OrderAuthorizeStatusEnum;
  totalAuthorized?: { amount: number; currency: string } | null;
  totalCharged?: { amount: number; currency: string } | null;
  shippingMethodName?: string | null;
  privateMetadata?: Array<{ key: string; value: string }>;
  transactions?: Array<{
    id: string;
    name: string;
    chargedAmount?: { amount: number } | null;
    authorizedAmount?: { amount: number } | null;
    paymentMethodDetails?: { name?: string } | null;
  }>;
  fulfillments?: Array<{ id: string; status: string; trackingNumber: string }>;
};

export function isSaleorOrderPaid(node: StatusHubOrderNode): boolean {
  const amount = node.total?.gross?.amount ?? 0;
  const totalCharged = node.totalCharged?.amount ?? 0;

  return Boolean(
    node.isPaid ||
      node.chargeStatus === OrderChargeStatusEnum.FULL ||
      node.chargeStatus === OrderChargeStatusEnum.OVERCHARGED ||
      node.paymentStatus === PaymentChargeStatusEnum.FULLY_CHARGED ||
      (amount > 0 && totalCharged >= amount),
  );
}

export function parseOpsMetadata(
  privateMetadata?: Array<{ key: string; value: string }>,
  fulfillments?: Array<{ id: string; status: string; trackingNumber: string }>,
): OpsOrderMetadata {
  const entry = privateMetadata?.find(m => m.key === OPS_METADATA_KEY);
  let parsed: OpsOrderMetadata = {};

  if (entry?.value) {
    try {
      parsed = JSON.parse(entry.value) as OpsOrderMetadata;
    } catch {
      parsed = {};
    }
  }

  const firstTracking = fulfillments?.[0]?.trackingNumber;

  if (firstTracking && !parsed.trackingId) {
    parsed.trackingId = firstTracking;
  }

  return parsed;
}

export function mapSaleorOrderToOpsOrder(
  node: StatusHubOrderNode,
  optimisticMeta?: OpsOrderMetadata,
): OpsOrder {
  const serverMeta = parseOpsMetadata(node.privateMetadata, node.fulfillments);
  const mergedMeta: OpsOrderMetadata = optimisticMeta
    ? { ...serverMeta, ...optimisticMeta }
    : serverMeta;

  const firstName = node.billingAddress?.firstName ?? "";
  const lastName = node.billingAddress?.lastName ?? "";
  const fullName = `${firstName} ${lastName}`.trim() || node.userEmail || "Guest Customer";
  const amount = node.total.gross.amount;
  const isPaid = isSaleorOrderPaid(node);
  const capturedFromTransactions = Math.max(
    node.totalCharged?.amount ?? 0,
    ...(node.transactions ?? []).map(t => t.chargedAmount?.amount ?? 0),
  );

  const isCod = mergedMeta.isCod ?? !isPaid;
  const opsStage =
    mergedMeta.opsStage ?? deriveDefaultStage(node.status, node.chargeStatus, isPaid);
  const paymentVerified = mergedMeta.paymentVerified ?? isPaid;
  const defaultAdvancePaid = isPaid ? amount : Math.min(amount, capturedFromTransactions);

  return {
    id: node.id,
    number: node.number,
    created: node.created,
    customerName: fullName,
    customerEmail: node.userEmail ?? "",
    customerPhone: node.billingAddress?.phone ?? "-",
    channelName: node.channel.name,
    amount,
    currency: node.total.gross.currency,
    saleorStatus: node.status,
    chargeStatus: node.chargeStatus,
    isCod,
    opsStage,
    paymentVerified,
    utrRef:
      mergedMeta.utrRef ?? (isPaid ? "Gateway Paid" : isCod ? "Cash on Delivery" : "Pending"),
    codStatus: mergedMeta.codStatus ?? (isCod ? "Unconfirmed" : "Call Confirmed"),
    codRisk:
      mergedMeta.codRisk ??
      (isCod ? (amount >= 3000 ? "High Risk (High Value)" : "Medium Risk") : "Low Risk"),
    advancePaid: mergedMeta.advancePaid ?? defaultAdvancePaid,
    codRemittance:
      mergedMeta.codRemittance ??
      (isPaid
        ? "Settled in Bank"
        : opsStage === "Delivered"
          ? "With Courier (Settlement Pending)"
          : "Not Collected"),
    courier: mergedMeta.courier ?? "Default Courier",
    trackingId: mergedMeta.trackingId ?? "-",
    deliveryStep: mergedMeta.deliveryStep ?? (opsStage === "Delivered" ? 4 : 0),
    delayed: isOrderDelayed(node.created, opsStage),
    tasks: mergedMeta.tasks ?? [],
    logs: mergedMeta.logs ?? [],
  };
}

export function buildWhatsAppUrl(phone: string, message: string): string | null {
  const digits = phone.replace(/[^\d]/g, "");

  if (!digits) {
    return null;
  }

  const normalized = digits.length === 10 ? `91${digits}` : digits;

  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function calculateRevenueSummary(orders: OpsOrder[]): RevenueSummary {
  const currency = orders[0]?.currency ?? "INR";
  const active = orders.filter(o => o.opsStage !== "Issue / RTO");
  const rto = orders.filter(o => o.opsStage === "Issue / RTO");

  const grossValue = round2(active.reduce((sum, o) => sum + o.amount, 0));
  const prepaidCollected = round2(
    active.filter(o => !o.isCod && o.paymentVerified).reduce((sum, o) => sum + o.amount, 0),
  );
  const codSettled = round2(
    active
      .filter(o => o.isCod)
      .reduce(
        (sum, o) => sum + (o.codRemittance === "Settled in Bank" ? o.amount : o.advancePaid),
        0,
      ),
  );
  const totalCollected = round2(prepaidCollected + codSettled);
  const pendingCollection = round2(Math.max(0, grossValue - totalCollected));
  const rtoLoss = round2(rto.reduce((sum, o) => sum + o.amount, 0));
  const collectionPct = grossValue > 0 ? Math.round((totalCollected / grossValue) * 100) : 0;

  return {
    grossValue,
    prepaidCollected,
    codSettled,
    totalCollected,
    pendingCollection,
    rtoLoss,
    collectionPct,
    currency,
  };
}

export function exportOrdersToCsv(orders: OpsOrder[]): void {
  const headers = [
    "Order#",
    "Date",
    "Customer",
    "Email",
    "Phone",
    "Amount",
    "Currency",
    "AdvancePaid",
    "IsCOD",
    "CODStatus",
    "Remittance",
    "Stage",
    "Courier",
    "TrackingID",
  ];
  const rows = orders.map(o => [
    o.number,
    o.created.slice(0, 10),
    o.customerName,
    o.customerEmail,
    o.customerPhone,
    o.amount,
    o.currency,
    o.advancePaid,
    o.isCod ? "COD" : "PREPAID",
    o.codStatus,
    o.codRemittance,
    o.opsStage,
    o.courier,
    o.trackingId,
  ]);
  const csv = [headers, ...rows]
    .map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(","))
    .join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = `saleor-status-hub-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}
