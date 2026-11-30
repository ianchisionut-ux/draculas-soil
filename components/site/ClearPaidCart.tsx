"use client";

import { useEffect, useRef } from "react";
import { useCart } from "@/components/site/CartContext";

export function ClearPaidCart({ orderNumber }: { orderNumber: string }) {
  const { clear } = useCart();
  const clearedOrder = useRef<string | null>(null);

  useEffect(() => {
    if (clearedOrder.current === orderNumber) return;

    // The cart provider restores saved items on mount.
    const timeout = window.setTimeout(() => {
      clearedOrder.current = orderNumber;
      try {
        const key = `ds_paid_cart_${orderNumber}`;
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
      } catch {
        // Clear the in-memory cart even when browser storage is restricted.
      }
      clear();
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [clear, orderNumber]);

  return null;
}
