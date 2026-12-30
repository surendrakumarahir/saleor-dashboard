import { render, waitFor } from "@testing-library/react";
import { act } from "react-dom/test-utils";

import { history } from "./index";
import { ScrollRestoration } from "./ScrollRestoration";

describe("ScrollRestoration", () => {
  let scrollXValue = 0;
  let scrollYValue = 0;
  let maxScrollY = 2000;
  let scrollToMock: jest.Mock;
  let resizeCallbacks: Array<() => void> = [];

  beforeEach(() => {
    scrollXValue = 0;
    scrollYValue = 0;
    maxScrollY = 2000;
    resizeCallbacks = [];

    Object.defineProperty(window, "scrollX", {
      configurable: true,
      get: () => scrollXValue,
    });
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollYValue,
    });

    scrollToMock = jest.fn((optionsOrX: ScrollToOptions | number, y?: number) => {
      const targetX = typeof optionsOrX === "number" ? optionsOrX : (optionsOrX.left ?? 0);
      const targetY = typeof optionsOrX === "number" ? (y ?? 0) : (optionsOrX.top ?? 0);

      scrollXValue = targetX;
      scrollYValue = Math.min(targetY, maxScrollY);
    });
    window.scrollTo = scrollToMock;

    (global as unknown as { ResizeObserver: unknown }).ResizeObserver = jest.fn(
      (cb: () => void) => {
        resizeCallbacks.push(cb);

        return {
          observe: jest.fn(),
          disconnect: jest.fn(),
        };
      },
    );

    history.replace("/orders");
  });

  it("restores scroll position when returning to a previous route via PUSH (back link)", () => {
    // Arrange
    render(<ScrollRestoration />);
    scrollYValue = 950;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });

    // Act: navigate into detail page
    act(() => {
      history.push("/orders/193");
    });

    // Assert: detail page starts at top
    expect(scrollToMock).toHaveBeenLastCalledWith({ top: 0, left: 0, behavior: "auto" });
    expect(scrollYValue).toBe(0);

    // Act: navigate back to list page via PUSH (e.g. TopNav back link)
    act(() => {
      history.push("/orders");
    });

    // Assert: list page scroll is restored
    expect(scrollToMock).toHaveBeenLastCalledWith({ top: 950, left: 0, behavior: "auto" });
    expect(scrollYValue).toBe(950);
  });

  it("restores scroll position when navigating back via browser POP", async () => {
    // Arrange
    render(<ScrollRestoration />);
    scrollYValue = 640;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    act(() => {
      history.push("/products/prod-1");
    });
    expect(scrollYValue).toBe(0);

    // Act
    act(() => {
      history.goBack();
    });

    // Assert
    await waitFor(() => {
      expect(scrollYValue).toBe(640);
    });
  });

  it("does not reset scroll when only search params change on the same pathname", () => {
    // Arrange
    render(<ScrollRestoration />);
    scrollYValue = 500;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    scrollToMock.mockClear();

    // Act
    act(() => {
      history.push("/orders?action=create-order");
    });

    // Assert
    expect(scrollToMock).not.toHaveBeenCalled();
    expect(scrollYValue).toBe(500);
  });

  it("retries scroll restoration via ResizeObserver when async content loads", () => {
    // Arrange
    render(<ScrollRestoration />);
    scrollYValue = 1200;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    act(() => {
      history.push("/orders/193");
    });

    // Simulate list page initially rendering short loading skeleton
    maxScrollY = 100;

    // Act: return to /orders while height is still clamped
    act(() => {
      history.push("/orders");
    });
    expect(scrollYValue).toBe(100);

    // Simulate async data arriving and page growing tall enough
    maxScrollY = 2000;
    act(() => {
      resizeCallbacks.forEach(cb => cb());
    });

    // Assert
    expect(scrollYValue).toBe(1200);
  });

  it("restores scroll position when returning to base path (/orders) from a sorted/filtered list (/orders?asc=false&sort=number)", () => {
    // Arrange
    history.replace("/orders?asc=false&sort=number");
    render(<ScrollRestoration />);
    scrollYValue = 850;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    act(() => {
      history.push("/orders/193");
    });
    expect(scrollYValue).toBe(0);

    // Act: back link without query string
    act(() => {
      history.push("/orders");
    });

    // Assert
    expect(scrollYValue).toBe(850);
  });

  it("does not cancel pending scroll restoration when query params are replaced on mount", () => {
    // Arrange
    history.replace("/orders?asc=false&sort=number");
    render(<ScrollRestoration />);
    scrollYValue = 1100;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    act(() => {
      history.push("/orders/193");
    });

    maxScrollY = 100;
    act(() => {
      history.push("/orders?asc=false&sort=number");
    });

    // Act: simulate usePaginationReset calling replace on mount before data finishes loading
    act(() => {
      history.replace("/orders?sort=number&asc=false");
    });

    maxScrollY = 2000;
    act(() => {
      resizeCallbacks.forEach(cb => cb());
    });

    // Assert
    expect(scrollYValue).toBe(1100);
  });

  it("restores scroll position when returning to /customers from /customers/?asc=true&sort=name (trailing slash)", () => {
    // Arrange
    history.replace("/customers/?asc=true&sort=name");
    render(<ScrollRestoration />);
    scrollYValue = 780;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    act(() => {
      history.push("/customers/cust-1");
    });
    expect(scrollYValue).toBe(0);

    // Act: back link without trailing slash or query string
    act(() => {
      history.push("/customers");
    });

    // Assert
    expect(scrollYValue).toBe(780);
  });
});
