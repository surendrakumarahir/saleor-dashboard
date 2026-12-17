import { useApolloClient, useQuery } from "@apollo/client";
import {
  OrderChargeStatusEnum,
  type OrderListQueryVariables,
  useOrderDetailsQuery,
  useOrderFulfillmentUpdateTrackingMutation,
  useOrderMarkAsPaidMutation,
  useStaffListQuery,
  useUpdatePrivateMetadataMutation,
} from "@dashboard/graphql";
import { useNotifier } from "@dashboard/hooks/useNotifier";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  isSaleorOrderPaid,
  mapSaleorOrderToOpsOrder,
  OPS_METADATA_KEY,
  OPS_STAGES,
  parseOpsMetadata,
  type StatusHubOrderNode,
} from "../utils";

const VALID_TIMEFRAMES: TimeframeKey[] = [
  "THIS_MONTH",
  "LAST_MONTH",
  "LAST_3_MONTHS",
  "LAST_6_MONTHS",
  "LAST_YEAR",
  "ALL",
];

function readInitialQueryParams(): {
  timeframe: TimeframeKey;
  search: string;
  delayedOnly: boolean;
  pageSize: number;
} {
  if (typeof window === "undefined") {
    return { timeframe: "THIS_MONTH", search: "", delayedOnly: false, pageSize: 20 };
  }

  const params = new URLSearchParams(window.location.search);
  const tf = params.get("tf") as TimeframeKey | null;
  const timeframe = tf && VALID_TIMEFRAMES.includes(tf) ? tf : "THIS_MONTH";
  const search = params.get("q") ?? "";
  const delayedOnly = params.get("delayed") === "1";
  const rawSize = Number(params.get("limit"));
  const pageSize = [10, 20, 50, 100].includes(rawSize) ? rawSize : 20;

  return { timeframe, search, delayedOnly, pageSize };
}

