import Stripe from 'stripe'
import type { PlanId } from './plans'
import { stripePriceEnvKey } from './plans'
import type { InvoiceRow, StripeBilling } from './types'

function priceId(plan: PlanId): string {
  const key = stripePriceEnvKey(plan)
  const value = process.env[key]
  if (!value) throw new Error(`${key} is not set`)
  return value
}

export function liveStripe(secret = process.env.STRIPE_SECRET_KEY): StripeBilling {
  if (!secret) throw new Error('STRIPE_SECRET_KEY is not set')
  const stripe = new Stripe(secret)
  return {
    async createCustomerAndSubscription(input) {
      const customer = await stripe.customers.create({
        name: input.name,
        email: input.email,
        metadata: { plan: input.plan },
      })
      const subscription = await stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: priceId(input.plan) }],
        // Operator-sold: no card on file at provision time. Stripe emails/opens an invoice.
        collection_method: 'send_invoice',
        days_until_due: 30,
      })
      return { customerId: customer.id, subscriptionId: subscription.id }
    },
    async cancelSubscription(subscriptionId) {
      await stripe.subscriptions.cancel(subscriptionId)
    },
    async pauseSubscription(subscriptionId) {
      await stripe.subscriptions.update(subscriptionId, {
        pause_collection: { behavior: 'void' },
      })
    },
    async resumeSubscription(subscriptionId) {
      await stripe.subscriptions.update(subscriptionId, {
        pause_collection: null,
      } as Stripe.SubscriptionUpdateParams)
    },
    async collectionStatus(customerId) {
      const subscriptions = await stripe.subscriptions.list({ customer: customerId, limit: 1 })
      const status = subscriptions.data[0]?.status
      if (!status) return 'none'
      if (status === 'past_due' || status === 'unpaid' || status === 'incomplete') return 'past_due'
      return 'ok'
    },
    async listInvoices(customerId) {
      const invoices = await stripe.invoices.list({ customer: customerId, limit: 24 })
      return invoices.data.map((invoice): InvoiceRow => ({
        id: invoice.id ?? '',
        amountDue: invoice.amount_due,
        currency: invoice.currency,
        status: invoice.status ?? 'open',
        periodStart: invoice.period_start ? new Date(invoice.period_start * 1000).toISOString() : null,
        periodEnd: invoice.period_end ? new Date(invoice.period_end * 1000).toISOString() : null,
        paid: Boolean(invoice.paid),
      }))
    },
  }
}
