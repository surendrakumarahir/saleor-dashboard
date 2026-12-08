// @ts-strict-ignore
import { useApolloClient, useMutation, useQuery } from "@apollo/client";
import { ConfirmButton } from "@dashboard/components/ConfirmButton";
import { DashboardModal } from "@dashboard/components/Modal";
import {
  DAAKLY_CREATE_SHIPMENT_MUTATION,
  DAAKLY_DEFAULTS_QUERY,
  DAAKLY_DOWNLOAD_LABEL_MUTATION,
  DAAKLY_PICKUP_ADDRESSES_QUERY,
  DAAKLY_POST_OFFICES_QUERY,
  DAAKLY_QUOTES_QUERY,
  DAAKLY_WALLET_QUERY,
} from "@dashboard/daakly/queries";
import { formatDaaklyServiceName, formatPaiseInr } from "@dashboard/daakly/utils";
import {
  downloadBase64Pdf,
  openBase64Pdf,
  sanitizePhone10,
  sanitizePincode6,
} from "@dashboard/ekart/utils";
import {
  OrderChargeStatusEnum,
  type OrderDetailsFragment,
  PaymentChargeStatusEnum,
} from "@dashboard/graphql";
import { useNotifier } from "@dashboard/hooks/useNotifier";
import { Checkbox, FormControlLabel } from "@material-ui/core";
import { Box, Button, Text } from "@saleor/macaw-ui-next";
import {
  AlertCircle,
  Calculator,
  Download,
  ExternalLink,
  Mail,
  PackageCheck,
  Printer,
  X,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";

interface DaaklyShipmentModalProps {
  open: boolean;
  onClose: () => void;
  order?: OrderDetailsFragment;
  fulfillmentId?: string;
  onSuccess: () => Promise<void> | void;
}

type DaaklyServiceOption = "SPEED_POST" | "BUSINESS_PARCEL";

interface CreatedDaaklyResult {
  shipmentId: string;
  fulfillmentId: string;
  consignment: string;
  trackingUrl: string;
  postagePaise: number;
  service: string;
  weightGrams: number;
}

const getOrderWeightGrams = (order: any, fallback: number): number => {
  const val = Number(order?.weight?.value || 0);
  const unit = String(order?.weight?.unit || "").toUpperCase();

  if (!val || val <= 0) {
    return fallback;
  }

  if (unit === "KG" || unit === "KILOGRAM") {
    return Math.max(1, Math.round(val * 1000));
  }

  if (unit === "G" || unit === "GRAM") {
    return Math.max(1, Math.round(val));
  }

  return fallback;
};

const toServiceEnum = (rawService: string): DaaklyServiceOption =>
  rawService === "business_parcel" ? "BUSINESS_PARCEL" : "SPEED_POST";

export const DaaklyShipmentModal: React.FC<DaaklyShipmentModalProps> = ({
  open,
  onClose,
  order,
  fulfillmentId,
  onSuccess,
}) => {
  const notify = useNotifier();
  const apolloClient = useApolloClient();

  const { data: defaultsData } = useQuery(DAAKLY_DEFAULTS_QUERY, {
    skip: !open,
    fetchPolicy: "cache-and-network",
  });
  const { data: addressesData } = useQuery(DAAKLY_PICKUP_ADDRESSES_QUERY, {
    skip: !open,
    fetchPolicy: "network-only",
  });
  const { data: walletData } = useQuery(DAAKLY_WALLET_QUERY, {
    skip: !open,
    fetchPolicy: "network-only",
  });

  const defaults = defaultsData?.daaklyDefaults;
  const pickupAddresses: any[] = addressesData?.daaklyPickupAddresses || [];
  const wallet = walletData?.daaklyWallet;

  const [createShipment, { loading: creating }] = useMutation(DAAKLY_CREATE_SHIPMENT_MUTATION);
  const [downloadLabel, { loading: downloadingLabel }] = useMutation(
    DAAKLY_DOWNLOAD_LABEL_MUTATION,
  );

  const isOrderPaid = Boolean(
    order?.isPaid ||
      order?.chargeStatus === OrderChargeStatusEnum.FULL ||
      order?.paymentStatus === PaymentChargeStatusEnum.FULLY_CHARGED,
  );
  const totalGross = Number(order?.total?.gross?.amount || 0);

  const [service, setService] = useState<DaaklyServiceOption>("SPEED_POST");
  const [weightGrams, setWeightGrams] = useState<string>("500");
  const [lengthCm, setLengthCm] = useState<string>("24");
  const [breadthCm, setBreadthCm] = useState<string>("18");
  const [heightCm, setHeightCm] = useState<string>("5");
  const [senderAddressId, setSenderAddressId] = useState<string>("");
  const [originPincode, setOriginPincode] = useState<string>("324005");
  const [selectedOfficeId, setSelectedOfficeId] = useState<string>("");
  const [contents, setContents] = useState<string>("");
  const [confirmPrepaid, setConfirmPrepaid] = useState<boolean>(false);
  const [notifyCustomer, setNotifyCustomer] = useState<boolean>(true);

  const [estimatingQuotes, setEstimatingQuotes] = useState<boolean>(false);
  const [quoteResult, setQuoteResult] = useState<any>(null);
  const [quoteError, setQuoteError] = useState<string>("");
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>("");
  const [formError, setFormError] = useState<string>("");
  const [createdResult, setCreatedResult] = useState<CreatedDaaklyResult | null>(null);
  const lastInitKeyRef = useRef<string>("");

  const cleanOriginPin = sanitizePincode6(originPincode);
  const { data: officesData } = useQuery(DAAKLY_POST_OFFICES_QUERY, {
    variables: { pincode: cleanOriginPin },
    skip: !open || cleanOriginPin.length !== 6,
    fetchPolicy: "cache-first",
  });
  const postOffices: any[] = officesData?.daaklyPostOffices || [];

  const clearQuoteState = () => {
    setQuoteResult(null);
    setQuoteError("");
    setSelectedQuoteId("");
  };

  const itemSummary = useMemo(() => {
    const lines = (order?.lines || []).filter(line =>
      fulfillmentId ? true : line.quantityToFulfill > 0,
    );

    if (!lines.length) {
      return "Books";
    }

    return lines
      .map(
        line => `${line.productName} (x${fulfillmentId ? line.quantity : line.quantityToFulfill})`,
      )
      .join(", ")
      .slice(0, 200);
  }, [order?.lines, fulfillmentId]);

  useEffect(() => {
    if (!open || !order) {
      lastInitKeyRef.current = "";

      return;
    }

    const initKey = `${order.id}:${fulfillmentId || ""}`;

    if (lastInitKeyRef.current === initKey) {
      return;
    }

    lastInitKeyRef.current = initKey;

    setFormError("");
    clearQuoteState();
    setCreatedResult(null);

    const defWeight = defaults?.defaultWeightGrams || 500;

    setWeightGrams(String(getOrderWeightGrams(order, defWeight)));
    setLengthCm(String(defaults?.defaultLengthCm || 24));
    setBreadthCm(String(defaults?.defaultBreadthCm || 18));
    setHeightCm(String(defaults?.defaultHeightCm || 5));
    setOriginPincode(defaults?.senderPincode || "324005");
    setService("SPEED_POST");
    setContents(itemSummary);
    setConfirmPrepaid(isOrderPaid);
    setNotifyCustomer(true);
    setSelectedOfficeId("");
  }, [
    open,
    order?.id,
    fulfillmentId,
    defaults?.defaultWeightGrams,
    defaults?.defaultLengthCm,
    defaults?.defaultBreadthCm,
    defaults?.defaultHeightCm,
    defaults?.senderPincode,
    isOrderPaid,
    itemSummary,
  ]);

  useEffect(() => {
    if (!open || pickupAddresses.length === 0 || senderAddressId) {
      return;
    }

    const defaultAddr = pickupAddresses.find(a => a.isDefault) || pickupAddresses[0];

    if (defaultAddr) {
      setSenderAddressId(defaultAddr.id);

      if (defaultAddr.pincode) {
        setOriginPincode(defaultAddr.pincode);
      }

      if (defaultAddr.defaultOfficeId) {
        setSelectedOfficeId(defaultAddr.defaultOfficeId);
      }
    }
  }, [open, pickupAddresses, senderAddressId]);

  if (!order) {
    return null;
  }

  const shippingAddress = order.shippingAddress;
  const sanitizedPhone = sanitizePhone10(shippingAddress?.phone || order.billingAddress?.phone);
  const sanitizedDestPin = sanitizePincode6(shippingAddress?.postalCode);

  const customerName =
    [shippingAddress?.firstName, shippingAddress?.lastName].filter(Boolean).join(" ").trim() ||
    shippingAddress?.companyName ||
    order.userEmail ||
    `Customer #${order.number}`;

  const addressMissingError = !shippingAddress
    ? "Order has no shipping address."
    : sanitizedDestPin.length !== 6
      ? "Shipping pincode must be a valid 6-digit Indian pincode."
      : sanitizedPhone.length !== 10
        ? "Customer shipping phone must be a valid 10-digit mobile number."
        : "";

  const handleCheckQuotes = async () => {
    setFormError("");
    setQuoteError("");
    setQuoteResult(null);
    setSelectedQuoteId("");

    if (addressMissingError) {
      setFormError(addressMissingError);

      return;
    }

    if (cleanOriginPin.length !== 6) {
      setFormError("Origin post office pincode must be 6 digits.");

      return;
    }

    const weightVal = parseInt(weightGrams, 10);
    const lengthVal = parseFloat(lengthCm);
    const breadthVal = parseFloat(breadthCm);
    const heightVal = parseFloat(heightCm);

    if (!weightVal || weightVal < 1 || weightVal > 35000) {
      setFormError("Weight must be between 1g and 35,000g (35 kg).");

      return;
    }

    if (
      !lengthVal ||
      lengthVal <= 0 ||
      lengthVal > 150 ||
      !breadthVal ||
      breadthVal <= 0 ||
      breadthVal > 150 ||
      !heightVal ||
      heightVal <= 0 ||
      heightVal > 150
    ) {
      setFormError("Each dimension (L, B, H) must be > 0 and <= 150 cm.");

      return;
    }

    setEstimatingQuotes(true);

    try {
      const response = await apolloClient.query({
        query: DAAKLY_QUOTES_QUERY,
        variables: {
          orderId: order.id,
          weightGrams: weightVal,
          lengthCm: lengthVal,
          breadthCm: breadthVal,
          heightCm: heightVal,
          originPincode: cleanOriginPin,
        },
        fetchPolicy: "network-only",
      });

      const payload = response?.data?.daaklyQuotes;

      if (!payload) {
        setQuoteError(response?.errors?.[0]?.message || "Failed to fetch Daakly quotes.");
      } else {
        setQuoteResult(payload);

        if (payload.error) {
          setQuoteError(payload.error);
        } else if (!payload.serviceable) {
          setQuoteError(
            payload.unserviceableExplanation ||
              payload.carrierMessage ||
              "India Post does not serve this lane.",
          );
        } else if (payload.quotes?.length > 0) {
          const currentTarget = service === "BUSINESS_PARCEL" ? "business_parcel" : "speed_post";
          const matched =
            payload.quotes.find((q: any) => q.service === currentTarget) || payload.quotes[0];

          if (matched) {
            setService(toServiceEnum(matched.service));
            setSelectedQuoteId(matched.quoteId || "");
          }
        }
      }
    } catch (err: any) {
      setQuoteError(err?.message || "Failed to fetch Daakly quotes.");
    } finally {
      setEstimatingQuotes(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault();
    }

    setFormError("");

    if (addressMissingError) {
      setFormError(addressMissingError);

      return;
    }

    if (!isOrderPaid && !confirmPrepaid) {
      setFormError(
        "Daakly (India Post) does not support COD. Confirm the order is Prepaid to proceed.",
      );

      return;
    }

    const weightVal = parseInt(weightGrams, 10);
    const lengthVal = parseFloat(lengthCm);
    const breadthVal = parseFloat(breadthCm);
    const heightVal = parseFloat(heightCm);

    if (!weightVal || weightVal < 1 || weightVal > 35000) {
      setFormError("Weight must be between 1g and 35,000g.");

      return;
    }

    if (!lengthVal || !breadthVal || !heightVal) {
      setFormError("Enter valid box dimensions (cm).");

      return;
    }

    const selectedOffice = postOffices.find(o => o.id === selectedOfficeId);

    try {
      const { data } = await createShipment({
        variables: {
          orderId: order.id,
          input: {
            service,
            weightGrams: weightVal,
            lengthCm: lengthVal,
            breadthCm: breadthVal,
            heightCm: heightVal,
            quoteId: selectedQuoteId || undefined,
            senderAddressId: senderAddressId || undefined,
            officeId: selectedOffice?.id || undefined,
            officeName: selectedOffice?.name || undefined,
            officePincode: selectedOffice?.pincode || cleanOriginPin || undefined,
            contents: contents.trim() || "Books",
            fulfillmentId: fulfillmentId || undefined,
            confirmPrepaid: isOrderPaid || confirmPrepaid,
            notifyCustomer,
          },
        },
      });

      const res = data?.daaklyCreateShipment;

      if (res?.errors?.length) {
        setFormError(res.errors.map((err: any) => err.message).join(" "));

        return;
      }

      if (!res?.shipmentId || !res?.consignment) {
        setFormError("Daakly did not return a consignment number.");

        return;
      }

      notify({
        status: "success",
        text: `Daakly parcel booked! Article #: ${res.consignment}`,
      });

      setCreatedResult({
        shipmentId: res.shipmentId,
        fulfillmentId: res.fulfillment?.id || fulfillmentId || "",
        consignment: res.consignment,
        trackingUrl: res.trackingUrl || `https://www.daakly.com/track?c=${res.consignment}`,
        postagePaise: Number(res.postagePaise || 0),
        service,
        weightGrams: weightVal,
      });

      await onSuccess();
    } catch (err: any) {
      setFormError(err?.message || "Failed to book Daakly parcel.");
    }
  };

  const handleLabelAction = async (mode: "print" | "download") => {
    if (!createdResult?.fulfillmentId) {
      return;
    }

    try {
      const { data } = await downloadLabel({
        variables: { fulfillmentId: createdResult.fulfillmentId },
      });
      const res = data?.daaklyDownloadLabel;

      if (res?.errors?.length) {
        notify({
          status: "error",
          text: res.errors.map((e: any) => e.message).join(" "),
        });

        return;
      }

      if (res?.label?.pdfBase64) {
        if (mode === "print") {
          openBase64Pdf(res.label.pdfBase64, res.label.filename);
        } else {
          downloadBase64Pdf(res.label.pdfBase64, res.label.filename);
        }
      }
    } catch (err: any) {
      notify({
        status: "error",
        text: err?.message || "Failed to download Daakly label.",
      });
    }
  };

  const fieldStyle: React.CSSProperties = {
    width: "100%",
    padding: "9px 12px",
    fontSize: "14px",
    lineHeight: "20px",
    borderRadius: "6px",
    border: "1px solid #c7ccd1",
    backgroundColor: "transparent",
    color: "inherit",
    boxSizing: "border-box",
    outline: "none",
  };

  return (
    <DashboardModal onChange={onClose} open={open}>
      <DashboardModal.Content size="sm" overflowY="auto" style={{ maxHeight: "92vh" }}>
        <DashboardModal.Header>
          <Box display="flex" alignItems="center" justifyContent="space-between" width="100%">
            <Box display="flex" alignItems="center" gap={2}>
              <Mail size={20} />
              <span>Create Daakly (India Post) Parcel — Order #{order.number}</span>
            </Box>
            <Button variant="tertiary" size="small" icon={<X size={16} />} onClick={onClose} />
          </Box>
        </DashboardModal.Header>

        {createdResult ? (
          <DashboardModal.Grid>
            <Box
              padding={5}
              borderRadius={4}
              borderWidth={1}
              borderStyle="solid"
              borderColor="default1"
              backgroundColor="default2"
              display="flex"
              flexDirection="column"
              gap={3}
            >
              <Box display="flex" alignItems="center" gap={2}>
                <PackageCheck size={22} color="#16a34a" />
                <Text size={5} fontWeight="bold">
                  India Post Parcel Booked via Daakly
                </Text>
              </Box>
              <Box display="flex" flexDirection="column" gap={1}>
                <Text size={3}>
                  <strong>Article Number (AWB):</strong> {createdResult.consignment}
                </Text>
                <Text size={3} color="default2">
                  Service:{" "}
                  <strong>
                    {createdResult.service === "BUSINESS_PARCEL" ? "Business Parcel" : "Speed Post"}
                  </strong>{" "}
                  • Weight: <strong>{createdResult.weightGrams}g</strong> • Postage:{" "}
                  <strong>{formatPaiseInr(createdResult.postagePaise)}</strong>
                </Text>
                <Text size={2} style={{ color: "#b45309" }}>
                  Note: Hand this parcel in at the post office counter. Downloading the label
                  forfeits automatic cancellation refund per Daakly terms.
                </Text>
              </Box>
              <Box display="flex" gap={2} flexWrap="wrap" marginTop={2}>
                <Button
                  variant="primary"
                  onClick={() => handleLabelAction("print")}
                  disabled={downloadingLabel || !createdResult.fulfillmentId}
                >
                  <Printer size={16} />
                  <span>{downloadingLabel ? "Loading Label..." : "Print Daakly Label"}</span>
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => handleLabelAction("download")}
                  disabled={downloadingLabel || !createdResult.fulfillmentId}
                >
                  <Download size={16} />
                  <span>Download PDF</span>
                </Button>
                <Button
                  variant="tertiary"
                  onClick={() => window.open(createdResult.trackingUrl, "_blank", "noopener")}
                >
                  <ExternalLink size={16} />
                  <span>Track on Daakly</span>
                </Button>
              </Box>
            </Box>

            <DashboardModal.Actions>
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </DashboardModal.Actions>
          </DashboardModal.Grid>
        ) : (
          <form onSubmit={handleSubmit}>
            <DashboardModal.Grid>
              {/* Mode & Wallet Status */}
              {defaults && (
                <Box
                  padding={2.5}
                  borderRadius={3}
                  style={{
                    backgroundColor: !defaults.configured
                      ? "#fef3c7"
                      : defaults.testMode
                        ? "#eff6ff"
                        : "#f0fdf4",
                    border: !defaults.configured
                      ? "1px solid #f59e0b"
                      : defaults.testMode
                        ? "1px solid #93c5fd"
                        : "1px solid #86efac",
                  }}
                  display="flex"
                  alignItems="center"
                  justifyContent="space-between"
                  flexWrap="wrap"
                  gap={2}
                >
                  <Text size={2} fontWeight="medium">
                    {!defaults.configured
                      ? "DAAKLY_API_KEY not set in backend .env"
                      : defaults.testMode
                        ? "SANDBOX MODE (dk_test_…): Safe testing — no India Post booking or wallet charge."
                        : "LIVE MODE (dk_live_…): Bookings debit your Daakly wallet."}
                  </Text>
                  {wallet?.available && (
                    <Text size={2} fontWeight="bold">
                      Wallet: {formatPaiseInr(wallet.spendablePaise)}
                    </Text>
                  )}
                </Box>
              )}

              {/* Prepaid-Only Warning */}
              {!isOrderPaid && (
                <Box
                  padding={3}
                  borderRadius={3}
                  style={{ backgroundColor: "#fef2f2", border: "1px solid #fca5a5" }}
                  display="flex"
                  flexDirection="column"
                  gap={1}
                >
                  <Box display="flex" alignItems="center" gap={1.5}>
                    <AlertCircle size={16} color="#dc2626" />
                    <Text size={2} fontWeight="bold" color="critical1">
                      Unpaid Order — Daakly Supports Prepaid Only (No COD)
                    </Text>
                  </Box>
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={confirmPrepaid}
                        onChange={e => setConfirmPrepaid(e.target.checked)}
                        color="primary"
                      />
                    }
                    label="I confirm payment has been collected (book as Prepaid without COD)"
                  />
                </Box>
              )}

              {/* Delivery Address Preview */}
              <Box
                padding={3}
                borderRadius={3}
                backgroundColor="default2"
                borderWidth={1}
                borderStyle="solid"
                borderColor="default1"
                display="flex"
                flexDirection="column"
                gap={1}
              >
                <Text size={2} fontWeight="bold">
                  Receiver (India Post Drop-off Shipment)
                </Text>
                <Text size={2}>
                  {customerName} • {sanitizedPhone || "Missing phone"}
                </Text>
                <Text size={2} color="default2">
                  {[
                    shippingAddress?.streetAddress1,
                    shippingAddress?.streetAddress2,
                    shippingAddress?.city,
                    shippingAddress?.countryArea,
                    sanitizedDestPin,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </Text>
                <Text size={2} color="default2">
                  Declared Value: ₹{totalGross.toFixed(2)}
                </Text>
              </Box>

              {addressMissingError && (
                <Text size={2} color="critical1">
                  {addressMissingError}
                </Text>
              )}

              {/* Weight & Dimensions */}
              <Box display="flex" flexDirection="column" gap={3}>
                <Box display="flex" flexDirection="column" gap={1}>
                  <label htmlFor="daakly-weight-grams">
                    <Text size={2} fontWeight="bold">
                      Parcel Weight (grams) *
                    </Text>
                  </label>
                  <input
                    id="daakly-weight-grams"
                    type="number"
                    min={1}
                    max={35000}
                    step={1}
                    value={weightGrams}
                    onChange={e => {
                      setWeightGrams(e.target.value);
                      clearQuoteState();
                    }}
                    autoFocus
                    required
                    style={fieldStyle}
                  />
                  <Text size={1} color="default2">
                    Declare actual packed parcel weight (max 35,000g) to avoid post office counter
                    surcharges.
                  </Text>
                </Box>

                <Box display="grid" __gridTemplateColumns="repeat(3, 1fr)" gap={2}>
                  <Box display="flex" flexDirection="column" gap={1}>
                    <label htmlFor="daakly-length-cm">
                      <Text size={2} fontWeight="bold">
                        Length (cm) *
                      </Text>
                    </label>
                    <input
                      id="daakly-length-cm"
                      type="number"
                      min={1}
                      max={150}
                      step="0.1"
                      value={lengthCm}
                      onChange={e => {
                        setLengthCm(e.target.value);
                        clearQuoteState();
                      }}
                      required
                      style={fieldStyle}
                    />
                  </Box>
                  <Box display="flex" flexDirection="column" gap={1}>
                    <label htmlFor="daakly-breadth-cm">
                      <Text size={2} fontWeight="bold">
                        Breadth (cm) *
                      </Text>
                    </label>
                    <input
                      id="daakly-breadth-cm"
                      type="number"
                      min={1}
                      max={150}
                      step="0.1"
                      value={breadthCm}
                      onChange={e => {
                        setBreadthCm(e.target.value);
                        clearQuoteState();
                      }}
                      required
                      style={fieldStyle}
                    />
                  </Box>
                  <Box display="flex" flexDirection="column" gap={1}>
                    <label htmlFor="daakly-height-cm">
                      <Text size={2} fontWeight="bold">
                        Height (cm) *
                      </Text>
                    </label>
                    <input
                      id="daakly-height-cm"
                      type="number"
                      min={1}
                      max={150}
                      step="0.1"
                      value={heightCm}
                      onChange={e => {
                        setHeightCm(e.target.value);
                        clearQuoteState();
                      }}
                      required
                      style={fieldStyle}
                    />
                  </Box>
                </Box>
              </Box>

              {/* Pickup Address, Origin Post Office & Contents */}
              <Box
                display="grid"
                __gridTemplateColumns={pickupAddresses.length > 0 ? "1fr 1fr" : "1fr 1fr"}
                gap={2}
              >
                {pickupAddresses.length > 0 ? (
                  <Box display="flex" flexDirection="column" gap={1}>
                    <label htmlFor="daakly-sender-address">
                      <Text size={2} fontWeight="bold">
                        Sender Pickup Address
                      </Text>
                    </label>
                    <select
                      id="daakly-sender-address"
                      value={senderAddressId}
                      onChange={e => {
                        const chosen = pickupAddresses.find(a => a.id === e.target.value);

                        setSenderAddressId(e.target.value);

                        if (chosen?.pincode) {
                          setOriginPincode(chosen.pincode);
                        }

                        if (chosen?.defaultOfficeId) {
                          setSelectedOfficeId(chosen.defaultOfficeId);
                        }

                        clearQuoteState();
                      }}
                      style={fieldStyle}
                    >
                      {pickupAddresses.map(addr => (
                        <option key={addr.id} value={addr.id}>
                          {addr.label} ({addr.pincode})
                        </option>
                      ))}
                    </select>
                  </Box>
                ) : (
                  <Box display="flex" flexDirection="column" gap={1}>
                    <label htmlFor="daakly-origin-pin">
                      <Text size={2} fontWeight="bold">
                        Drop-off Post Office Pincode *
                      </Text>
                    </label>
                    <input
                      id="daakly-origin-pin"
                      type="text"
                      maxLength={6}
                      value={originPincode}
                      onChange={e => {
                        setOriginPincode(e.target.value);
                        setSelectedOfficeId("");
                        clearQuoteState();
                      }}
                      required
                      style={fieldStyle}
                    />
                  </Box>
                )}

                <Box display="flex" flexDirection="column" gap={1}>
                  <label htmlFor="daakly-post-office">
                    <Text size={2} fontWeight="bold">
                      Post Office (Optional)
                    </Text>
                  </label>
                  <select
                    id="daakly-post-office"
                    value={selectedOfficeId}
                    onChange={e => setSelectedOfficeId(e.target.value)}
                    style={fieldStyle}
                  >
                    <option value="">Any post office in {cleanOriginPin || "pincode"}</option>
                    {postOffices.map(po => (
                      <option key={po.id} value={po.id}>
                        {po.name} ({po.officeType || po.pincode})
                      </option>
                    ))}
                  </select>
                </Box>
              </Box>

              <Box display="flex" flexDirection="column" gap={1}>
                <label htmlFor="daakly-contents">
                  <Text size={2} fontWeight="bold">
                    Contents Description *
                  </Text>
                </label>
                <input
                  id="daakly-contents"
                  type="text"
                  maxLength={200}
                  value={contents}
                  onChange={e => setContents(e.target.value)}
                  required
                  style={fieldStyle}
                />
              </Box>

              {/* Check Price / Quote Preview */}
              <Box
                padding={3}
                borderRadius={3}
                backgroundColor="default2"
                borderWidth={1}
                borderStyle="solid"
                borderColor="default1"
                display="flex"
                flexDirection="column"
                gap={2}
              >
                <Box display="flex" alignItems="center" justifyContent="space-between" gap={2}>
                  <Box>
                    <Text size={2} fontWeight="bold" display="block">
                      India Post Rate Quote (Before Booking)
                    </Text>
                    <Text size={1} color="default2">
                      Compare Speed Post vs Business Parcel and lock the quote for 15 minutes.
                    </Text>
                  </Box>
                  <Button
                    type="button"
                    variant="secondary"
                    size="small"
                    onClick={handleCheckQuotes}
                    disabled={estimatingQuotes || Boolean(addressMissingError)}
                  >
                    <Calculator size={14} />
                    <span>{estimatingQuotes ? "Checking..." : "Check Price"}</span>
                  </Button>
                </Box>

                {!estimatingQuotes && (quoteError || quoteResult?.quotes?.length > 0) && (
                  <>
                    {quoteError && (
                      <Text size={2} color="critical1">
                        {quoteError}
                      </Text>
                    )}

                    {quoteResult?.quotes?.length > 0 && (
                      <Box display="grid" __gridTemplateColumns="1fr 1fr" gap={2}>
                        {quoteResult.quotes.map((q: any) => {
                          const enumVal = toServiceEnum(q.service);
                          const isSelected = service === enumVal;
                          const actualW = parseInt(weightGrams, 10) || 0;

                          return (
                            <Box
                              key={q.service}
                              padding={2.5}
                              borderRadius={3}
                              backgroundColor="default1"
                              style={{
                                cursor: "pointer",
                                border: isSelected ? "2px solid #2563eb" : "1px solid #d1d5db",
                              }}
                              onClick={() => {
                                setService(enumVal);
                                setSelectedQuoteId(q.quoteId || "");
                              }}
                            >
                              <Box
                                display="flex"
                                justifyContent="space-between"
                                alignItems="center"
                              >
                                <Text size={2} fontWeight="bold">
                                  {formatDaaklyServiceName(q.service)}
                                </Text>
                                <Text size={3} fontWeight="bold" style={{ color: "#15803d" }}>
                                  {formatPaiseInr(q.totalPaise)}
                                </Text>
                              </Box>
                              <Box display="flex" flexDirection="column" gap={0.5} marginTop={1}>
                                <Text size={1} color="default2">
                                  {q.service === "speed_post" ? "1–5 days" : "3–8 days"}
                                  {q.zone ? ` • Zone: ${q.zone}` : ""}
                                  {q.isEstimate ? " (Estimate)" : ""}
                                </Text>
                                <Text size={1} color="default2">
                                  Postage: {formatPaiseInr(q.carrierCostPaise)} + Fee:{" "}
                                  {formatPaiseInr((q.marginPaise || 0) + (q.marginTaxPaise || 0))}{" "}
                                  (GST incl.)
                                </Text>
                                {q.volumetricWeightG > actualW && (
                                  <Text size={1} style={{ color: "#b45309" }}>
                                    Volumetric: {q.volumetricWeightG}g (billed on{" "}
                                    {q.billableWeightG || q.volumetricWeightG}g)
                                  </Text>
                                )}
                              </Box>
                            </Box>
                          );
                        })}
                      </Box>
                    )}
                  </>
                )}

                {/* Fallback manual service selector if user didn't check quotes yet */}
                {(!quoteResult?.quotes || quoteResult.quotes.length === 0) && (
                  <Box display="grid" __gridTemplateColumns="1fr 1fr" gap={2}>
                    <Button
                      type="button"
                      variant={service === "SPEED_POST" ? "primary" : "secondary"}
                      onClick={() => setService("SPEED_POST")}
                    >
                      Speed Post (1–5 days)
                    </Button>
                    <Button
                      type="button"
                      variant={service === "BUSINESS_PARCEL" ? "primary" : "secondary"}
                      onClick={() => setService("BUSINESS_PARCEL")}
                    >
                      Business Parcel (3–8 days)
                    </Button>
                  </Box>
                )}
              </Box>

              <FormControlLabel
                control={
                  <Checkbox
                    checked={notifyCustomer}
                    onChange={e => setNotifyCustomer(e.target.checked)}
                    color="primary"
                  />
                }
                label="Send fulfillment tracking notification email to customer"
              />

              {formError && (
                <Box
                  padding={3}
                  borderRadius={3}
                  style={{ backgroundColor: "#fef2f2", border: "1px solid #ef4444" }}
                >
                  <Text size={2} color="critical1">
                    {formError}
                  </Text>
                </Box>
              )}

              <DashboardModal.Actions>
                <Button type="button" variant="secondary" onClick={onClose} disabled={creating}>
                  Cancel
                </Button>
                <ConfirmButton
                  type="submit"
                  transitionState={creating ? "loading" : "default"}
                  disabled={creating || Boolean(addressMissingError)}
                >
                  Create Daakly Parcel
                </ConfirmButton>
              </DashboardModal.Actions>
            </DashboardModal.Grid>
          </form>
        )}
      </DashboardModal.Content>
    </DashboardModal>
  );
};
