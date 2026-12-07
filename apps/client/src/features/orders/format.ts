import type { Currency, Order } from "../../api/types";

export const money = (minor: number, currency: Currency) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(
    minor / 100,
  );
export const dateTime = (value: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
export const orderStatus: Record<Order["status"], string> = {
  PENDING_PAYMENT: "Awaiting payment",
  CONFIRMED: "Confirmed",
  EXPIRED: "Expired",
  REFUNDED: "Refunded",
};
export const paymentStatus: Record<Order["paymentStatus"], string> = {
  UNPAID: "Unpaid",
  PAID: "Paid",
  EXPIRED: "Expired",
  REFUNDED: "Refunded",
};