export const useStatusManager = () => {
  const notify = useNotifier();
  const intl = useIntl();
  const apolloClient = useApolloClient();
  const initialParams = useMemo(() => readInitialQueryParams(), []);

  const [timeframe, setTimeframe] = useState<TimeframeKey>(initialParams.timeframe);
  const [search, setSearch] = useState(initialParams.search);
  const [delayedOnly, setDelayedOnly] = useState(initialParams.delayedOnly);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [pageSize, setPageSizeState] = useState<number>(initialParams.pageSize);
  const [cursor, setCursor] = useState<{ after?: string; before?: string }>({});
  const [optimisticMetaMap, setOptimisticMetaMap] = useState<Record<string, OpsOrderMetadata>>({});
  const [saving, setSaving] = useState(false);
  const [allTimeframeNodes, setAllTimeframeNodes] = useState<StatusHubOrderNode[]>([]);
  const [analyticsRefreshTick, setAnalyticsRefreshTick] = useState(0);

  const optimisticRef = useRef(optimisticMetaMap);

  optimisticRef.current = optimisticMetaMap;

  // Persist filters in URL query string without disrupting pathname tabs
  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const params = new URLSearchParams(window.location.search);

    if (timeframe !== "THIS_MONTH") {
      params.set("tf", timeframe);
    } else {
      params.delete("tf");
    }

    if (search.trim()) {
      params.set("q", search.trim());
    } else {
      params.delete("q");
    }

    if (delayedOnly) {
      params.set("delayed", "1");
    } else {
      params.delete("delayed");
    }

    if (pageSize !== 20) {
      params.set("limit", String(pageSize));
    } else {
      params.delete("limit");
    }

    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;

    if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [timeframe, search, delayedOnly, pageSize]);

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
    refetch: refetchOrdersQuery,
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

  // Fetch all orders in the current timeframe/search (up to 500) for accurate Revenue & KPIs
  useEffect(() => {
    let cancelled = false;

    const loadAllTimeframeOrders = async () => {
      const collected: StatusHubOrderNode[] = [];
      let afterCursor: string | undefined;
      const maxPages = 5;

      for (let page = 0; page < maxPages; page += 1) {
        try {
          const res = await apolloClient.query<
            {
              orders: {
                edges: Array<{ node: StatusHubOrderNode }>;
                pageInfo: { hasNextPage: boolean; endCursor?: string | null };
              } | null;
            },
            OrderListQueryVariables
          >({
            query: statusHubOrdersQuery,
            variables: {
              first: 100,
              after: afterCursor,
              search: search.trim() || undefined,
              where: dateRange.gte || dateRange.lte ? { createdAt: dateRange } : undefined,
            },
            fetchPolicy: "network-only",
          });

          if (cancelled) {
            return;
          }

          const edges = res.data?.orders?.edges ?? [];

          collected.push(...edges.map(e => e.node));

          const info = res.data?.orders?.pageInfo;

          if (!info?.hasNextPage || !info.endCursor) {
            break;
          }

          afterCursor = info.endCursor;
        } catch {
          break;
        }
      }

      if (!cancelled) {
        setAllTimeframeNodes(collected);
      }
    };

    void loadAllTimeframeOrders();

    return () => {
      cancelled = true;
    };
  }, [apolloClient, dateRange, search, analyticsRefreshTick]);

  const refetchOrders = useCallback(async () => {
    const res = await refetchOrdersQuery();

    setOptimisticMetaMap({});
    setAnalyticsRefreshTick(t => t + 1);

    return res;
  }, [refetchOrdersQuery]);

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
  const [orderFulfillmentUpdateTracking] = useOrderFulfillmentUpdateTrackingMutation();

  // Sync active order's fresh Saleor privateMetadata & fulfillments into optimistic map
  useEffect(() => {
    const order = activeOrderDetailsData?.order;

    if (!order) {
      return;
    }

    const parsed = parseOpsMetadata(order.privateMetadata, order.fulfillments);

    setOptimisticMetaMap(prev => ({
      ...prev,
      [order.id]: parsed,
    }));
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
    const mapped = edges.map(edge =>
      mapSaleorOrderToOpsOrder(edge.node, optimisticMetaMap[edge.node.id]),
    );

    return delayedOnly ? mapped.filter(o => o.delayed) : mapped;
  }, [ordersData, optimisticMetaMap, delayedOnly]);

  const allOrders: OpsOrder[] = useMemo(() => {
    const sourceNodes =
      allTimeframeNodes.length > 0
        ? allTimeframeNodes
        : (ordersData?.orders?.edges.map(e => e.node) ?? []);
    const mapped = sourceNodes.map(node =>
      mapSaleorOrderToOpsOrder(node, optimisticMetaMap[node.id]),
    );

    return delayedOnly ? mapped.filter(o => o.delayed) : mapped;
  }, [allTimeframeNodes, ordersData, optimisticMetaMap, delayedOnly]);

  const revenueSummary = useMemo(() => calculateRevenueSummary(allOrders), [allOrders]);

  const getBaseMetaForOrder = useCallback(
    (orderId: string): OpsOrderMetadata => {
      const node = ordersData?.orders?.edges.find(e => e.node.id === orderId)?.node;
      const serverMeta = node ? parseOpsMetadata(node.privateMetadata, node.fulfillments) : {};
      const optimistic = optimisticRef.current[orderId];

      return optimistic ? { ...serverMeta, ...optimistic } : serverMeta;
    },
    [ordersData],
  );

  const persistOrderMeta = useCallback(
    async (
      orderId: string,
      updater: (prev: OpsOrderMetadata) => OpsOrderMetadata,
    ): Promise<boolean> => {
      const previousOptimistic = optimisticRef.current[orderId];
      const baseMeta = getBaseMetaForOrder(orderId);
      const updatedMeta = updater(baseMeta);

      setOptimisticMetaMap(prev => ({ ...prev, [orderId]: updatedMeta }));
      setSaving(true);

      try {
        const res = await updatePrivateMetadata({
          variables: {
            id: orderId,
            input: [{ key: OPS_METADATA_KEY, value: JSON.stringify(updatedMeta) }],
            keysToDelete: [],
          },
        });
        const errors = res.data?.updatePrivateMetadata?.errors ?? [];

        if (errors.length > 0) {
          setOptimisticMetaMap(prev => {
            const next = { ...prev };

            if (previousOptimistic) {
              next[orderId] = previousOptimistic;
            } else {
              delete next[orderId];
            }

            return next;
          });
          notify({
            status: "error",
            text: errors[0].message ?? "Could not save order update to server.",
          });

          return false;
        }

        return true;
      } catch {
        setOptimisticMetaMap(prev => {
          const next = { ...prev };

          if (previousOptimistic) {
            next[orderId] = previousOptimistic;
          } else {
            delete next[orderId];
          }

          return next;
        });
        notify({
          status: "error",
          text: "Network/permission error: could not save order update to server.",
        });

        return false;
      } finally {
        setSaving(false);
      }
    },
    [getBaseMetaForOrder, notify, updatePrivateMetadata],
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
            id: "k8/ZzB",
          }),
        });

        return;
      }

      if (order.opsStage === "Payment Verify" && !order.paymentVerified && !order.isCod) {
        notify({
          status: "error",
          text: intl.formatMessage({
            defaultMessage: "Verify payment first before moving to Ready to Pack.",
            id: "SpDbga",
          }),
        });

        return;
      }

      const nextStage = OPS_STAGES[idx + 1];

      const ok = await persistOrderMeta(order.id, prev => ({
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

      if (ok) {
        notify({
          status: "success",
          text: `Order #${order.number} moved to ${nextStage}`,
        });
      }
    },
    [intl, notify, persistOrderMeta],
  );

  const setOrderStage = useCallback(
    async (orderId: string, stage: OpsStage): Promise<boolean> => {
      return persistOrderMeta(orderId, prev => ({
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
            await refetchOrdersQuery();
          }
        } catch {
          notify({ status: "error", text: "Failed to execute Saleor markAsPaid mutation" });
        }
      }

      const ok = await persistOrderMeta(order.id, prev => ({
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

      if (ok) {
        notify({
          status: "success",
          text: `Order #${order.number} payment verified`,
        });
      }
    },
    [notify, orderMarkAsPaid, persistOrderMeta, refetchOrdersQuery],
  );

  const checkLivePayment = useCallback(
    async (order: OpsOrder) => {
      const res = await refetchOrdersQuery();
      const freshNode = res.data?.orders?.edges.find(e => e.node.id === order.id)?.node;
      const isNowPaid = freshNode ? isSaleorOrderPaid(freshNode) : false;

      if (isNowPaid) {
        await persistOrderMeta(order.id, prev => ({
          ...prev,
          paymentVerified: true,
          isCod: false,
          advancePaid: order.amount,
          opsStage: order.opsStage === "Payment Verify" ? "Ready to Pack" : order.opsStage,
          logs: appendLog(prev, "Live Saleor check confirmed payment is captured/paid"),
        }));
        notify({ status: "success", text: `Order #${order.number} is Fully Captured / Paid!` });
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
    [activeOrderId, notify, persistOrderMeta, refetchActiveOrder, refetchOrdersQuery],
  );

  const updateCodStatus = useCallback(
    async (order: OpsOrder, codStatus: CodConfirmationStatus) => {
      const ok = await persistOrderMeta(order.id, prev => ({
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

      if (ok) {
        notify({ status: "success", text: `Order #${order.number} COD: ${codStatus}` });
      }
    },
    [notify, persistOrderMeta],
  );

  const updateCodRemittance = useCallback(
    async (order: OpsOrder, codRemittance: CodRemittanceStatus) => {
      if (codRemittance === "Settled in Bank") {
        await markPaymentVerified(order, `COD-SETTLED-${order.number}`);
      }

      const ok = await persistOrderMeta(order.id, prev => ({
        ...prev,
        codRemittance,
        logs: appendLog(prev, `COD remittance: ${codRemittance}`),
      }));

      if (ok) {
        notify({ status: "success", text: `Order #${order.number} remittance: ${codRemittance}` });
      }
    },
    [markPaymentVerified, notify, persistOrderMeta],
  );

  const recordCodTokenAdvance = useCallback(
    async (order: OpsOrder, tokenAmount: number) => {
      const nextAdvance = Math.min(order.amount, order.advancePaid + tokenAmount);

      const ok = await persistOrderMeta(order.id, prev => ({
        ...prev,
        isCod: true,
        advancePaid: nextAdvance,
        codRisk: "Low Risk (Token Paid)",
        logs: appendLog(prev, `Recorded ${order.currency} ${tokenAmount} token advance`),
      }));

      if (ok) {
        notify({ status: "success", text: `Recorded token advance on #${order.number}` });
      }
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

      // Sync tracking number to Saleor fulfillment when a fulfillment exists
      const node = ordersData?.orders?.edges.find(e => e.node.id === order.id)?.node;
      const firstFulfillment = node?.fulfillments?.[0];

      if (firstFulfillment?.id && trackingId && trackingId !== firstFulfillment.trackingNumber) {
        try {
          await orderFulfillmentUpdateTracking({
            variables: {
              id: firstFulfillment.id,
              input: {
                trackingNumber: trackingId,
                notifyCustomer: false,
              },
            },
          });
        } catch {
          // Non-blocking: still persist Status Hub metadata
        }
      }

      const ok = await persistOrderMeta(order.id, prev => ({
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

      if (ok) {
        notify({
          status: "success",
          text: `Order #${order.number} delivery: ${DELIVERY_STEPS[stepIndex]}`,
        });
      }
    },
    [notify, orderFulfillmentUpdateTracking, ordersData, persistOrderMeta],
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

      const ok = await persistOrderMeta(orderId, prev => ({
        ...prev,
        tasks: [newTask, ...(prev.tasks ?? [])],
        logs: appendLog(prev, `Task added: ${title} (${assignee})`),
      }));

      if (ok) {
        notify({ status: "success", text: "Order task created" });
      }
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

  const deleteOrderTask = useCallback(
    async (orderId: string, taskId: string) => {
      const ok = await persistOrderMeta(orderId, prev => ({
        ...prev,
        tasks: (prev.tasks ?? []).filter(t => t.id !== taskId),
        logs: appendLog(prev, "Task removed"),
      }));

      if (ok) {
        notify({ status: "info", text: "Order task removed" });
      }
    },
    [notify, persistOrderMeta],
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
    allOrders,
    ordersLoading,
    saving,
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
    deleteOrderTask,
  };
};
