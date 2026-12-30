import { type OrderDetailsFragment } from "@dashboard/graphql";
import { buildWhatsAppUrl } from "@dashboard/statusManager/utils";

export interface WhatsAppTemplate {
  id: string;
  label: string;
  buildSubject: (ctx: WhatsAppOrderContext) => string;
  buildMessage: (ctx: WhatsAppOrderContext) => string;
}

export interface WhatsAppOrderContext {
  customerName: string;
  orderNumber: string;
  total: string;
}

export const getCustomerPhoneFromOrder = (order?: OrderDetailsFragment | null): string =>
  order?.shippingAddress?.phone || order?.billingAddress?.phone || "";

export const getCustomerEmailFromOrder = (order?: OrderDetailsFragment | null): string =>
  order?.user?.email || order?.userEmail || "";

export const getCustomerNameFromOrder = (order?: OrderDetailsFragment | null): string => {
  const shippingName = [order?.shippingAddress?.firstName, order?.shippingAddress?.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();

  if (shippingName) {
    return shippingName;
  }

  const billingName = [order?.billingAddress?.firstName, order?.billingAddress?.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();

  if (billingName) {
    return billingName;
  }

  return "Customer";
};

export const getFormattedOrderTotal = (order?: OrderDetailsFragment | null): string => {
  const gross = order?.total?.gross;

  if (!gross) {
    return "";
  }

  return `${gross.currency} ${gross.amount}`;
};

export const WHATSAPP_ALERT_TEMPLATES: WhatsAppTemplate[] = [
  {
    id: "out_of_stock_cancel",
    label: "Out of Stock (Cancel)",
    buildSubject: ({ orderNumber }) =>
      `Important Update: EasyToPick Order #${orderNumber} Cancelled (Out of Stock)`,
    buildMessage: ({ customerName, orderNumber }) =>
      `Hi ${customerName}, we're really sorry to inform you that your EasyToPick order #${orderNumber} has been cancelled as the item is currently out of stock. If you have already paid, your full refund will be processed within 3-5 business days. Thank you for your understanding!`,
  },
  {
    id: "out_of_stock_option",
    label: "Out of Stock (Option)",
    buildSubject: ({ orderNumber }) =>
      `Action Needed: EasyToPick Order #${orderNumber} - Item Out of Stock`,
    buildMessage: ({ customerName, orderNumber }) =>
      `Hi ${customerName}, thank you for your order #${orderNumber} on EasyToPick! Unfortunately, an item in your order is currently out of stock. Please reply if you would like a similar replacement or a cancellation with full refund. Sorry for the inconvenience!`,
  },
  {
    id: "dispatched",
    label: "Order Dispatched",
    buildSubject: ({ orderNumber }) =>
      `Your EasyToPick Order #${orderNumber} Has Been Dispatched!`,
    buildMessage: ({ customerName, orderNumber }) =>
      `Hi ${customerName}, great news! Your EasyToPick order #${orderNumber} has been dispatched and is on its way to you. Thank you for shopping with us!`,
  },
  {
    id: "out_for_delivery",
    label: "Out for Delivery",
    buildSubject: ({ orderNumber }) =>
      `Out for Delivery: EasyToPick Order #${orderNumber}`,
    buildMessage: ({ customerName, orderNumber, total }) =>
      `Hi ${customerName}, your EasyToPick order #${orderNumber}${total ? ` (${total})` : ""} is out for delivery today. Please keep your phone reachable for our delivery partner!`,
  },
  {
    id: "cod_confirm",
    label: "COD Confirmation",
    buildSubject: ({ orderNumber }) =>
      `Please Confirm Your Cash on Delivery Order #${orderNumber} - EasyToPick`,
    buildMessage: ({ customerName, orderNumber, total }) =>
      `Hi ${customerName}, thank you for placing Cash on Delivery order #${orderNumber}${total ? ` (${total})` : ""} on EasyToPick. Please reply YES to confirm your order so we can dispatch it right away!`,
  },
  {
    id: "address_issue",
    label: "Address Needed",
    buildSubject: ({ orderNumber }) =>
      `Delivery Address Confirmation Needed for Order #${orderNumber} - EasyToPick`,
    buildMessage: ({ customerName, orderNumber }) =>
      `Hi ${customerName}, we need a quick confirmation regarding your delivery address/details for EasyToPick order #${orderNumber} before we can dispatch it. Please reply with your updated details.`,
  },
];

export const openOrderWhatsApp = (phone: string, message: string): boolean => {
  const url = buildWhatsAppUrl(phone, message);

  if (!url) {
    return false;
  }

  window.open(url, "_blank", "noopener,noreferrer");

  return true;
};

export const openOrderEmail = (email: string, subject: string, body: string): boolean => {
  const trimmedEmail = email.trim();

  if (!trimmedEmail || !trimmedEmail.includes("@")) {
    return false;
  }

  const mailtoUrl = `mailto:${encodeURIComponent(trimmedEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  window.open(mailtoUrl, "_blank", "noopener,noreferrer");

  return true;
};
