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
      `Order #${orderNumber} Cancelled – Item Out of Stock | EasyToPick`,
    buildMessage: ({ customerName, orderNumber }) =>
      `Hi ${customerName},\n\nWe sincerely apologize, but your EasyToPick order #${orderNumber} has been cancelled as the item is currently out of stock.\n\nIf you have already paid, a full refund will be initiated to your original payment method within 3–5 business days.\n\nThank you for your patience and understanding.\n– Team EasyToPick`,
  },
  {
    id: "out_of_stock_option",
    label: "Out of Stock (Option)",
    buildSubject: ({ orderNumber }) => `Action Required: EasyToPick Order #${orderNumber}`,
    buildMessage: ({ customerName, orderNumber }) =>
      `Hi ${customerName},\n\nThank you for shopping with EasyToPick! Unfortunately, an item in your order #${orderNumber} is currently out of stock.\n\nPlease reply with your preference:\n1. Replace with a similar item\n2. Cancel & get a full refund\n\nSorry for the inconvenience – we're here to help!\n– Team EasyToPick`,
  },
  {
    id: "dispatched",
    label: "Order Dispatched",
    buildSubject: ({ orderNumber }) =>
      `Good News! Order #${orderNumber} Has Been Dispatched | EasyToPick`,
    buildMessage: ({ customerName, orderNumber }) =>
      `Hi ${customerName},\n\nGreat news! Your EasyToPick order #${orderNumber} has been dispatched and is on its way to you.\n\nWe'll keep you posted on the delivery update. Thank you for choosing EasyToPick!\n– Team EasyToPick`,
  },
  {
    id: "out_for_delivery",
    label: "Out for Delivery",
    buildSubject: ({ orderNumber }) =>
      `Order #${orderNumber} is Out for Delivery Today | EasyToPick`,
    buildMessage: ({ customerName, orderNumber, total }) =>
      `Hi ${customerName},\n\nYour EasyToPick order #${orderNumber}${total ? ` (${total})` : ""} is out for delivery today!\n\nPlease keep your phone reachable so our delivery partner can reach you smoothly.\n– Team EasyToPick`,
  },
  {
    id: "cod_confirm",
    label: "COD Confirmation",
    buildSubject: ({ orderNumber }) =>
      `Please Confirm Your COD Order #${orderNumber} | EasyToPick`,
    buildMessage: ({ customerName, orderNumber, total }) =>
      `Hi ${customerName},\n\nThank you for your Cash on Delivery order #${orderNumber}${total ? ` (${total})` : ""} on EasyToPick!\n\nPlease reply YES to confirm your order so we can dispatch it right away.\n– Team EasyToPick`,
  },
  {
    id: "address_issue",
    label: "Address Needed",
    buildSubject: ({ orderNumber }) =>
      `Address Confirmation Needed – Order #${orderNumber} | EasyToPick`,
    buildMessage: ({ customerName, orderNumber }) =>
      `Hi ${customerName},\n\nWe need a quick confirmation on your delivery address/contact details for EasyToPick order #${orderNumber} before we dispatch it.\n\nPlease reply with your complete address and landmark so we can deliver without delay.\n– Team EasyToPick`,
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
