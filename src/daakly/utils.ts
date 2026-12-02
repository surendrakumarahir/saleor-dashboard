import { getPrivateMetadataValue } from "@dashboard/ekart/utils";

export interface DaaklyFulfillmentInfo {
  isDaakly: boolean;
  isActive: boolean;
  shipmentId: string;
  consignment: string;
  reference: string;
  service: string;
  status: string;
  postagePaise: number;
  billableWeightG: string;
  zone: string;
  trackingUrl: string;
  testMode: boolean;
  labelDownloaded: boolean;
}

export const formatPaiseInr = (paise?: number | string | null): string => {
  const num = Number(paise || 0);

  return `₹${(num / 100).toFixed(2)}`;
};

export const formatDaaklyServiceName = (service?: string | null): string => {
  if (service === "speed_post") {
    return "India Post Speed Post";
  }

  if (service === "business_parcel") {
    return "India Post Business Parcel";
  }

  return service || "India Post";
};

export const getDaaklyInfoFromFulfillment = (fulfillment: any): DaaklyFulfillmentInfo => {
  const pm = fulfillment?.privateMetadata;
  const shipmentId = getPrivateMetadataValue(pm, "daakly_shipment_id");
  const consignment =
    getPrivateMetadataValue(pm, "daakly_consignment") || fulfillment?.trackingNumber || "";
  const status = getPrivateMetadataValue(pm, "daakly_status");
  const isDaakly = Boolean(shipmentId);
  const trackingUrl =
    getPrivateMetadataValue(pm, "daakly_tracking_url") ||
    (consignment ? `https://www.daakly.com/track?c=${consignment}` : "");

  return {
    isDaakly,
    isActive: isDaakly && status !== "cancelled",
    shipmentId,
    consignment,
    reference: getPrivateMetadataValue(pm, "daakly_reference"),
    service: getPrivateMetadataValue(pm, "daakly_service"),
    status,
    postagePaise: Number(getPrivateMetadataValue(pm, "daakly_postage_paise") || 0),
    billableWeightG: getPrivateMetadataValue(pm, "daakly_billable_weight_g"),
    zone: getPrivateMetadataValue(pm, "daakly_zone"),
    trackingUrl,
    testMode: getPrivateMetadataValue(pm, "daakly_test_mode") === "true",
    labelDownloaded: getPrivateMetadataValue(pm, "daakly_label_downloaded") === "true",
  };
};
