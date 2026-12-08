import { type OrderChargeStatusEnum, type OrderStatus } from "@dashboard/graphql";

export type TimeframeKey =
  | "THIS_MONTH"
  | "LAST_MONTH"
  | "LAST_3_MONTHS"
  | "LAST_6_MONTHS"
  | "LAST_YEAR"
  | "ALL";

export type OpsStage =
  | "New"
  | "Payment Verify"
  | "Ready to Pack"
  | "In Transit"
  | "Out for Delivery"
  | "Delivered"
  | "Issue / RTO";

export type CodConfirmationStatus =
  | "Unconfirmed"
  | "Call Confirmed"
  | "WhatsApp Confirmed"
  | "Rejected / Fake";

export type CodRemittanceStatus =
  | "Not Collected"
  | "Pending Delivery"
  | "With Courier (Settlement Pending)"
  | "Settled in Bank"
  | "RTO (No Cash)";

export interface OrderTaskItem {
  id: string;
  title: string;
  assignee: string;
  priority: "High" | "Medium" | "Low";
  done: boolean;
}

export interface OpsOrderMetadata {
  opsStage?: OpsStage;
  paymentVerified?: boolean;
  utrRef?: string;
  isCod?: boolean;
  codStatus?: CodConfirmationStatus;
  codRisk?: string;
  advancePaid?: number;
  codRemittance?: CodRemittanceStatus;
  courier?: string;
  trackingId?: string;
  deliveryStep?: number;
  tasks?: OrderTaskItem[];
  logs?: string[];
}

export interface OpsOrder {
  id: string;
  number: string;
  created: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  channelName: string;
  amount: number;
  currency: string;
  saleorStatus: OrderStatus;
  chargeStatus: OrderChargeStatusEnum;
  isCod: boolean;
  opsStage: OpsStage;
  paymentVerified: boolean;
  utrRef: string;
  codStatus: CodConfirmationStatus;
  codRisk: string;
  advancePaid: number;
  codRemittance: CodRemittanceStatus;
  courier: string;
  trackingId: string;
  deliveryStep: number;
  delayed: boolean;
  tasks: OrderTaskItem[];
  logs: string[];
}

export type PersonalTodoCategory = "Dev" | "Personal" | "Bug" | "Idea";

export interface PersonalTodoItem {
  id: string;
  title: string;
  category: PersonalTodoCategory;
  priority: "High" | "Medium" | "Low";
  due: string;
  done: boolean;
}

export interface RevenueSummary {
  grossValue: number;
  prepaidCollected: number;
  codSettled: number;
  totalCollected: number;
  pendingCollection: number;
  rtoLoss: number;
  collectionPct: number;
  currency: string;
}
