import { TopNav } from "@dashboard/components/AppLayout";
import { TablePagination } from "@dashboard/components/TablePagination";
import { WindowTitle } from "@dashboard/components/WindowTitle";
import useNavigator from "@dashboard/hooks/useNavigator";
import { useNotifier } from "@dashboard/hooks/useNotifier";
import { Box, Button, Input, Skeleton, Text } from "@saleor/macaw-ui-next";
import { Download, RefreshCw } from "lucide-react";
import { FormattedMessage, useIntl } from "react-intl";
import { useLocation } from "react-router";

import { CodControlTable } from "../components/CodControlTable";
import { DeliveryTrackingTable } from "../components/DeliveryTrackingTable";
import { OrderDetailDrawer } from "../components/OrderDetailDrawer";
import { OrderTasksPanel } from "../components/OrderTasksPanel";
import { OverviewPanel } from "../components/OverviewPanel";
import { PaymentsCheckTable } from "../components/PaymentsCheckTable";
import { PersonalTodoPanel } from "../components/PersonalTodoPanel";
import { RevenueAnalytics } from "../components/RevenueAnalytics";
import styles from "../components/StatusHubPage.module.css";
import { WorkflowBoard } from "../components/WorkflowBoard";
import { usePersonalTodos } from "../hooks/usePersonalTodos";
import { useStatusManager } from "../hooks/useStatusManager";
import { type OpsOrder, type OpsStage, type TimeframeKey } from "../types";
import { getTabFromPathname, type StatusHubTab, statusManagerUrl } from "../urls";
import { buildWhatsAppUrl, exportOrdersToCsv } from "../utils";

