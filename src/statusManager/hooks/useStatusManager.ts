import { useQuery } from "@apollo/client";
import {
  OrderChargeStatusEnum,
  type OrderListQueryVariables,
  useOrderDetailsQuery,
  useOrderMarkAsPaidMutation,
  useStaffListQuery,
  useUpdatePrivateMetadataMutation,
} from "@dashboard/graphql";
import { useNotifier } from "@dashboard/hooks/useNotifier";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useIntl } from "react-intl";

import { statusHubOrdersQuery } from "../queries";
import {
  type CodConfirmationStatus,
  type CodRemittanceStatus,
  type OpsOrder,
  type OpsOrderMetadata,
  type OpsStage,
  type OrderTaskItem,
  type TimeframeKey,
} from "../types";
import {
  calculateRevenueSummary,
  DELIVERY_STEPS,
  getTimeframeDateRange,
  mapSaleorOrderToOpsOrder,
  OPS_METADATA_KEY,
  OPS_STAGES,
  type StatusHubOrderNode,
} from "../utils";

const META_STORAGE_KEY = "saleor_status_hub_meta_cache_v1";

function loadCachedMetaMap(): Record<string, OpsOrderMetadata> {
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);

    if (raw) {
      return JSON.parse(raw) as Record<string, OpsOrderMetadata>;
    }
  } catch {
    // Ignore invalid localStorage payload
  }

  return {};
}

