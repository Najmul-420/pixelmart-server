import type { Filter } from "mongodb";
import type Stripe from "stripe";
import { collections } from "../../config/db.js";
import { env } from "../../config/env.js";
import { getStripe, isStripeConfigured, isStripeWebhookConfigured } from "../../config/stripe.js";
import type { OrderDocument, PaymentStatus, UserDocument } from "../../types/models.js";
import { ApiError, badRequest, forbidden, notFound } from "../../utils/ApiError.js";
import {
  buildMeta,
  escapeRegex,
  parsePagination,
  pickString,
  round2,
  toObjectId,
} from "../../utils/query.js";
import { serializeOrder } from "../../utils/serializers.js";
import { validateCouponForSubtotal } from "../coupons/coupons.service.js";

function assertStripeConfigured(): void {
  if (!isStripeConfigured()) {
    throw new ApiError(
      503,
      "Stripe is not configured on the server yet. Add a valid STRIPE_SECRET_KEY to pixelmart-server/.env to enable payments."
    );
  }
}

/**
 * Creates a Stripe Checkout Session on the server for a pending order.
 * The final amount (after validating any coupon) is calculated server-side.
 */
export async function createCheckoutSession(user: UserDocument, body: Record<string, unknown>) {
  const orderId = toObjectId(body.orderId, "order id");
  const order = await collections.orders.findOne({ _id: orderId });
  if (!order) throw notFound("Order not found.");
  if (!order.buyerId.equals(user._id)) throw forbidden("You can only pay for your own orders.");
  if (order.paymentStatus === "paid") throw badRequest("This order has already been paid.");

  let discount = 0;
  let couponCode: string | null = null;
  const rawCoupon = pickString(body.couponCode).toUpperCase();
  if (rawCoupon) {
    const validated = await validateCouponForSubtotal(rawCoupon, order.subtotal);
    discount = validated.discount;
    couponCode = validated.coupon.code;
  }

  const total = round2(order.subtotal - discount);
  if (total < 0.5) throw badRequest("Order total must be at least $0.50 to use card checkout.");

  assertStripeConfigured();
  const stripe = getStripe();

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: order.currency || "usd",
            unit_amount: Math.round(total * 100),
            product_data: {
              name: `PixelMart Order ${order.orderNumber}`,
              description: order.items
                .map((item) => item.name)
                .join(", ")
                .slice(0, 250),
            },
          },
        },
      ],
      customer_email: order.buyerEmail,
      client_reference_id: order._id.toString(),
      metadata: {
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        couponCode: couponCode ?? "",
      },
      payment_intent_data: {
        metadata: { orderId: order._id.toString(), orderNumber: order.orderNumber },
      },
      success_url: `${env.clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}&order_id=${order._id.toString()}`,
      cancel_url: `${env.clientUrl}/payment/cancelled?order_id=${order._id.toString()}`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stripe could not create a checkout session.";
    throw new ApiError(502, `Stripe checkout error: ${message}`);
  }

  const update = {
    discount,
    couponCode,
    total,
    stripeSessionId: session.id,
    updatedAt: new Date(),
  };
  await collections.orders.updateOne({ _id: orderId }, { $set: update });

  return {
    sessionId: session.id,
    url: session.url,
    order: serializeOrder({ ...order, ...update, _id: orderId }),
  };
}

/**
 * Server-side payment confirmation: marks the order paid (idempotently), increments product
 * sales counters and coupon usage. Commission split was computed at order creation.
 */
export async function finalizeOrderPayment(rawOrderId: string, transactionId: string) {
  const orderId = toObjectId(rawOrderId, "order id");
  const existing = await collections.orders.findOne({ _id: orderId });
  if (!existing) throw notFound("Order not found.");
  if (existing.paymentStatus === "paid") return { order: existing, alreadyPaid: true };

  const now = new Date();
  const result = await collections.orders.updateOne(
    { _id: orderId, paymentStatus: { $ne: "paid" } },
    {
      $set: {
        paymentStatus: "paid",
        status: "completed",
        transactionId,
        paidAt: now,
        updatedAt: now,
      },
    }
  );

  if (result.modifiedCount === 0) {
    const latest = await collections.orders.findOne({ _id: orderId });
    return { order: latest ?? existing, alreadyPaid: true };
  }

  const salesOps = existing.items.map((item) => ({
    updateOne: {
      filter: { _id: item.productId },
      update: { $inc: { totalSales: 1 }, $set: { updatedAt: now } },
    },
  }));
  if (salesOps.length > 0) await collections.products.bulkWrite(salesOps);

  if (existing.couponCode) {
    await collections.coupons.updateOne(
      { kind: "coupon", code: existing.couponCode },
      { $inc: { usedCount: 1 }, $set: { updatedAt: now } }
    );
  }

  const updated = await collections.orders.findOne({ _id: orderId });
  return { order: updated ?? existing, alreadyPaid: false };
}

