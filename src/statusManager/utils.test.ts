import { OrderChargeStatusEnum, OrderStatus } from "@dashboard/graphql";

import { type OpsOrder } from "./types";
import { calculateRevenueSummary, deriveDefaultStage, getTimeframeDateRange } from "./utils";

describe("statusManager utils", () => {
  it("derives default stage correctly from Saleor order status and chargeStatus", () => {
    // Arrange & Act
    const canceledStage = deriveDefaultStage(OrderStatus.CANCELED, OrderChargeStatusEnum.NONE);
    const fulfilledStage = deriveDefaultStage(OrderStatus.FULFILLED, OrderChargeStatusEnum.FULL);
    const paidUnfulfilledStage = deriveDefaultStage(
      OrderStatus.UNFULFILLED,
      OrderChargeStatusEnum.FULL,
    );
    const unpaidStage = deriveDefaultStage(OrderStatus.UNFULFILLED, OrderChargeStatusEnum.NONE);

    // Assert
    expect(canceledStage).toBe("Issue / RTO");
    expect(fulfilledStage).toBe("Delivered");
    expect(paidUnfulfilledStage).toBe("Ready to Pack");
    expect(unpaidStage).toBe("Payment Verify");
  });

  it("calculates revenue summary across prepaid, COD settled, pending, and RTO orders", () => {
    // Arrange
    const baseOrder: OpsOrder = {
      id: "1",
      number: "1001",
      created: new Date().toISOString(),
      customerName: "Test User",
      customerEmail: "test@example.com",
      customerPhone: "9999999999",
      channelName: "default",
      amount: 1000,
      currency: "INR",
      saleorStatus: OrderStatus.UNFULFILLED,
      chargeStatus: OrderChargeStatusEnum.FULL,
      isCod: false,
      opsStage: "Ready to Pack",
      paymentVerified: true,
      utrRef: "UTR1",
      codStatus: "Call Confirmed",
      codRisk: "Low Risk",
      advancePaid: 1000,
      codRemittance: "Settled in Bank",
      courier: "Delhivery",
      trackingId: "TRK1",
      deliveryStep: 0,
      delayed: false,
      tasks: [],
      logs: [],
    };

    const orders: OpsOrder[] = [
      baseOrder,
      {
        ...baseOrder,
        id: "2",
        number: "1002",
        amount: 2000,
        isCod: true,
        paymentVerified: false,
        advancePaid: 200,
        codRemittance: "Pending Delivery",
      },
      {
        ...baseOrder,
        id: "3",
        number: "1003",
        amount: 500,
        opsStage: "Issue / RTO",
      },
    ];

    // Act
    const summary = calculateRevenueSummary(orders);

    // Assert
    expect(summary.grossValue).toBe(3000);
    expect(summary.prepaidCollected).toBe(1000);
    expect(summary.codSettled).toBe(200);
    expect(summary.totalCollected).toBe(1200);
    expect(summary.pendingCollection).toBe(1800);
    expect(summary.rtoLoss).toBe(500);
    expect(summary.collectionPct).toBe(40);
  });

  it("returns empty date range for ALL timeframe and valid ISO range for THIS_MONTH", () => {
    // Arrange & Act
    const allRange = getTimeframeDateRange("ALL");
    const monthRange = getTimeframeDateRange("THIS_MONTH");

    // Assert
    expect(allRange).toEqual({});
    expect(monthRange.gte).toBeDefined();
    expect(monthRange.lte).toBeDefined();
  });
});
