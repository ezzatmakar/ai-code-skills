<?php

namespace App\Http\Controllers;

use App\Jobs\SendOrderConfirmation;
use App\Models\Order;
use Illuminate\Http\Request;
use Stripe\Webhook;

class StripeWebhookController extends Controller
{
    public function handle(Request $request)
    {
        $event = Webhook::constructEvent(
            $request->getContent(),
            $request->header('Stripe-Signature'),
            config('services.stripe.webhook_secret'),
        );

        $intent = $event->data->object;
        $order = Order::findOrFail($intent->metadata->order_id);

        if ($event->type === 'payment_intent.succeeded') {
            $order->update(['status' => 'paid']);
            SendOrderConfirmation::dispatch($order);
        }

        if ($event->type === 'payment_intent.payment_failed') {
            $order->status = 'failed';
            $order->save();
        }

        return response()->noContent();
    }
}