export const useStatusManager = () => {
  const notify = useNotifier();
  const intl = useIntl();

  const [timeframe, setTimeframe] = useState<TimeframeKey>("THIS_MONTH");
  const [search, setSearch] = useState("");
  const [delayedOnly, setDelayedOnly] = useState(false);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [pageSize, setPageSizeState] = useState<number>(20);
  const [cursor, setCursor] = useState<{ after?: string; before?: string }>({});
  const [metaMap, setMetaMap] = useState<Record<string, OpsOrderMetadata>>(loadCachedMetaMap);

  const dateRange = useMemo(() => getTimeframeDateRange(timeframe), [timeframe]);

  const setTimeframeWithReset = useCallback((next: TimeframeKey) => {
    setTimeframe(next);
    setCursor({});
  }, []);

  const setSearchWithReset = useCallback((next: string) => {
    setSearch(next);
    setCursor({});
  }, []);

  const setPageSize = useCallback((nextSize: number) => {
    setPageSizeState(nextSize);
    setCursor({});
  }, []);

  const {
    data: ordersData,
    loading: ordersLoading,
    refetch: refetchOrders,
  } = useQuery<
    {
      orders: {
        edges: Array<{ node: StatusHubOrderNode }>;
        pageInfo: {
          hasPreviousPage: boolean;
          hasNextPage: boolean;
          startCursor?: string | null;
          endCursor?: string | null;
        };
      } | null;
    },
    OrderListQueryVariables
  >(statusHubOrdersQuery, {
    variables: {
      first: cursor.before ? undefined : pageSize,
      after: cursor.after,
      last: cursor.before ? pageSize : undefined,
      before: cursor.before,
      search: search.trim() || undefined,
      where: dateRange.gte || dateRange.lte ? { createdAt: dateRange } : undefined,
    },
    fetchPolicy: "cache-and-network",
  });

  const pageInfo = ordersData?.orders?.pageInfo;

  const loadNextPage = useCallback(() => {
    if (pageInfo?.hasNextPage && pageInfo.endCursor) {
      setCursor({ after: pageInfo.endCursor });
    }
  }, [pageInfo]);

  const loadPreviousPage = useCallback(() => {
    if (pageInfo?.hasPreviousPage && pageInfo.startCursor) {
      setCursor({ before: pageInfo.startCursor });
    }
  }, [pageInfo]);

  const { data: staffData } = useStaffListQuery({
    variables: { first: 50 },
  });

  const { data: activeOrderDetailsData, refetch: refetchActiveOrder } = useOrderDetailsQuery({
    variables: { id: activeOrderId ?? "" },
    skip: !activeOrderId,
    fetchPolicy: "network-only",
  });

  const [updatePrivateMetadata] = useUpdatePrivateMetadataMutation();
  const [orderMarkAsPaid] = useOrderMarkAsPaidMutation();

  // Sync active order's real Saleor privateMetadata & fulfillments into local cache
  useEffect(() => {
    const order = activeOrderDetailsData?.order;

    if (!order) {
      return;
    }

    const metaEntry = order.privateMetadata?.find(m => m.key === OPS_METADATA_KEY);
    let parsed: OpsOrderMetadata = {};

    if (metaEntry?.value) {
      try {
        parsed = JSON.parse(metaEntry.value) as OpsOrderMetadata;
      } catch {
        parsed = {};
      }
    }

    const firstFulfillment = order.fulfillments?.[0];

    if (firstFulfillment?.trackingNumber && !parsed.trackingId) {
      parsed.trackingId = firstFulfillment.trackingNumber;
    }

    setMetaMap(prev => {
      const next = {
        ...prev,
        [order.id]: {
          ...prev[order.id],
          ...parsed,
        },
      };

      localStorage.setItem(META_STORAGE_KEY, JSON.stringify(next));

      return next;
    });
  }, [activeOrderDetailsData]);

  const staffOptions = useMemo(() => {
    const edges = staffData?.staffUsers?.edges ?? [];

    return edges.map(edge => {
      const name = `${edge.node.firstName} ${edge.node.lastName}`.trim() || edge.node.email;

      return { id: edge.node.id, label: name };
    });
  }, [staffData]);

  const orders: OpsOrder[] = useMemo(() => {
    const edges = ordersData?.orders?.edges ?? [];
    const mapped = edges.map(edge => mapSaleorOrderToOpsOrder(edge.node, metaMap[edge.node.id]));

    return delayedOnly ? mapped.filter(o => o.delayed) : mapped;
  }, [ordersData, metaMap, delayedOnly]);

  const revenueSummary = useMemo(() => calculateRevenueSummary(orders), [orders]);

  const persistOrderMeta = useCallback(
    async (orderId: string, updater: (prev: OpsOrderMetadata) => OpsOrderMetadata) => {
      let updatedMeta: OpsOrderMetadata = {};

      setMetaMap(prev => {
        const current = prev[orderId] ?? {};

        updatedMeta = updater(current);

        const next = { ...prev, [orderId]: updatedMeta };

        localStorage.setItem(META_STORAGE_KEY, JSON.stringify(next));

        return next;
      });

      try {
        await updatePrivateMetadata({
          variables: {
            id: orderId,
            input: [{ key: OPS_METADATA_KEY, value: JSON.stringify(updatedMeta) }],
            keysToDelete: [],
          },
        });
      } catch {
        // Local cache still preserves state if metadata permission or network fails
      }
    },
    [updatePrivateMetadata],
  );

  const appendLog = (prev: OpsOrderMetadata, message: string): string[] => {
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

    return [`${time} — ${message}`, ...(prev.logs ?? [])];
  };

  const moveNextStage = useCallback(
    async (order: OpsOrder) => {
      const idx = OPS_STAGES.indexOf(order.opsStage);

      if (idx === -1 || idx >= OPS_STAGES.length - 2) {
        return;
      }

      if (order.opsStage === "New" && order.isCod && order.codStatus === "Unconfirmed") {
        notify({
          status: "error",
          text: intl.formatMessage({
            defaultMessage:
              "COD order unconfirmed! Confirm via Call/WhatsApp in COD Control first.",
            id: 'k8/ZzB',
          }),
        });

        return;
      }

      if (order.opsStage === "Payment Verify" && !order.paymentVerified && !order.isCod) {
        notify({
          status: "error",
          text: intl.formatMessage({
            defaultMessage: "Verify payment first before moving to Ready to Pack.",
            id: 'SpDbga',
          }),
        });

        return;
      }

      const nextStage = OPS_STAGES[idx + 1];

      await persistOrderMeta(order.id, prev => ({
        ...prev,
        opsStage: nextStage,
        deliveryStep:
          nextStage === "In Transit"
            ? 2
            : nextStage === "Out for Delivery"
              ? 3
              : nextStage === "Delivered"
                ? 4
                : (prev.deliveryStep ?? 0),
        codRemittance:
          nextStage === "Delivered" && order.isCod
            ? "With Courier (Settlement Pending)"
            : prev.codRemittance,
        logs: appendLog(prev, `Stage moved to ${nextStage}`),
      }));

      notify({
        status: "success",
        text: `Order #${order.number} moved to ${nextStage}`,
      });
    },
    [intl, notify, persistOrderMeta],
  );

  const setOrderStage = useCallback(
    async (orderId: string, stage: OpsStage) => {
      await persistOrderMeta(orderId, prev => ({
        ...prev,
        opsStage: stage,
        logs: appendLog(prev, `Stage updated to ${stage}`),
      }));
    },
    [persistOrderMeta],
  );

  const markPaymentVerified = useCallback(
    async (order: OpsOrder, utrRef?: string) => {
      if (order.chargeStatus !== OrderChargeStatusEnum.FULL) {
        try {
          const res = await orderMarkAsPaid({
            variables: {
              id: order.id,
              transactionReference: utrRef || order.utrRef || `VERIFIED-${order.number}`,
            },
          });
          const errors = res.data?.orderMarkAsPaid?.errors ?? [];

          if (errors.length > 0) {
            notify({ status: "error", text: errors[0].message ?? "Could not mark order as paid" });
          } else {
            await refetchOrders();
          }
        } catch {
          notify({ status: "error", text: "Failed to execute Saleor markAsPaid mutation" });
        }
      }

      await persistOrderMeta(order.id, prev => ({
        ...prev,
        paymentVerified: true,
        isCod: false,
        advancePaid: order.amount,
        utrRef: utrRef ?? (prev.utrRef || "Verified by Admin"),
        opsStage:
          order.opsStage === "Payment Verify" || order.opsStage === "New"
            ? "Ready to Pack"
            : order.opsStage,
        logs: appendLog(prev, "Payment marked Verified & Paid"),
      }));

      notify({
        status: "success",
        text: `Order #${order.number} payment verified`,
      });
    },
    [notify, orderMarkAsPaid, persistOrderMeta, refetchOrders],
  );

  const checkLivePayment = useCallback(
    async (order: OpsOrder) => {
      const res = await refetchOrders();
      const freshNode = res.data?.orders?.edges.find(e => e.node.id === order.id)?.node;
      const isNowPaid =
        freshNode?.chargeStatus === OrderChargeStatusEnum.FULL ||
        freshNode?.chargeStatus === OrderChargeStatusEnum.OVERCHARGED;

      if (isNowPaid) {
        await persistOrderMeta(order.id, prev => ({
          ...prev,
          paymentVerified: true,
          advancePaid: order.amount,
          opsStage: order.opsStage === "Payment Verify" ? "Ready to Pack" : order.opsStage,
          logs: appendLog(prev, "Live Saleor check confirmed payment is FULL"),
        }));
        notify({ status: "success", text: `Order #${order.number} is Fully Paid!` });
      } else {
        notify({
          status: "info",
          text: `Order #${order.number} charge status: ${freshNode?.chargeStatus ?? order.chargeStatus}`,
        });
      }

      if (activeOrderId === order.id) {
        await refetchActiveOrder();
      }
    },
    [activeOrderId, notify, persistOrderMeta, refetchActiveOrder, refetchOrders],
  );

  const updateCodStatus = useCallback(
    async (order: OpsOrder, codStatus: CodConfirmationStatus) => {
      await persistOrderMeta(order.id, prev => ({
        ...prev,
        isCod: true,
        codStatus,
        opsStage:
          (codStatus === "Call Confirmed" || codStatus === "WhatsApp Confirmed") &&
          order.opsStage === "New"
            ? "Ready to Pack"
            : codStatus === "Rejected / Fake"
              ? "Issue / RTO"
              : order.opsStage,
        logs: appendLog(prev, `COD status: ${codStatus}`),
      }));
      notify({ status: "success", text: `Order #${order.number} COD: ${codStatus}` });
    },
    [notify, persistOrderMeta],
  );

  const updateCodRemittance = useCallback(
    async (order: OpsOrder, codRemittance: CodRemittanceStatus) => {
      if (codRemittance === "Settled in Bank") {
        await markPaymentVerified(order, `COD-SETTLED-${order.number}`);
      }

      await persistOrderMeta(order.id, prev => ({
        ...prev,
        codRemittance,
        logs: appendLog(prev, `COD remittance: ${codRemittance}`),
      }));
      notify({ status: "success", text: `Order #${order.number} remittance: ${codRemittance}` });
    },
    [markPaymentVerified, notify, persistOrderMeta],
  );

  const recordCodTokenAdvance = useCallback(
    async (order: OpsOrder, tokenAmount: number) => {
      const nextAdvance = Math.min(order.amount, order.advancePaid + tokenAmount);

      await persistOrderMeta(order.id, prev => ({
        ...prev,
        isCod: true,
        advancePaid: nextAdvance,
        codRisk: "Low Risk (Token Paid)",
        logs: appendLog(prev, `Recorded ₹${tokenAmount} token advance`),
      }));
      notify({ status: "success", text: `Recorded token advance on #${order.number}` });
    },
    [notify, persistOrderMeta],
  );

  const updateDeliveryInfo = useCallback(
    async (order: OpsOrder, stepIndex: number, courier?: string, trackingId?: string) => {
      const nextStage: OpsStage =
        stepIndex === 2
          ? "In Transit"
          : stepIndex === 3
            ? "Out for Delivery"
            : stepIndex === 4
              ? "Delivered"
              : stepIndex === 5
                ? "Issue / RTO"
                : order.opsStage;

      await persistOrderMeta(order.id, prev => ({
        ...prev,
        deliveryStep: stepIndex,
        courier: courier ?? prev.courier ?? order.courier,
        trackingId: trackingId ?? prev.trackingId ?? order.trackingId,
        opsStage: nextStage,
        codRemittance:
          stepIndex === 4 && order.isCod
            ? "With Courier (Settlement Pending)"
            : stepIndex === 5 && order.isCod
              ? "RTO (No Cash)"
              : prev.codRemittance,
        logs: appendLog(prev, `Delivery updated: ${DELIVERY_STEPS[stepIndex]}`),
      }));

      notify({
        status: "success",
        text: `Order #${order.number} delivery: ${DELIVERY_STEPS[stepIndex]}`,
      });
    },
    [notify, persistOrderMeta],
  );

  const addOrderTask = useCallback(
    async (
      orderId: string,
      title: string,
      assignee: string,
      priority: "High" | "Medium" | "Low",
    ) => {
      const newTask: OrderTaskItem = {
        id: `t_${Date.now()}`,
        title,
        assignee,
        priority,
        done: false,
      };

      await persistOrderMeta(orderId, prev => ({
        ...prev,
        tasks: [newTask, ...(prev.tasks ?? [])],
        logs: appendLog(prev, `Task added: ${title} (${assignee})`),
      }));
      notify({ status: "success", text: "Order task created" });
    },
    [notify, persistOrderMeta],
  );

  const toggleOrderTask = useCallback(
    async (orderId: string, taskId: string) => {
      await persistOrderMeta(orderId, prev => ({
        ...prev,
        tasks: (prev.tasks ?? []).map(t => (t.id === taskId ? { ...t, done: !t.done } : t)),
      }));
    },
    [persistOrderMeta],
  );

  return {
    timeframe,
    setTimeframe: setTimeframeWithReset,
    search,
    setSearch: setSearchWithReset,
    delayedOnly,
    setDelayedOnly,
    pageSize,
    setPageSize,
    pageInfo,
    loadNextPage,
    loadPreviousPage,
    orders,
    ordersLoading,
    staffOptions,
    revenueSummary,
    activeOrderId,
    setActiveOrderId,
    refetchOrders,
    moveNextStage,
    setOrderStage,
    markPaymentVerified,
    checkLivePayment,
    updateCodStatus,
    updateCodRemittance,
    recordCodTokenAdvance,
    updateDeliveryInfo,
    addOrderTask,
    toggleOrderTask,
  };
};