/** Verifies a Stripe Checkout Session directly with Stripe before marking the order paid. */
export async function verifyCheckoutSession(user: UserDocument, rawSessionId: string) {
  const sessionId = pickString(rawSessionId);
  if (!sessionId) throw badRequest("A Stripe checkout session id is required.");

  assertStripeConfigured();
  const stripe = getStripe();

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId);
  } catch {
    throw badRequest("We could not find that Stripe checkout session.");
  }

  const orderId = session.metadata?.orderId || session.client_reference_id;
  if (!orderId) throw badRequest("This checkout session is not linked to a PixelMart order.");

  const order = await collections.orders.findOne({ _id: toObjectId(orderId, "order id") });
  if (!order) throw notFound("Order not found.");
  if (user.role !== "admin" && !order.buyerId.equals(user._id)) {
    throw forbidden("You cannot verify someone else's order.");
  }

  if (session.payment_status !== "paid") {
    if (session.status === "expired") {
      await collections.orders.updateOne(
        { _id: order._id, paymentStatus: "pending" },
        { $set: { paymentStatus: "failed", status: "failed", updatedAt: new Date() } }
      );
    }
    throw badRequest("Payment has not been completed for this checkout session.");
  }

  const paymentIntent = session.payment_intent;
  const transactionId = typeof paymentIntent === "string" ? paymentIntent : paymentIntent?.id ?? session.id;
  const { order: paidOrder, alreadyPaid } = await finalizeOrderPayment(order._id.toString(), transactionId);

  return { paid: true, alreadyPaid, order: serializeOrder(paidOrder) };
}

/** Stripe webhook: verifies signature and finalizes the order on `checkout.session.completed`. */
export async function handleStripeWebhook(rawBody: Buffer, signature: string | undefined) {
  if (!isStripeWebhookConfigured()) throw badRequest("Stripe webhook secret is not configured.");
  if (!signature) throw badRequest("Missing Stripe signature header.");
  assertStripeConfigured();

  const stripe = getStripe();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, env.stripeWebhookSecret);
  } catch {
    throw badRequest("Invalid Stripe webhook signature.");
  }

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.payment_status === "paid") {
      const orderId = session.metadata?.orderId || session.client_reference_id;
      if (orderId) {
        const paymentIntent = session.payment_intent;
        const transactionId = typeof paymentIntent === "string" ? paymentIntent : paymentIntent?.id ?? session.id;
        await finalizeOrderPayment(orderId, transactionId);
      }
    }
  }

  return { received: true };
}

/** Admin payments audit table: transaction search + collected / fee / payout totals. */
export async function listTransactions(query: Record<string, unknown>) {
  const { page, limit, skip } = parsePagination(query, 12, 60);
  const filter: Filter<OrderDocument> = {};

  const paymentStatus = pickString(query.paymentStatus);
  if (!paymentStatus || paymentStatus === "paid") filter.paymentStatus = "paid";
  else if (paymentStatus !== "all") filter.paymentStatus = paymentStatus as PaymentStatus;

  const search = (pickString(query.q) || pickString(query.search)).slice(0, 120);
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    filter.$or = [{ transactionId: rx }, { orderNumber: rx }, { buyerEmail: rx }, { buyerName: rx }];
  }

  const [docs, total, summaryAgg] = await Promise.all([
    collections.orders.find(filter).sort({ paidAt: -1, createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collections.orders.countDocuments(filter),
    collections.orders
      .aggregate<{ totalCollected: number; totalFees: number; totalSellerPayouts: number; count: number }>([
        { $match: filter },
        {
          $group: {
            _id: null,
            totalCollected: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$total", 0] } },
            totalFees: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$platformFee", 0] } },
            totalSellerPayouts: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$sellerEarnings", 0] } },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),
  ]);

  const summary = summaryAgg[0] ?? { totalCollected: 0, totalFees: 0, totalSellerPayouts: 0, count: 0 };
  return {
    data: docs.map(serializeOrder),
    meta: {
      ...buildMeta(total, page, limit),
      summary: {
        totalCollected: round2(summary.totalCollected),
        totalFees: round2(summary.totalFees),
        totalSellerPayouts: round2(summary.totalSellerPayouts),
        count: summary.count,
      },
    },
  };
}
