export type Currency = "GBP" | "EUR";
export type Category = "furniture" | "electronics" | null;
export interface Customer {
  name: string;
  email: string;
  deliveryCountry: "GB" | "IE";
  currency: Currency;
  coupons: Array<{
    code: string;
    discountPercentage: number;
    category: Category;
    available: boolean;
    unavailableReason?: "EXPIRED" | "RESERVED_OR_USED" | null;
  }>;
}
export interface Product {
  id: string;
  name: string;
  shortDescription: string;
  category: Category;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  priceList: { gbpMinor: number | null; eurMinor: number | null };
}
export interface OrderDraft {
  email: string;
  items: Array<{ productId: string; quantity: number }>;
  couponCode?: string;
}
export interface PricedItem {
  productId: string;
  productName: string;
  category: Category;
  unitPriceMinor: number;
  quantity: number;
  subtotalMinor: number;
  discountMinor: number;
  vatRateBasisPoints: number;
  taxMinor: number;
  totalMinor: number;
}
export interface Preview {
  customerEmail: string;
  deliveryCountry: "GB" | "IE";
  currency: Currency;
  coupon: {
    code: string;
    discountPercentage: number;
    category: Category;
  } | null;
  items: PricedItem[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  totalMinor: number;
}
export interface Order extends Preview {
  id: string;
  status: "PENDING_PAYMENT" | "CONFIRMED" | "EXPIRED" | "REFUNDED";
  paymentStatus: "UNPAID" | "PAID" | "EXPIRED" | "REFUNDED";
  availableActions: Array<"pay" | "refund">;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  expiredAt: string | null;
  refundedAt: string | null;
}
export type OrderPreview = Preview & { quoteVersion: string };
export interface OrderPage {
  orders: Order[];
  nextCursor: string | null;
}
export interface Confirmation {
  status: "NOT_QUEUED" | "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  email: {
    recipient: string;
    subject: string;
    body: string;
    sentAt: string;
  } | null;
}