export const StatusHubPage = () => {
  const intl = useIntl();
  const notify = useNotifier();
  const navigate = useNavigator();
  const location = useLocation();

  const activeTab: StatusHubTab = getTabFromPathname(location.pathname);

  const setActiveTab = (tab: StatusHubTab) => {
    navigate(statusManagerUrl(tab));
  };

  const {
    timeframe,
    setTimeframe,
    search,
    setSearch,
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
  } = useStatusManager();

  const {
    todos: personalTodos,
    addTodo: addPersonalTodo,
    toggleTodo: togglePersonalTodo,
    deleteTodo: deletePersonalTodo,
  } = usePersonalTodos();

  const activeOrder =
    orders.find(o => o.id === activeOrderId) ??
    allOrders.find(o => o.id === activeOrderId) ??
    null;

  const pendingPayCount = allOrders.filter(o => !o.paymentVerified).length;
  const codUnconfirmedCount = allOrders.filter(
    o => o.isCod && o.codStatus === "Unconfirmed",
  ).length;
  const readyToPackCount = allOrders.filter(o => o.opsStage === "Ready to Pack").length;
  const openPersonalCount = personalTodos.filter(t => !t.done).length;

  const handleBulkMoveStage = async (orderIds: string[], stage: OpsStage) => {
    const results = await Promise.all(orderIds.map(id => setOrderStage(id, stage)));
    const successCount = results.filter(Boolean).length;

    if (successCount > 0) {
      notify({
        status: "success",
        text: `${successCount} orders moved to ${stage}`,
      });
    }
  };

  const handleSendReminder = (order: OpsOrder) => {
    const balance = Math.max(0, order.amount - order.advancePaid);
    const message = `Hi ${order.customerName}, your EasyToPick Order #${order.number} (${order.currency} ${balance.toLocaleString()}) is pending payment/confirmation. Please confirm or complete your payment so we can dispatch your order quickly.`;
    const waUrl = buildWhatsAppUrl(order.customerPhone, message);

    if (!waUrl) {
      notify({
        status: "error",
        text: `No valid phone number found for #${order.number} (${order.customerName})`,
      });

      return;
    }

    window.open(waUrl, "_blank", "noopener,noreferrer");
    notify({
      status: "success",
      text: `Opening WhatsApp chat for ${order.customerName} (#${order.number})`,
    });
  };

  const handleSendPrepaidLink = (order: OpsOrder) => {
    const balance = Math.max(0, order.amount - order.advancePaid);
    const message = `Hi ${order.customerName}, confirm your EasyToPick Order #${order.number} by paying ${order.currency} ${balance.toLocaleString()} online for faster dispatch.`;
    const waUrl = buildWhatsAppUrl(order.customerPhone, message);

    if (!waUrl) {
      notify({
        status: "error",
        text: `No valid phone number found for #${order.number} (${order.customerName})`,
      });

      return;
    }

    window.open(waUrl, "_blank", "noopener,noreferrer");
    notify({
      status: "success",
      text: `Opening WhatsApp prepaid message for #${order.number}`,
    });
  };

  return (
    <>
      <WindowTitle
        title={intl.formatMessage({
          defaultMessage: "Status Hub",
          id: 'WSGd2q',
        })}
      />
      <TopNav
        title={intl.formatMessage({
          defaultMessage: "Status Hub",
          id: "WSGd2q",
        })}
      >
        <Box display="flex" alignItems="center" gap={2}>
          <Button size="small" variant="secondary" onClick={() => refetchOrders()}>
            <RefreshCw size={14} />
          </Button>

          <Button size="small" variant="secondary" onClick={() => exportOrdersToCsv(orders)}>
            <Download size={14} />
            <FormattedMessage defaultMessage="Export CSV" id="TE51b7" />
          </Button>
        </Box>
      </TopNav>

      <div className={styles.pageContainer}>
        {/* Responsive Timeframe & Search Bar */}
        <div className={styles.topFilterBar}>
          <select
            className={styles.nativeSelect}
            value={timeframe}
            onChange={e => setTimeframe(e.target.value as TimeframeKey)}
          >
            <option value="THIS_MONTH">This Month</option>
            <option value="LAST_MONTH">Last Month</option>
            <option value="LAST_3_MONTHS">Last 3 Months</option>
            <option value="LAST_6_MONTHS">Last 6 Months</option>
            <option value="LAST_YEAR">Last Year</option>
            <option value="ALL">All Time</option>
          </select>

          <div className={styles.searchWrap}>
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={intl.formatMessage({
                defaultMessage: "Search order #, customer...",
                id: "dyD/+O",
              })}
            />
          </div>
        </div>

        {/* KPI Command Bar */}
        <div className={styles.kpiGrid}>
          <div className={styles.kpiCard} onClick={() => setActiveTab("workflow")}>
            <Text size={2} color="default2">
              Filtered Orders
            </Text>
            <Box marginTop={1}>
              <Text size={6} fontWeight="bold">
                {allOrders.length}
              </Text>
            </Box>
          </div>

          <div className={styles.kpiCard} onClick={() => setActiveTab("revenue")}>
            <Text size={2} color="default2">
              Collected Revenue
            </Text>
            <Box marginTop={1}>
              <Text size={6} fontWeight="bold" color="success1">
                {revenueSummary.currency} {revenueSummary.totalCollected.toLocaleString()}
              </Text>
            </Box>
          </div>

          <div className={styles.kpiCard} onClick={() => setActiveTab("payments")}>
            <Text size={2} color="default2">
              Payment Verify
            </Text>
            <Box marginTop={1}>
              <Text size={6} fontWeight="bold" color="warning1">
                {pendingPayCount}
              </Text>
            </Box>
          </div>

          <div className={styles.kpiCard} onClick={() => setActiveTab("cod")}>
            <Text size={2} color="default2">
              COD Unconfirmed
            </Text>
            <Box marginTop={1}>
              <Text size={6} fontWeight="bold" color="critical1">
                {codUnconfirmedCount}
              </Text>
            </Box>
          </div>

          <div className={styles.kpiCard} onClick={() => setActiveTab("workflow")}>
            <Text size={2} color="default2">
              Ready to Pack
            </Text>
            <Box marginTop={1}>
              <Text size={6} fontWeight="bold">
                {readyToPackCount}
              </Text>
            </Box>
          </div>

          <div className={styles.kpiCard} onClick={() => setActiveTab("personalTodo")}>
            <Text size={2} color="default2">
              My Dev / Personal Todo
            </Text>
            <Box marginTop={1}>
              <Text size={6} fontWeight="bold">
                {openPersonalCount}
              </Text>
            </Box>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className={styles.tabsBar}>
          {(
            [
              ["overview", "Overview"],
              ["workflow", "1. Order Workflow"],
              ["revenue", "2. Revenue & Collection"],
              ["payments", "3. Payment Check"],
              ["cod", "4. COD Control Pro"],
              ["delivery", "5. Delivery Status"],
              ["tasks", "6. Order Tasks"],
              ["personalTodo", "7. My Dev & Personal Todo"],
            ] as Array<[StatusHubTab, string]>
          ).map(([tabKey, label]) => (
            <button
              key={tabKey}
              type="button"
              className={`${styles.tabButton} ${
                activeTab === tabKey ? styles.tabButtonActive : ""
              }`}
              onClick={() => setActiveTab(tabKey)}
            >
              {label}
            </button>
          ))}
        </div>

        {ordersLoading && orders.length === 0 ? (
          <Box display="flex" flexDirection="column" gap={2}>
            <Skeleton height={8} />
            <Skeleton height={8} />
            <Skeleton height={8} />
          </Box>
        ) : (
          <>
            {activeTab === "overview" && (
              <OverviewPanel
                orders={orders}
                revenueSummary={revenueSummary}
                personalTodos={personalTodos}
                onNavigateTab={setActiveTab}
                onSelectOrder={setActiveOrderId}
              />
            )}

            {activeTab === "workflow" && (
              <WorkflowBoard
                orders={orders}
                delayedOnly={delayedOnly}
                onToggleDelayed={() => setDelayedOnly(prev => !prev)}
                onSelectOrder={setActiveOrderId}
                onMoveNextStage={moveNextStage}
                onBulkMoveStage={handleBulkMoveStage}
              />
            )}

            {activeTab === "revenue" && (
              <RevenueAnalytics orders={allOrders} summary={revenueSummary} />
            )}

            {activeTab === "payments" && (
              <PaymentsCheckTable
                orders={orders}
                onSelectOrder={setActiveOrderId}
                onCheckLivePayment={checkLivePayment}
                onMarkPaymentVerified={markPaymentVerified}
                onSendReminder={handleSendReminder}
              />
            )}

            {activeTab === "cod" && (
              <CodControlTable
                orders={orders}
                onSelectOrder={setActiveOrderId}
                onUpdateCodStatus={updateCodStatus}
                onUpdateCodRemittance={updateCodRemittance}
                onRecordTokenAdvance={recordCodTokenAdvance}
                onSendPrepaidLink={handleSendPrepaidLink}
              />
            )}

            {activeTab === "delivery" && (
              <DeliveryTrackingTable
                orders={orders}
                onSelectOrder={setActiveOrderId}
                onUpdateDeliveryStep={(order, step) => updateDeliveryInfo(order, step)}
              />
            )}

            {activeTab === "tasks" && (
              <OrderTasksPanel
                orders={orders}
                staffOptions={staffOptions}
                onSelectOrder={setActiveOrderId}
                onAddOrderTask={addOrderTask}
                onToggleOrderTask={toggleOrderTask}
                onDeleteOrderTask={deleteOrderTask}
              />
            )}

            {activeTab === "personalTodo" && (
              <PersonalTodoPanel
                todos={personalTodos}
                onAddTodo={addPersonalTodo}
                onToggleTodo={togglePersonalTodo}
                onDeleteTodo={deletePersonalTodo}
              />
            )}

            {activeTab !== "personalTodo" && (
              <Box paddingTop={2}>
                <TablePagination
                  component="div"
                  rowNumber={pageSize}
                  onRowNumberChange={setPageSize}
                  hasNextPage={pageInfo?.hasNextPage ?? false}
                  hasPreviousPage={pageInfo?.hasPreviousPage ?? false}
                  onNextPage={loadNextPage}
                  onPreviousPage={loadPreviousPage}
                  disabled={ordersLoading}
                />
              </Box>
            )}
          </>
        )}
      </div>

      <OrderDetailDrawer
        order={activeOrder}
        staffOptions={staffOptions}
        onClose={() => setActiveOrderId(null)}
        onCheckLivePayment={checkLivePayment}
        onMarkPaymentVerified={markPaymentVerified}
        onSendReminder={handleSendReminder}
        onAddOrderTask={addOrderTask}
        onToggleOrderTask={toggleOrderTask}
      />
    </>
  );
};
