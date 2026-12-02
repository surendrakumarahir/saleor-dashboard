import { ConfirmButton } from "@dashboard/components/ConfirmButton";
import { DashboardModal } from "@dashboard/components/Modal";
import { Box, Button, Text } from "@saleor/macaw-ui-next";
import type React from "react";
import { useState } from "react";

interface DaaklyCancelDialogProps {
  open: boolean;
  consignment: string;
  labelDownloaded: boolean;
  loading: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (reason: string, cancelSaleorFulfillment: boolean) => void;
}

export const DaaklyCancelDialog: React.FC<DaaklyCancelDialogProps> = ({
  open,
  consignment,
  labelDownloaded,
  loading,
  error,
  onClose,
  onConfirm,
}) => {
  const [reason, setReason] = useState("Customer cancelled");
  const [cancelSaleorFulfillment, setCancelSaleorFulfillment] = useState(true);

  return (
    <DashboardModal onChange={onClose} open={open}>
      <DashboardModal.Content size="xs">
        <DashboardModal.Grid>
          <DashboardModal.Header>Cancel Daakly Parcel</DashboardModal.Header>

          <Box display="flex" flexDirection="column" gap={3}>
            <Text size={3}>
              Are you sure you want to cancel India Post parcel <strong>{consignment}</strong>? Do
              not hand this parcel in at a post office after cancelling.
            </Text>

            {labelDownloaded && (
              <Box
                padding={2.5}
                borderRadius={3}
                style={{ backgroundColor: "#fef3c7", border: "1px solid #f59e0b" }}
              >
                <Text size={2} style={{ color: "#92400e" }}>
                  Warning: The label for this parcel was already downloaded. Under Daakly terms,
                  postage refund may be forfeited or held for 7 days.
                </Text>
              </Box>
            )}

            <Box display="flex" flexDirection="column" gap={1}>
              <label htmlFor="daakly-cancel-reason">
                <Text size={2} fontWeight="bold">
                  Cancellation Reason
                </Text>
              </label>
              <input
                id="daakly-cancel-reason"
                type="text"
                maxLength={200}
                value={reason}
                onChange={e => setReason(e.target.value)}
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  borderRadius: 6,
                  border: "1px solid #c7ccd1",
                  fontSize: 14,
                  boxSizing: "border-box",
                }}
              />
            </Box>

            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={cancelSaleorFulfillment}
                onChange={e => setCancelSaleorFulfillment(e.target.checked)}
              />
              <Text size={2}>Also cancel this fulfillment in Saleor and restock items</Text>
            </label>

            {error && (
              <Text size={2} color="critical1">
                {error}
              </Text>
            )}
          </Box>

          <DashboardModal.Actions>
            <Button variant="secondary" onClick={onClose} disabled={loading}>
              Keep Parcel
            </Button>
            <ConfirmButton
              variant="error"
              transitionState={loading ? "loading" : "default"}
              disabled={loading}
              onClick={() => onConfirm(reason, cancelSaleorFulfillment)}
            >
              Cancel Daakly Parcel
            </ConfirmButton>
          </DashboardModal.Actions>
        </DashboardModal.Grid>
      </DashboardModal.Content>
    </DashboardModal>
  );
};
