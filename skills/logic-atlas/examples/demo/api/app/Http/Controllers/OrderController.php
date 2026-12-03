<?php

namespace App\Http\Controllers;

use App\Models\Order;
use App\Models\Product;
use Illuminate\Http\Request;
use Stripe\StripeClient;

class OrderController extends Controller
{
    public function store(Request $request)
    {
        $data = $request->validate([
            'items' => 'required|array|min:1',
            'items.*.productId' => 'required|integer|exists:products,id',
            'items.*.qty' => 'required|integer|min:1',
            'total' => 'required|numeric|min:0',
        ]);

        $order = Order::create([
            'user_id' => $request->user()->id,
            'status' => 'pending',
            'total' => $data['total'],
        ]);

        foreach ($data['items'] as $item) {
            Product::whereKey($item['productId'])->decrement('stock', $item['qty']);
        }

        $stripe = new StripeClient(config('services.stripe.secret'));
        $intent = $stripe->paymentIntents->create([
            'amount' => (int) round($order->total * 100),
            'currency' => 'usd',
            'metadata' => ['order_id' => $order->id],
        ]);

        return response()->json(['id' => $order->id, 'client_secret' => $intent->client_secret], 201);
    }

    public function show(Request $request, Order $order)
    {
        abort_unless($order->user_id === $request->user()->id, 403);

        return response()->json($order);
    }
}
