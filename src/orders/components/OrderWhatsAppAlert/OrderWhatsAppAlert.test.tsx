import { type OrderDetailsFragment } from "@dashboard/graphql";
import Wrapper from "@test/wrapper";
import { fireEvent, render, screen } from "@testing-library/react";

import { OrderWhatsAppAlert } from "./OrderWhatsAppAlert";

jest.mock("@dashboard/hooks/useNotifier", () => ({
  useNotifier: () => jest.fn(),
}));

const mockOrder = {
  id: "order-1",
  number: "193",
  userEmail: "rahul@example.com",
  total: {
    gross: {
      amount: 599,
      currency: "INR",
    },
  },
  shippingAddress: {
    firstName: "Rahul",
    lastName: "Sharma",
    phone: "9876543210",
  },
  billingAddress: null,
} as unknown as OrderDetailsFragment;

describe("OrderWhatsAppAlert", () => {
  const originalOpen = window.open;

  beforeEach(() => {
    window.open = jest.fn();
  });

  afterEach(() => {
    window.open = originalOpen;
  });

  it("pre-fills customer phone and template message and opens WhatsApp on send", () => {
    // Arrange
    const onLogNote = jest.fn();

    render(
      <Wrapper>
        <OrderWhatsAppAlert order={mockOrder} onLogNote={onLogNote} />
      </Wrapper>,
    );

    // Act: switch to Order Dispatched template
    fireEvent.click(screen.getByRole("button", { name: "Order Dispatched" }));
    fireEvent.click(screen.getByRole("button", { name: /Send on WhatsApp/i }));

    // Assert
    expect(window.open).toHaveBeenCalledTimes(1);

    const [url] = (window.open as jest.Mock).mock.calls[0];

    expect(url).toContain("https://wa.me/919876543210?text=");
    expect(decodeURIComponent(url)).toContain("Rahul Sharma");
    expect(decodeURIComponent(url)).toContain("#193");
    expect(decodeURIComponent(url)).toContain("dispatched");
    expect(onLogNote).toHaveBeenCalledWith({
      message: expect.stringContaining("[WhatsApp Alert to 9876543210]"),
    });
  });

  it("switches to Email channel, pre-fills customer email & subject, and opens mailto on send", () => {
    // Arrange
    const onLogNote = jest.fn();

    render(
      <Wrapper>
        <OrderWhatsAppAlert order={mockOrder} onLogNote={onLogNote} />
      </Wrapper>,
    );

    // Act
    fireEvent.click(screen.getByRole("button", { name: "Email" }));
    fireEvent.click(screen.getByRole("button", { name: "Out of Stock (Cancel)" }));
    fireEvent.click(screen.getByRole("button", { name: /Send Email/i }));

    // Assert
    expect(window.open).toHaveBeenCalledTimes(1);

    const [url] = (window.open as jest.Mock).mock.calls[0];

    expect(url).toContain("mailto:rahul%40example.com?subject=");
    expect(decodeURIComponent(url)).toContain("Order #193");
    expect(decodeURIComponent(url)).toContain("out of stock");
    expect(onLogNote).toHaveBeenCalledWith({
      message: expect.stringContaining("[Email Alert to rahul@example.com]"),
    });
  });
});
