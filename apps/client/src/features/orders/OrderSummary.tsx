import type { Preview } from "../../api/types";
import { money } from "./format";

export function OrderSummary({ order }: { order: Preview }) {
  return (
    <div className="order-summary">
      <ul className="line-items">
        {order.items.map((item) => (
          <li key={item.productId}>
            <div>
              <strong>{item.productName}</strong>
              <span>
                {item.quantity} × {money(item.unitPriceMinor, order.currency)}
              </span>
            </div>
            <div>
              <strong>{money(item.totalMinor, order.currency)}</strong>
              <span>
                VAT {item.vatRateBasisPoints / 100}%
                {item.discountMinor > 0
                  ? ` · discount ${money(item.discountMinor, order.currency)}`
                  : ""}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <dl className="totals">
        <div>
          <dt>Subtotal before VAT</dt>
          <dd>{money(order.subtotalMinor, order.currency)}</dd>
        </div>
        <div>
          <dt>Discount{order.coupon ? ` (${order.coupon.code})` : ""}</dt>
          <dd>−{money(order.discountMinor, order.currency)}</dd>
        </div>
        <div>
          <dt>VAT</dt>
          <dd>{money(order.taxMinor, order.currency)}</dd>
        </div>
        <div className="total">
          <dt>Total</dt>
          <dd>{money(order.totalMinor, order.currency)}</dd>
        </div>
      </dl>
    </div>
  );
}
